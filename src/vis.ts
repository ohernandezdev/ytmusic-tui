import { type Frame, type Rect, setCell } from "tui"
import { hslToRgb, rgbToHsl, toInt } from "./theme.ts"

export const MODES = ["Bars", "Scope", "Plasma"] as const
export type Mode = (typeof MODES)[number]

export const PALETTES: { name: string; stops: string[] | null }[] = [
  { name: "Album", stops: null },
  { name: "Winamp", stops: ["#003000", "#00C000", "#E0E000", "#FF2020"] },
  { name: "Synthwave", stops: ["#1A0B3B", "#7A1FA2", "#D53A9D", "#36E2F5"] },
  { name: "Amber CRT", stops: ["#1A0E00", "#8A4B00", "#FF9A00", "#FFE3A3"] },
  { name: "Game Boy", stops: ["#0F380F", "#306230", "#8BAC0F", "#9BBC0F"] },
  { name: "Vaporwave", stops: ["#B967FF", "#FF71CE", "#01CDFE", "#05FFA1"] },
]

/** Album's stops until the art is in: the reference prototype's. */
export const ALBUM_FALLBACK = ["#2A1A06", "#B8862E", "#F2D27A", "#FFF4D6"].map(toInt)

/** What the daemon's `vis.frame` answers. */
export interface VisFrame {
  bands: number[]
  peaks: number[]
  mini: number[]
  beat: number
  beats: number
  energy: number
  wave: number[]
  playing: boolean
}

/** A 256-entry ramp interpolated across the stops (0xrrggbb each). */
export function ramp(stops: readonly number[]): Int32Array {
  const out = new Int32Array(256)
  for (let i = 0; i < 256; i++) {
    const t = (i / 255) * (stops.length - 1)
    const k = Math.min(stops.length - 2, Math.floor(t))
    const f = t - k
    const a = stops[k]!
    const b = stops[k + 1]!
    let c = 0
    for (const shift of [16, 8, 0]) {
      const x = (a >> shift) & 255
      const y = (b >> shift) & 255
      c |= (Math.round(x + (y - x) * f) & 255) << shift
    }
    out[i] = c
  }
  return out
}

const luminance = (c: number) => 0.2126 * ((c >> 16) & 255) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255)

/** Album's 4 stops: k-means (k = 4) on the art's pixels, sorted by luminance, saturation ≥ 0.45. */
export function albumStops(rgba: Uint8Array): number[] {
  const n = rgba.length >> 2
  if (!n) return ALBUM_FALLBACK
  const points: [number, number, number][] = []
  for (let i = 0; i < n; i++) if (rgba[i * 4 + 3]! >= 128) points.push([rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!])
  if (points.length < 4) return ALBUM_FALLBACK
  // Start from luminance quartiles: deterministic, and spread across dark to light.
  const sorted = points.slice().sort((a, b) => luminance((a[0] << 16) | (a[1] << 8) | a[2]) - luminance((b[0] << 16) | (b[1] << 8) | b[2]))
  const centers = [0.125, 0.375, 0.625, 0.875].map((q) => sorted[Math.floor(q * (sorted.length - 1))]!.slice() as [number, number, number])
  const assign = new Uint8Array(points.length)
  for (let iteration = 0; iteration < 10; iteration++) {
    for (let p = 0; p < points.length; p++) {
      let best = 0
      let bestD = Infinity
      for (let c = 0; c < 4; c++) {
        const d = (points[p]![0] - centers[c]![0]) ** 2 + (points[p]![1] - centers[c]![1]) ** 2 + (points[p]![2] - centers[c]![2]) ** 2
        if (d < bestD) {
          bestD = d
          best = c
        }
      }
      assign[p] = best
    }
    const sums = Array.from({ length: 4 }, () => [0, 0, 0, 0])
    for (let p = 0; p < points.length; p++) {
      const s = sums[assign[p]!]!
      s[0]! += points[p]![0]
      s[1]! += points[p]![1]
      s[2]! += points[p]![2]
      s[3]!++
    }
    for (let c = 0; c < 4; c++) if (sums[c]![3]) centers[c] = [sums[c]![0]! / sums[c]![3]!, sums[c]![1]! / sums[c]![3]!, sums[c]![2]! / sums[c]![3]!]
  }
  return centers
    .map(([r, g, b]) => {
      const [h, s, l] = rgbToHsl(r, g, b)
      return hslToRgb(h, Math.max(s, 0.45), l)
    })
    .sort((a, b) => luminance(a) - luminance(b))
}

/** The palette on screen: a ramp that crossfades to the next over 600 ms, ease-out cubic. */
export class Palette {
  current: Int32Array = ramp(ALBUM_FALLBACK)
  private from: Int32Array = this.current.slice()
  private to: Int32Array = this.current.slice()
  private started = -Infinity

  set(target: Int32Array, now: number): void {
    this.from = this.current.slice()
    this.to = target
    this.started = now
  }

