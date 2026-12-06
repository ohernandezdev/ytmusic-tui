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
  if (p.thick) {
    // The middle third of each cell (sextants), the ends rounded to half a cell.
    for (let i = 0; i < w; i++) {
      const fg = s === "disabled" ? tk.disabled : i < k ? tk.accent : tk.progressTrack
      // Sextant masks: 12 = the middle row; 8 / 4 = its right / left half (the rounded ends).
      const ch = i === 0 ? 0x1fb07 : i === w - 1 ? 0x1fb03 : 0x1fb0b
      cv.cell(x + i, y, ch, fg, tk.panel)
    }
    if (s !== "disabled") {
      // The glow: the cells beside the knob in accent-dim.
      if (k < w - 1) cv.cell(x + k + 1, y, 0x1fb0b, tk.accentDim, tk.panel)
      cv.cell(x + k, y, 0x25cf, tk.accent, tk.panel, BOLD)
    }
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
  const n = p.levels.length
  let peak = 0
  for (let k = 0; k < n; k++) peak = Math.max(peak, p.levels[k] ?? 0)
  const scale = 1 / Math.max(0.25, peak)
  const steps = rows * 3
  for (let i = 0; i < w; i++) {
    const raw = n ? Math.max(0, Math.min(1, (p.levels[Math.floor((i * n) / w)] ?? 0) * scale)) : 0
    const level = Math.round(raw * steps)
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
