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
//   STORM_ADS_KEY       password for /api/storm-ads
//   STORM_ADS_STATES    optional, like FL,GA. Leave out for every state.
//   STORM_ADS_BUDGET    optional, dollars per ad set per day (default 10)

export type Kind = "hail" | "tornado" | "hurricane"
export const KINDS: Kind[] = ["hail", "tornado", "hurricane"]

const DAY = 86_400_000
export const HOLD: Record<Kind, number> = { hail: 5 * DAY, tornado: 7 * DAY, hurricane: 10 * DAY }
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
    if (!f.geometry && kind === "hurricane") {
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
