// Runs automatically after every successful Netlify deploy.
// Tells Bing (and other IndexNow search engines) the site changed so it recrawls fast.
const KEY = "e00c369f57e41915c1a0352a92f056ef";
const URLS = ["https://claimsheet.io/flood-claims/", "https://claimsheet.io/", "https://claimsheet.io/claim-tips/", "https://claimsheet.io/app/", "https://claimsheet.io/contact/", "https://claimsheet.io/privacy/", "https://claimsheet.io/terms/", "https://claimsheet.io/refunds/", "https://claimsheet.io/guides/", "https://claimsheet.io/guides/house-fire-contents-claim/", "https://claimsheet.io/guides/contents-depreciation/", "https://claimsheet.io/guides/water-damage-claim/", "https://claimsheet.io/guides/storm-damage-checklist/", "https://claimsheet.io/guides/home-inventory-guide/", "https://claimsheet.io/guides/contents-claim-mistakes/"];

export const handler = async (event: { body?: string }) => {
  // A deploy whose commit message contains "[post now]" sends out the next Facebook post
  // on every Page right away, instead of waiting for the next scheduled time.
  try {
    const title = String(JSON.parse(event?.body || "{}")?.payload?.title || "")
    // "[post now]" posts on every Page that hasn't posted in 90 minutes.
    // "[post now dialcheck]" (or claimsheet / doppleriq) posts on that one Page right away.
    const m = title.match(/\[post now(?: (claimsheet|doppleriq|dialcheck))?\]/i);
    if (m && process.env.STORM_ADS_KEY && process.env.META_TOKEN) {
      const body = m[1] ? `action=post-force&brand=${m[1].toLowerCase()}` : "action=post";
      const r = await fetch("https://claimsheet.io/api/storm-ads", {
        method: "POST",
        headers: { "x-storm-ads-key": process.env.STORM_ADS_KEY, "content-type": "application/x-www-form-urlencoded" },
        body,
      });
      console.log("Post now:", r.status);
    }
    if (/\[story now\]/i.test(title) && process.env.STORM_ADS_KEY && process.env.META_TOKEN) {
      const r = await fetch("https://claimsheet.io/api/storm-ads", {
        method: "POST",
        headers: { "x-storm-ads-key": process.env.STORM_ADS_KEY, "content-type": "application/x-www-form-urlencoded" },
        body: "action=story",
      });
      console.log("Story now:", r.status);
    }
  } catch (e) {
    console.log("Post now failed:", e);
  }
  try {
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host: "claimsheet.io",
        key: KEY,
        keyLocation: `https://claimsheet.io/${KEY}.txt`,
        urlList: URLS,
      }),
    });
    console.log("IndexNow ping:", res.status);
  } catch (e) {
    console.log("IndexNow ping failed:", e);
  }
  return { statusCode: 200 };
};
