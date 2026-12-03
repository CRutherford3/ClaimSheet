import { KINDS, targetsFor, type Kind, type State } from "./storm.mts"

// Talks to Facebook's Marketing API for the storm ads.
export const API = process.env.META_API_VERSION || "v25.0"

export async function graph(path: string, params: Record<string, unknown> = {}, method: "GET" | "POST" = "POST") {
  const token = process.env.META_TOKEN
  if (!token) throw new Error("META_TOKEN is not set in Netlify")
  const body = new URLSearchParams({ access_token: token })
  for (const [k, v] of Object.entries(params)) body.set(k, typeof v === "string" ? v : JSON.stringify(v))
  const url = `https://graph.facebook.com/${API}/${path}`
  const r = method === "GET" ? await fetch(`${url}?${body}`) : await fetch(url, { method: "POST", body })
  const j: any = await r.json()
  if (j.error) throw new Error(`${path}: ${j.error.error_user_msg || j.error.message}`)
  return j
}

const SITE = "https://claimsheet.io"
const link = (ad: string) => `${SITE}/?utm_source=facebook&utm_medium=paid&utm_campaign=storm&utm_content=${ad}`

// Ad pool. Each storm ad set shows ONE ad per day and rotates through its list,
// alternating storm-specific ads with general ones. Images are files on
// claimsheet.io (/ads/...) or real photos from Unsplash (free license, no credit needed).
export type Ad = { id: string; kinds: Kind[] | "all"; image: string; headline: string; text: string }
const U = (id: string) => `https://images.unsplash.com/photo-${id}?w=1080&h=1080&fit=crop&q=85&fm=jpg`
const ADJ = "Built by a former property claims adjuster."
const PREP = [
  { h: "Know what you own before you need to.", t: `Storms come back every year. Walk through your home with ClaimSheet and save a list of what you own, with photos, prices and ages. If something ever happens, your claim list is already done. ${ADJ}` },
  { h: "The calm before the claim.", t: "Most people can't remember half of what's in their home after a loss. Take 20 minutes now and let ClaimSheet walk you room by room. Your list stays ready for the day you need it." },
  { h: "Your home, room by room, saved.", t: `ClaimSheet builds the contents list insurance adjusters ask for, right from your phone. Snap photos, add what it cost, and get a PDF and Excel file. ${ADJ}` },
  { h: "Had a loss? Start your list today.", t: "Whether it was a storm, a fire or a flood, your adjuster will ask what you lost, what it cost and how old it was. ClaimSheet makes that list with you, room by room." },
]
const MINE: [string, string][] = [
  ["coast-sunset", "real/coast-sunset.jpg"], ["florida-palms", "real/florida-palms.jpg"], ["mountain-lake", "real/mountain-lake.jpg"],
  ["redwoods", "real/redwoods.jpg"], ["pink-sky", "real/pink-sky.jpg"], ["green-hills", "real/green-hills.jpg"],
  ["beach-palms", "real/beach-palms.jpg"], ["mountain-road", "real/mountain-road.jpg"], ["coast-trees", "real/coast-trees.jpg"], ["snow-road", "real/snow-road.jpg"],
]
export const ADS: Ad[] = [
  // Storm-specific: drawn graphics
  { id: "hail-1", kinds: ["hail"], image: "hail-1.jpg", headline: "Hail damage? Start your contents list.",
    text: `Hail came through your area. If anything inside got damaged, your adjuster will ask for a list of what you lost. ClaimSheet walks you through it room by room on your phone, then gives you a PDF and Excel file ready to send. ${ADJ}` },
  { id: "hail-2", kinds: ["hail"], image: "hail-2.jpg", headline: "Get your claim list ready tonight.",
    text: "Broken windows, water coming in, ruined stuff? Take photos now and list what was damaged while you remember it. ClaimSheet turns it into the contents list your adjuster asks for." },
  { id: "tornado-1", kinds: ["tornado"], image: "tornado-1.jpg", headline: "After the tornado: list what you lost.",
    text: `When a tornado hits, the contents list is the part of the claim that takes the longest. ClaimSheet helps you build it room by room from your phone, with photos, prices and ages, in the format adjusters use. ${ADJ}` },
  { id: "tornado-2", kinds: ["tornado"], image: "tornado-2.jpg", headline: "Don't leave items off your claim.",
    text: "Most people forget things when they list their losses. ClaimSheet goes room by room so you don't miss what's in the closets, cabinets and garage. Get a PDF and Excel file ready to send your insurer." },
  { id: "hurricane-1", kinds: ["hurricane"], image: "hurricane-1.jpg", headline: "Hurricane damage? Start your list now.",
    text: `Before things get hauled to the curb, take photos and write down what was damaged. ClaimSheet helps you build the contents list your adjuster will ask for, room by room, right from your phone. ${ADJ}` },
  { id: "hurricane-2", kinds: ["hurricane"], image: "hurricane-2.jpg", headline: "The list your adjuster asks for.",
    text: "Your adjuster needs to know what you lost, what it cost and how old it was. ClaimSheet makes that list with you, then gives you a PDF and Excel file ready to send." },
  // Storm-specific: real photos
  { id: "p-hail-1", kinds: ["hail"], image: U("1702863173903-a6faf669e11e"), headline: "Hail like this breaks more than shingles.",
    text: `If hail cracked windows or let water in, the things inside count too. ClaimSheet helps you list every damaged item with photos, prices and ages, ready for your adjuster. ${ADJ}` },
  { id: "p-hail-2", kinds: ["hail"], image: U("1581723012730-b266d033c36f"), headline: "Hail hit your area. Start your list.",
    text: "Take photos of the damage today, inside and out. ClaimSheet turns them into the room-by-room contents list your insurer will ask for." },
  { id: "p-storm-1", kinds: ["hail", "tornado"], image: U("1594480464691-7d223cab32b9"), headline: "After the storm, start with a list.",
    text: `A storm came through. If you have damage, the first thing your adjuster will want is a list of what was lost. ClaimSheet walks you through it on your phone. ${ADJ}` },
  { id: "p-tornado-1", kinds: ["tornado"], image: U("1544257750-572358f5da22"), headline: "Tornado damage? You don't have to do it alone.",
    text: "Losing your home's contents is overwhelming. ClaimSheet breaks it into one room at a time, so you can build your claim list at your own pace, right from your phone." },
  { id: "p-tornado-2", kinds: ["tornado"], image: U("1778098681312-4db7abeda85b"), headline: "Everything you lost, listed.",
    text: `ClaimSheet helps tornado survivors build the contents list adjusters ask for, with photos, prices and ages, then gives you a PDF and Excel file ready to send. ${ADJ}` },
  { id: "p-hurricane-1", kinds: ["hurricane"], image: U("1662372597168-09d57440a9e5"), headline: "After the hurricane, list what you lost.",
    text: `Before the debris gets hauled off, take photos and start your list. ClaimSheet walks you through it room by room, in the format adjusters use. ${ADJ}` },
  { id: "p-hurricane-2", kinds: ["hurricane"], image: U("1762624822556-921847c110d9"), headline: "Flooded? Document it before cleanup.",
    text: "Photos and a list of what was damaged make a big difference on a claim. ClaimSheet helps you build both from your phone, room by room. Flood damage usually needs separate flood coverage, so check your policy." },
  // General: real photos, shown in every storm type's rotation
  { id: "p-fire-1", kinds: "all", image: U("1615314843323-16960c165dce"), headline: "Fire takes everything at once.",
    text: `After a house fire, you have to list every item you lost, often from memory. ClaimSheet helps you do it room by room, with prices and ages, ready for your adjuster. ${ADJ}` },
  { id: "p-fire-2", kinds: "all", image: U("1762291329593-9c90ab7947bf"), headline: "Could you list everything you own?",
    text: "If your home was gone tomorrow, your insurer would ask for a list of every item inside. ClaimSheet helps you build it now, room by room, so you're never starting from nothing." },
  { id: "p-happy-1", kinds: "all", image: U("1770736158887-9a0f3702416e"), headline: PREP[2].h, text: PREP[2].t },
  { id: "p-happy-2", kinds: "all", image: U("1641232458416-feace752b346"), headline: PREP[0].h, text: PREP[0].t },
  { id: "p-home-1", kinds: "all", image: U("1708950046930-692da893f6e5"), headline: PREP[1].h, text: PREP[1].t },
  // General: Charles's own photos
  ...MINE.map(([id, image], i): Ad => ({ id: `m-${id}`, kinds: "all", image, headline: PREP[i % 4].h, text: PREP[i % 4].t })),
]

