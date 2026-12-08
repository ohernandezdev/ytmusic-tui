/**
 * §10 visualizers, as components: Terrain (braille synthwave wireframe), Espectro (eighth-block bars
 * with falling peaks), Ondas (a waveform filled underneath at 50 %), Osciloscopio (braille, 6-frame
 * trail, AGC + soft clip, A24), the sidebar's mini spectrum, and "No signal" (C1). Colors come only
 * from the accent ramp (§3.3), bars from 0.43 up (C14). The state that moves between frames lives
 * in TerrainMotion / ScopeMotion, which the controller steps; the components only draw.
 */
import { mix, ramp } from "../tokens.ts"
import type { Image } from "tui"
import type { Surface } from "../surface.ts"
import { Ink } from "./lineart.ts"
import { type Ctx, padTo, type Rect } from "./core.ts"

const EIGHTHS = [0x2581, 0x2582, 0x2583, 0x2584, 0x2585, 0x2586, 0x2587, 0x2588]
const BRAILLE = [
  [0x01, 0x02, 0x04, 0x40],
  [0x08, 0x10, 0x20, 0x80],
]

/**
 * Octant glyphs by an 8-bit mask (bit = 2·row + column, rows top-down): Unicode 16's octants plus
 * the block and legacy-computing characters that already had those shapes. Lines drawn with them
 * are solid strokes (braille's dots leave gaps).
 */
