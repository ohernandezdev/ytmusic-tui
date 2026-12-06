/**
 * DESIGN.md §17 / §18 pixel icons: hand-drawn bitmaps (`#` on, `.` off) drawn with the cell image
 * engine in two colors (the component's icon color on its fill), never dithered.
 *
 * Sizes (cells → sextant px at 2×3 a cell; half blocks at 1×2):
 * - `lg` 3×2 cells: 6×6 px, every §7 icon (transport secondaries, actions, nav, rail, bottom nav,
 *   moods, the status-bar logo); half blocks 3×4 px.
 * - `xl` 5×3 cells: 10×9 px, play and pause (the primary button); half blocks 5×6 px.
 * - `row` 2×2 cells: 4×6 px, list-row hearts and the playing indicator (§18); half blocks 2×4 px.
 * - `sm` 2×1 cells: 4×3 px, tab and status-bar icons (§18); half blocks 2×2 px.
 * The smaller and half-block bitmaps are the 6×6 ones reduced by coverage, with hand-drawn
 * overrides where the reduction loses the shape.
 */

export type PixelSize = "lg" | "xl" | "row" | "sm"
export type PixelEngine = "sextant" | "half"

/** Cells each size takes. */
export const PIXEL_CELLS: Record<PixelSize, [number, number]> = { lg: [3, 2], xl: [5, 3], row: [2, 2], sm: [2, 1] }

/** 6×6, every §7 icon, plus `settings` (§18) and `logo` (the status bar's, §17). */
export const LG: Record<string, string[]> = {
  home: ["..##..", ".#..#.", "#....#", ".#..#.", ".#..#.", ".####."],
  search: [".###..", "#...#.", "#...#.", ".###..", "....##", ".....#"],
  library: ["#.#..#", "#.#.#.", "#.#.#.", "#.#.#.", "#.#..#", "######"],
  playlists: ["####..", "......", "####.#", ".....#", "##..##", "...###"],
  liked: ["......", "##..##", "#.##.#", "#....#", ".#..#.", "..##.."],
  heart: ["......", "##..##", "#.##.#", "#....#", ".#..#.", "..##.."],
  heartFull: ["......", "##..##", "######", "######", ".####.", "..##.."],
  add: ["..##..", "..##..", "######", "######", "..##..", "..##.."],
  more: ["......", "......", "#.##.#", "#.##.#", "......", "......"],
  play: ["##....", "####..", "######", "######", "####..", "##...."],
  pause: ["##..##", "##..##", "##..##", "##..##", "##..##", "##..##"],
  prev: ["#...##", "#..###", "#.####", "#.####", "#..###", "#...##"],
  next: ["##...#", "###..#", "####.#", "####.#", "###..#", "##...#"],
  shuffle: ["....#.", "######", "....#.", ".#....", "######", ".#...."],
  repeat: [".####.", "#...##", "#....#", "#....#", "##...#", ".####."],
  queue: ["####..", "......", "####..", "......", "##.#..", "...##."],
  recommended: ["..##..", "..##..", "######", ".####.", ".#..#.", "#....#"],
  explore: [".####.", "#...##", "#.##.#", "#.##.#", "##...#", ".####."],
  radio: [".#..#.", "#....#", "#.##.#", "#.##.#", "#....#", ".#..#."],
  nowPlaying: ["....#.", "..#.#.", "..#.#.", "#.#.#.", "#.#.#.", "######"],
  album: [".####.", "######", "##..##", "##..##", "######", ".####."],
  "mood.focus": [".####.", "#....#", "#.##.#", "#.##.#", "#....#", ".####."],
  "mood.coding": ["......", ".#..#.", "#....#", "#....#", ".#..#.", "......"],
  "mood.gaming": ["......", ".####.", "#.##.#", "######", "##..##", "......"],
  "mood.workout": ["...##.", "..##..", ".####.", "..##..", ".##...", ".#...."],
  "mood.travel": ["..#...", "..##..", "######", "..##..", "..#...", ".###.."],
  signal: [".....#", "....##", "...###", "..####", ".#####", "######"],
  network: [".#..#.", "###.#.", ".#..#.", ".#..#.", ".#.###", ".#..#."],
  clock: [".####.", "#.#..#", "#.##.#", "#....#", "#....#", ".####."],
  close: ["#....#", ".#..#.", "..##..", "..##..", ".#..#.", "#....#"],
  check: [".....#", "....##", "#..##.", "##.#..", ".##...", "..#..."],
  agent: ["..##..", ".####.", "######", "######", ".####.", "..##.."],
  settings: [".#..#.", "######", "##..##", "##..##", "######", ".#..#."],
  logo: [".####.", "#.####", "#..###", "#..###", "#.####", ".####."],
}

