/**
 * §6.7 progress and sliders: `━` fill in `accent`, `━` track in `rule`, knob `●` in `accent`;
 * a click jumps, a drag scrubs with a preview time over the knob. Also the vertical slider for the
 * EQ panel (§8.9) and the §6.8 waveform strip.
 */
import { BOLD, type Ctx, hit, type OnHit, type State, width } from "./core.ts"

export interface SliderProps {
  /** 0–1. */
  value: number
  state?: State
  /** Shown over the knob while dragging (state `active`), e.g. `2:41`. */
  preview?: string
  on?: OnHit
  /** E10: the progress bar's look: a thick centred band, a dim blue track, a glowing round knob. */
  thick?: boolean
}

/** The knob's cell for a value. */
export const knobAt = (w: number, value: number) => Math.round(Math.max(0, Math.min(1, value)) * Math.max(0, w - 1))

/** §6.7 horizontal slider (progress, volume). Hover: knob bold; Active: preview over the knob; Disabled: no knob. */
export function slider(ctx: Ctx, x: number, y: number, w: number, p: SliderProps): void {
  const { cv, tk } = ctx
  const s = p.state ?? "normal"
  if (w <= 0) return
  const k = knobAt(w, p.value)
  const pix = p.thick && s !== "disabled" ? ctx.pixImage : undefined
  if (pix && cv.inClip({ x, y, w, h: 1 })) {
    // E10 where images show: the whole bar as one image, re-made only when the knob moves half a
    // cell: a slim capsule track (played accent, the rest the bluish track), a round glowing knob.
    const halves = Math.round(Math.max(0, Math.min(1, p.value)) * (w * 2 - 1))
    const colors = [tk.accent, tk.progressTrack, tk.panel, tk.accentDim]
    const image = pix(`progress|${w}|${halves}|${colors.join(",")}`, w, 1, (pw, ph) => progressPixels(pw, ph, (halves + 0.5) / (w * 2), colors))
    if (image) {
      cv.fill(x, y, w, 1, 0x20, tk.text, tk.panel)
      cv.images.push({ x, y, w, h: 1, image })
      if (s === "active" && p.preview && y > 0) {
        const pw = width(p.preview)
        const px = Math.max(x, Math.min(x + w - pw, x + k - Math.floor(pw / 2)))
        cv.put(px, y - 1, p.preview, tk.accent, tk.panel, BOLD)
      }
      hit(ctx, { x, y, w, h: 1 }, p.on, true)
      return
    }
  }
  if (p.thick) {
    // E10: a band half a row thick, centered (octant 3456; the middle-third sextant where the
    // terminal has no octants), and a big round knob (⬤) with an accent-dim glow cell after it.
    const band = ctx.octants ? 0x1cd33 : ctx.sextants === false ? 0x2501 : 0x1fb0b
    for (let i = 0; i < w; i++) {
      const fg = s === "disabled" ? tk.disabled : i < k ? tk.accent : tk.progressTrack
      cv.cell(x + i, y, band, fg, tk.panel)
    }
    // The knob alone (no glow cells: they read as squares beside it).
    if (s !== "disabled") cv.cell(x + k, y, ctx.octants ? 0x2b24 : 0x25cf, tk.accent, tk.panel, BOLD)
  } else {
    for (let i = 0; i < w; i++) {
      const fg = s === "disabled" ? tk.disabled : i < k ? tk.accent : tk.rule
      cv.cell(x + i, y, 0x2501, fg, tk.panel)
    }
    if (s !== "disabled") cv.cell(x + k, y, 0x25cf, tk.accent, tk.panel, s === "hover" || s === "active" ? BOLD : 0)
  }
  if (s === "active" && p.preview && y > 0) {
    const pw = width(p.preview)
    const px = Math.max(x, Math.min(x + w - pw, x + k - Math.floor(pw / 2)))
    cv.put(px, y - 1, p.preview, tk.accent, tk.panel, BOLD)
  }
  hit(ctx, { x, y, w, h: 1 }, s === "disabled" ? undefined : p.on, true)
}

