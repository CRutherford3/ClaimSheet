import type { Config } from "@netlify/functions"
import { postRound } from "../lib/posts.mts"

// Facebook Page posts on all three Pages, at five times a day (Eastern, standard time):
// 8:07 AM, 11:07 AM, 1:07 PM, 4:07 PM and 7:07 PM. Each Page skips 0 to 2 of them a day.
export default async () => {
  if (!process.env.META_TOKEN || process.env.PAGE_POSTS === "off") return
  for (const line of await postRound("slot")) console.log(line)
}

export const config: Config = { schedule: "7 0,13,16,18,21 * * *" }