/** 10×9: the primary button's play and pause. */
export const XL: Record<string, string[]> = {
  play: ["##........", "####......", "######....", "########..", "##########", "########..", "######....", "####......", "##........"],
  pause: [".###..###.", ".###..###.", ".###..###.", ".###..###.", ".###..###.", ".###..###.", ".###..###.", ".###..###.", ".###..###."],
}

/** 4×6: list-row hearts (§18). */
export const ROW: Record<string, string[]> = {
  heart: ["....", "#..#", "#..#", "#..#", ".##.", "...."],
  heartFull: ["....", "#..#", "####", "####", ".##.", "...."],
}

/** Hand-drawn reductions where coverage loses the shape: [size][engine][name]. */
const OVERRIDES: Partial<Record<PixelSize, Partial<Record<PixelEngine, Record<string, string[]>>>>> = {
  lg: {
    half: {
      play: ["#..", "##.", "###", "#.."],
      pause: ["#.#", "#.#", "#.#", "#.#"],
      prev: ["#.#", "###", "###", "#.#"],
      next: ["#.#", "###", "###", "#.#"],
      add: [".#.", "###", ".#.", "..."],
      close: ["#.#", ".#.", ".#.", "#.#"],
      more: ["...", "###", "...", "..."],
      heart: ["#.#", "#.#", ".#.", "..."],
      heartFull: ["#.#", "###", ".#.", "..."],
      liked: ["#.#", "#.#", ".#.", "..."],
      shuffle: ["..#", "###", "#..", "###"],
      repeat: ["###", "#.#", "#.#", "###"],
      logo: ["###", "#.#", "#.#", "###"],
    },
  },
  sm: {
    // 4×3: hand-drawn (a 6×6 reduced this far turns into blobs).
    sextant: {
      play: ["##..", "####", "##.."],
      pause: ["#..#", "#..#", "#..#"],
      queue: ["####", "....", "###."],
      recommended: [".#..", "###.", ".#.."],
      explore: ["..#.", ".##.", ".#.."],
      radio: ["#..#", "#..#", "#..#"],
      playlists: ["###.", "....", "##.#"],
      liked: ["#.#.", "###.", ".#.."],
      heart: ["#.#.", "###.", ".#.."],
      heartFull: ["#.#.", "###.", ".#.."],
      album: [".##.", "#..#", ".##."],
      home: [".##.", "####", "#..#"],
      search: ["##..", "##..", "..#."],
      library: ["#.#.", "#.#.", "#.#."],
      clock: [".##.", "#.##", ".##."],
      signal: ["...#", "..##", ".###"],
      network: [".#.#", "####", "#.#."],
      settings: ["#..#", ".##.", "#..#"],
      more: ["....", "#.#.", "...."],
    },
    half: {
      play: ["#.", "##"],
      pause: ["##", "##"],
    },
  },
}

