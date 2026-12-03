import type { Config } from "@netlify/functions"
import { loadState, saveState, KINDS, HOLD } from "../lib/storm.mts"
import { setup, sync } from "../lib/meta.mts"
import { runOnce } from "../lib/storm-run.mts"
import { postState, postToday, POSTS } from "../lib/posts.mts"

// Status page for the storm ads, protected by STORM_ADS_KEY.
//   /api/storm-ads?key=...            what's running and where
//   /api/storm-ads?key=...&run=1      check the weather now
//   /api/storm-ads?key=...&setup=1    create the Facebook campaign, ad sets and ads (one time)
//   /api/storm-ads?key=...&off=1      pause every storm ad set now
export default async (req: Request) => {
  const url = new URL(req.url)
  const key = process.env.STORM_ADS_KEY
  if (!key || url.searchParams.get("key") !== key) return new Response("Not found", { status: 404 })
  const notes: string[] = []
  let refresh = false
  try {
    if (url.searchParams.has("setup")) {
      const s = await loadState()
      const { made, left } = await setup(s, async (src) => {
        const r = await fetch(src.startsWith("http") ? src : new URL(`/ads/${src}`, url.origin))
        if (!r.ok) throw new Error(`couldn't load image ${src}`)
        return r.arrayBuffer()
      })
      await saveState(s)
      notes.push(`Setup made ${made.length} things this pass.`)
      if (left) { notes.push(`${left} ads left. This page keeps going on its own, leave it open.`); refresh = true }
      else notes.push("Setup is done. Every storm ad set is ready and paused until a storm.")
    }
    if (url.searchParams.has("off")) {
      const s = await loadState()
      s.areas = []
      notes.push(...(await sync(s, KINDS)))
      await saveState(s)
      notes.push("All storm ad sets paused and areas cleared.")
    }
    if (url.searchParams.has("post")) notes.push(await postToday(Date.now(), url.searchParams.get("post") === "force"))
    if (url.searchParams.has("run")) notes.push(...(await runOnce()).lines, "Checked the weather.")
  } catch (e: any) {
    notes.push(`Error: ${e.message}`)
  }
  const s = await loadState()
  const ps = await postState()
  const fmt = (t?: number) => (t ? new Date(t).toLocaleString("en-US", { timeZone: "America/New_York" }) : "never")
  const esc = (x: string) => x.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)
  const rows = KINDS.map((k) => {
    const today = s.shown?.[k] ? ` · today's ad: ${s.shown[k]}` : ""
    const areas = s.areas.filter((a) => a.kind === k)
    return `<h2>${k} <small>${s.live[k] ? "ON" : s.adsets[k] ? "paused" : "not set up"} · runs ${HOLD[k] / 86400000} days after a warning${today}</small></h2>` +
      (areas.length ? `<ul>${areas.map((a) => `<li>${a.state} · ${esc(a.label.slice(0, 120))} · ${a.radius} mi · until ${fmt(a.until)}</li>`).join("")}</ul>` : "<p>No active areas.</p>")
  }).join("")
  const html = `<!doctype html><meta charset=utf-8><meta name=robots content=noindex><meta name=viewport content="width=device-width,initial-scale=1">
<title>Storm ads</title>${refresh ? `<meta http-equiv=refresh content="2">` : ""}<style>body{font:15px system-ui;max-width:760px;margin:24px auto;padding:0 16px;color:#141821}h2{font-size:17px;margin:22px 0 6px;text-transform:capitalize}small{font-weight:500;color:#5d6577;text-transform:none}pre{background:#f4f6fb;padding:10px;white-space:pre-wrap;font-size:12px}.n{background:#eef3ff;padding:10px;border-radius:8px}a{color:#1f4fd1}</style>
<h1>ClaimSheet storm ads and posts</h1>
${notes.length ? `<div class=n>${notes.map(esc).join("<br>")}</div>` : ""}
<p>Last weather check: ${fmt(s.lastRun)}. States: ${esc(process.env.STORM_ADS_STATES || "all")}. Budget: $${process.env.STORM_ADS_BUDGET || 10} per storm type per day while on.${s.lastError ? `<br><b>Last error:</b> ${esc(s.lastError)}` : ""}</p>
<p><a href="?key=${encodeURIComponent(key)}&run=1">Check weather now</a> · <a href="?key=${encodeURIComponent(key)}&off=1" onclick="return confirm('Pause all storm ads?')">Pause everything</a></p>
<h2>Daily Page post <small>${process.env.PAGE_POSTS === "off" ? "OFF" : "on"} · ${ps.count} posted · ${POSTS.length} in rotation · last: ${ps.lastId || "none"}</small></h2>
<p><a href="?key=${encodeURIComponent(key)}&post=1">Post today's item now</a> (skips if today's already went out)</p>
<pre>${esc(ps.log.slice().reverse().join("\n")) || "No posts yet."}</pre>
${rows}<h2>Log</h2><pre>${esc(s.log.slice().reverse().join("\n")) || "Nothing yet."}</pre>`
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } })
}

export const config: Config = { path: "/api/storm-ads" }
