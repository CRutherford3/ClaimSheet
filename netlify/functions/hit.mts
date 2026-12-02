import type { Config, Context } from "@netlify/functions"

// Privacy-friendly visitor counter by US state, same approach as DialCheck.
// Each browser calls /api/hit once a day. This function looks up the visitor's
// state from Netlify's geo data and redirects to /api/hit?st=XX, which answers
// 204. The state code then shows up in Netlify's request logs, where the daily
// stats task counts it. Nothing is stored and no IP or personal data is kept.
export default async (req: Request, context: Context) => {
  const url = new URL(req.url)
  if (url.searchParams.has("st")) {
    return new Response(null, { status: 204, headers: { "cache-control": "no-store" } })
  }
  const country = context.geo?.country?.code || "XX"
  const region = context.geo?.subdivision?.code || ""
  const st = country === "US" && /^[A-Z]{2}$/.test(region) ? region : country === "US" ? "US" : "INTL-" + country
  return new Response(null, { status: 302, headers: { location: `/api/hit?st=${encodeURIComponent(st)}`, "cache-control": "no-store" } })
}

export const config: Config = { path: "/api/hit", method: "GET" }
