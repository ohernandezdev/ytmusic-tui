/**
 * Arcade's big digits (odd/tasks/arcade-digits.md): the owner's QA read "0007250"'s 2 and 5 as Z,
 * 6 as G and 8 as A in the old 2-row digits. Each glyph digit decodes to the 7 segments its image
 * lights, every digit is distinct, the glyphs are in every glyph set (macOS' too), the images are
 * 7-segment digits in the digit's color, and the results card is a dimmed-backdrop modal.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { ArcadeGame } from "../src/arcade/game.ts"
import { setLang } from "../src/i18n/index.ts"
import { Canvas } from "../src/ui/canvas.ts"
import { arcadeArea } from "../src/ui/components/arcade.ts"
import { bigDigits, DIGIT_GLYPHS, digitPixels, SEGMENTS } from "../src/ui/components/digits.ts"
import { macSafe } from "../src/ui/glyphs.ts"
import { derive } from "../src/ui/tokens.ts"

const tk = derive(0x0c0f14, 0xffb347)

/** A glyph digit's 3×6 dot grid (▀ top half, ▄ bottom half, █ both). */
function dots(g: [string, string, string]): boolean[][] {
  const rows: boolean[][] = []
  for (const line of g) {
    const cells = [...line]
    rows.push(cells.map((c) => c === "█" || c === "▀"), cells.map((c) => c === "█" || c === "▄"))
  }
  return rows
}

/** The segments a 3×6 grid shows (the middle bar on dot row 2). */
function segmentsOf(d: boolean[][]): string {
  const row = (y: number) => d[y]!.every(Boolean)
  const col = (x: number, y0: number, y1: number) => d.slice(y0, y1 + 1).every((r) => r[x])
  let s = ""
  if (row(0)) s += "a"
  if (col(2, 0, 2)) s += "b"
  if (col(2, 2, 5)) s += "c"
  if (row(5)) s += "d"
  if (col(0, 2, 5)) s += "e"
  if (col(0, 0, 2)) s += "f"
  if (row(2)) s += "g"
  return s
}

test("glyph digits: 3 rows of 3 cells in █ ▀ ▄, each the 7 segments its image lights, all distinct", () => {
  const seen = new Set<string>()
  for (const d of "0123456789") {
    const g = DIGIT_GLYPHS[d]!
    assert.equal(g.length, 3)
    for (const line of g) {
      assert.equal([...line].length, 3, `${d}: ${line}`)
      assert.match(line, /^[█▀▄ ]{3}$/)
    }
    // 1 is drawn centered (a flag and a foot) rather than as segments b and c.
    if (d !== "1") assert.equal(segmentsOf(dots(g)), SEGMENTS[d], `${d}:\n${g.join("\n")}`)
    seen.add(g.join("\n"))
  }
  assert.equal(seen.size, 10)
  // The ones the owner misread: the middle bar is its own row, apart from the top and bottom.
  assert.notEqual(DIGIT_GLYPHS["2"]![1], DIGIT_GLYPHS["5"]![1])
  assert.notEqual(DIGIT_GLYPHS["6"]![0], DIGIT_GLYPHS["8"]![0])
  // Drawn on every profile, macOS' SF Mono or Menlo included.
  for (const g of Object.values(DIGIT_GLYPHS)) for (const c of g.join("")) assert.ok(macSafe(c.codePointAt(0)!), c)
})

