/**
 * QA r2 Now Playing M9: covers are square (§9.3). At 1:2 cells a square is 2 cols a row; the art
 * inside a cover's outline was the inset (w−2)×(h−2), 24×11 for 26×13: about 10 % wide.
 */
import "./guard.ts"
import assert from "node:assert/strict"
import { test } from "node:test"
import { coverImageRect } from "../src/ui/components/cover.ts"

test("the art inside a cover is square and centered in its outline, at every size", () => {
  for (const [w, h] of [[40, 20], [28, 14], [26, 13], [24, 12], [22, 11], [20, 10], [16, 8], [12, 6], [30, 10], [12, 9]]) {
    const r = coverImageRect({ x: 5, y: 3, w: w!, h: h! })
    assert.equal(r.w, 2 * r.h, `${w}×${h}: ${r.w}×${r.h} is square at 1:2 cells`)
    assert.ok(r.x >= 6 && r.y >= 4 && r.x + r.w <= 5 + w! - 1 && r.y + r.h <= 3 + h! - 1, `${w}×${h}: inside the outline`)
    const left = r.x - 6
    const right = 5 + w! - 1 - (r.x + r.w)
    assert.ok(Math.abs(left - right) <= 1, `${w}×${h}: centered (${left} | ${right})`)
    assert.equal(r.h, Math.min(h! - 2, Math.floor((w! - 2) / 2)), `${w}×${h}: as large as fits`)
  }
  // Under 12 cols (thumbnails, Mini's 6×3): no outline, the whole rect.
  assert.deepEqual(coverImageRect({ x: 0, y: 0, w: 6, h: 3 }), { x: 0, y: 0, w: 6, h: 3 })
})
