import type { Config } from "@netlify/functions"
import { loadState, saveState, KINDS, HOLD } from "../lib/storm.mts"
import { setup, sync } from "../lib/meta.mts"
import { runOnce } from "../lib/storm-run.mts"
import { postStory, storyState } from "../lib/stories.mts"
import { postState, postRound, poolSizes, BRANDS } from "../lib/posts.mts"

// Status page for the storm ads, protected by STORM_ADS_KEY.
//   The password is only accepted in the "x-storm-ads-key" request header, never in the web address,
//   so it can't end up in Netlify's logs, browser history or a Referer sent to other sites.
//   In a browser: open /api/storm-ads, type the password in the sign-in box. The page sends it in the
//   header and gets a 30-day cookie back. From a script:
//     curl -X POST -H "x-storm-ads-key: PASSWORD" -d action=run https://claimsheet.io/api/storm-ads
//   Actions are buttons that POST a form (action = run | off | post | post-force | setup):
//   run = check the weather now, off = pause every storm ad set,
//   post = next Page post on every Page that hasn't posted in 90 minutes, post-force = post on every Page now,
//   setup = create the Facebook campaign, ad sets and ads (one time).
// Changing STORM_ADS_KEY signs everyone out.
const PATH = "/api/storm-ads"
const COOKIE = "storm_ads"
const HEADER = "x-storm-ads-key"
const SECURITY = { "referrer-policy": "no-referrer", "cache-control": "no-store", "x-robots-tag": "noindex" }

const sha256 = async (s: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, "0")).join("")

// Compare by hashing both sides first, so the check takes the same time however much of the password matches.
const same = async (a: string, b: string) => {
  const [x, y] = await Promise.all([sha256(`cmp:${a}`), sha256(`cmp:${b}`)])
  let d = 0
  for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i)
  return d === 0
}

const notFound = () => new Response("Not found", { status: 404, headers: SECURITY })

const signInPage = () => new Response(`<!doctype html><meta charset=utf-8><meta name=robots content=noindex><meta name=viewport content="width=device-width,initial-scale=1">
<title>Storm ads</title><style>body{font:15px system-ui;max-width:420px;margin:60px auto;padding:0 16px;color:#141821}input,button{font:inherit;padding:8px;width:100%;box-sizing:border-box;margin-top:8px}#e{color:#b00020}</style>
<h1>Storm ads sign-in</h1>
<form id=f><input id=k type=password autocomplete=current-password placeholder=Password required autofocus><button>Sign in</button></form><p id=e></p>
<script>
document.getElementById("f").onsubmit = async (ev) => {
  ev.preventDefault()
  const r = await fetch(${JSON.stringify(PATH)}, { method: "POST", headers: { ${JSON.stringify(HEADER)}: document.getElementById("k").value }, credentials: "same-origin" })
  if (r.ok) location.replace(${JSON.stringify(PATH)})
  else document.getElementById("e").textContent = "Wrong password."
}
</script>`, { status: 401, headers: { ...SECURITY, "content-type": "text/html; charset=utf-8" } })

