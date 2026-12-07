/**
 * Anti-aliased line art into float buffers, then composed with a soft glow (judging #4: the
 * reference's glowing wireframe and waveform): `Ink` holds each pixel's coverage and a tone
 * (0 near … 1 far, -1 the brightest), `compose` writes RGBA: the panel, a blurred copy of the ink
 * in the glow color under it, the lines on top.
 */
import type { Tokens } from "../tokens.ts"
import { mix, ramp } from "../tokens.ts"

export class Ink {
  readonly w: number
  readonly h: number
  cover: Float32Array
  tone: Float32Array
  private blurA: Float32Array
  private blurB: Float32Array
  constructor(w: number, h: number) {
    this.w = w
    this.h = h
    this.cover = new Float32Array(w * h)
    this.tone = new Float32Array(w * h)
    this.blurA = new Float32Array(w * h)
    this.blurB = new Float32Array(w * h)
  }
  clear(): void {
    this.cover.fill(0)
    this.tone.fill(0)
  }
  /** A pixel's coverage (kept the strongest; the brightest tone wins a tie). */
  dot(x: number, y: number, c: number, tone: number, clip?: Float32Array): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || c <= 0.01) return
    if (clip && y >= clip[x]! + 0.5) return
    const i = y * this.w + x
    if (c > this.cover[i]! || (tone < 0 && c > this.cover[i]! * 0.6)) {
      this.cover[i] = Math.min(1, c)
      this.tone[i] = tone
    }
  }
  /**
   * A line `width` px wide (anti-aliased by distance to the segment), `clip` hiding what's under
   * a skyline (the terrain's hidden lines).
   */
  line(x0: number, y0: number, x1: number, y1: number, width: number, tone: number, clip?: Float32Array): void {
    const r = width / 2
    const minX = Math.max(0, Math.floor(Math.min(x0, x1) - r - 1))
    const maxX = Math.min(this.w - 1, Math.ceil(Math.max(x0, x1) + r + 1))
    const minY = Math.max(0, Math.floor(Math.min(y0, y1) - r - 1))
    const maxY = Math.min(this.h - 1, Math.ceil(Math.max(y0, y1) + r + 1))
    if (minX > maxX || minY > maxY) return
    const dx = x1 - x0
    const dy = y1 - y0
    const len2 = dx * dx + dy * dy || 1
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5 - x0
        const py = y + 0.5 - y0
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / len2))
        const d = Math.hypot(px - t * dx, py - t * dy)
        const c = Math.max(0, Math.min(1, r + 0.5 - d))
        if (c > 0) this.dot(x, y, c, tone, clip)
      }
    }
  }
  /**
   * A thin anti-aliased line (Xiaolin Wu: two pixels a step, their coverage by distance), `boost`
   * thickening it a little (1 ≈ 1 px, 1.3 ≈ the reference's 1.5 px strokes); far cheaper than
   * `line` for the terrain's thousands of short segments.
   */
  wu(x0: number, y0: number, x1: number, y1: number, tone: number, clip?: Float32Array, boost = 1.3): void {
    const steep = Math.abs(y1 - y0) > Math.abs(x1 - x0)
    if (steep) [x0, y0, x1, y1] = [y0, x0, y1, x1]
    if (x0 > x1) [x0, y0, x1, y1] = [x1, y1, x0, y0]
    const dx = x1 - x0
    const grad = dx === 0 ? 1 : (y1 - y0) / dx
    const xs = Math.round(x0)
    const xe = Math.round(x1)
    let y = y0 + grad * (xs - x0)
    for (let x = xs; x <= xe; x++) {
      const fy = Math.floor(y)
      const f = y - fy
      const a = Math.min(1, (1 - f) * boost)
      const b = Math.min(1, f * boost)
      if (steep) {
        this.dot(fy, x, a, tone, clip)
        this.dot(fy + 1, x, b, tone, clip)
      } else {
        this.dot(x, fy, a, tone, clip)
        this.dot(x, fy + 1, b, tone, clip)
      }
      y += grad
    }
  }
  /** A filled box (the waveform's bars), anti-aliased at its edges. */
  rect(x0: number, y0: number, x1: number, y1: number, tone: number): void {
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(this.h, Math.ceil(y1)); y++) {
      const cy = Math.min(1, y + 1 - y0, y1 - y)
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(this.w, Math.ceil(x1)); x++) {
        const cx = Math.min(1, x + 1 - x0, x1 - x)
        this.dot(x, y, Math.max(0, cx) * Math.max(0, cy), tone)
      }
    }
  }
  /**
   * The glow at half resolution: the coverage averaged 2×2, box-blurred twice by `radius` (half
   * pixels, separable, running sums). Read back with glowAt.
   */
  private gw = 0
  private gh = 0
  private blur(radius: number): Float32Array {
    const gw = (this.gw = Math.ceil(this.w / 2))
    const gh = (this.gh = Math.ceil(this.h / 2))
    const a = this.blurA
    const b = this.blurB
    const { w, h, cover } = this
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const x0 = x * 2
        const y0 = y * 2
        const i = y0 * w + x0
        const r = x0 + 1 < w
        const d = y0 + 1 < h
        a[y * gw + x] = (cover[i]! + (r ? cover[i + 1]! : 0) + (d ? cover[i + w]! : 0) + (r && d ? cover[i + w + 1]! : 0)) / 4
      }
    }
    const k = 1 / (2 * radius + 1)
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < gh; y++) {
        const row = y * gw
        let sum = 0
        for (let x = -radius; x <= radius; x++) sum += a[row + (x < 0 ? 0 : x >= gw ? gw - 1 : x)]!
        for (let x = 0; x < gw; x++) {
          b[row + x] = sum * k
          const add = x + radius + 1
          const sub = x - radius
          sum += a[row + (add >= gw ? gw - 1 : add)]! - a[row + (sub < 0 ? 0 : sub)]!
        }
      }
      for (let x = 0; x < gw; x++) {
        let sum = 0
        for (let y = -radius; y <= radius; y++) sum += b[(y < 0 ? 0 : y >= gh ? gh - 1 : y) * gw + x]!
        for (let y = 0; y < gh; y++) {
          a[y * gw + x] = sum * k
          const add = y + radius + 1
          const sub = y - radius
          sum += b[(add >= gh ? gh - 1 : add) * gw + x]! - b[(sub < 0 ? 0 : sub) * gw + x]!
        }
      }
    }
    return a
  }
  /** RGBA into `out`: panel, glow (strength 0…1), the lines in the accent ramp by tone. */
  compose(out: Uint8Array, tk: Tokens, glow = 0.45, radius = 2): void {
    const g = glow > 0 ? this.blur(radius) : null
    const gw = this.gw
    const [pr, pg, pb] = rgb(tk.panel)
    const [gr, gg, gb] = rgb(mix(tk.accent, tk.panel, 0.3))
    // 17 tones: 0…15 near → far, 16 the brightest.
    const lut = new Float32Array(17 * 3)
    const near = rgb(tk.accent)
    const far = rgb(mix(tk.accent, tk.accentDim, 0.7))
    const top = rgb(ramp(tk, 1))
    for (let t = 0; t < 16; t++) for (let c = 0; c < 3; c++) lut[t * 3 + c] = near[c]! + (far[c]! - near[c]!) * (t / 15)
    for (let c = 0; c < 3; c++) lut[48 + c] = top[c]!
    const { w, h, cover, tone } = this
    for (let y = 0; y < h; y++) {
      const grow = (y >> 1) * gw
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        let r = pr
        let gn = pg
        let b = pb
        if (g) {
          let k = g[grow + (x >> 1)]! * 2.2 * glow
          if (k > glow) k = glow
          r += (gr - r) * k
          gn += (gg - gn) * k
          b += (gb - b) * k
        }
        const c = cover[i]!
        if (c > 0) {
          const t = tone[i]!
          const li = (t < 0 ? 16 : Math.min(15, Math.round(t * 15))) * 3
          r += (lut[li]! - r) * c
          gn += (lut[li + 1]! - gn) * c
          b += (lut[li + 2]! - b) * c
        }
        const o = i * 4
        out[o] = r
        out[o + 1] = gn
        out[o + 2] = b
        out[o + 3] = 255
      }
    }
  }
}

const rgb = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255]
