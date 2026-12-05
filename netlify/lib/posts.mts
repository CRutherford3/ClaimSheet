import { getStore } from "@netlify/blobs"
import { dayNumber, graph } from "./meta.mts"
import DATA from "./page-posts.json"

// Facebook Page posts for all three brands: 3 to 5 a day on each Page.
// Images live in public/ads/fb (photos with wording on them) and are built by a script.
// Captions rotate on their own, offset each lap, so the same image comes back with
// different text and the rotation never runs out.

type Brand = "claimsheet" | "doppleriq" | "dialcheck"
const PAGE_ENV: Record<Brand, string> = {
  claimsheet: "META_PAGE_CLAIMSHEET",
  doppleriq: "META_PAGE_DOPPLERIQ",
  dialcheck: "META_PAGE_DIALCHECK",
}
export const BRANDS = Object.keys(PAGE_ENV) as Brand[]
// An image can name its own caption (an index into captions) when the picture is about one topic.
// Images without one get a random caption from "generic", or from all captions if that isn't set.
const data = DATA as Record<Brand, { name: string; link: string; images: { id: string; image: string; caption?: number }[]; captions: string[]; generic?: number[]; first?: string[] }>

// Five posting times a day (Eastern): about 8 AM, 11 AM, 1 PM, 4 PM and 7 PM.
// Each Page skips 0 to 2 of them per day, so it lands on 3 to 5 posts.
export const SLOT_HOURS_UTC = [13, 16, 18, 21, 0]
const hash = (n: number) => { let x = (n * 2654435761) >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; return (x ^ (x >>> 13)) >>> 0 }
export function slotsFor(brand: Brand, day: number): number[] {
  const h = hash(day * 7 + BRANDS.indexOf(brand) + 1)
  const skip = h % 3 // 0, 1 or 2 slots skipped
  const out = [0, 1, 2, 3, 4]
  for (let i = 0; i < skip; i++) out.splice((h >>> (4 + i * 3)) % out.length, 1)
  return out
}

// Pages on a random schedule instead of the fixed daily slots: one post every 8 to 12 hours,
// at a random minute, with images in a random order (reshuffled each lap). The schedule is
// worked out from a fixed starting point, so it is the same every time and can be previewed.
export const INTERVAL_BRANDS: Brand[] = ["dialcheck"]
const INTERVAL_START: Record<string, number> = { dialcheck: Date.UTC(2026, 11, 4, 23, 10) } // Dec 4, 2026, 6:10 PM Eastern
const gapMs = (brand: Brand, k: number) => (8 * 60 + (hash(k * 131 + BRANDS.indexOf(brand) * 7919 + 17) % 241)) * 60_000
export function intervalTime(brand: Brand, k: number) {
  let t = INTERVAL_START[brand]
  for (let i = 0; i <= k; i++) t += gapMs(brand, i)
  return t
}
function shuffled(len: number, seed: number) {
  const a = Array.from({ length: len }, (_, i) => i)
  for (let i = len - 1; i > 0; i--) { seed = hash(seed + i); const j = seed % (i + 1); [a[i], a[j]] = [a[j], a[i]] }
  return a
}
export function randomPostFor(brand: Brand, k: number) {
  const d = data[brand]
  // "first" lists image IDs to post before the shuffled rotation starts.
  const first = (d.first || []).map((id) => d.images.find((i) => i.id === id)).filter(Boolean) as typeof d.images
  const r = k - first.length
  const len = d.images.length, lap = Math.floor(Math.max(r, 0) / len)
  const order = shuffled(len, lap * 977 + BRANDS.indexOf(brand) + 1)
  const img = r < 0 ? first[k] : d.images[order[r % len]]
  const pool = d.generic?.length ? d.generic : d.captions.map((_, i) => i)
  const caption = d.captions[img.caption ?? pool[hash(k * 37 + 5) % pool.length]]
  return { id: img.id, image: img.image, message: `${caption}\n\n${d.link}` }
}

export function postFor(brand: Brand, n: number, f = Infinity) {
  const d = data[brand]
  // "first" images (e.g. holiday posts) go out before the regular rotation picks back up.
  const first = (d.first || []).map((id) => d.images.find((i) => i.id === id)).filter(Boolean) as typeof d.images
  if (f < first.length) {
    const img = first[f]
    const caption = d.captions[img.caption ?? n % d.captions.length]
    return { id: img.id, image: img.image, message: `${caption}\n\n${d.link}`, first: true }
  }
  const img = d.images[n % d.images.length]
  const lap = Math.floor(n / d.images.length)
  const caption = d.captions[img.caption ?? (n + lap * 5) % d.captions.length]
  return { id: img.id, image: img.image, message: `${caption}\n\n${d.link}` }
}
export const poolSizes = () => Object.fromEntries(BRANDS.map((b) => [b, data[b].images.length]))

