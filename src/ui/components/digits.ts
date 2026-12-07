/**
 * Big digits (Arcade's score and combo; odd/tasks/arcade-digits.md): 3 cells × 3 rows a digit, a
 * column between digits. Where the terminal shows images, a 7-segment display drawn in process
 * (capsule segments, a soft glow in the digit's color); elsewhere 3 rows of `█ ▀ ▄` (a 3×6 dot
 * grid, in every glyph set, macOS' too) in the same 7-segment shapes, the middle bar apart from
 * the top and bottom ones so 2, 5, 6, 8 and 9 never read as letters.
 */
import type { Ctx } from "./core.ts"

/** Rows a big digit takes. */
export const DIGIT_ROWS = 3

/** Without images: each digit's 3 rows (the middle bar on the grid's dot row 2). */
export const DIGIT_GLYPHS: Record<string, [string, string, string]> = {
  "0": ["█▀█", "█ █", "█▄█"],
  "1": ["▀█ ", " █ ", "▄█▄"],
  "2": ["▀▀█", "█▀▀", "█▄▄"],
  "3": ["▀▀█", "▀▀█", "▄▄█"],
  "4": ["█ █", "▀▀█", "  █"],
  "5": ["█▀▀", "▀▀█", "▄▄█"],
  "6": ["█▀▀", "█▀█", "█▄█"],
  "7": ["▀▀█", "  █", "  █"],
  "8": ["█▀█", "█▀█", "█▄█"],
  "9": ["█▀█", "▀▀█", "▄▄█"],
}

/**
 * Segments lit per digit: a top, b upper right, c lower right, d bottom, e lower left, f upper
 * left, g middle.
 */
export const SEGMENTS: Record<string, string> = {
  "0": "abcdef",
  "1": "bc",
  "2": "abdeg",
  "3": "abcdg",
  "4": "bcfg",
  "5": "acdfg",
  "6": "acdefg",
  "7": "abc",
  "8": "abcdefg",
  "9": "abcdfg",
}

/** Columns `text` takes in big digits. */
export const digitsWidth = (text: string) => Math.max(0, [...text].length * 4 - 1)

const rgb = (c: number): [number, number, number] => [(c >> 16) & 255, (c >> 8) & 255, c & 255]

/** A 7-segment digit at w×h px in `fg` on `bg`, with a soft glow (RGBA). */
export function digitPixels(digit: string, w: number, h: number, fg: number, bg: number): Uint8Array {
  const out = new Uint8Array(w * h * 4)
  const F = rgb(fg)
  const B = rgb(bg)
  // The inner box: the 7 segments' centre lines on its edges and its middle.
  const L = w * 0.16
  const R = w * 0.84
  const T = h * 0.1
  const D = h * 0.9
  const M = (T + D) / 2
  const th = (R - L) * 0.22
  const g = th * 0.85
  const lines: Record<string, [number, number, number, number]> = {
    a: [L + g, T, R - g, T],
    b: [R, T + g, R, M - g],
    c: [R, M + g, R, D - g],
    d: [L + g, D, R - g, D],
    e: [L, M + g, L, D - g],
    f: [L, T + g, L, M - g],
    g: [L + g, M, R - g, M],
  }
  // 1 is centered (its segments b and c on the middle column), as the glyphs' one: a right-hand
  // 1 left a gap that read "21" as "2 1" in the clip.
  if (digit === "1") for (const s of ["b", "c"]) lines[s]![0] = lines[s]![2] = w / 2
  const lit = [...(SEGMENTS[digit] ?? "")].map((s) => lines[s]!)
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const x = px + 0.5
      const y = py + 0.5
      // Distance to the nearest lit capsule's edge.
      let d = Infinity
      for (const [x0, y0, x1, y1] of lit) {
        const dx = x1 - x0
        const dy = y1 - y0
        const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1)))
        d = Math.min(d, Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy)) - th / 2)
      }
      // The glow fades out before the image's edge (no lighter box around the digit).
      const edge = Math.min(x, w - x, y, h - y) / (L - th / 2)
      const fade = edge >= 1 ? 1 : edge <= 0 ? 0 : edge * edge * (3 - 2 * edge)
      const glow = d > 0 ? 0.5 * Math.max(0, 1 - d / (2 * th)) ** 2 * fade : 0
      const k = Math.max(glow, Math.max(0, Math.min(1, 0.5 - d)))
      const i = (py * w + px) * 4
      out[i] = Math.round(B[0] + (F[0] - B[0]) * k)
      out[i + 1] = Math.round(B[1] + (F[1] - B[1]) * k)
      out[i + 2] = Math.round(B[2] + (F[2] - B[2]) * k)
      out[i + 3] = 255
    }
  }
  return out
}

/**
 * `text` (digits) in big digits from (x, y), `fg` on `bg` (the panel by default): images where the
 * terminal shows them, glyphs else. Returns the columns used.
 */
export function bigDigits(ctx: Ctx, x: number, y: number, text: string, fg: number, bg = ctx.tk.panel): number {
  const { cv } = ctx
  ;[...text].forEach((ch, i) => {
    const dx = x + i * 4
    const r = { x: dx, y, w: 3, h: DIGIT_ROWS }
    if (i > 0) cv.fill(dx - 1, y, 1, DIGIT_ROWS, 0x20, fg, bg)
    if (SEGMENTS[ch] && ctx.pixImage && cv.inClip(r)) {
      const image = ctx.pixImage(`digit7|${ch}|${fg},${bg}`, 3, DIGIT_ROWS, (w, h) => digitPixels(ch, w, h, fg, bg))
      if (image) {
        cv.fill(dx, y, 3, DIGIT_ROWS, 0x20, fg, bg)
        cv.images.push({ ...r, image })
        return
      }
    }
    const g = DIGIT_GLYPHS[ch] ?? ["   ", "   ", "   "]
    g.forEach((row, j) => cv.put(dx, y + j, row, fg, bg))
  })
  return digitsWidth(text)
}
