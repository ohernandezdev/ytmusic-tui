/**
 * §9.2 cell image rendering: half blocks (1×2 px a cell), sextants (2×3), octants (2×4). For each
 * cell the 2-color split with the least error (k=2 on its pixels) picks the glyph, fg = "on",
 * bg = "off"; Floyd–Steinberg error diffusion runs across cells at 0.6 strength. §9.3 / C16: covers
 * are trimmed of dark baked-in bars, then center-cropped to square, never letterboxed.
 */

export type CellEngine = "half" | "sextant" | "octant"

export interface RGBA {
  width: number
  height: number
  data: Uint8Array
}

export interface CellImage {
  w: number
  h: number
  ch: Int32Array
  fg: Int32Array
  bg: Int32Array
}

const GRID: Record<CellEngine, [number, number]> = { half: [1, 2], sextant: [2, 3], octant: [2, 4] }

/** C16 + §9.3: trims rows/columns with mean luminance < 6 %, then crops the center square. */
export function squareCrop(img: RGBA): RGBA {
  const { width: W, height: H, data } = img
  const lumAt = (x: number, y: number) => {
    const i = (y * W + x) * 4
    return (0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!) / 255
  }
  const rowMean = (y: number) => {
    let s = 0
    for (let x = 0; x < W; x++) s += lumAt(x, y)
    return s / W
  }
  const colMean = (x: number, y0: number, y1: number) => {
    let s = 0
    for (let y = y0; y < y1; y++) s += lumAt(x, y)
    return s / Math.max(1, y1 - y0)
  }
  let top = 0
  let bottom = H
  while (top < bottom - 1 && rowMean(top) < 0.06) top++
  while (bottom - 1 > top && rowMean(bottom - 1) < 0.06) bottom--
  let left = 0
  let right = W
  while (left < right - 1 && colMean(left, top, bottom) < 0.06) left++
  while (right - 1 > left && colMean(right - 1, top, bottom) < 0.06) right--
  // An all-dark image keeps its full frame.
  if (bottom - top < H * 0.2 || right - left < W * 0.2) {
    top = 0
    bottom = H
    left = 0
    right = W
  }
  const side = Math.min(right - left, bottom - top)
  const x0 = left + Math.floor((right - left - side) / 2)
  const y0 = top + Math.floor((bottom - top - side) / 2)
  const out = new Uint8Array(side * side * 4)
  for (let y = 0; y < side; y++) out.set(data.subarray(((y0 + y) * W + x0) * 4, ((y0 + y) * W + x0 + side) * 4), y * side * 4)
  return { width: side, height: side, data: out }
}

const toLinear = new Float32Array(256).map((_, v) => {
  const x = v / 255
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
})
const toSrgb = (l: number) => 255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * Math.max(0, l) ** (1 / 2.4) - 0.055)

/**
 * Area resample to `pw`×`ph` pixels on the exact sub-pixel grid (fractional source coverage), the
 * average taken in linear light, as float sRGB.
 */
function resample(img: RGBA, pw: number, ph: number): Float32Array {
  const out = new Float32Array(pw * ph * 3)
  const sx = img.width / pw
  const sy = img.height / ph
  for (let y = 0; y < ph; y++) {
    const fy0 = y * sy
    const fy1 = (y + 1) * sy
    for (let x = 0; x < pw; x++) {
      const fx0 = x * sx
      const fx1 = (x + 1) * sx
      let r = 0
      let g = 0
      let b = 0
      let wsum = 0
      for (let yy = Math.floor(fy0); yy < Math.min(img.height, Math.ceil(fy1)); yy++) {
        const wy = Math.min(yy + 1, fy1) - Math.max(yy, fy0)
        if (wy <= 0) continue
        for (let xx = Math.floor(fx0); xx < Math.min(img.width, Math.ceil(fx1)); xx++) {
          const wx = Math.min(xx + 1, fx1) - Math.max(xx, fx0)
          if (wx <= 0) continue
          const wgt = wx * wy
          const i = (yy * img.width + xx) * 4
          r += toLinear[img.data[i]!]! * wgt
          g += toLinear[img.data[i + 1]!]! * wgt
          b += toLinear[img.data[i + 2]!]! * wgt
          wsum += wgt
        }
      }
      const o = (y * pw + x) * 3
      const k = Math.max(1e-9, wsum)
      out[o] = toSrgb(r / k)
      out[o + 1] = toSrgb(g / k)
      out[o + 2] = toSrgb(b / k)
    }
  }
  return out
}