// The day's ad for each storm type: specific and general ads take turns.
export function rotation(kind: Kind): string[] {
  const spec = ADS.filter((a) => a.kinds !== "all" && a.kinds.includes(kind)).map((a) => a.id)
  const gen = ADS.filter((a) => a.kinds === "all").map((a) => a.id)
  if (!spec.length) return gen
  // Every other day is a storm-specific ad, so people in a storm area always see one soon.
  const out: string[] = []
  for (let i = 0; i < Math.max(gen.length, spec.length); i++) out.push(spec[i % spec.length], gen[i % gen.length])
  return out
}
export const dayNumber = (now = Date.now()) => Math.floor((now - 5 * 3600_000) / 86_400_000) // days, Eastern time
export const todaysAd = (kind: Kind, now = Date.now()) => { const r = rotation(kind); return r[dayNumber(now) % r.length] }

const NAMES: Record<Kind, string> = { hail: "Hail", tornado: "Tornado", hurricane: "Hurricane", prep_severe: "Before severe storms", prep_tropical: "Before hurricanes" }
const budget = () => Math.round((+(process.env.STORM_ADS_BUDGET || 10) || 10) * 100)

function targeting(geo: unknown) {
  return {
    geo_locations: geo,
    age_min: 18,
    targeting_automation: { advantage_audience: 0 },
  }
}
// Ad sets need some place to point at while they wait. They're paused, so this never runs.
const PARKED = { countries: ["US"] }