test("image digits: 7 segments, lit ones in the digit's color, the others the panel with a faint glow at most", () => {
  const w = 96
  const h = 198
  const fg = 0xffb347
  const bg = 0x0c0f14
  // Each segment's middle, as the drawing places them (inner box 14 %–86 % × 10 %–90 %).
  const L = w * 0.16
  const R = w * 0.84
  const T = h * 0.1
  const D = h * 0.9
  const M = (T + D) / 2
  const mid: Record<string, [number, number]> = { a: [w / 2, T], b: [R, (T + M) / 2], c: [R, (M + D) / 2], d: [w / 2, D], e: [L, (M + D) / 2], f: [L, (T + M) / 2], g: [w / 2, M] }
  for (const d of "0123456789") {
    const px = digitPixels(d, w, h, fg, bg)
    for (const [seg, [x0, y]] of Object.entries(mid)) {
      // 1's segments are on the middle column (its bars, off, sampled left of it, off its glow).
      const x = d === "1" ? (seg === "b" || seg === "c" ? w / 2 : seg === "a" || seg === "d" || seg === "g" ? (L + w / 2) / 2 : x0) : x0
      const i = (Math.floor(y) * w + Math.floor(x)) * 4
      const red = px[i]!
      if (SEGMENTS[d]!.includes(seg)) assert.equal(red, 0xff, `${d} ${seg} lit`)
      else assert.ok(red < 0x0c + (0xff - 0x0c) * 0.3, `${d} ${seg} off: ${red}`)
    }
  }
})

test("bigDigits: an image per digit where the terminal shows images (cached by digit and color), glyphs else", () => {
  const cv = new Canvas()
  cv.begin(40, 6)
  const keys: string[] = []
  const pixImage = (key: string, cols: number, rows: number, draw: (w: number, h: number) => Uint8Array | null) => {
    keys.push(`${key}|${cols}x${rows}`)
    return { width: cols * 32, height: rows * 66, pixels: draw(cols * 32, rows * 66) } as never
  }
  assert.equal(bigDigits({ cv, tk, icons: "unicode", now: 0, pixImage }, 1, 1, "0007250", 0xffb347), 27)
  assert.equal(cv.images.length, 7)
  assert.deepEqual(cv.images.map((im) => [im.x, im.y, im.w, im.h]), [0, 1, 2, 3, 4, 5, 6].map((i) => [1 + 4 * i, 1, 3, 3]))
  assert.equal(new Set(keys).size, 4)
  const plain = new Canvas()
  plain.begin(40, 6)
  bigDigits({ cv: plain, tk, icons: "unicode", now: 0 }, 0, 0, "2568", 0xffb347)
  const row = (y: number) => Array.from({ length: 15 }, (_, x) => String.fromCodePoint(plain.ch[y * 40 + x] || 0x20)).join("")
  assert.deepEqual([0, 1, 2].map(row), ["▀▀█ █▀▀ █▀▀ █▀█", "█▀▀ ▀▀█ █▀█ █▀█", "█▄▄ ▄▄█ █▄█ █▄█"])
  assert.equal(plain.images.length, 0)
})

test("the results card is a modal: the screen dims behind it, the title in its accent frame", () => {
  setLang("en")
  const cv = new Canvas()
  cv.begin(120, 33)
  const game = new ArcadeGame({ difficulty: "normal" })
  arcadeArea({ cv, tk, icons: "unicode", now: 0 }, { x: 0, y: 0, w: 120, h: 33 }, { game, now: 1, difficulty: "normal", keys: ["D", "F", "J", "K"], flashes: [], pressed: [], clock: 0, title: "Song", artists: "Artist", state: "results", results: game.results(), record: false })
  assert.ok(cv.dimmed, "a backdrop")
  const rows = Array.from({ length: 33 }, (_, y) => Array.from({ length: 120 }, (_, x) => String.fromCodePoint(cv.ch[y * 120 + x] || 0x20)).join(""))
  const ty = rows.findIndex((l) => l.includes(" Results "))
  assert.ok(ty >= 0, rows.join("\n"))
  const tx = rows[ty]!.indexOf(" Results ")
  // The title sits in the frame's top row, in accent; the card's inside keeps the panel.
  assert.match(rows[ty]!.slice(tx - 2, tx), /^[╭┌━─]/)
  assert.equal(cv.fg[ty * 120 + tx + 1], tk.accent)
  assert.equal(cv.bg[(ty + 3) * 120 + tx + 20], tk.panel)
  // Outside it, the field's lanes and the HUD are faded toward the background.
  assert.notEqual(cv.bg[1 * 120 + 2], tk.panel)
  setLang("es")
})