  /** Moves the crossfade to `now` (ms); true while it's still moving. */
  update(now: number): boolean {
    const t = Math.min(1, (now - this.started) / 600)
    const e = 1 - Math.pow(1 - t, 3)
    for (let i = 0; i < 256; i++) {
      const a = this.from[i]!
      const b = this.to[i]!
      let c = 0
      for (const shift of [16, 8, 0]) {
        const x = (a >> shift) & 255
        const y = (b >> shift) & 255
        c |= (Math.round(x + (y - x) * e) & 255) << shift
      }
      this.current[i] = c
    }
    return t < 1
  }
}

/** Bar width and count for an area `columns` wide. */
export function barLayout(columns: number): { width: number; count: number } {
  const width = columns >= 120 ? 2 : 1
  return { width, count: Math.min(64, Math.max(16, Math.floor((columns - 1) / (width + 1)))) }
}

const EIGHTHS = [0x20, 0x2581, 0x2582, 0x2583, 0x2584, 0x2585, 0x2586, 0x2587, 0x2588]

function scale(c: number, k: number): number {
  const r = Math.min(255, ((c >> 16) & 255) * k)
  const g = Math.min(255, ((c >> 8) & 255) * k)
  const b = Math.min(255, (c & 255) * k)
  return (r << 16) | (g << 8) | b
}

function mixInt(a: number, b: number, t: number): number {
  let c = 0
  for (const shift of [16, 8, 0]) {
    const x = (a >> shift) & 255
    const y = (b >> shift) & 255
    c |= (Math.round(x + (y - x) * t) & 255) << shift
  }
  return c
}

/**
 * Fills the rect with its background in the same packed style the drawing uses: packed colors
 * keep 32 levels a channel, so cells drawn over an exact background would show as boxes.
 */
export function clearPacked(frame: Frame, rect: Rect, bgAt: (y: number) => number): void {
  for (let r = 0; r < rect.rows; r++) {
    const style = frame.styles.rgb(bgAt(rect.y + r), bgAt(rect.y + r))
    for (let c = 0; c < rect.columns; c++) setCell(frame.cells, rect.x + c, rect.y + r, 0x20, style)
  }
}

/** Bars: full blocks and an eighth-block top, dark at the bottom, bright at the top, a peak cap. */
export function drawBars(frame: Frame, rect: Rect, vis: VisFrame, pal: Int32Array, bgAt: (y: number) => number): void {
  const { width, count } = barLayout(rect.columns)
  const n = Math.min(count, vis.bands.length)
  if (!n || rect.rows < 2) return
  clearPacked(frame, rect, bgAt)
  const maxH = rect.rows - 1
  const bottom = rect.y + rect.rows
  const total = n * (width + 1) - 1
  const x0 = rect.x + Math.floor((rect.columns - total) / 2)
  const cells = frame.cells
  const styles = frame.styles
  for (let b = 0; b < n; b++) {
    const h = Math.max(0, Math.min(1, vis.bands[b]!)) * maxH
    const full = Math.floor(h)
    const eighth = Math.round((h - full) * 8)
    const x = x0 + b * (width + 1)
    for (let r = 0; r < full; r++) {
      const y = bottom - 1 - r
      const style = styles.rgb(pal[Math.min(255, Math.floor(60 + (195 * r) / maxH))]!, bgAt(y))
      for (let dx = 0; dx < width; dx++) setCell(cells, x + dx, y, 0x2588, style)
    }
    let top = full
    if (eighth > 0 && full < maxH) {
      const y = bottom - 1 - full
      const style = styles.rgb(pal[Math.min(255, Math.floor(60 + (195 * full) / maxH))]!, bgAt(y))
      for (let dx = 0; dx < width; dx++) setCell(cells, x + dx, y, EIGHTHS[eighth]!, style)
      top++
    }
    const peak = Math.round(Math.max(0, Math.min(1, vis.peaks[b] ?? 0)) * maxH)
    const capRow = Math.max(top, peak)
    if (capRow <= maxH && (peak > 0 || top > 0)) {
      const y = bottom - 1 - capRow
      const style = styles.rgb(pal[255]!, bgAt(y))
      for (let dx = 0; dx < width; dx++) setCell(cells, x + dx, y, 0x2594, style)
    }
  }
}

const BRAILLE = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
]

/** The scope's last frames, newest first, as dot heights: what the trail is drawn from. */
export class ScopeTrail {
  frames: Float32Array[] = []
  private last: VisFrame | null = null
  private size = ""

  push(vis: VisFrame, rect: Rect): void {
    const size = `${rect.columns}x${rect.rows}`
    if (size !== this.size) {
      this.frames = []
      this.size = size
    }
    if (vis === this.last) return
    this.last = vis
    const points = rect.columns * 2
    const ys = new Float32Array(points)
    const mid = rect.rows / 2
    const amp = rect.rows * 0.42 * (1.2 + 0.6 * vis.beat)
    for (let i = 0; i < points; i++) {
      const w = vis.wave.length ? vis.wave[Math.floor((i * vis.wave.length) / points)]! : 0
      ys[i] = mid + w * amp
    }
    this.frames.unshift(ys)
    if (this.frames.length > 7) this.frames.pop()
  }