// Creates one paused campaign, an ad set for each storm type, and every ad in
// each ad set's rotation (only today's ad is on). Works in short passes so it
// fits Netlify's time limit: call it again until it reports done.
export async function setup(s: State, fetchImage: (src: string) => Promise<ArrayBuffer>, budgetMs = 8000): Promise<{ made: string[]; left: number }> {
  const t0 = Date.now()
  const act = process.env.META_AD_ACCOUNT, page = process.env.META_PAGE_CLAIMSHEET
  if (!act?.startsWith("act_")) throw new Error("META_AD_ACCOUNT must start with act_")
  if (!page) throw new Error("META_PAGE_CLAIMSHEET is not set")
  const made: string[] = []
  s.images ||= {}; s.creatives ||= {}; s.ads ||= {}; s.shown ||= {}
  if (!s.campaign) {
    const base = { name: "ClaimSheet storm ads", objective: "OUTCOME_TRAFFIC", status: "PAUSED", special_ad_categories: [] as string[] }
    let c
    try { c = await graph(`${act}/campaigns`, { ...base, is_adset_budget_sharing_enabled: false }) }
    catch (e: any) { if (!/budget_sharing|Invalid parameter/i.test(e.message)) throw e; c = await graph(`${act}/campaigns`, base) }
    s.campaign = c.id
    made.push(`campaign ${c.id}`)
  }
  const todo: [Kind, Ad][] = []
  for (const kind of KINDS) for (const id of rotation(kind)) if (!s.ads[`${kind}:${id}`]) todo.push([kind, ADS.find((a) => a.id === id)!])
  let left = todo.length
  for (const [kind, ad] of todo) {
    if (Date.now() - t0 > budgetMs) break
    if (!s.adsets[kind]) {
      const a = await graph(`${act}/adsets`, {
        name: `ClaimSheet ${NAMES[kind]}`, campaign_id: s.campaign, status: "PAUSED",
        daily_budget: String(budget()), billing_event: "IMPRESSIONS", optimization_goal: "LINK_CLICKS",
        bid_strategy: "LOWEST_COST_WITHOUT_CAP", destination_type: "WEBSITE", targeting: targeting(PARKED),
      })
      s.adsets[kind] = a.id
      made.push(`ad set ${kind}`)
    }
    if (!s.images[ad.image]) {
      const bytes = new Uint8Array(await fetchImage(ad.image))
      let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      const img = await graph(`${act}/adimages`, { bytes: btoa(bin) })
      const hash = (Object.values(img.images || {})[0] as any)?.hash
      if (!hash) throw new Error(`image upload for ${ad.id} returned no hash`)
      s.images[ad.image] = hash
    }
    if (!s.creatives[ad.id]) {
      const url = link(ad.id)
      const cr = await graph(`${act}/adcreatives`, {
        name: `ClaimSheet ${ad.id}`,
        object_story_spec: { page_id: page, link_data: { link: url, message: ad.text, name: ad.headline, image_hash: s.images[ad.image], call_to_action: { type: "LEARN_MORE", value: { link: url } } } },
      })
      s.creatives[ad.id] = cr.id
    }
    const on = todaysAd(kind) === ad.id
    const x = await graph(`${act}/ads`, { name: `ClaimSheet ${kind} ${ad.id}`, adset_id: s.adsets[kind], creative: { creative_id: s.creatives[ad.id] }, status: on ? "ACTIVE" : "PAUSED" })
    s.ads[`${kind}:${ad.id}`] = x.id
    if (on) s.shown[kind] = ad.id
    made.push(`${kind} ${ad.id}`)
    left--
  }
  if (!left && !s.setupDone) {
    await graph(s.campaign!, { status: "ACTIVE" }) // ad sets stay paused until there's a storm
    s.setupDone = true
  }
  return { made, left }
}

