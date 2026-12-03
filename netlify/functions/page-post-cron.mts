import type { Config } from "@netlify/functions"
import { postToday } from "../lib/posts.mts"

// Daily ClaimSheet Page post, around 11:15 AM Eastern.
export default async () => {
  if (!process.env.META_TOKEN || process.env.PAGE_POSTS === "off") return
  try { console.log(await postToday()) } catch (e: any) { console.log("Page post failed:", e.message) }
}

export const config: Config = { schedule: "17 16 * * *" }