/** Pixels of `src` (w×h) reduced to tw×th by area coverage, on at ≥ `threshold`. */
export function reduce(src: string[], tw: number, th: number, threshold = 0.4): string[] {
  const sh = src.length
  const sw = src[0]?.length ?? 0
  const out: string[] = []
  for (let ty = 0; ty < th; ty++) {
    let row = ""
    for (let tx = 0; tx < tw; tx++) {
      const x0 = (tx * sw) / tw
      const x1 = ((tx + 1) * sw) / tw
      const y0 = (ty * sh) / th
      const y1 = ((ty + 1) * sh) / th
      let on = 0
      let area = 0
      for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
        for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
          const a = (Math.min(x + 1, x1) - Math.max(x, x0)) * (Math.min(y + 1, y1) - Math.max(y, y0))
          if (a <= 0) continue
          area += a
          if (src[y]?.[x] === "#") on += a
        }
      }
      row += area > 0 && on / area >= threshold ? "#" : "."
    }
    out.push(row)
  }
  return out
}

/** The pixel grid of one cell, per engine. */
const GRID: Record<PixelEngine, [number, number]> = { sextant: [2, 3], half: [1, 2] }

/** The bitmap a size draws for an engine, or null for an icon that has none at that size. */
export function bitmapOf(name: string, size: PixelSize, engine: PixelEngine): string[] | null {
  const over = OVERRIDES[size]?.[engine]?.[name]
  if (over) return over
  const [cw, ch] = PIXEL_CELLS[size]
  const [gw, gh] = GRID[engine]
  const w = cw * gw
  const h = ch * gh
  const base = size === "xl" ? (XL[name] ?? LG[name]) : size === "row" ? (ROW[name] ?? LG[name]) : LG[name]
  if (!base) return null
  if (base.length === h && base[0]!.length === w) return base
  return reduce(base, w, h)
}

/** Sextant glyph for a 6-bit mask (bit 2·row + col). */
function sextant(mask: number): number {
  if (mask === 0) return 0x20
  if (mask === 63) return 0x2588
  if (mask === 21) return 0x258c
  if (mask === 42) return 0x2590
  if (mask < 21) return 0x1fb00 + mask - 1
  if (mask < 42) return 0x1fb00 + mask - 2
  return 0x1fb00 + mask - 3
}

/** A bitmap as cell glyphs (rows of code points; 0x20 where no pixel is on). */
export function glyphsOf(bits: string[], engine: PixelEngine): number[][] {
  const [gw, gh] = GRID[engine]
  const rows = Math.ceil(bits.length / gh)
  const cols = Math.ceil((bits[0]?.length ?? 0) / gw)
  const on = (x: number, y: number) => bits[y]?.[x] === "#"
  const out: number[][] = []
  for (let cy = 0; cy < rows; cy++) {
    const line: number[] = []
    for (let cx = 0; cx < cols; cx++) {
      if (engine === "half") {
        const top = on(cx, cy * 2)
        const bottom = on(cx, cy * 2 + 1)
        line.push(top && bottom ? 0x2588 : top ? 0x2580 : bottom ? 0x2584 : 0x20)
      } else {
        let mask = 0
        for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) if (on(cx * 2 + c, cy * 3 + r)) mask |= 1 << (2 * r + c)
        line.push(sextant(mask))
      }
    }
    out.push(line)
  }
  return out
}

const cache = new Map<string, number[][] | null>()

/** The glyphs of an icon at a size and engine (cached). */
export function pixelGlyphs(name: string, size: PixelSize, engine: PixelEngine): number[][] | null {
  const key = `${name}|${size}|${engine}`
  if (!cache.has(key)) {
    const bits = bitmapOf(name, size, engine)
    cache.set(key, bits ? glyphsOf(bits, engine) : null)
  }
  return cache.get(key)!
}

/** The playing indicator (§18) at 4×6 px: three bars, heights 0…1. */
export function barsBitmap(heights: [number, number, number], w = 6, h = 6): string[] {
  // Three bars a column apart (6 px: columns 0, 2, 4; 3 px half blocks: 0, 1, 2).
  const step = w >= 6 ? 2 : 1
  const rows: string[] = []
  for (let y = 0; y < h; y++) {
    let row = ""
    for (let x = 0; x < w; x++) {
      const i = x % step === 0 ? x / step : -1
      const bh = i >= 0 && i < 3 ? Math.max(1, Math.round(heights[i]! * h)) : 0
      row += bh && h - y <= bh ? "#" : "."
    }
    rows.push(row)
  }
  return rows
}
