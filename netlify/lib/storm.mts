import { getStore } from "@netlify/blobs"

// Storm ads: watch National Weather Service alerts and point the matching
// Facebook/Instagram ad set at the places that just got hit.
//
//   hail       Severe Thunderstorm Warning with hail 1 inch or bigger
//   tornado    Tornado Warning
//   hurricane  Hurricane Warning or Storm Surge Warning
//
// Each storm area keeps running for a while after the warning ends, because
// that is when people are filing claims. When no areas are left for a kind,
// its ad set is paused, so nothing spends money between storms.
//
// Netlify environment variables:
//   META_TOKEN          system user token (set by Charles in the Netlify UI)
//   META_AD_ACCOUNT     act_...
//   META_PAGE_CLAIMSHEET  Facebook Page ID
//   STORM_ADS_KEY       password for /api/storm-ads (sent in the x-storm-ads-key header, never the address)
//   STORM_ADS_STATES    optional, like FL,GA. Leave out for every state.
//   STORM_ADS_BUDGET    optional, dollars per ad set per day (default 10)

// After the storm: hail, tornado, hurricane (warnings, damage ads).
// Before the storm: prep_severe (SPC Day 1-2 outlook, Enhanced risk or worse)
// and prep_tropical (hurricane or tropical storm watch). These run "be ready" ads.
export type Kind = "hail" | "tornado" | "hurricane" | "prep_severe" | "prep_tropical"
export const KINDS: Kind[] = ["hail", "tornado", "hurricane", "prep_severe", "prep_tropical"]
export const PREP_KINDS: Kind[] = ["prep_severe", "prep_tropical"]

const DAY = 86_400_000
export const HOLD: Record<Kind, number> = { hail: 5 * DAY, tornado: 7 * DAY, hurricane: 10 * DAY, prep_severe: 1 * DAY, prep_tropical: 2 * DAY }
export const MIN_HAIL_INCHES = 1
const MAX_AREAS = 200 // Meta's limit on custom locations in one ad set
const MIN_RADIUS = 15 // miles; also the smallest radius Meta allows in restricted ad categories
const MAX_RADIUS = 50

export type Area = { id: string; kind: Kind; lat: number; lng: number; radius: number; state: string; label: string; seen: number; until: number }
export type State = {
  areas: Area[]; campaign?: string; adsets: Partial<Record<Kind, string>>; ads?: Record<string, string>
  images?: Record<string, string>; creatives?: Record<string, string>; shown?: Partial<Record<Kind, string>>; setupDone?: boolean
  live: Partial<Record<Kind, string>>; lastRun?: number; lastError?: string; log: string[]
}

const store = () => getStore({ name: "storm-ads", consistency: "strong" })
export async function loadState(): Promise<State> {
  const s = (await store().get("state", { type: "json" })) as State | null
  return s || { areas: [], adsets: {}, live: {}, log: [] }
}
export async function saveState(s: State) {
  s.log = s.log.slice(-60)
  await store().setJSON("state", s)
}

const UA = { "User-Agent": "ClaimSheet storm ads (support@claimsheet.io)", Accept: "application/geo+json" }
const EVENTS: Record<string, Kind> = {
  "Tornado Warning": "tornado",
  "Severe Thunderstorm Warning": "hail",
  "Hurricane Warning": "hurricane",
  "Storm Surge Warning": "hurricane",
  "Hurricane Watch": "prep_tropical",
  "Tropical Storm Watch": "prep_tropical",
}

type Ring = number[][]
function rings(g: any): Ring[] {
  if (!g) return []
  if (g.type === "Polygon") return [g.coordinates[0]]
  if (g.type === "MultiPolygon") return g.coordinates.map((p: any) => p[0])
  return []
}

// Center of a set of [lng, lat] points and the radius in miles that covers them.
export function circle(points: number[][]) {
  const lat = points.reduce((a, p) => a + p[1], 0) / points.length
  const lng = points.reduce((a, p) => a + p[0], 0) / points.length
  let far = 0
  for (const [x, y] of points) far = Math.max(far, miles(lat, lng, y, x))
  const radius = Math.round(Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, far)))
  return { lat: +lat.toFixed(4), lng: +lng.toFixed(4), radius }
}
function miles(a: number, b: number, c: number, d: number) {
  const r = Math.PI / 180, R = 3958.8
  const x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(x))
}

