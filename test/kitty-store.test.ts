/**
 * The terminal's kitty image storage stays bounded and a placement never outlives its image
 * (src/ui/kitty-store.ts; the owner's empty squares). The real-Ghostty check, with Ghostty's own
 * storage limited to 3 MB: scripts/resize-ghostty.ts (npm run check:images).
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { createImage } from "tui"
import { KittyStore } from "../src/ui/kitty-store.ts"

const image = (w: number, h: number) => createImage(new Uint8Array(w * h * 4), w, h)

test("past the budget every sent image is deleted and the visible ones go out again", () => {
  const store = new KittyStore(100_000)
  const icon = image(40, 40) // ~8.5 kB a send
  assert.equal(store.frame([icon]), "")
  icon.sent = true
  // The progress bar's new images pile up until the budget is passed…
  const bars = Array.from({ length: 12 }, () => image(100, 20))
  let pre = ""
  for (const bar of bars) {
    pre = store.frame([icon, bar])
    bar.sent = true
    if (pre) break
  }
  // …then the terminal's copies are deleted (the icon's too) and the icon is sent again.
  assert.match(pre, new RegExp(`a=d,d=I,i=${icon.id},`))
  assert.equal(icon.sent, false, "the visible icon goes out again this frame")
  assert.ok(store.bytes < 100_000)
})

test("a resize or a theme change drops the terminal's copies at the next frame", () => {
  const store = new KittyStore()
  const a = image(20, 20)
  store.frame([a])
  a.sent = true
  store.refresh()
  const pre = store.frame([a])
  assert.match(pre, new RegExp(`i=${a.id},`))
  assert.equal(a.sent, false)
})