/** OKLab of a float sRGB pixel (for the perceptual k=2 split). */
function oklab(r: number, g: number, b: number): [number, number, number] {
  const lr = toLinear[Math.max(0, Math.min(255, Math.round(r)))]!
  const lg = toLinear[Math.max(0, Math.min(255, Math.round(g)))]!
  const lb = toLinear[Math.max(0, Math.min(255, Math.round(b)))]!
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}

const pack = (r: number, g: number, b: number) =>
  (Math.max(0, Math.min(255, Math.round(r))) << 16) | (Math.max(0, Math.min(255, Math.round(g))) << 8) | Math.max(0, Math.min(255, Math.round(b)))

/** The sextant glyph for a 6-bit mask (bit 2·row + col). */
export function sextantGlyph(mask: number): number {
  if (mask === 0) return 0x20
  if (mask === 63) return 0x2588
  if (mask === 21) return 0x258c
  if (mask === 42) return 0x2590
  if (mask < 21) return 0x1fb00 + mask - 1
  if (mask < 42) return 0x1fb00 + mask - 2
  return 0x1fb00 + mask - 3
}

/**
 * Octant glyphs by 8-bit mask (bit = segment − 1, segments 1–8 row-major, 2 a row): Unicode 16's
 * BLOCK OCTANT-n (U+1CD00–1CDE5) plus the 26 masks older blocks already draw (quadrants, halves,
 * quarters). Generated from UnicodeData.txt 16.0.
 */
const OCTANTS = "20,1cea8,1ceab,1fb82,1cd00,2598,1cd01,1cd02,1cd03,1cd04,259d,1cd05,1cd06,1cd07,1cd08,2580,1cd09,1cd0a,1cd0b,1cd0c,1fbe6,1cd0d,1cd0e,1cd0f,1cd10,1cd11,1cd12,1cd13,1cd14,1cd15,1cd16,1cd17,1cd18,1cd19,1cd1a,1cd1b,1cd1c,1cd1d,1cd1e,1cd1f,1fbe7,1cd20,1cd21,1cd22,1cd23,1cd24,1cd25,1cd26,1cd27,1cd28,1cd29,1cd2a,1cd2b,1cd2c,1cd2d,1cd2e,1cd2f,1cd30,1cd31,1cd32,1cd33,1cd34,1cd35,1fb85,1cea3,1cd36,1cd37,1cd38,1cd39,1cd3a,1cd3b,1cd3c,1cd3d,1cd3e,1cd3f,1cd40,1cd41,1cd42,1cd43,1cd44,2596,1cd45,1cd46,1cd47,1cd48,258c,1cd49,1cd4a,1cd4b,1cd4c,259e,1cd4d,1cd4e,1cd4f,1cd50,259b,1cd51,1cd52,1cd53,1cd54,1cd55,1cd56,1cd57,1cd58,1cd59,1cd5a,1cd5b,1cd5c,1cd5d,1cd5e,1cd5f,1cd60,1cd61,1cd62,1cd63,1cd64,1cd65,1cd66,1cd67,1cd68,1cd69,1cd6a,1cd6b,1cd6c,1cd6d,1cd6e,1cd6f,1cd70,1cea0,1cd71,1cd72,1cd73,1cd74,1cd75,1cd76,1cd77,1cd78,1cd79,1cd7a,1cd7b,1cd7c,1cd7d,1cd7e,1cd7f,1cd80,1cd81,1cd82,1cd83,1cd84,1cd85,1cd86,1cd87,1cd88,1cd89,1cd8a,1cd8b,1cd8c,1cd8d,1cd8e,1cd8f,2597,1cd90,1cd91,1cd92,1cd93,259a,1cd94,1cd95,1cd96,1cd97,2590,1cd98,1cd99,1cd9a,1cd9b,259c,1cd9c,1cd9d,1cd9e,1cd9f,1cda0,1cda1,1cda2,1cda3,1cda4,1cda5,1cda6,1cda7,1cda8,1cda9,1cdaa,1cdab,2582,1cdac,1cdad,1cdae,1cdaf,1cdb0,1cdb1,1cdb2,1cdb3,1cdb4,1cdb5,1cdb6,1cdb7,1cdb8,1cdb9,1cdba,1cdbb,1cdbc,1cdbd,1cdbe,1cdbf,1cdc0,1cdc1,1cdc2,1cdc3,1cdc4,1cdc5,1cdc6,1cdc7,1cdc8,1cdc9,1cdca,1cdcb,1cdcc,1cdcd,1cdce,1cdcf,1cdd0,1cdd1,1cdd2,1cdd3,1cdd4,1cdd5,1cdd6,1cdd7,1cdd8,1cdd9,1cdda,2584,1cddb,1cddc,1cddd,1cdde,2599,1cddf,1cde0,1cde1,1cde2,259f,1cde3,2586,1cde4,1cde5,2588".split(",").map((h) => parseInt(h, 16))

