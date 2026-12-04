import type { Config } from "@netlify/functions"
import { postStory } from "../lib/stories.mts"

// DialCheck Story or Reel, weekdays around 12:17 PM Eastern, Dec 4, 2026 to Jan 4, 2027.
export default async () => {
  if (!process.env.META_TOKEN || process.env.PAGE_POSTS === "off") return
  try { console.log(await postStory()) } catch (e: any) { console.log("Stories error:", e.message) }
}

export const config: Config = { schedule: "17 17 * * 1-5" }
