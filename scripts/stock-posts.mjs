// Builds the DialCheck Facebook post images from free Pexels stock photos (pexels.com/license).
// Runs during the Netlify build. Each post = a stock photo cropped square + the wording overlay.
// It never fails the build: if anything goes wrong, the images already in public/ads/fb stay as they are.
import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const dir = path.dirname(fileURLToPath(import.meta.url))
const out = path.join(dir, "..", "public", "ads", "fb")

try {
  const sharp = (await import("sharp")).default
  const { posts } = JSON.parse(await fs.readFile(path.join(dir, "stock-posts.json"), "utf8"))
  const photos = new Map()
  const get = async (id) => {
    if (!photos.has(id)) photos.set(id, (async () => {
      const r = await fetch(`https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=1600`)
      if (!r.ok) throw new Error(`photo ${id}: HTTP ${r.status}`)
      return Buffer.from(await r.arrayBuffer())
    })())
    return photos.get(id)
  }
  let ok = 0
  for (const p of posts) {
    try {
      const photo = await sharp(await get(p.photo)).resize(1080, 1080, { fit: "cover", position: "attention" }).toBuffer()
      await sharp(photo).composite([{ input: path.join(dir, "overlays", p.overlay) }]).jpeg({ quality: 84, mozjpeg: true }).toFile(path.join(out, `${p.id}.jpg`))
      ok++
    } catch (e) { console.log(`stock-posts: kept the old ${p.id}.jpg (${e.message})`) }
  }
  console.log(`stock-posts: built ${ok} of ${posts.length} DialCheck post images`)
} catch (e) {
  console.log(`stock-posts: skipped (${e.message})`)
}