export function hailInches(p: any): number {
  const v = p?.parameters?.maxHailSize?.[0]
  return v ? parseFloat(v) || 0 : 0
}

// Hurricane warnings come by forecast zone with no shape, so look the zones up.
async function zoneRings(urls: string[]): Promise<Ring[]> {
  const out: Ring[] = []
  for (const u of urls.slice(0, 12)) {
    try {
      const r = await fetch(u, { headers: UA })
      if (r.ok) out.push(...rings((await r.json()).geometry))
    } catch {}
  }
  return out
}

export async function fetchAlerts(states: string[]): Promise<Omit<Area, "seen" | "until">[]> {
  const q = new URLSearchParams({ status: "actual", message_type: "alert,update" })
  q.set("event", Object.keys(EVENTS).join(","))
  const r = await fetch(`https://api.weather.gov/alerts/active?${q}`, { headers: UA })
  if (!r.ok) throw new Error(`NWS ${r.status}`)
  const j = await r.json()
  const out: Omit<Area, "seen" | "until">[] = []
  for (const f of j.features || []) {
    const p = f.properties || {}
    const kind = EVENTS[p.event]
    if (!kind) continue
    if (kind === "hail" && hailInches(p) < MIN_HAIL_INCHES) continue
    const state = (p.geocode?.UGC?.[0] || "").slice(0, 2)
    if (states.length && !states.includes(state)) continue
    // Hurricane warnings cover big areas, so give each zone its own circle.
    if (!f.geometry && (kind === "hurricane" || kind === "prep_tropical")) {
      const zs = await zoneRings(p.affectedZones || [])
      zs.forEach((ring, i) => out.push({ id: `${p.id}#${i}`, kind, state, label: p.areaDesc || p.event, ...circle(ring) }))
      continue
    }
    const pts = rings(f.geometry).flat()
    if (!pts.length) continue
    out.push({ id: p.id, kind, state, label: p.areaDesc || p.event, ...circle(pts) })
  }
  return out
}

// Add new storm areas, drop ones whose time is up. Returns the kinds that changed.
export function merge(s: State, found: Omit<Area, "seen" | "until">[], now: number): Set<Kind> {
  const changed = new Set<Kind>()
  const have = new Set(s.areas.map((a) => a.id))
  for (const a of found) {
    if (have.has(a.id)) continue
    s.areas.push({ ...a, seen: now, until: now + HOLD[a.kind] })
    changed.add(a.kind)
    s.log.push(`${new Date(now).toISOString()} + ${a.kind} ${a.state} ${a.label.slice(0, 80)}`)
  }
  const keep = s.areas.filter((a) => a.until > now)
  for (const a of s.areas) if (a.until <= now) { changed.add(a.kind); s.log.push(`${new Date(now).toISOString()} - ${a.kind} ${a.state} ${a.label.slice(0, 80)}`) }
  s.areas = keep
  return changed
}

// The circles for one ad set. Close-together storms are merged so we stay
// under Meta's limit and don't target the same town twice.
export function targetsFor(s: State, kind: Kind) {
  const list = s.areas.filter((a) => a.kind === kind).sort((a, b) => b.seen - a.seen)
  const out: { latitude: number; longitude: number; radius: number; distance_unit: "mile" }[] = []
  for (const a of list) {
    const near = out.find((o) => miles(o.latitude, o.longitude, a.lat, a.lng) < Math.max(o.radius, a.radius) * 0.5)
    if (near) { near.radius = Math.min(MAX_RADIUS, Math.max(near.radius, a.radius)); continue }
    out.push({ latitude: a.lat, longitude: a.lng, radius: a.radius, distance_unit: "mile" })
    if (out.length >= MAX_AREAS) break
  }
  return out
}

