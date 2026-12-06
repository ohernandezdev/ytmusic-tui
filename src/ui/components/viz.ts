/**
 * §10 visualizers, as components: Terrain (braille synthwave wireframe), Espectro (eighth-block bars
 * with falling peaks), Ondas (a waveform filled underneath at 50 %), Osciloscopio (braille, 6-frame
 * trail, AGC + soft clip, A24), the sidebar's mini spectrum, and "No signal" (C1). Colors come only
 * from the accent ramp (§3.3), bars from 0.43 up (C14). The state that moves between frames lives
 * in TerrainMotion / ScopeMotion, which the controller steps; the components only draw.
 */
import { mix, ramp } from "../tokens.ts"
import { type Ctx, padTo, type Rect } from "./core.ts"

const EIGHTHS = [0x2581, 0x2582, 0x2583, 0x2584, 0x2585, 0x2586, 0x2587, 0x2588]
const BRAILLE = [
  [0x01, 0x02, 0x04, 0x40],
  [0x08, 0x10, 0x20, 0x80],
]

/** A braille dot buffer over a rect: 2×4 dots a cell; each cell keeps its brightest color. */
class Dots {
  mask: Uint8Array
  level: Float32Array
  w: number
  h: number
  constructor(w: number, h: number) {
    this.w = w
    this.h = h
    this.mask = new Uint8Array(w * h)
    this.level = new Float32Array(w * h)
  }
  set(px: number, py: number, level: number): void {
    const x = Math.floor(px)
    const y = Math.floor(py)
    if (x < 0 || y < 0 || x >= this.w * 2 || y >= this.h * 4) return
    const i = (y >> 2) * this.w + (x >> 1)
    this.mask[i]! |= BRAILLE[x & 1]![y & 3]!
    if (level > this.level[i]!) this.level[i] = level
  }
  line(x0: number, y0: number, x1: number, y1: number, level: number): void {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))))
    for (let k = 0; k <= n; k++) this.set(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, level)
  }
  draw(ctx: Ctx, r: Rect, color: (level: number) => number, bgOf: (row: number) => number = () => ctx.tk.panel): void {
    for (let j = 0; j < this.h; j++) {
      for (let i = 0; i < this.w; i++) {
        const k = j * this.w + i
        const m = this.mask[k]!
        if (m) ctx.cv.cell(r.x + i, r.y + j, 0x2800 + m, color(this.level[k]!), bgOf(j))
      }
    }
  }
}

/** Clears a visualizer area to `panel`. */
function blank(ctx: Ctx, r: Rect): void {
  ctx.cv.fill(r.x, r.y, r.w, r.h, 0x20, ctx.tk.text, ctx.tk.panel)
}

/** C14: a bar cell's color, r rows from the bottom of a bar h tall. */
const barColor = (ctx: Ctx, r: number, h: number) => ramp(ctx.tk, 0.43 + (0.57 * r) / Math.max(1, h))

export interface SpectrumProps {
  bands: ArrayLike<number>
  peaks?: ArrayLike<number>
}

/** Espectro: one bar per column pair, eighth blocks, peaks `▔` at the ramp's top. */
export function spectrum(ctx: Ctx, r: Rect, p: SpectrumProps): void {
  blank(ctx, r)
  const n = p.bands.length
  if (!n || r.w < 1 || r.h < 1) return
  // §18: the bars span the whole frame (wide frames get wider bars), 1 col between bars ≥ 2 wide.
  const count = Math.min(n, r.w)
  const H = r.h
  const xOf = (b: number) => r.x + Math.floor((b * r.w) / count)
  for (let b = 0; b < count; b++) {
    const bx = xOf(b)
    const bw = xOf(b + 1) - bx
    const drawn = bw >= 2 ? bw - 1 : 1
    const v = Math.max(0, Math.min(1, p.bands[Math.floor((b * n) / count)] ?? 0))
    const eighths = Math.round(v * H * 8)
    for (let row = 0; row < H; row++) {
      const fill = Math.max(0, Math.min(8, eighths - row * 8))
      if (!fill) continue
      for (let k = 0; k < drawn; k++) ctx.cv.cell(bx + k, r.y + H - 1 - row, EIGHTHS[fill - 1]!, barColor(ctx, row, H), ctx.tk.panel)
    }
    const pk = p.peaks ? Math.max(0, Math.min(1, p.peaks[Math.floor((b * n) / count)] ?? 0)) : 0
    const prow = Math.min(H - 1, Math.floor(pk * H))
    // A26: the cap only when it floats ≥ half a row above the bar.
    if (pk * H - v * H >= 0.5) for (let k = 0; k < drawn; k++) ctx.cv.cell(bx + k, r.y + H - 1 - prow, 0x2594, ramp(ctx.tk, 1), ctx.tk.panel)
  }
}