  clear(): void {
    this.frames = []
    this.last = null
  }
}

/** Scope: a braille line of the waveform, with the 6 frames before it as a fading trail. */
export function drawScope(frame: Frame, rect: Rect, trail: ScopeTrail, pal: Int32Array, bgAt: (y: number) => number): void {
  const cols = rect.columns
  const rows = rect.rows
  clearPacked(frame, rect, bgAt)
  const bits = new Uint8Array(cols * rows)
  const newest = new Int8Array(cols * rows).fill(-1)
  const dotRows = rows * 4
  for (let t = trail.frames.length - 1; t >= 0; t--) {
    const ys = trail.frames[t]!
    for (let i = 0; i < ys.length; i++) {
      const y0 = ys[i]!
      const y1 = ys[Math.min(ys.length - 1, i + 1)]!
      const lo = Math.max(0, Math.floor(Math.min(y0, y1) * 4))
      const hi = Math.min(dotRows - 1, Math.floor(Math.max(y0, y1) * 4))
      const cx = i >> 1
      const dx = i & 1
      for (let dy = lo; dy <= hi; dy++) {
        const at = (dy >> 2) * cols + cx
        bits[at]! |= BRAILLE[dy & 3]![dx]!
        newest[at] = t
      }
    }
  }
  const cells = frame.cells
  const styles = frame.styles
  for (let r = 0; r < rows; r++) {
    const y = rect.y + r
    const bg = bgAt(y)
    for (let c = 0; c < cols; c++) {
      const at = r * cols + c
      if (!bits[at]) continue
      const t = newest[at]!
      const base = pal[Math.max(40, 255 - 30 * t)]!
      const color = t === 0 ? base : mixInt(base, bg, t / 7)
      setCell(cells, rect.x + c, y, 0x2800 + bits[at]!, styles.rgb(color, bg))
    }
  }
}

/** Plasma's phase, kept between frames. */
export class PlasmaState {
  phase = 0
  private distances = new Float32Array(0)
  private size = ""

  distance(cols: number, rows: number): Float32Array {
    const size = `${cols}x${rows}`
    if (size !== this.size) {
      this.size = size
      const ph = rows * 2
      this.distances = new Float32Array(cols * ph)
      const cx = cols / 2
      const cy = rows
      for (let y = 0; y < ph; y++) for (let x = 0; x < cols; x++) this.distances[y * cols + x] = Math.hypot(x - cx, y - cy)
    }
    return this.distances
  }
}

/** Plasma: a demoscene plasma in half blocks, its speed and brightness driven by the music. */
export function drawPlasma(frame: Frame, rect: Rect, vis: VisFrame, pal: Int32Array, state: PlasmaState, dt: number): void {
  if (vis.playing) state.phase += dt * (0.6 + 3.2 * vis.energy)
  const p = state.phase
  const cols = rect.columns
  const rows = rect.rows
  const distances = state.distance(cols, rows)
  const flash = vis.beat * 0.25
  const bands = vis.bands
  const last = Math.max(0, Math.min(23, bands.length - 1))
  const cells = frame.cells
  const styles = frame.styles
  const shade = (x: number, y: number) => {
    const d = distances[y * cols + x]!
    const v = Math.sin(x * 0.11 + p) + Math.sin(y * 0.17 + 1.3 * p) + Math.sin((x + y) * 0.08 + 0.7 * p) + Math.sin(d * 0.16 - 2 * p)
    let idx = Math.floor(((v + 4) / 8 * 2 + 0.12 * p) * 255) % 510
    if (idx < 0) idx += 510
    if (idx > 255) idx = 510 - idx
    const bf = (x / cols) * last
    const bi = Math.floor(bf)
    const lo = bands[bi] ?? 0
    const hi = bands[Math.min(last, bi + 1)] ?? lo
    const band = lo + (hi - lo) * (bf - bi)
    return scale(pal[idx]!, 0.5 + 0.45 * band + flash)
  }
  for (let r = 0; r < rows; r++) {
    for (let x = 0; x < cols; x++) {
      setCell(cells, rect.x + x, rect.y + r, 0x2580, styles.rgb(shade(x, r * 2), shade(x, r * 2 + 1)))
    }
  }
}

/** The player bar's 16-band spectrum: one row of eighth blocks. */
export function drawMini(frame: Frame, x: number, y: number, mini: readonly number[], color: number, bg: number): void {
  const style = frame.styles.rgb(color, bg)
  for (let i = 0; i < 16; i++) {
    const v = Math.max(0, Math.min(1, mini[i] ?? 0))
    setCell(frame.cells, x + i, y, EIGHTHS[Math.round(v * 8)]!, style)
  }
}