export function octantGlyph(mask: number): number {
  return OCTANTS[mask & 255]!
}

/**
 * Renders `img` (any size; cropped to square by the caller or not) into `w`×`h` cells. Returns per
 * cell the glyph, fg and bg.
 */
/**
 * `palette`: the colors the terminal can show (256-color Terminal.app: nearest256). Each cell's two
 * colors are snapped to it before the error diffusion, which then carries the palette's error too:
 * dithered across the 256 colors instead of the bands a later snap draws.
 */
export function renderCells(img: RGBA, w: number, h: number, engine: CellEngine, dither = w < 6 ? 0 : 0.6, palette?: (c: number) => number): CellImage {
  const [gx, gy] = GRID[engine]
  const pw = w * gx
  const ph = h * gy
  const px = resample(img, pw, ph)
  const n = gx * gy
  const ch = new Int32Array(w * h)
  const fg = new Int32Array(w * h)
  const bg = new Int32Array(w * h)
  const cell = new Float32Array(n * 3)
  // The same pixels in OKLab: the k=2 split is perceptual (dithering stays off for thumbnails, < 6 cols).
  const lab = new Float32Array(n * 3)
  const assign = new Uint8Array(n)
  for (let cy = 0; cy < h; cy++) {
    for (let cx = 0; cx < w; cx++) {
      for (let j = 0; j < gy; j++) {
        for (let i = 0; i < gx; i++) {
          const o = ((cy * gy + j) * pw + cx * gx + i) * 3
          const k = (j * gx + i) * 3
          cell[k] = px[o]!
          cell[k + 1] = px[o + 1]!
          cell[k + 2] = px[o + 2]!
        }
      }
      for (let p = 0; p < n; p++) {
        const [L, A, B] = oklab(cell[p * 3]!, cell[p * 3 + 1]!, cell[p * 3 + 2]!)
        lab[p * 3] = L
        lab[p * 3 + 1] = A
        lab[p * 3 + 2] = B
      }
      // k=2 in OKLab: start from the two farthest pixels, then two Lloyd steps.
      let a = 0
      let b = 0
      let far = -1
      for (let p = 0; p < n; p++) {
        for (let q = p + 1; q < n; q++) {
          const d = (lab[p * 3]! - lab[q * 3]!) ** 2 + (lab[p * 3 + 1]! - lab[q * 3 + 1]!) ** 2 + (lab[p * 3 + 2]! - lab[q * 3 + 2]!) ** 2
          if (d > far) {
            far = d
            a = p
            b = q
          }
        }
      }
      // Centroids in OKLab for the split; the two colors are the members' means in linear light.
      const l0 = [lab[a * 3]!, lab[a * 3 + 1]!, lab[a * 3 + 2]!]
      const l1 = [lab[b * 3]!, lab[b * 3 + 1]!, lab[b * 3 + 2]!]
      for (let it = 0; it < 2; it++) {
        const s0 = [0, 0, 0, 0]
        const s1 = [0, 0, 0, 0]
        for (let p = 0; p < n; p++) {
          const d0 = (lab[p * 3]! - l0[0]!) ** 2 + (lab[p * 3 + 1]! - l0[1]!) ** 2 + (lab[p * 3 + 2]! - l0[2]!) ** 2
          const d1 = (lab[p * 3]! - l1[0]!) ** 2 + (lab[p * 3 + 1]! - l1[1]!) ** 2 + (lab[p * 3 + 2]! - l1[2]!) ** 2
          const to1 = d1 < d0
          assign[p] = to1 ? 1 : 0
          const s = to1 ? s1 : s0
          s[0]! += lab[p * 3]!
          s[1]! += lab[p * 3 + 1]!
          s[2]! += lab[p * 3 + 2]!
          s[3]!++
        }
        if (s0[3]) for (let c = 0; c < 3; c++) l0[c] = s0[c]! / s0[3]!
        if (s1[3]) for (let c = 0; c < 3; c++) l1[c] = s1[c]! / s1[3]!
      }
      const mean = (want: number) => {
        let r = 0
        let g = 0
        let bl = 0
        let k = 0
        for (let p = 0; p < n; p++) {
          if (assign[p] !== want) continue
          r += toLinear[Math.max(0, Math.min(255, Math.round(cell[p * 3]!)))]!
          g += toLinear[Math.max(0, Math.min(255, Math.round(cell[p * 3 + 1]!)))]!
          bl += toLinear[Math.max(0, Math.min(255, Math.round(cell[p * 3 + 2]!)))]!
          k++
        }
        return k ? [toSrgb(r / k), toSrgb(g / k), toSrgb(bl / k)] : null
      }
      const m0 = mean(0)
      const m1 = mean(1)
      const snap = (c: number[]) => {
        if (!palette) return c
        const q = palette(pack(c[0]!, c[1]!, c[2]!))
        return [(q >> 16) & 255, (q >> 8) & 255, q & 255]
      }
      const c0 = snap(m0 ?? m1!)
      const c1 = snap(m1 ?? m0!)
      let mask = 0
      for (let p = 0; p < n; p++) if (assign[p]) mask |= 1 << p
      const idx = cy * w + cx
      fg[idx] = pack(c1[0]!, c1[1]!, c1[2]!)
      bg[idx] = pack(c0[0]!, c0[1]!, c0[2]!)
      if (engine === "half") {
        // Top pixel = fg of ▀, bottom = bg.
        const top = assign[0] ? c1 : c0
        const bot = assign[1] ? c1 : c0
        ch[idx] = 0x2580
        fg[idx] = pack(top[0]!, top[1]!, top[2]!)
        bg[idx] = pack(bot[0]!, bot[1]!, bot[2]!)
      } else ch[idx] = engine === "sextant" ? sextantGlyph(mask) : octantGlyph(mask)
      if (dither > 0) {
        // The cell's mean error, diffused to the neighbors' pixels (7/16 right, 3/5/1 below).
        let er = 0
        let eg = 0
        let eb = 0
        for (let p = 0; p < n; p++) {
          const c = assign[p] ? c1 : c0
          er += cell[p * 3]! - c[0]!
          eg += cell[p * 3 + 1]! - c[1]!
          eb += cell[p * 3 + 2]! - c[2]!
        }
        er = (er / n) * dither
        eg = (eg / n) * dither
        eb = (eb / n) * dither
        const spread = (dx: number, dy: number, wgt: number) => {
          const tx = cx + dx
          const ty = cy + dy
          if (tx < 0 || tx >= w || ty >= h) return
          for (let j = 0; j < gy; j++) {
            for (let i = 0; i < gx; i++) {
              const o = ((ty * gy + j) * pw + tx * gx + i) * 3
              px[o] = px[o]! + er * wgt
              px[o + 1] = px[o + 1]! + eg * wgt
              px[o + 2] = px[o + 2]! + eb * wgt
            }
          }
        }
        spread(1, 0, 7 / 16)
        spread(-1, 1, 3 / 16)
        spread(0, 1, 5 / 16)
        spread(1, 1, 1 / 16)
      }
    }
  }
  return { w, h, ch, fg, bg }
}

/** In-memory LRU of rendered covers per (url, size, engine) (§9.2), as encoded cells, capped by bytes. */
/** Encoded cells (what's drawn), capped by bytes: 12 bytes a cell. */
export class CellCache {
  private map = new Map<string, CellImage>()
  private total = 0
  readonly maxBytes: number
  constructor(maxBytes = 2 << 20) {
    this.maxBytes = maxBytes
  }
  peek(key: string): CellImage | undefined {
    const hit = this.map.get(key)
    if (hit) {
      this.map.delete(key)
      this.map.set(key, hit)
    }
    return hit
  }
  get(key: string, make: () => CellImage): CellImage {
    const hit = this.peek(key)
    if (hit) return hit
    const img = make()
    this.map.set(key, img)
    this.total += img.w * img.h * 12
    while (this.total > this.maxBytes && this.map.size > 1) {
      const [oldest, old] = this.map.entries().next().value!
      this.map.delete(oldest)
      this.total -= old.w * old.h * 12
    }
    return img
  }
  get size(): number {
    return this.map.size
  }
  get bytes(): number {
    return this.total
  }
}