type BrandState = { count: number; f?: number; lastAt?: number; lastKey?: string; lastId?: string; k?: number }
type PostState = { brands: Partial<Record<Brand, BrandState>>; log: string[] }
const store = () => getStore({ name: "storm-ads", consistency: "strong" })
export async function postState(): Promise<PostState> {
  const s = (await store().get("page-posts", { type: "json" })) as PostState | null
  if (s) return s
  // Carry over the count from the old one-a-day ClaimSheet posts.
  const old = (await store().get("posts", { type: "json" })) as { count?: number } | null
  return { brands: { claimsheet: { count: old?.count || 0 } }, log: [] }
}

// Finds a Page the token can manage by its name (e.g. "DialCheck"), for when its ID isn't set in Netlify.
let pageList: { id: string; name: string; access_token?: string }[] | null = null
async function findPage(name: string) {
  if (!pageList) {
    try { pageList = (await graph("me/accounts", { fields: "id,name,access_token", limit: "100" }, "GET")).data || [] }
    catch { pageList = [] }
  }
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "")
  return pageList!.find((p) => norm(p.name).includes(norm(name)))
}

async function postOne(brand: Brand, bs: BrandState, now: number, k?: number) {
  let page = process.env[PAGE_ENV[brand]]
  let access_token: string | undefined
  if (!page) {
    const found = await findPage(data[brand].name)
    if (!found) return `${data[brand].name}: skipped, no Page ID in Netlify and the Facebook token can't see a Page by that name.`
    page = found.id; access_token = found.access_token
  }
  const p: { id: string; image: string; message: string; first?: boolean } = k === undefined ? postFor(brand, bs.count, bs.f ?? 0) : randomPostFor(brand, k)
  if (!access_token) access_token = (await graph(page, { fields: "access_token" }, "GET")).access_token
  if (!access_token) throw new Error(`${data[brand].name}: no Page token. The token needs pages_manage_posts for this Page.`)
  const r = await fetch(`https://graph.facebook.com/${process.env.META_API_VERSION || "v25.0"}/${page}/photos`, {
    method: "POST", body: new URLSearchParams({ url: p.image, message: p.message, published: "true", access_token }),
  })
  const j: any = await r.json()
  if (j.error) throw new Error(`${data[brand].name}: ${j.error.error_user_msg || j.error.message}`)
  if (p.first) bs.f = (bs.f ?? 0) + 1
  else bs.count++
  bs.lastAt = now; bs.lastId = p.id
  return `${data[brand].name}: posted ${p.id} on Page ${page} (${j.post_id || j.id})`
}

// mode "slot": called by the cron; posts on each Page whose schedule includes this time slot.
// DialCheck (INTERVAL_BRANDS) instead posts when its next random time has passed.
// mode "now": posts the next item on every Page that hasn't posted in the last 90 minutes.
// mode "force": posts the next item on every Page right away.
export async function postRound(mode: "slot" | "now" | "force", now = Date.now(), only?: string) {
  const ps = await postState()
  const day = dayNumber(now)
  const hourUtc = new Date(now).getUTCHours()
  const slot = SLOT_HOURS_UTC.indexOf(hourUtc)
  const lines: string[] = []
  for (const brand of BRANDS) {
    if (only && only !== brand) continue
    const bs = (ps.brands[brand] ||= { count: 0 })
    try {
      if (mode === "slot" && INTERVAL_BRANDS.includes(brand)) {
        let k = bs.k ?? 0
        if (now < intervalTime(brand, k)) { lines.push(`${brand}: not time yet.`); continue }
        while (intervalTime(brand, k + 1) <= now) k++ // skip any missed while the site was down
        lines.push(await postOne(brand, bs, now, k)); bs.k = k + 1
      } else if (mode === "slot") {
        if (slot < 0 || new Date(now).getUTCMinutes() >= 10) { lines.push(`${brand}: not a posting hour.`); continue }
        const key = `${day}-${slot}`
        if (bs.lastKey === key) { lines.push(`${brand}: already posted this slot.`); continue }
        if (!slotsFor(brand, day).includes(slot)) { lines.push(`${brand}: resting this slot.`); continue }
        lines.push(await postOne(brand, bs, now)); bs.lastKey = key
      } else {
        if (mode === "now" && bs.lastAt && now - bs.lastAt < 90 * 60_000) { lines.push(`${brand}: posted recently, waiting.`); continue }
        lines.push(await postOne(brand, bs, now))
      }
    } catch (e: any) {
      lines.push(`Error: ${e.message}`)
    }
  }
  const stamp = new Date(now).toISOString()
  ps.log.push(...lines.filter((l) => !/not a posting hour|resting|already posted|waiting|not time yet/.test(l)).map((l) => `${stamp} ${l}`))
  ps.log = ps.log.slice(-120)
  await store().setJSON("page-posts", ps)
  return lines
}