// Once a day, switch each ad set to the day's ad.
export async function rotate(s: State, now = Date.now()): Promise<string[]> {
  const out: string[] = []
  if (!s.setupDone || !s.ads) return out
  s.shown ||= {}
  for (const kind of KINDS) {
    const want = todaysAd(kind, now), had = s.shown[kind]
    if (want === had) continue
    const on = s.ads[`${kind}:${want}`]
    if (!on) continue
    await graph(on, { status: "ACTIVE" })
    if (had && s.ads[`${kind}:${had}`]) await graph(s.ads[`${kind}:${had}`], { status: "PAUSED" })
    s.shown[kind] = want
    out.push(`${kind}: today's ad is ${want}`)
  }
  return out
}

// Point each ad set at its current storm areas, or pause it when there are none.
export async function sync(s: State, kinds: Iterable<Kind>): Promise<string[]> {
  const out: string[] = []
  for (const kind of kinds) {
    const id = s.adsets[kind]
    if (!id) continue
    const circles = targetsFor(s, kind)
    const sig = JSON.stringify(circles)
    if (circles.length) {
      if (s.live[kind] === sig) continue
      await graph(id, { targeting: targeting({ custom_locations: circles, location_types: ["home", "recent"] }), status: "ACTIVE" })
      s.live[kind] = sig
      out.push(`${kind}: on, ${circles.length} area${circles.length > 1 ? "s" : ""}`)
    } else if (s.live[kind]) {
      await graph(id, { status: "PAUSED", targeting: targeting(PARKED) })
      delete s.live[kind]
      out.push(`${kind}: paused, no storms`)
    }
  }
  return out
}