// Rough state boxes, used to keep forecast areas inside STORM_ADS_STATES.
const BOX: Record<string, [number, number, number, number]> = { // south, north, west, east
  FL: [24.4, 31.0, -87.7, -80.0], GA: [30.3, 35.0, -85.6, -80.8], AL: [30.1, 35.0, -88.5, -84.9],
  SC: [32.0, 35.2, -83.4, -78.5], NC: [33.8, 36.6, -84.3, -75.4], MS: [30.1, 35.0, -91.7, -88.1],
  LA: [28.9, 33.0, -94.0, -88.8], TN: [34.9, 36.7, -90.3, -81.6], TX: [25.8, 36.5, -106.6, -93.5],
  OK: [33.6, 37.0, -103.0, -94.4], AR: [33.0, 36.5, -94.6, -89.6], KY: [36.5, 39.1, -89.6, -81.9], VA: [36.5, 39.5, -83.7, -75.2],
}
export function stateOf(lat: number, lng: number, states: string[]) {
  for (const st of states) { const b = BOX[st]; if (b && lat >= b[0] && lat <= b[1] && lng >= b[2] && lng <= b[3]) return st }
  return ""
}
function inside(lat: number, lng: number, ring: Ring) {
  let c = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}
// Fill a forecast shape with 40-mile circles about 60 miles apart.
export function cover(rs: Ring[], max = 150): { lat: number; lng: number }[] {
  const pts = rs.flat()
  const s = Math.min(...pts.map((p) => p[1])), n = Math.max(...pts.map((p) => p[1]))
  const w = Math.min(...pts.map((p) => p[0])), e = Math.max(...pts.map((p) => p[0]))
  const step = 60 / 69 // degrees of latitude
  const out: { lat: number; lng: number }[] = []
  for (let lat = s + step / 2; lat < n; lat += step) {
    const dl = step / Math.cos((lat * Math.PI) / 180)
    for (let lng = w + dl / 2; lng < e; lng += dl) if (rs.some((r) => inside(lat, lng, r))) out.push({ lat: +lat.toFixed(3), lng: +lng.toFixed(3) })
  }
  if (!out.length && pts.length) { const c = circle(pts); out.push({ lat: c.lat, lng: c.lng }) }
  return out.slice(0, max)
}

// SPC convective outlooks for today and tomorrow, Enhanced (level 3) or worse.
const SPC = ["https://www.spc.noaa.gov/products/outlook/day1otlk_cat.lyr.geojson", "https://www.spc.noaa.gov/products/outlook/day2otlk_cat.lyr.geojson"]
const LEVELS = ["ENH", "MDT", "HIGH"]
function spcTime(t?: string) { // "202612031200" UTC
  if (!t || t.length < 12) return 0
  return Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8), +t.slice(8, 10), +t.slice(10, 12))
}
export async function fetchOutlooks(states: string[], now: number): Promise<Area[]> {
  const out: Area[] = []
  for (const [day, u] of SPC.entries()) {
    try {
      const r = await fetch(u, { headers: UA })
      if (!r.ok) continue
      const j = await r.json()
      for (const f of j.features || []) {
        const p = f.properties || {}
        if (!LEVELS.includes(p.LABEL)) continue
        const until = spcTime(p.EXPIRE) || now + DAY
        if (until <= now) continue
        for (const c of cover(rings(f.geometry))) {
          const st = states.length ? stateOf(c.lat, c.lng, states) : ""
          if (states.length && !st) continue
          out.push({ id: `spc${day + 1}:${c.lat},${c.lng}`, kind: "prep_severe", lat: c.lat, lng: c.lng, radius: 40, state: st, label: `SPC Day ${day + 1} ${p.LABEL2 || p.LABEL}`, seen: now, until })
        }
      }
    } catch {}
  }
  return out
}

// Forecast areas are replaced as a whole each check, since SPC redraws them several times a day.
export function replacePrep(s: State, found: Area[], now: number): boolean {
  const old = s.areas.filter((a) => a.kind === "prep_severe" && a.until > now)
  const key = (l: Area[]) => l.map((a) => a.id).sort().join("|")
  const same = key(old) === key(found)
  s.areas = s.areas.filter((a) => a.kind !== "prep_severe").concat(same ? old : found)
  if (!same) s.log.push(`${new Date(now).toISOString()} forecast areas: ${found.length} circles${found[0] ? " (" + [...new Set(found.map((a) => a.state))].join(",") + ")" : ""}`)
  return !same
}