/**
 * Ondas (§10): the signed waveform as one smooth braille line in `accent` (3-tap smoothed across
 * columns, scaled to its peak, at most 4×), and under the line, down to the bottom, eighth blocks
 * at 50 % of the accent: a filled silhouette that moves, not bars.
 */
export function waves(ctx: Ctx, r: Rect, p: { samples: ArrayLike<number> }): void {
  blank(ctx, r)
  const n = p.samples.length
  if (!n || r.w < 1 || r.h < 1) return
  const cols = r.w * 2
  const raw = new Float32Array(cols)
  let peak = 0
  for (let j = 0; j < cols; j++) {
    // The mean of the signed samples this braille column covers.
    const a = Math.floor((j * n) / cols)
    const b = Math.max(a + 1, Math.floor(((j + 1) * n) / cols))
    let sum = 0
    for (let k = a; k < b; k++) sum += p.samples[k] ?? 0
    raw[j] = sum / (b - a)
    peak = Math.max(peak, Math.abs(raw[j]!))
  }
  const gain = Math.min(4, 0.9 / Math.max(0.05, peak))
  const dotsH = r.h * 4
  const yOf = new Float32Array(cols)
  for (let j = 0; j < cols; j++) {
    const v = ((raw[Math.max(0, j - 1)]! + 2 * raw[j]! + raw[Math.min(cols - 1, j + 1)]!) / 4) * gain
    yOf[j] = Math.max(0, Math.min(dotsH - 1, ((1 - v) / 2) * (dotsH - 1)))
  }
  // The fill: from the bottom up to the line, per cell column (the mean of its two dot columns).
  const fill = mix(ctx.tk.accent, ctx.tk.panel, 0.5)
  for (let i = 0; i < r.w; i++) {
    const top = (yOf[i * 2]! + yOf[i * 2 + 1]!) / 2
    const eighths = Math.max(0, Math.round(((dotsH - 1 - top) / 4) * 8))
    for (let row = 0; row < r.h; row++) {
      const f = Math.max(0, Math.min(8, eighths - row * 8))
      if (f) ctx.cv.cell(r.x + i, r.y + r.h - 1 - row, EIGHTHS[f - 1]!, fill, ctx.tk.panel)
    }
  }
  // The line on top, in full accent.
  const dots = new Dots(r.w, r.h)
  for (let j = 1; j < cols; j++) dots.line(j - 1, yOf[j - 1]!, j, yOf[j]!, 1)
  dots.draw(ctx, r, () => ctx.tk.accent)
}

/** A24: the scope's gain, stepped per frame (attack 30 ms, release 600 ms, at most 4×). */
export class ScopeMotion {
  gain = 1
  trail: number[][] = []
  step(samples: ArrayLike<number>, dt: number): void {
    let peak = 0
    for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i] ?? 0))
    const want = Math.min(4, 0.8 / Math.max(0.01, peak))
    const tau = want < this.gain ? 0.03 : 0.6
    this.gain += (want - this.gain) * (1 - Math.exp(-dt / tau))
    this.trail.unshift(Array.from(samples))
    if (this.trail.length > 6) this.trail.length = 6
  }
  reset(): void {
    this.trail = []
    this.gain = 1
  }
}

