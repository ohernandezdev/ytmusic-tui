/**
 * The terminal's kitty image storage stays bounded and a placement never outlives its image
 * (src/ui/kitty-store.ts; the owner's empty squares). The real-Ghostty check, with Ghostty's own
 * storage limited to 3 MB: scripts/resize-ghostty.ts (npm run check:images).
 */
import "./guard.ts"
import assert from "node:assert/strict"
import { test } from "node:test"
import { createImage } from "tui"
import { KittyStore } from "../src/ui/kitty-store.ts"

const image = (w: number, h: number) => createImage(new Uint8Array(w * h * 4), w, h)

test("past the budget the images off screen are deleted; the visible ones stay in the terminal", () => {
  const store = new KittyStore(100_000)
  const icon = image(40, 40) // ~8.5 kB a send
  assert.equal(store.frame([icon]), "")
  icon.sent = true
  // The progress bar's new images pile up until the budget is passed…
  const bars = Array.from({ length: 12 }, () => image(100, 20))
  let post = ""
  for (const bar of bars) {
    store.frame([icon, bar])
    post = store.takeAfter()
    bar.sent = true
    if (post) break
  }
  // …then the old bars are deleted; the icon on screen isn't (QA r3 motion M2: no blank frames).
  assert.match(post, new RegExp(`a=d,d=I,i=${bars[0]!.id},`))
  assert.doesNotMatch(post, new RegExp(`i=${icon.id},`))
  assert.equal(icon.sent, true, "the visible icon stays where it is")
  assert.equal(bars[0]!.sent, false)
  assert.ok(store.bytes < 100_000)
})

test("past the budget with only what's on screen, everything goes and the visible ones are sent again", () => {
  const store = new KittyStore(20_000)
  const big = [image(60, 60), image(60, 60)] // ~19 kB a send each
  store.frame([big[0]!])
  big[0]!.sent = true
  const pre = store.frame(big)
  assert.match(pre, new RegExp(`i=${big[0]!.id},`))
  assert.equal(big[0]!.sent, false)
})

test("QA r3 motion M1/M2: a resize or a theme change drops only what the next frame doesn't place", () => {
  const store = new KittyStore()
  const a = image(20, 20)
  const old = image(20, 20)
  store.frame([a, old])
  a.sent = true
  old.sent = true
  store.refresh()
  // Nothing before the frame (no blank); the gone image's delete after it.
  assert.equal(store.frame([a]), "")
  const post = store.takeAfter()
  assert.match(post, new RegExp(`i=${old.id},`))
  assert.doesNotMatch(post, new RegExp(`i=${a.id},`))
  assert.equal(a.sent, true, "on screen: not blanked, not sent again")
  assert.equal(old.sent, false)
})
