import { fetchAlerts, fetchOutlooks, loadState, merge, replacePrep, saveState, KINDS } from "./storm.mts"
import { rotate, sync } from "./meta.mts"

const states = () => (process.env.STORM_ADS_STATES || "").toUpperCase().split(/[\s,]+/).filter(Boolean)

// One pass: check the weather, update the areas, tell Facebook what changed.
export async function runOnce(now = Date.now()) {
  const s = await loadState()
  const lines: string[] = []
  try {
    const found = await fetchAlerts(states())
    const changed = merge(s, found, now)
    if (replacePrep(s, await fetchOutlooks(states(), now), now)) changed.add("prep_severe")
    // Also retry any kind whose areas exist but never made it to Facebook.
    for (const k of KINDS) if (s.areas.some((a) => a.kind === k) && !s.live[k]) changed.add(k)
    if (process.env.META_TOKEN && Object.keys(s.adsets).length) {
      lines.push(...(await sync(s, changed)))
      lines.push(...(await rotate(s, now)))
    }
    s.lastError = undefined
  } catch (e: any) {
    s.lastError = `${new Date(now).toISOString()} ${e.message}`
    lines.push(`error: ${e.message}`)
  }
  s.lastRun = now
  for (const l of lines) s.log.push(`${new Date(now).toISOString()} ${l}`)
  await saveState(s)
  return { s, lines }
}