const softClip = (x: number) => Math.tanh(1.5 * x) / Math.tanh(1.5)

/** Osciloscopio: braille, points = 2 × width, a 6-frame trail; the beat drives brightness. */
export function scope(ctx: Ctx, r: Rect, p: { motion: ScopeMotion; beat: number }): void {
  blank(ctx, r)
  if (r.w < 1 || r.h < 1) return
  const dots = new Dots(r.w, r.h)
  const W = r.w * 2
  const H = r.h * 4
  const mid = (H - 1) / 2
  p.motion.trail.forEach((frame, age) => {
    const n = frame.length
    if (!n) return
    const level = (1 - age / 6) * (0.75 + 0.25 * p.beat)
    let px = 0
    let py = mid
    for (let x = 0; x < W; x++) {
      const v = softClip(Math.max(-1.5, Math.min(1.5, (frame[Math.floor((x * n) / W)] ?? 0) * p.motion.gain)))
      const y = Math.max(0, Math.min(H - 1, mid - v * mid))
      if (x) dots.line(px, py, x, y, level)
      px = x
      py = y
    }
  })
  dots.draw(ctx, r, (l) => ramp(ctx.tk, 0.43 + 0.57 * l))
}

/**
 * Terrain's motion: depth lines scroll toward the viewer at 0.6 + 2.5·energy lines/s. New music
 * enters at the horizon (the far end) and comes forward; the nearest line leaves at the front.
 */
export class TerrainMotion {
  offset = 0
  /** One spectrum profile per depth line, the nearest (oldest) first, the farthest (newest) last. */
  profiles: Float32Array[] = []
  step(bands: ArrayLike<number>, energy: number, dt: number): void {
    this.offset += dt * (0.6 + 2.5 * energy)
    while (this.offset >= 1 || this.profiles.length < 24) {
      if (this.offset >= 1) this.offset -= 1
      // Smoothed and mirrored from the center.
      const n = 32
      const prof = new Float32Array(n)
      for (let i = 0; i < n; i++) {
        const k = Math.abs(i - (n - 1) / 2) / ((n - 1) / 2)
        const idx = Math.min(bands.length - 1, Math.floor((1 - k) * (bands.length - 1)))
        const a = bands[Math.max(0, idx - 1)] ?? 0
        const b = bands[idx] ?? 0
        const c = bands[Math.min(bands.length - 1, idx + 1)] ?? 0
        prof[i] = (a + 2 * b + c) / 4
      }
      this.profiles.push(prof)
      if (this.profiles.length > 24) this.profiles.shift()
      if (this.profiles.length >= 24 && this.offset < 1) break
    }
  }
  /** C9: on pause the landscape flattens (×factor a frame) where it is, without scrolling. */
  release(factor: number): void {
    for (const prof of this.profiles) for (let i = 0; i < prof.length; i++) prof[i]! *= factor
  }
  reset(): void {
    this.profiles = []
    this.offset = 0
  }
}

/**
 * Visualizador (Terrain), E18: a synthwave landscape in braille: three mountain ridges over the
 * horizon (the back one brightest, nearer ones hiding what's behind them), their heights following
 * the music, over a perspective floor grid whose lines run toward you with the tempo and whose
 * rails meet at the vanishing point. It fills its rect edge to edge.
 */