/** §8.9 vertical slider (EQ band), bottom-up: `┃` fill `accent`, track `rule`, knob `●`. */
export function vslider(ctx: Ctx, x: number, y: number, h: number, p: SliderProps): void {
  const { cv, tk } = ctx
  const s = p.state ?? "normal"
  if (h <= 0) return
  const k = knobAt(h, p.value)
  for (let j = 0; j < h; j++) {
    const fromBottom = h - 1 - j
    const fg = s === "disabled" ? tk.disabled : fromBottom < k ? tk.accent : tk.rule
    cv.cell(x, y + j, 0x2503, fg, tk.panel)
  }
  if (s !== "disabled") cv.cell(x, y + h - 1 - k, 0x25cf, tk.accent, tk.panel, s === "hover" || s === "active" ? BOLD : 0)
  if ((s === "hover" || s === "active") && p.preview && y > 0) cv.put(x - Math.floor(width(p.preview) / 2), y - 1, p.preview, tk.accent, tk.panel, BOLD)
  hit(ctx, { x, y, w: 1, h }, s === "disabled" ? undefined : p.on, true)
}

const EIGHTHS = [0x2581, 0x2582, 0x2583, 0x2584, 0x2585, 0x2586, 0x2587, 0x2588]

export interface WaveformProps {
  /** One level per cell, 0–1 (live audio bands). */
  levels: ArrayLike<number>
  state?: State
}

/** §6.8 waveform strip: eighth blocks in `accent`, 1 or 2 rows; silence is `▁` in `rule`. */
export function waveform(ctx: Ctx, x: number, y: number, w: number, h: number, p: WaveformProps): void {
  const { cv, tk } = ctx
  const s = p.state ?? "normal"
  const rows = Math.max(1, Math.min(4, h))
  // E8: one bar a cell in its left half (sextants: 3 levels a row), the right half the gap; the
  // levels scaled to the loudest so the bars fill their rows; silence is a dotted baseline.
  // The reference's dynamics: the bands interpolated across the strip, each bar shaped by a fixed
  // per-column factor (neighbours differ, as in a real waveform), scaled to the loudest bar and
  // curved so a few peaks stand tall over many short bars.
  const n = p.levels.length
  const value = (i: number) => {
    if (!n) return 0
    const f = (i * (n - 1)) / Math.max(1, w - 1)
    const a = Math.floor(f)
    const t = f - a
    const v = (p.levels[a] ?? 0) * (1 - t) + (p.levels[Math.min(n - 1, a + 1)] ?? 0) * t
    return v * COLUMN_SHAPE[i % COLUMN_SHAPE.length]!
  }
  // E8: the levels stretched between the quietest and the loudest bar (about 10:1 and more), then
  // curved: hills and peaks over a dotted baseline where it's quiet.
  let lo = Infinity
  let peak = 0
  for (let i = 0; i < w; i++) {
    peak = Math.max(peak, value(i))
    lo = Math.min(lo, value(i))
  }
  const span = Math.max(0.05, peak - lo)
  const level01 = (i: number) => Math.max(0, Math.min(1, (value(i) - lo) / span)) ** 1.4
  if (ctx.sextants === false) {
    // Fonts without sextants (Terminal.app): eighth-block bars on every other cell, `·` when quiet.
    for (let i = 0; i < w; i++) {
      const raw = level01(i)
      const level = i % 2 || raw < 0.08 ? 0 : Math.max(1, Math.round(raw * rows * 8))
      for (let r = 0; r < rows; r++) {
        const cy = y + rows - 1 - r
        const inRow = Math.max(0, Math.min(8, level - r * 8))
        const fg = s === "disabled" ? tk.disabled : inRow ? tk.accent : tk.accentDim
        cv.cell(x + i, cy, inRow ? EIGHTHS[inRow - 1]! : r === 0 && i % 2 === 0 ? 0xb7 : 0x20, fg, tk.panel)
      }
    }
    return
  }
  const steps = rows * 3
  for (let i = 0; i < w; i++) {
    const raw = level01(i)
    const level = raw < 0.08 ? 0 : Math.max(1, Math.round(raw * steps))
    for (let r = 0; r < rows; r++) {
      const cy = y + rows - 1 - r
      const inRow = Math.max(0, Math.min(3, level - r * 3))
      // Sextant mask, left column only: bit 0 top-left, 2 middle-left, 4 bottom-left.
      let mask = 0
      if (inRow >= 1) mask |= 16
      if (inRow >= 2) mask |= 4
      if (inRow >= 3) mask |= 1
      if (s === "disabled") cv.cell(x + i, cy, r === 0 ? sextantCell(16) : 0x20, tk.disabled, tk.panel)
      else if (!mask) cv.cell(x + i, cy, r === 0 && i % 2 === 0 ? sextantCell(16) : 0x20, tk.accentDim, tk.panel)
      else cv.cell(x + i, cy, sextantCell(mask), tk.accent, tk.panel)
    }
  }
}

