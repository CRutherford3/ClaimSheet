import { getStore } from "@netlify/blobs"
import { ADS, dayNumber, graph } from "./meta.mts"

// One Facebook Page post a day, rotating through the same photos and graphics as the ads.
// Storm-specific ads get a calmer caption here, since a Page post reaches everyone,
// not just people who were just hit.
const CAPTION: Record<string, string> = {
  "hail-1": "Hail season comes every year. If it ever damages your home, your adjuster will ask for a list of everything inside that was ruined. ClaimSheet walks you through it room by room on your phone, then gives you a PDF and Excel file ready to send.",
  "hail-2": "Tip from a former adjuster: after any storm, take photos of the damage before you clean up, and write down what was ruined while you still remember it. ClaimSheet turns that into the contents list your insurer asks for.",
  "tornado-1": "After a tornado, the contents list is the part of the claim that takes the longest. ClaimSheet breaks it into one room at a time, with photos, prices and ages, in the format adjusters use.",
  "tornado-2": "Most people forget things when they list their losses: the closets, the cabinets, the garage. ClaimSheet goes room by room so nothing gets left off your claim.",
  "hurricane-1": "Hurricane tip: before anything gets hauled to the curb, take photos and write down what it was. Once it's gone, it's hard to prove. ClaimSheet helps you build that list from your phone.",
  "hurricane-2": "Your adjuster needs three things for every item: what it was, what it cost, and how old it was. ClaimSheet asks for exactly that, room by room, and builds the list for you.",
  "p-hail-1": "Hail this size breaks more than shingles. If it cracks windows and lets water in, the things inside count too. Know what you own before the next storm.",
  "p-hail-2": "When hail hits, take photos inside and out before you clean anything up. ClaimSheet turns your photos into a room-by-room contents list for your claim.",
  "p-storm-1": "Storm season is coming back around. Twenty minutes walking through your home with ClaimSheet now could save you hours of guessing after a loss.",
  "p-tornado-1": "Losing your home's contents is overwhelming. ClaimSheet breaks it into one room at a time, so you can build your claim list at your own pace.",
  "p-tornado-2": "Could you list everything that was in your home from memory? Most people can't. That's why ClaimSheet exists.",
  "p-hurricane-1": "After a hurricane, photos and a written list of damaged items make a real difference on a claim. ClaimSheet helps you build both from your phone.",
  "p-hurricane-2": "Flooded? Document everything before cleanup. And check your policy: flood damage usually needs separate flood coverage.",
}
export const POSTS = (() => {
  const spec = ADS.filter((a) => a.kinds !== "all"), gen = ADS.filter((a) => a.kinds === "all")
  const order = []
  for (let i = 0; i < Math.max(spec.length, gen.length); i++) { if (gen[i]) order.push(gen[i]); if (spec[i]) order.push(spec[i]) }
  return order.map((a) => ({
    id: a.id,
    image: a.image.startsWith("http") ? a.image : `https://claimsheet.io/ads/${a.image}`,
    message: `${CAPTION[a.id] || `${a.headline}\n\n${a.text}`}\n\nStart your list at claimsheet.io`,
  }))
})()

type PostState = { lastDay?: number; lastId?: string; count: number; log: string[] }
const store = () => getStore({ name: "storm-ads", consistency: "strong" })
export async function postState(): Promise<PostState> {
  return ((await store().get("posts", { type: "json" })) as PostState) || { count: 0, log: [] }
}

// Posts today's item, unless today's post already went out (force skips that check).
export async function postToday(now = Date.now(), force = false) {
  const ps = await postState()
  const day = dayNumber(now)
  if (!force && ps.lastDay === day) return `Already posted today (${ps.lastId}).`
  const page = process.env.META_PAGE_CLAIMSHEET
  if (!page) throw new Error("META_PAGE_CLAIMSHEET is not set")
  const p = POSTS[day % POSTS.length]
  const { access_token } = await graph(page, { fields: "access_token" }, "GET")
  if (!access_token) throw new Error("No Page token. The token needs pages_manage_posts and the Page assigned.")
  const r = await fetch(`https://graph.facebook.com/${process.env.META_API_VERSION || "v25.0"}/${page}/photos`, {
    method: "POST", body: new URLSearchParams({ url: p.image, message: p.message, published: "true", access_token }),
  })
  const j: any = await r.json()
  if (j.error) throw new Error(`Page post: ${j.error.error_user_msg || j.error.message}`)
  ps.lastDay = day; ps.lastId = p.id; ps.count++
  ps.log.push(`${new Date(now).toISOString()} posted ${p.id} (${j.post_id || j.id})`)
  ps.log = ps.log.slice(-60)
  await store().setJSON("posts", ps)
  return `Posted ${p.id}.`
}
