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
const data = DATA as Record<Brand, { name: string; link: string; images: { id: string; image: string }[]; captions: string[] }>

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

export function postFor(brand: Brand, n: number) {
  const d = data[brand]
  const img = d.images[n % d.images.length]
  const lap = Math.floor(n / d.images.length)
  const caption = d.captions[(n + lap * 5) % d.captions.length]
  return { id: img.id, image: img.image, message: `${caption}\n\n${d.link}` }
}
export const poolSizes = () => Object.fromEntries(BRANDS.map((b) => [b, data[b].images.length]))

type BrandState = { count: number; lastAt?: number; lastKey?: string; lastId?: string }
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

async function postOne(brand: Brand, bs: BrandState, now: number) {
  let page = process.env[PAGE_ENV[brand]]
  let access_token: string | undefined
  if (!page) {
    const found = await findPage(data[brand].name)
    if (!found) return `${data[brand].name}: skipped, no Page ID in Netlify and the Facebook token can't see a Page by that name.`
    page = found.id; access_token = found.access_token
  }
  const p = postFor(brand, bs.count)
  if (!access_token) access_token = (await graph(page, { fields: "access_token" }, "GET")).access_token
  if (!access_token) throw new Error(`${data[brand].name}: no Page token. The token needs pages_manage_posts for this Page.`)
  const r = await fetch(`https://graph.facebook.com/${process.env.META_API_VERSION || "v25.0"}/${page}/photos`, {
    method: "POST", body: new URLSearchParams({ url: p.image, message: p.message, published: "true", access_token }),
  })
  const j: any = await r.json()
  if (j.error) throw new Error(`${data[brand].name}: ${j.error.error_user_msg || j.error.message}`)
  bs.count++; bs.lastAt = now; bs.lastId = p.id
  return `${data[brand].name}: posted ${p.id} on Page ${page} (${j.post_id || j.id})`
}

// mode "slot": called by the cron; posts on each Page whose schedule includes this time slot.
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
      if (mode === "slot") {
        if (slot < 0) { lines.push(`${brand}: not a posting hour.`); continue }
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
  ps.log.push(...lines.filter((l) => !/not a posting hour|resting|already posted|waiting/.test(l)).map((l) => `${stamp} ${l}`))
  ps.log = ps.log.slice(-120)
  await store().setJSON("page-posts", ps)
  return lines
}
