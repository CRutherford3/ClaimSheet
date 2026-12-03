import type { Config } from "@netlify/functions"
import { runOnce } from "../lib/storm-run.mts"

// Every 30 minutes: check National Weather Service warnings and turn storm ads on or off.
// It only contacts Facebook when an area is added or expires.
export default async () => {
  if (!process.env.META_TOKEN) return
  const { lines } = await runOnce()
  if (lines.length) console.log(lines.join("\n"))
}

export const config: Config = { schedule: "*/30 * * * *" }
