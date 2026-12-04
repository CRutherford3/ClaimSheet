import { getStore } from "@netlify/blobs"
import { graph, API } from "./meta.mts"

// DialCheck Facebook Stories and Reels: one a weekday from Dec 4, 2026 through Jan 4, 2027.
// Wednesdays are the Reel; the other weekdays rotate through the five Stories.
const BASE = "https://claimsheet.io/ads/stories"
const STORIES = [1, 2, 3, 4, 5].map((n) => `${BASE}/dialcheck-story-${n}.jpg`)
const REEL = `${BASE}/dialcheck-reel.mp4`
const REEL_TEXT = "Unknown number? Look it up free before you answer or call back. dialcheck.io"
const START = "2026-12-04", END = "2027-01-04"

type StoryState = { stories: number; reels: number; lastDate?: string; log: string[] }
const store = () => getStore({ name: "storm-ads", consistency: "strong" })
export async function storyState(): Promise<StoryState> {
  return ((await store().get("page-stories", { type: "json" })) as StoryState | null) || { stories: 0, reels: 0, log: [] }
}

// Today's date and weekday in Eastern time.
function eastern(now: number) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }).formatToParts(new Date(now))
  const g = (t: string) => p.find((x) => x.type === t)!.value
  return { date: `${g("year")}-${g("month")}-${g("day")}`, weekday: g("weekday") }
}

async function pageToken(page: string) {
  const { access_token } = await graph(page, { fields: "access_token" }, "GET")
  if (!access_token) throw new Error("no Page token for DialCheck")
  return access_token as string
}
async function fb(path: string, params: Record<string, string>, token: string) {
  const r = await fetch(`https://graph.facebook.com/${API}/${path}`, { method: "POST", body: new URLSearchParams({ ...params, access_token: token }) })
  const j: any = await r.json()
  if (j.error) throw new Error(j.error.error_user_msg || j.error.message)
  return j
}

export async function postStory(now = Date.now(), force = false) {
  const page = process.env.META_PAGE_DIALCHECK
  if (!page) return "Stories: skipped, META_PAGE_DIALCHECK is not set."
  const { date, weekday } = eastern(now)
  if (!force && (date < START || date > END)) return `Stories: ${date} is outside ${START} to ${END}.`
  if (!force && (weekday === "Sat" || weekday === "Sun")) return "Stories: weekend, none today."
  const s = await storyState()
  if (!force && s.lastDate === date) return "Stories: already posted today."
  const token = await pageToken(page)
  let line: string
  if (weekday === "Wed") {
    const start = await fb(`${page}/video_reels`, { upload_phase: "start" }, token)
    const up = await fetch(start.upload_url || `https://rupload.facebook.com/video-upload/${API}/${start.video_id}`, {
      method: "POST", headers: { Authorization: `OAuth ${token}`, file_url: REEL },
    })
    const uj: any = await up.json()
    if (!uj.success) throw new Error(`Reel upload: ${JSON.stringify(uj).slice(0, 200)}`)
    await fb(`${page}/video_reels`, { upload_phase: "finish", video_id: start.video_id, video_state: "PUBLISHED", description: REEL_TEXT }, token)
    s.reels++; line = `Reel posted (${start.video_id})`
  } else {
    const img = STORIES[s.stories % STORIES.length]
    const photo = await fb(`${page}/photos`, { url: img, published: "false" }, token)
    const story = await fb(`${page}/photo_stories`, { photo_id: photo.id }, token)
    s.stories++; line = `Story posted ${img.split("/").pop()} (${story.post_id || story.id || photo.id})`
  }
  s.lastDate = date
  s.log = [...s.log, `${new Date(now).toISOString()} ${line}`].slice(-60)
  await store().setJSON("page-stories", s)
  return `Stories: ${line}`
}