/** Fixed per-column factors (a deterministic hash): neighbouring bars of one band differ. */
const COLUMN_SHAPE = Array.from({ length: 61 }, (_, i) => 0.45 + 0.55 * ((((Math.sin(i * 12.9898) * 43758.5453) % 1) + 1) % 1))

/** The sextant glyph for a 6-bit mask (bit 2·row + col). */
function sextantCell(mask: number): number {
  if (mask === 0) return 0x20
  if (mask === 63) return 0x2588
  if (mask === 21) return 0x258c
  if (mask === 42) return 0x2590
  if (mask < 21) return 0x1fb00 + mask - 1
  if (mask < 42) return 0x1fb00 + mask - 2
  return 0x1fb00 + mask - 3
}

/**
 * The progress bar's pixels: a capsule track a third of the height thick, played up to `frac` in
 * the accent and the rest in the track color, a round knob at `frac` with a soft accent-dim glow,
 * on the panel. Anti-aliased (coverage by distance).
 */
export function progressPixels(w: number, h: number, frac: number, colors: number[]): Uint8Array {
  const [accent, track, panel, glow] = colors as [number, number, number, number]
  const out = new Uint8Array(w * h * 4)
  const cy = h / 2
  const th = Math.max(2, h * 0.3) / 2
  const kr = Math.max(3, h * 0.36)
  const kx = Math.max(kr + 1, Math.min(w - kr - 1, frac * w))
  const rgb = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255]
  const P = rgb(panel)
  const A = rgb(accent)
  const T = rgb(track)
  const G = rgb(glow)
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      let c = P
      const x = px + 0.5
      const y = py + 0.5
      // The capsule: the distance to the segment from (th, cy) to (w - th, cy).
      const sx = Math.max(th, Math.min(w - th, x))
      const dTrack = Math.hypot(x - sx, y - cy) - th
      const cover = Math.max(0, Math.min(1, 0.5 - dTrack))
      if (cover > 0) c = mixRgb(c, x < kx ? A : T, cover)
      // The glow and the knob.
      const dk = Math.hypot(x - kx, y - cy)
      const g = Math.max(0, 1 - (dk - kr) / (kr * 0.9))
      if (dk > kr && g > 0) c = mixRgb(c, G, g * 0.55)
      const k = Math.max(0, Math.min(1, kr + 0.5 - dk))
      if (k > 0) c = mixRgb(c, A, k)
      const i = (py * w + px) * 4
      out[i] = c[0]!
      out[i + 1] = c[1]!
      out[i + 2] = c[2]!
      out[i + 3] = 255
    }
  }
  return out
}

function mixRgb(a: number[], b: number[], t: number): number[] {
  return [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t]
}