export default async (req: Request) => {
  const url = new URL(req.url)
  const key = process.env.STORM_ADS_KEY
  if (!key) return notFound()
  const token = await sha256(`storm-ads:${key}`)

  // The old ?key=... sign-in is gone. Refuse any request that still carries it, without checking it.
  if (url.searchParams.has("key")) return notFound()

  // Password in the header: a sign-in from the browser box (no action, gets a cookie) or a script call (has an action).
  const sent = req.headers.get(HEADER)
  let headerOk = false
  if (sent !== null) {
    if (!(await same(sent, key))) return new Response("Wrong password", { status: 401, headers: SECURITY })
    headerOk = true
    const isForm = (req.headers.get("content-type") || "").includes("form")
    if (req.method === "POST" && !isForm) {
      return new Response(null, {
        status: 204,
        headers: { ...SECURITY, "set-cookie": `${COOKIE}=${token}; Path=${PATH}; Max-Age=2592000; HttpOnly; Secure; SameSite=Strict` },
      })
    }
  }

  const cookie = (req.headers.get("cookie") || "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))
  if (!headerOk && !(cookie && (await same(cookie.slice(COOKIE.length + 1), token)))) return signInPage()

  // Actions only run from a POSTed form. The SameSite=Strict cookie means other sites can't trigger them.
  const form = req.method === "POST" ? await req.formData() : null
  const action = form ? String(form.get("action") || "") : ""
  const onlyBrand = form ? String(form.get("brand") || "") || undefined : undefined
  const notes: string[] = []
  let refresh = false
  try {
    if (action === "setup") {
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
    if (action === "off") {
      const s = await loadState()
      s.areas = []
      notes.push(...(await sync(s, KINDS)))
      await saveState(s)
      notes.push("All storm ad sets paused and areas cleared.")
    }
    if (action === "post" || action === "post-force") { const lines = await postRound(action === "post" ? "now" : "force", Date.now(), onlyBrand); lines.forEach((l) => console.log("page post:", l)); notes.push(...lines) }
    if (action === "story" || action === "story-force") { try { notes.push(await postStory(Date.now(), action === "story-force")) } catch (e: any) { notes.push(`Stories error: ${e.message}`) } }
    if (action === "run") notes.push(...(await runOnce()).lines, "Checked the weather.")
  } catch (e: any) {
    notes.push(`Error: ${e.message}`)
  }
  const s = await loadState()
  const ps = await postState()
  const ss = await storyState()
  const fmt = (t?: number) => (t ? new Date(t).toLocaleString("en-US", { timeZone: "America/New_York" }) : "never")
  const esc = (x: string) => x.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)
  const btn = (act: string, label: string, ask?: string) =>
    `<form method=post action="${PATH}"${ask ? ` onsubmit="return confirm('${ask}')"` : ""}><input type=hidden name=action value=${act}><button>${label}</button></form>`
  const rows = KINDS.map((k) => {
    const today = s.shown?.[k] ? ` · today's ad: ${s.shown[k]}` : ""
    const areas = s.areas.filter((a) => a.kind === k)
    return `<h2>${k} <small>${s.live[k] ? "ON" : s.adsets[k] ? "paused" : "not set up"} · runs ${HOLD[k] / 86400000} days after a warning${today}</small></h2>` +
      (areas.length ? `<ul>${areas.map((a) => `<li>${a.state} · ${esc(a.label.slice(0, 120))} · ${a.radius} mi · until ${fmt(a.until)}</li>`).join("")}</ul>` : "<p>No active areas.</p>")
  }).join("")
  const html = `<!doctype html><meta charset=utf-8><meta name=robots content=noindex><meta name=viewport content="width=device-width,initial-scale=1">
<title>Storm ads</title><style>body{font:15px system-ui;max-width:760px;margin:24px auto;padding:0 16px;color:#141821}h2{font-size:17px;margin:22px 0 6px;text-transform:capitalize}small{font-weight:500;color:#5d6577;text-transform:none}pre{background:#f4f6fb;padding:10px;white-space:pre-wrap;font-size:12px}.n{background:#eef3ff;padding:10px;border-radius:8px}a{color:#1f4fd1}form{display:inline}button{font:inherit;color:#1f4fd1;background:none;border:0;padding:0;cursor:pointer;text-decoration:underline}</style>
<h1>ClaimSheet storm ads and posts</h1>
${notes.length ? `<div class=n>${notes.map(esc).join("<br>")}</div>` : ""}
<p>Last weather check: ${fmt(s.lastRun)}. States: ${esc(process.env.STORM_ADS_STATES || "all")}. Budget: $${process.env.STORM_ADS_BUDGET || 10} per storm type per day while on.${s.lastError ? `<br><b>Last error:</b> ${esc(s.lastError)}` : ""}</p>
<p>${btn("run", "Check weather now")} · ${btn("off", "Pause everything", "Pause all storm ads?")}</p>
<h2>Facebook Page posts <small>${process.env.PAGE_POSTS === "off" ? "OFF" : "on"} · 3 to 5 a day per Page</small></h2>
<ul>${BRANDS.map((b) => `<li>${b}: ${ps.brands[b]?.count || 0} posted · ${poolSizes()[b]} images in rotation · last: ${ps.brands[b]?.lastId || "none"} ${fmt(ps.brands[b]?.lastAt)}</li>`).join("")}</ul>
<p>${btn("post", "Post the next one now")} (skips a Page that posted in the last 90 minutes)</p>
<pre>${esc(ps.log.slice().reverse().join("\n")) || "No posts yet."}</pre>
<h2>DialCheck Stories and Reels <small>weekdays, Dec 4 to Jan 4 · ${ss.stories} stories, ${ss.reels} reels</small></h2>
<p>${btn("story", "Post today's Story now")}</p>
<pre>${esc(ss.log.slice().reverse().join("\n")) || "None yet."}</pre>
${rows}<h2>Log</h2><pre>${esc(s.log.slice().reverse().join("\n")) || "Nothing yet."}</pre>
${refresh ? `<form id=more method=post action="${PATH}"><input type=hidden name=action value=setup></form><script>setTimeout(()=>document.getElementById("more").submit(),2000)</script>` : ""}`
  return new Response(html, { headers: { ...SECURITY, "content-type": "text/html; charset=utf-8" } })
}

// Written out in full: Netlify only reads a plain string here, not a variable.
export const config: Config = { path: "/api/storm-ads" }