export const OCTANT_CHARS: number[] = [
  0x20, 0x1cea8, 0x1ceab, 0x1fb82, 0x1cd00, 0x2598, 0x1cd01, 0x1cd02, 0x1cd03, 0x1cd04, 0x259d, 0x1cd05, 0x1cd06, 0x1cd07, 0x1cd08, 0x2580,
  0x1cd09, 0x1cd0a, 0x1cd0b, 0x1cd0c, 0x258c, 0x1cd0d, 0x1cd0e, 0x1cd0f, 0x1cd10, 0x1cd11, 0x1cd12, 0x1cd13, 0x1cd14, 0x1cd15, 0x1cd16, 0x1cd17,
  0x1cd18, 0x1cd19, 0x1cd1a, 0x1cd1b, 0x1cd1c, 0x1cd1d, 0x1cd1e, 0x1cd1f, 0x2590, 0x1cd20, 0x1cd21, 0x1cd22, 0x1cd23, 0x1cd24, 0x1cd25, 0x1cd26,
  0x1cd27, 0x1cd28, 0x1cd29, 0x1cd2a, 0x1cd2b, 0x1cd2c, 0x1cd2d, 0x1cd2e, 0x1cd2f, 0x1cd30, 0x1cd31, 0x1cd32, 0x1cd33, 0x1cd34, 0x1cd35, 0x1fb85,
  0x1cea3, 0x1cd36, 0x1cd37, 0x1cd38, 0x1cd39, 0x1cd3a, 0x1cd3b, 0x1cd3c, 0x1cd3d, 0x1cd3e, 0x1cd3f, 0x1cd40, 0x1cd41, 0x1cd42, 0x1cd43, 0x1cd44,
  0x2596, 0x1cd45, 0x1cd46, 0x1cd47, 0x1cd48, 0x258c, 0x1cd49, 0x1cd4a, 0x1cd4b, 0x1cd4c, 0x259e, 0x1cd4d, 0x1cd4e, 0x1cd4f, 0x1cd50, 0x259b,
  0x1cd51, 0x1cd52, 0x1cd53, 0x1cd54, 0x1cd55, 0x1cd56, 0x1cd57, 0x1cd58, 0x1cd59, 0x1cd5a, 0x1cd5b, 0x1cd5c, 0x1cd5d, 0x1cd5e, 0x1cd5f, 0x1cd60,
  0x1cd61, 0x1cd62, 0x1cd63, 0x1cd64, 0x1cd65, 0x1cd66, 0x1cd67, 0x1cd68, 0x1cd69, 0x1cd6a, 0x1cd6b, 0x1cd6c, 0x1cd6d, 0x1cd6e, 0x1cd6f, 0x1cd70,
  0x1cea0, 0x1cd71, 0x1cd72, 0x1cd73, 0x1cd74, 0x1cd75, 0x1cd76, 0x1cd77, 0x1cd78, 0x1cd79, 0x1cd7a, 0x1cd7b, 0x1cd7c, 0x1cd7d, 0x1cd7e, 0x1cd7f,
  0x1cd80, 0x1cd81, 0x1cd82, 0x1cd83, 0x1cd84, 0x1cd85, 0x1cd86, 0x1cd87, 0x1cd88, 0x1cd89, 0x1cd8a, 0x1cd8b, 0x1cd8c, 0x1cd8d, 0x1cd8e, 0x1cd8f,
  0x2597, 0x1cd90, 0x1cd91, 0x1cd92, 0x1cd93, 0x259a, 0x1cd94, 0x1cd95, 0x1cd96, 0x1cd97, 0x2590, 0x1cd98, 0x1cd99, 0x1cd9a, 0x1cd9b, 0x259c,
  0x1cd9c, 0x1cd9d, 0x1cd9e, 0x1cd9f, 0x1cda0, 0x1cda1, 0x1cda2, 0x1cda3, 0x1cda4, 0x1cda5, 0x1cda6, 0x1cda7, 0x1cda8, 0x1cda9, 0x1cdaa, 0x1cdab,
  0x2582, 0x1cdac, 0x1cdad, 0x1cdae, 0x1cdaf, 0x1cdb0, 0x1cdb1, 0x1cdb2, 0x1cdb3, 0x1cdb4, 0x1cdb5, 0x1cdb6, 0x1cdb7, 0x1cdb8, 0x1cdb9, 0x1cdba,
  0x1cdbb, 0x1cdbc, 0x1cdbd, 0x1cdbe, 0x1cdbf, 0x1cdc0, 0x1cdc1, 0x1cdc2, 0x1cdc3, 0x1cdc4, 0x1cdc5, 0x1cdc6, 0x1cdc7, 0x1cdc8, 0x1cdc9, 0x1cdca,
  0x1cdcb, 0x1cdcc, 0x1cdcd, 0x1cdce, 0x1cdcf, 0x1cdd0, 0x1cdd1, 0x1cdd2, 0x1cdd3, 0x1cdd4, 0x1cdd5, 0x1cdd6, 0x1cdd7, 0x1cdd8, 0x1cdd9, 0x1cdda,
  0x2584, 0x1cddb, 0x1cddc, 0x1cddd, 0x1cdde, 0x2599, 0x1cddf, 0x1cde0, 0x1cde1, 0x1cde2, 0x259f, 0x1cde3, 0x2586, 0x1cde4, 0x1cde5, 0x2588,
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
    // A negative level is a marker (the terrain crest) and wins over any grid level.
    if (level < 0 || (this.level[i]! >= 0 && level > this.level[i]!)) this.level[i] = level
  }
  line(x0: number, y0: number, x1: number, y1: number, level: number): void {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))))
    for (let k = 0; k <= n; k++) this.set(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, level)
  }
  /**
   * The dots as braille, or (`solid`, where the terminal draws octants) as octants: the same 2×4
   * grid, filled sub-cells, so lines are continuous strokes.
   */
  draw(ctx: Ctx, r: Rect, color: (level: number) => number, bgOf: (row: number) => number = () => ctx.tk.panel, solid = false): void {
    const octants = solid && !!ctx.octants
    for (let j = 0; j < this.h; j++) {
      for (let i = 0; i < this.w; i++) {
        const k = j * this.w + i
        const m = this.mask[k]!
        if (!m) continue
        ctx.cv.cell(r.x + i, r.y + j, octants ? OCTANT_CHARS[brailleToOctant(m)]! : 0x2800 + m, color(this.level[k]!), bgOf(j))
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
 * Visualizador (Terrain), E18, the reference's synthwave wireframe in braille: a true perspective
 * view of one heightfield mesh. In front a flat floor whose cross lines run toward you with the
 * tempo and whose depth lines radiate from the vanishing point; behind it a range of mountains
 * (two tall peaks near the sides, a lower one in the middle, heights breathing with the music) on
 * the same mesh, hidden lines removed front to back. Lines are thinned by their spacing on screen
 * (at least 3 dots apart), so far rows and columns never blur into a moiré; the crest line along
 * the tops is the brightest. It fills its rect edge to edge, peaks never clipped.
 */
/**
 * E18's mesh in a W×H space (braille dots or pixels): every visible segment through `seg`, front
 * to back, with `sky` (the lowest drawn y per column so far: what's under it is hidden) passed for
 * the plotter to clip against. Returns the final skyline (the crest).
 */
export function terrainMesh(
  W: number,
  H: number,
  motion: TerrainMotion,
  density: { colMin: number; rowMin: number; rows: number; flatDepth: boolean; top?: number; horizon?: number; sub?: number },
  seg: (x0: number, y0: number, x1: number, y1: number, level: number, sky: Float32Array) => void,
): Float32Array {
  const p = { motion }
  // The camera: height 1 over the floor, looking level; the vanishing point at 30 % of the height.
  // Braille dots are about square (5 × 5.25 px), so one focal length serves both axes.
  const vy = H * (density.horizon ?? 0.3)
  const f = H - 1 - vy
  const Z0 = 1
  const ZM = 2.3
  const ZF = 7.5
  // World x across: the far end spans the full width.
  const xs = (W / 2 / f) * ZF * 1.04
  const profiles = p.motion.profiles
  const music = (u: number, z: number) => {
    const t = Math.max(0, Math.min(1, (z - Z0) / (ZF - Z0)))
    const prof = profiles[Math.max(0, Math.min(profiles.length - 1, Math.round((1 - t) * (profiles.length - 1))))]
    if (!prof) return 0.4
    const fu = Math.max(0, Math.min(1, u)) * (prof.length - 1)
    const a = Math.floor(fu)
    return (prof[a] ?? 0) * (1 - (fu - a)) + (prof[Math.min(prof.length - 1, a + 1)] ?? 0) * (fu - a)
  }
  // The peak height that puts the tallest crest a dot under the top when the music is loud; the
  // music only breathes the heights (±10 %), so the range always reads as the reference's.
  const peakZ = ZM + (ZF - ZM) * 0.55
  const hmax = (1 + ((vy - (density.top ?? 0.5)) * peakZ) / f) / 0.9
  const height = (x: number, z: number): number => {
    if (z <= ZM) return 0
    // The skyline is a backdrop: a peak sits at the same screen column on every row.
    const u = 0.5 + (f * x) / (z * W)
    // The range stands in the back half: flat floor up to ~1.3 rows of depth behind ZM, then the
    // slopes rise smoothly to the peaks' depth and stay (the reference's peaks on a flat grid).
    const k = Math.max(0, Math.min(1, (z - ZM - 0.6) / ((peakZ - ZM - 0.6) || 1)))
    const rise = k * k * (3 - 2 * k)
    const fall = z > peakZ ? 1 - 0.2 * ((z - peakZ) / (ZF - peakZ)) : 1
    return hmax * rise * fall * mountainEnvelope(u, z) * (0.78 + 0.17 * Math.min(1, music(u, z) * 1.6))
  }
  const sky = new Float32Array(W).fill(H)
  const plot = (x0: number, y0: number, x1: number, y1: number, level: number) => seg(x0, y0, x1, y1, level, sky)
  const skyline = (rx: Float64Array, ry: Float64Array, len: number) => {
    for (let i = 1; i < len; i++) {
      const ax = rx[i - 1]!
      const ay = ry[i - 1]!
      const bx = rx[i]!
      const by = ry[i]!
      for (let x = Math.max(0, Math.ceil(Math.min(ax, bx))); x <= Math.min(W - 1, Math.floor(Math.max(ax, bx))); x++) {
        const t = bx === ax ? 0 : (x - ax) / (bx - ax)
        sky[x] = Math.min(sky[x]!, ay + (by - ay) * t)
      }
    }
  }
  // Mesh columns: world x every dx, about 14 floor depth lines across the front edge; a column
  // stays where it is at least colMin dots from its neighbour on screen (every 2nd, 4th… beyond).
  const colMin = density.colMin
  const rowMin = density.rowMin
  const dx = Math.max(colMin, W / 14) / f
  const ncol = Math.ceil(xs / dx)
  // Mesh rows: world z every dz, scrolling toward the viewer by `offset` rows.
  const dz = (2 * rowMin) / f
  const off = p.motion.offset
  // The floor's rows, one under the bottom edge first (the depth lines run down to it); a far row
  // closer than 3/4 rowMin on screen to the last kept one is left out (they bunch up toward the
  // horizon). The mountains get nm rows across their depth.
  const rowsZ: number[] = []
  let lastY = Infinity
  for (let k = Math.floor(off) - 1; ; k++) {
    const z = Z0 + (k - off) * dz
    if (z > ZM) break
    if (z <= 0.3) continue
    const sy = vy + f / z
    if (lastY - sy < rowMin * 0.75 && sy < H) continue
    rowsZ.push(z)
    lastY = sy
  }
  // The mountains' rows about every second braille row on screen (the reference's density).
  const nm = density.rows
  const mdz = (ZF - ZM) / nm
  for (let k = 0; k <= nm; k++) {
    const z = ZM + (k + 1 - (off % 1)) * mdz
    if (z <= ZF) rowsZ.push(z)
  }
  // QA r3 motion M8: the points in typed buffers, not a [x, y] array each (the allocations were
  // most of the terrain's cost at 250×80).
  const nx = 2 * ncol + 1
  let prev: { z: number; px: Float64Array; py: Float64Array } | null = null
  const fineX = new Float64Array(nx * Math.max(3, density.sub ?? 3) + 1)
  const fineY = new Float64Array(nx * Math.max(3, density.sub ?? 3) + 1)
  for (const z of rowsZ) {
    const colGap = (f * dx) / z
    let cstride = 1
    while (colGap * cstride < colMin && cstride < 64) cstride *= 2
    const px = new Float64Array(nx)
    const py = new Float64Array(nx)
    for (let i = 0; i < nx; i++) {
      const x = (i - ncol) * dx
      px[i] = W / 2 + (f * x) / z
      py[i] = vy + (f * (1 - height(x, z))) / z
    }
    // A row that runs on average too close to the last drawn one only blurs it (it's left out, and
    // hides nothing: its skyline would cut the depth lines that pass it).
    if (prev) {
      let sum = 0
      let n = 0
      for (let i = 0; i < nx; i++) if (px[i]! >= 0 && px[i]! < W) {
        sum += Math.abs(py[i]! - prev.py[i]!)
        n++
      }
      if (n && sum / n < (z > ZM ? Math.max(2, rowMin * 0.4) : rowMin * 0.8)) continue
    }
    const level = (z - Z0) / (ZF - Z0)
    // The cross line, fine-sampled between columns where the mountains curve.
    let len = 0
    // `sub` samples per column on the mountains (3; a still far bigger than the TUI's image wants more).
    const per = z > ZM ? (density.sub ?? 3) : 1
    for (let i = 0; i < nx - 1; i++) {
      const x0 = (i - ncol) * dx
      for (let k = 0; k < per; k++) {
        const x = x0 + (dx * k) / per
        fineX[len] = W / 2 + (f * x) / z
        fineY[len] = vy + (f * (1 - height(x, z))) / z
        len++
      }
    }
    fineX[len] = px[nx - 1]!
    fineY[len] = py[nx - 1]!
    len++
    // Behind the floor, a row's flat stretches (no mountain under them) are left out: they'd only
    // repeat the floor's rows as stripes; the slopes carry the mesh.
    // The first row behind the floor stays whole: it's where the mountains stand.
    const flatY = vy + f / z - 1.5
    const base = !prev || prev.z <= ZM
    for (let i = 1; i < len; i++) {
      if (z > ZM && !base && fineY[i - 1]! > flatY && fineY[i]! > flatY) continue
      plot(fineX[i - 1]!, fineY[i - 1]!, fineX[i]!, fineY[i]!, level)
    }
    // Depth lines back to the previous drawn row.
    if (prev) {
      for (let i = 0; i < nx; i++) {
        const ci = i - ncol
        if (ci % cstride !== 0) continue
        const ax = prev.px[i]!
        const ay = prev.py[i]!
        const bx = px[i]!
        const by = py[i]!
        if (bx < -2 && ax < -2) continue
        if (bx > W + 2 && ax > W + 2) continue
        // A depth segment flatter than 1:2.5 lies along the rows as dashes (noise in braille).
        if (density.flatDepth && Math.abs(by - ay) * 2.5 < Math.abs(bx - ax)) continue
        plot(ax, ay, bx, by, level)
      }
    }
    skyline(fineX, fineY, len)
    prev = { z, px, py }
  }
  return sky
}

export function terrain(ctx: Ctx, r: Rect, p: { motion: TerrainMotion }): void {
  blank(ctx, r)
  if (r.w < 2 || r.h < 3) return
  // Judging #4: where the terminal shows images, the mesh as anti-aliased glowing line art.
  const surf = ctx.surface?.("terrain", r.w, r.h)
  if (surf) return terrainImage(ctx, r, surf, p.motion)
  const dots = new Dots(r.w, r.h)
  const W = r.w * 2
  const H = r.h * 4
  const sky = terrainMesh(W, H, p.motion, { colMin: Math.max(5, W / 18), rowMin: Math.max(4, H / 9), rows: Math.max(3, Math.min(16, Math.round(H / 4))), flatDepth: true }, (fx0, fy0, fx1, fy1, level, sk) => {
    let x0 = Math.round(fx0)
    let y0 = Math.round(fy0)
    const x1 = Math.round(fx1)
    const y1 = Math.round(fy1)
    const dx = Math.abs(x1 - x0)
    const dy = -Math.abs(y1 - y0)
    const sx = x0 < x1 ? 1 : -1
    const sy = y0 < y1 ? 1 : -1
    let err = dx + dy
    for (let guard = 0; guard < 4 * (W + H); guard++) {
      if (x0 >= 0 && x0 < W && y0 >= 0 && y0 < H && y0 < sk[x0]!) dots.set(x0, y0, level)
      if (x0 === x1 && y0 === y1) break
      const e2 = 2 * err
      if (e2 >= dy) {
        err += dy
        x0 += sx
      }
      if (e2 <= dx) {
        err += dx
        y0 += sy
      }
    }
  })
  // The crest: the final skyline, one bright line along the tops (a crest cell shows only it).
  const crest = new Uint8Array(r.w * r.h)
  for (let x = 1; x < W; x++) if (sky[x]! < H - 1 && sky[x - 1]! < H - 1) {
    const a = Math.round(sky[x - 1]!)
    const b = Math.round(sky[x]!)
    for (let y = Math.max(0, Math.min(a, b)); y <= Math.min(H - 1, Math.max(a, b)); y++) crest[(y >> 2) * r.w + (x >> 1)]! |= BRAILLE[x & 1]![y & 3]!
  }
  // A dim glow row a dot under the crest (the reference's glowing ridges), where it isn't the crest.
  const glow = new Uint8Array(r.w * r.h)
  for (let x = 0; x < W; x++) if (sky[x]! < H - 2) {
    const y = Math.round(sky[x]!) + 1
    if (y < H) glow[(y >> 2) * r.w + (x >> 1)]! |= BRAILLE[x & 1]![y & 3]!
  }
  for (let k = 0; k < crest.length; k++) {
    if (crest[k]) {
      dots.mask[k]! |= crest[k]!
      dots.level[k] = -1
    } else if (glow[k]) {
      dots.mask[k]! |= glow[k]!
      if (dots.level[k]! >= 0) dots.level[k] = -2
    }
  }
  // The crest brightest, the floor in accent, the far mesh toward accent-dim.
  dots.draw(ctx, r, (l) => (l === -2 ? mix(ctx.tk.accent, ctx.tk.panel, 0.35) : l < 0 ? ramp(ctx.tk, 1) : l < 0.3 ? ctx.tk.accent : mix(ctx.tk.accent, ctx.tk.accentDim, Math.min(0.7, (l - 0.3) / 0.7))))
}

const inks = new Map<string, Ink>()
/** An Ink of w×h, kept between frames (no new buffers a frame). */
export function inkOf(w: number, h: number): Ink {
  const key = `${w}x${h}`
  let ink = inks.get(key)
  if (!ink) {
    if (inks.size > 4) inks.clear()
    ink = new Ink(w, h)
    inks.set(key, ink)
  }
  ink.clear()
  return ink
}

/**
 * The terrain as an image: the same mesh at the cells' pixel size, 1.4 px anti-aliased lines
 * (denser rows and columns than braille can hold), the crest a brighter 1.8 px line, and a soft
 * glow under it all (the reference's look).
 */
/** The least time between two terrain images: under the 33 ms of 30 fps (frames jitter a few ms). */
export const TERRAIN_GATE_MS = 28

function terrainImage(ctx: Ctx, r: Rect, s: Surface, motion: TerrainMotion): void {
  const place = (image: Image) => {
    ctx.cv.fill(r.x, r.y, r.w, r.h, 0x20, ctx.tk.text, ctx.tk.panel)
    ctx.cv.images.push({ x: r.x, y: r.y, w: r.w, h: r.h, image })
  }
  // §13 / C11: 30 fps (the visualizer's frames come every 33 ms; a gate under that period: QA r3
  // motion M4, a 50 ms gate skipped every other one, 15 Hz). A faster frame keeps the last image.
  if (s.at && performance.now() - s.at < TERRAIN_GATE_MS) return s.show(place)
  const W = s.w
  const H = s.h
  const ink = inkOf(W, H)
  // Judging #6: about 1.5× the lines where the image is near the screen's size; a big panel's image
  // is scaled up by the terminal (its lines spread anyway), so it keeps the coarser mesh (frame budget).
  const fine = W / r.w >= 6
  const density = fine
    ? { colMin: Math.max(6, W / 72), rowMin: Math.max(4, H / 30), rows: Math.max(9, Math.min(30, Math.round(H / 5.3))) }
    : { colMin: Math.max(9, W / 48), rowMin: Math.max(6, H / 20), rows: Math.max(6, Math.min(24, Math.round(H / 8))) }
  const sky = terrainMesh(W, H, motion, { ...density, flatDepth: false, top: H * 0.08, horizon: 0.46 }, (x0, y0, x1, y1, level, sk) => ink.wu(x0, y0, x1, y1, Math.min(1, level), sk))
  // The crest: the final skyline, brighter and a touch heavier.
  // Judging #6: the crest a bright glowing ridge line (two passes, half a pixel apart).
  for (let x = 1; x < W; x++) if (sky[x]! < H - 1 && sky[x - 1]! < H - 1) {
    ink.wu(x - 1, sky[x - 1]!, x, sky[x]!, -1, undefined, 2.2)
    ink.wu(x - 1, sky[x - 1]! + 0.6, x, sky[x]! + 0.6, -1, undefined, 1.4)
  }
  ink.compose(s.rgba, ctx.tk, 0.45, 2)
  s.commit(place)
}

/**
 * E18's skyline (0 … 1 across): a range, not a function plot (judging #5): a tall peak left, a
 * slightly lower one right, a smaller middle one, each with its own width and uneven slopes,
 * shoulders and secondary ridges beside them, and some roughness along the crests. The valleys
 * still go down to the floor. `z` shifts and varies it a little with depth (layered ridges).
 */
export function mountainEnvelope(u: number, z = 0): number {
  const v = u + 0.012 * Math.sin(z * 1.7 + 0.5)
  const ridge = ridgeAt(v)
  // Roughness: small, incommensurate ripples, stronger high up (crests), none on the floor.
  const rough = 1 + (roughAt(v) + 0.035 * Math.sin(v * 181 + z * 0.9)) * Math.min(1, ridge * 2)
  return Math.min(1, 0.02 + 0.98 * ridge * rough * (0.93 + 0.07 * Math.sin(z * 2.3 + v * 9)))
}

/** The range's peaks (a peak with different slopes left `wl` and right `wr` of its center). */
function ridgeOf(v: number): number {
  const pk = (c: number, h: number, wl: number, wr: number) => {
    const d = (v - c) / (v < c ? wl : wr)
    return h * Math.exp(-d * d)
  }
  return Math.max(
    pk(0.2, 1, 0.075, 0.12),
    pk(0.295, 0.5, 0.03, 0.045),
    pk(0.47, 0.52, 0.055, 0.085),
    pk(0.565, 0.34, 0.03, 0.04),
    pk(0.76, 0.86, 0.11, 0.07),
    pk(0.855, 0.56, 0.035, 0.03),
    pk(0.025, 0.2, 0.04, 0.05),
    pk(0.975, 0.24, 0.04, 0.04),
  )
}

/**
 * The ridge and its depth-free ripples, tabled (QA r3 motion M8: eight exponentials and two sines
 * a point made the terrain the costliest visualizer): 8192 steps over the visible range of `v`,
 * read with linear interpolation (under a thousandth of the height off).
 */
const TABLE_LO = -0.6
const TABLE_HI = 1.6
const TABLE_N = 8192
const RIDGE_T = new Float32Array(TABLE_N + 1)
const ROUGH_T = new Float32Array(TABLE_N + 1)
for (let i = 0; i <= TABLE_N; i++) {
  const v = TABLE_LO + ((TABLE_HI - TABLE_LO) * i) / TABLE_N
  RIDGE_T[i] = ridgeOf(v)
  ROUGH_T[i] = 0.07 * Math.sin(v * 53 + 1.3) + 0.05 * Math.sin(v * 97 + 0.4)
}
const tableAt = (t: Float32Array, v: number, exact: (v: number) => number) => {
  const f = ((v - TABLE_LO) / (TABLE_HI - TABLE_LO)) * TABLE_N
  if (!(f >= 0 && f < TABLE_N)) return exact(v)
  const a = f | 0
  return t[a]! + (t[a + 1]! - t[a]!) * (f - a)
}
const ridgeAt = (v: number) => tableAt(RIDGE_T, v, ridgeOf)
const roughAt = (v: number) => tableAt(ROUGH_T, v, (x) => 0.07 * Math.sin(x * 53 + 1.3) + 0.05 * Math.sin(x * 97 + 0.4))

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

// ── v1.4 visualizers (owner: "Waves can improve a lot, add more visualizers") ──────────────────
// Every one: driven by the real bands / beat / energy, the accent ramp only, edge to edge, and
// still while nothing plays (their motions step only on playing frames).

/** The mean of bands [a, b) as fractions of the band count. */
function bandMean(bands: ArrayLike<number>, a: number, b: number): number {
  const n = bands.length
  const i0 = Math.floor(a * n)
  const i1 = Math.max(i0 + 1, Math.floor(b * n))
  let s = 0
  for (let i = i0; i < i1; i++) s += bands[i] ?? 0
  return s / (i1 - i0)
}

/** Ondas' motion: three ribbons (bass, mid, treble), each phase running with its band's energy. */
export class WavesMotion {
  phase = [0, 1.7, 3.1]
  amp = [0, 0, 0]
  pulse = 0
  step(bands: ArrayLike<number>, beat: number, dt: number): void {
    const energy = [bandMean(bands, 0, 0.12), bandMean(bands, 0.12, 0.5), bandMean(bands, 0.5, 1)]
    for (let k = 0; k < 3; k++) {
      // Smoothed (90 ms) so the ribbons breathe instead of jittering.
      this.amp[k]! += (Math.min(1, energy[k]! * 1.6) - this.amp[k]!) * (1 - Math.exp(-dt / 0.09))
      this.phase[k]! += dt * (0.9 + k * 0.55) * (0.6 + 1.8 * this.amp[k]!)
    }
    this.pulse = Math.max(this.pulse * Math.exp(-dt / 0.18), beat)
  }
  reset(): void {
    this.phase = [0, 1.7, 3.1]
    this.amp = [0, 0, 0]
    this.pulse = 0
  }
  /** C9 / QA r3 motion M5: on pause the ribbons flatten over the release (`decay` a frame), then stop. */
  release(decay: number): void {
    for (let k = 0; k < 3; k++) this.amp[k]! *= decay
    this.pulse *= decay
  }
}

/**
 * Ondas, redone: three layered ribbons in braille (bass at the back and widest, mid, treble on
 * top), each a sum of two sines whose amplitude follows its band and whose phase runs with it;
 * a soft glow (dim dots) under each curve, and the bass ribbon brightening on the beat.
 */
export function wavesRibbons(ctx: Ctx, r: Rect, p: { motion: WavesMotion }): void {
  blank(ctx, r)
  if (r.w < 2 || r.h < 2) return
  const dots = new Dots(r.w, r.h)
  const W = r.w * 2
  const H = r.h * 4
  const m = p.motion
  // QA r3 motion M6: the three ribbons each in a third of the height, their swing capped inside it
  // (they overlapped into one dotted block), a short dim glow under each.
  const layers = [
    { k: 2, center: 1 / 6, span: 0.16, f1: 3.1, f2: 5.3, level: 0.62, thick: 1 },
    { k: 1, center: 0.5, span: 0.16, f1: 1.9, f2: 3.7, level: 0.8, thick: 2 },
    { k: 0, center: 5 / 6, span: 0.16, f1: 1.1, f2: 2.3, level: 0.9 + 0.1 * m.pulse, thick: 3 },
  ]
  for (const L of layers) {
    // Its swing, its thickness and its glow keep inside its third with a row (4 dots) to spare.
    const room = Math.max(0.5, (H / 3 - L.thick - 2 - 4) / 2)
    const amp = Math.min(room, (0.15 + 0.85 * m.amp[L.k]!) * L.span * H * (L.k === 0 ? 1 + 0.25 * m.pulse : 1))
    const ph = m.phase[L.k]!
    let prev = -1
    for (let x = 0; x < W; x++) {
      const u = x / (W - 1)
      const y = L.center * H + amp * (0.65 * Math.sin(Math.PI * 2 * L.f1 * u + ph) + 0.35 * Math.sin(Math.PI * 2 * L.f2 * u - ph * 1.3))
      const yy = Math.max(0, Math.min(H - 1, y))
      // The glow: dots under the ribbon thinning out with depth (every other column, fading).
      for (let g = L.thick + 1; g <= L.thick + 2; g++) if ((x + g) % 2 === 0 && yy + g < H) dots.set(x, yy + g, L.level * (0.3 - (g - L.thick) * 0.08))
      // The ribbon itself, `thick` dots tall.
      for (let t = 0; t < L.thick; t++) if (prev >= 0) dots.line(x - 1, prev + t, x, yy + t, L.level)
      prev = yy
    }
  }
  dots.draw(ctx, r, (l) => ramp(ctx.tk, 0.25 + 0.75 * l))
}

/**
 * Espejo (mirror bars): the reference's Now Playing waveform, symmetric up and down from a dotted
 * centre line, half-row steps, brighter toward the tips; one bar per two columns with a gap.
 */
export function mirrorBars(ctx: Ctx, r: Rect, p: { bands: ArrayLike<number> }): void {
  blank(ctx, r)
  const n = p.bands.length
  if (!n || r.w < 2 || r.h < 2) return
  const half = r.h / 2
  const mid = r.y + Math.floor(r.h / 2)
  let peak = 0
  for (let i = 0; i < n; i++) peak = Math.max(peak, p.bands[i] ?? 0)
  const scale = 1 / Math.max(0.2, peak)
  for (let i = 0; i < r.w; i += 2) {
    const f = (i / Math.max(1, r.w - 1)) * (n - 1)
    const a = Math.floor(f)
    const v = ((p.bands[a] ?? 0) * (1 - (f - a)) + (p.bands[Math.min(n - 1, a + 1)] ?? 0) * (f - a)) * scale
    const halves = Math.round(Math.min(1, v) ** 1.3 * half * 2)
    if (!halves) {
      ctx.cv.cell(r.x + i, mid, 0xb7, ctx.tk.accentDim, ctx.tk.panel)
      continue
    }
    // Up from the middle row, down from it: whole cells, then the half cell at the tip.
    for (let k = 0; k < halves; k++) {
      const row = Math.floor(k / 2)
      const t = (k + 1) / (half * 2)
      const color = ramp(ctx.tk, 0.45 + 0.55 * t)
      const tip = k === halves - 1 && k % 2 === 0
      if (mid - row >= r.y) ctx.cv.cell(r.x + i, mid - row, tip ? 0x2584 : 0x2588, color, ctx.tk.panel)
      if (mid + 1 + row < r.y + r.h) ctx.cv.cell(r.x + i, mid + 1 + row, tip ? 0x2580 : 0x2588, color, ctx.tk.panel)
    }
  }
}

/**
 * Radial: the spectrum around a circle (braille), bass at the top mirrored to both sides, a centre
 * disc that pulses with the beat; spokes brighter at their tips.
 */
export function radial(ctx: Ctx, r: Rect, p: { bands: ArrayLike<number>; beat: number; energy: number }): void {
  blank(ctx, r)
  const n = p.bands.length
  if (!n || r.w < 4 || r.h < 3) return
  const dots = new Dots(r.w, r.h)
  const W = r.w * 2
  const H = r.h * 4
  const cx = W / 2
  const cy = H / 2
  // Braille dots are about square: one radius in dots for both axes.
  const R = Math.min(W, H) / 2 - 1
  const r0 = R * (0.28 + 0.06 * p.beat)
  const spokes = Math.max(24, Math.min(160, Math.round(2 * Math.PI * r0)))
  let peak = 0
  for (let i = 0; i < n; i++) peak = Math.max(peak, p.bands[i] ?? 0)
  const scale = 1 / Math.max(0.2, peak)
  for (let s = 0; s < spokes; s++) {
    const a = (s / spokes) * Math.PI * 2
    // Mirrored: the bass at the top (a = 0), the treble at the bottom, on both sides.
    const u = Math.abs(((s / spokes) * 2 + 1) % 2 - 1)
    const v = Math.min(1, (p.bands[Math.floor(u * (n - 1))] ?? 0) * scale)
    const len = r0 + (R - r0) * v
    const sx = Math.sin(a)
    const sy = -Math.cos(a)
    dots.line(cx + sx * r0, cy + sy * r0, cx + sx * len, cy + sy * len, 0.45 + 0.55 * v)
  }
  // The centre disc: a ring whose radius follows the energy and the beat.
  const rc = r0 * (0.45 + 0.4 * Math.min(1, p.energy * 1.5 + p.beat * 0.5))
  for (let k = 0; k < 64; k++) {
    const a = (k / 64) * Math.PI * 2
    dots.line(cx + Math.cos(a) * rc, cy + Math.sin(a) * rc, cx + Math.cos(a + Math.PI / 32) * rc, cy + Math.sin(a + Math.PI / 32) * rc, 0.6 + 0.4 * p.beat)
  }
  dots.draw(ctx, r, (l) => ramp(ctx.tk, 0.25 + 0.75 * l))
}

/** Espectrograma's history: a row of bands every 60 ms, newest last. */
export class SpectrogramMotion {
  rows: Float32Array[] = []
  private acc = 0
  step(bands: ArrayLike<number>, dt: number, keep: number): void {
    this.acc += dt
    // The whole height in about 3 s, whatever its size.
    if (this.acc < Math.max(0.016, 3 / keep) && this.rows.length) return
    this.acc = 0
    // A fresh waterfall starts full: the first spectrum fading into the past, not an empty field.
    if (!this.rows.length) for (let k = keep - 1; k > 0; k--) this.rows.push(Float32Array.from(bands as ArrayLike<number>, (b) => b * (1 - k / keep) ** 2))
    this.rows.push(Float32Array.from(bands as ArrayLike<number>))
    while (this.rows.length > keep) this.rows.shift()
  }
  reset(): void {
    this.rows = []
    this.acc = 0
  }
}

/**
 * Espectrograma: a waterfall, frequency across, time falling from the top (newest at the top),
 * two time steps a cell (upper half block: the newer in its color, the older behind it).
 */
export function spectrogram(ctx: Ctx, r: Rect, p: { motion: SpectrogramMotion }): void {
  blank(ctx, r)
  const hist = p.motion.rows
  if (!hist.length || r.w < 1 || r.h < 1) return
  let peak = 0.2
  for (const row of hist) for (let i = 0; i < row.length; i++) peak = Math.max(peak, row[i]!)
  // §10's budget (QA r3 motion M8: 1.5 ms at 250×80): each column's two bands and weight once a
  // frame, and the color ramp as a 128-step table, not two mixes a cell.
  const n = hist[0]!.length
  const lo = new Int32Array(r.w)
  const fr = new Float32Array(r.w)
  for (let x = 0; x < r.w; x++) {
    const f = (x / Math.max(1, r.w - 1)) * (n - 1)
    lo[x] = Math.floor(f)
    fr[x] = f - lo[x]!
  }
  const lut = spectrogramLut(ctx)
  const top = lut.length - 1
  const shade = (row: Float32Array | undefined, x: number) => {
    if (!row) return lut[0]!
    const a = lo[x]!
    const v = ((row[a] ?? 0) * (1 - fr[x]!) + (row[Math.min(n - 1, a + 1)] ?? 0) * fr[x]!) / peak
    // A steeper curve: the loud parts stand out of a dark field.
    return lut[Math.round(Math.min(1, v) ** 1.8 * top)]!
  }
  for (let j = 0; j < r.h; j++) {
    const newer = hist[hist.length - 1 - j * 2]
    const older = hist[hist.length - 2 - j * 2]
    for (let x = 0; x < r.w; x++) ctx.cv.cell(r.x + x, r.y + j, 0x2580, shade(newer, x), shade(older, x))
  }
}

/** The accent ramp in 128 steps, kept per theme (the spectrogram colors every cell with it). */
let lutKey = ""
let lutCache: number[] = []
function spectrogramLut(ctx: Ctx): number[] {
  const key = `${ctx.tk.bg},${ctx.tk.accentDim},${ctx.tk.accent}`
  if (key !== lutKey) {
    lutKey = key
    lutCache = Array.from({ length: 128 }, (_, i) => ramp(ctx.tk, i / 127))
  }
  return lutCache
}

/** The synthwave sun's motion: the floor grid scrolls with the tempo; the stripes breathe with the bass. */
export class SunMotion {
  offset = 0
  bass = 0
  step(bands: ArrayLike<number>, energy: number, beat: number, dt: number): void {
    this.offset = (this.offset + dt * (0.5 + 2 * energy)) % 1
    this.bass += (Math.max(bandMean(bands, 0, 0.12), beat * 0.8) - this.bass) * (1 - Math.exp(-dt / 0.08))
  }
  reset(): void {
    this.offset = 0
    this.bass = 0
  }
}

/**
 * Sol (synthwave sun): a striped half sun on the horizon, in the accent ramp from its bright top
 * to the accent at the horizon, its lower stripes widening with the bass; under it a perspective
 * grid in braille that runs toward you with the tempo.
 */
export function synthSun(ctx: Ctx, r: Rect, p: { motion: SunMotion }): void {
  blank(ctx, r)
  if (r.w < 6 || r.h < 4) return
  const tk = ctx.tk
  const horizon = r.y + Math.round(r.h * 0.58)
  const cx = r.x + r.w / 2
  // The sun: rows of half cells (two per row), a circle in cell units (cells are 1:2).
  const rad = Math.min(r.w / 4, (horizon - r.y) * 1.05)
  const bass = p.motion.bass
  for (let row = r.y; row < horizon; row++) {
    for (let hh = 0; hh < 2; hh++) {
      const yy = (horizon - (row + hh * 0.5 + 0.25)) * 2
      if (yy > rad * 2) continue
      const t = yy / (rad * 2)
      // Stripes in the lower half: gaps that widen toward the horizon and with the bass.
      const band = Math.floor(t * 9)
      const gap = t < 0.55 && band % 2 === 0 && (t * 9 - band) < 0.35 + 0.45 * bass * (1 - t)
      if (gap) continue
      const halfW = Math.sqrt(Math.max(0, (rad * 2) ** 2 - yy * yy)) / 2
      const color = ramp(tk, 0.72 + 0.28 * t)
      for (let x = Math.ceil(cx - halfW); x < cx + halfW; x++) {
        if (x < r.x || x >= r.x + r.w) continue
        const top = hh === 0
        const ch = ctx.cv.ch[row * ctx.cv.cols + x]
        // Two halves a cell: upper (hh 0) ▀, lower (hh 1) ▄; both: a full block.
        const both = ch === 0x2580 && !top
        ctx.cv.cell(x, row, both ? 0x2588 : top ? 0x2580 : 0x2584, color, tk.panel)
      }
    }
  }
  // The floor: perspective lines in braille under the horizon.
  const floor = { x: r.x, y: horizon, w: r.w, h: r.y + r.h - horizon }
  if (floor.h < 1) return
  const dots = new Dots(floor.w, floor.h)
  const W = floor.w * 2
  const H = floor.h * 4
  const lines = Math.max(3, Math.round(H / 4))
  for (let k = 0; k < lines; k++) {
    const z = (k + p.motion.offset) / lines
    const y = (H - 1) * z * z
    dots.line(0, y, W - 1, y, 0.4 + 0.6 * z)
  }
  for (let k = -10; k <= 10; k++) dots.line(W / 2 + k * 1.5, 0, W / 2 + (k / 10) * W * 1.2, H - 1, 0.55)
  dots.draw(ctx, floor, (l) => ramp(tk, 0.3 + 0.6 * l))
}

/** A braille dot mask (dots 1-8) as an octant mask (bit = 2·row + column). */
function brailleToOctant(m: number): number {
  // Braille: column 0 rows 0-3 = bits 0,1,2,6; column 1 = bits 3,4,5,7.
  const at = (bit: number) => (m >> bit) & 1
  return at(0) | (at(3) << 1) | (at(1) << 2) | (at(4) << 3) | (at(2) << 4) | (at(5) << 5) | (at(6) << 6) | (at(7) << 7)
}
