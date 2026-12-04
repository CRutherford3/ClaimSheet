import type { Config } from "@netlify/functions"
import { postRound } from "../lib/posts.mts"

// Facebook Page posts. ClaimSheet and DopplerIQ post at five set times a day (Eastern, standard time):
// about 8 AM, 11 AM, 1 PM, 4 PM and 7 PM, each Page skipping 0 to 2 of them a day.
// DialCheck posts once every 8 to 12 hours at a random time. Runs every 10 minutes.
export default async () => {
  if (!process.env.META_TOKEN || process.env.PAGE_POSTS === "off") return
  for (const line of await postRound("slot")) console.log(line)
}

export const config: Config = { schedule: "*/10 * * * *" }