export function terrain(ctx: Ctx, r: Rect, p: { motion: TerrainMotion }): void {
  blank(ctx, r)
  if (r.w < 2 || r.h < 3) return
  const dots = new Dots(r.w, r.h)
  const W = r.w * 2
  const H = r.h * 4
  const hy = Math.round(H * 0.5)
  // The floor: horizontal lines at perspective depths, scrolling with the motion's offset.
  const rows = Math.max(3, Math.round((H - hy) / 4))
  for (let k = 0; k < rows; k++) {
    const z = (k + p.motion.offset) / rows
    const y = hy + (H - 1 - hy) * z * z
    if (y > hy + 1) dots.line(0, y, W - 1, y, 0.6 + 0.4 * z)
  }
  for (let k = -8; k <= 8; k++) dots.line(W / 2 + k * 2, hy, W / 2 + (k / 8) * W * 1.1, H - 1, 0.8)
  // The ridges, front to back: a dot shows only above everything nearer (the skyline so far).
  const sky = new Float32Array(W).fill(hy + 0.5)
  const profiles = p.motion.profiles
  const pick = (j: number) => profiles[Math.max(0, profiles.length - 1 - j * 3)] ?? new Float32Array(32)
  for (const [j, scale, level] of [
    [0, 0.55, 0.45],
    [1, 0.8, 0.25],
    [2, 1, 0.05],
  ] as const) {
    const prof = pick(2 - j)
    let prev = -1
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1)
      const f = u * (prof.length - 1)
      const a = Math.floor(f)
      const t = f - a
      const music = (prof[a] ?? 0) * (1 - t) + (prof[Math.min(prof.length - 1, a + 1)] ?? 0) * t
      const ridge = 0.8 + 0.2 * Math.sin(u * (29 + j * 7) + j) * Math.sin(u * (11 + j * 3) - j * 2)
      const shape = mountainEnvelope((u + j * 0.17) % 1)
      const y = hy - (hy - 1) * scale * shape * ridge * Math.min(1, 0.45 + music * 0.9)
      const from = prev < 0 ? y : prev
      // A vertical run from the previous column's height to this one's: the ridge never breaks.
      for (let yy = Math.min(from, y); yy <= Math.max(from, y); yy += 1) if (yy < sky[x]!) dots.set(x, yy, level)
      prev = y
    }
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1)
      const f = u * (prof.length - 1)
      const a = Math.floor(f)
      const t = f - a
      const music = (prof[a] ?? 0) * (1 - t) + (prof[Math.min(prof.length - 1, a + 1)] ?? 0) * t
      const ridge = 0.8 + 0.2 * Math.sin(u * (29 + j * 7) + j) * Math.sin(u * (11 + j * 3) - j * 2)
      const y = hy - (hy - 1) * scale * mountainEnvelope((u + j * 0.17) % 1) * ridge * Math.min(1, 0.45 + music * 0.9)
      sky[x] = Math.min(sky[x]!, y)
    }
  }
  // The crests (level near 0) brightest, the floor toward accent-dim.
  dots.draw(ctx, r, (z) => (z < 0.3 ? ctx.tk.accent : mix(ctx.tk.accent, ctx.tk.accentDim, Math.min(1, (z - 0.3) / 0.7))))
}

/** E18's skyline: peaks near both sides, a lower range in the middle (0 … 1 across). */
function mountainEnvelope(u: number): number {
  const g = (c: number, w: number) => Math.exp(-(((u - c) / w) ** 2))
  return Math.min(1, 0.95 * g(0.22, 0.13) + 0.85 * g(0.78, 0.14) + 0.55 * g(0.5, 0.1) + 0.3 * g(0.05, 0.08) + 0.35 * g(0.95, 0.07))
}

/** The sidebar's mini spectrum: 1 row of eighth blocks in `accent`; silence is `▁` in `rule`. */
export function miniSpectrum(ctx: Ctx, x: number, y: number, w: number, p: { bands: ArrayLike<number> }): void {
  const n = p.bands.length
  for (let i = 0; i < w; i++) {
    const v = n ? Math.max(0, Math.min(1, p.bands[Math.floor((i * n) / w)] ?? 0)) : 0
    const e = Math.round(v * 8)
    ctx.cv.cell(x + i, y, e ? EIGHTHS[e - 1]! : 0x2581, e ? ctx.tk.accent : ctx.tk.rule, ctx.tk.panel)
  }
}

/** C1: `Sin señal` / `No signal`, centered in `text-3`. */
export function noSignal(ctx: Ctx, r: Rect, text: string): void {
  blank(ctx, r)
  if (r.h < 1) return
  ctx.cv.put(r.x, r.y + Math.floor(r.h / 2), padTo(text, r.w, "center"), ctx.tk.text3, ctx.tk.panel)
}
