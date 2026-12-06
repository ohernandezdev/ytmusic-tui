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
}

/** The knob's cell for a value. */
export const knobAt = (w: number, value: number) => Math.round(Math.max(0, Math.min(1, value)) * Math.max(0, w - 1))

/** §6.7 horizontal slider (progress, volume). Hover: knob bold; Active: preview over the knob; Disabled: no knob. */
export function slider(ctx: Ctx, x: number, y: number, w: number, p: SliderProps): void {
  const { cv, tk } = ctx
  const s = p.state ?? "normal"
  if (w <= 0) return
  const k = knobAt(w, p.value)
  for (let i = 0; i < w; i++) {
    const fg = s === "disabled" ? tk.disabled : i < k ? tk.accent : tk.rule
    cv.cell(x + i, y, 0x2501, fg, tk.panel)
  }
  if (s !== "disabled") cv.cell(x + k, y, 0x25cf, tk.accent, tk.panel, s === "hover" || s === "active" ? BOLD : 0)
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
  const rows = Math.max(1, Math.min(2, h))
  for (let i = 0; i < w; i++) {
    const level = p.levels.length ? Math.max(0, Math.min(1, p.levels[Math.floor((i * p.levels.length) / w)] ?? 0)) : 0
    const eighths = Math.round(level * rows * 8)
    for (let r = 0; r < rows; r++) {
      const cy = y + rows - 1 - r
      const inRow = Math.max(0, Math.min(8, eighths - r * 8))
      if (s === "disabled") cv.cell(x + i, cy, r === 0 ? 0x2581 : 0x20, tk.disabled, tk.panel)
      else if (inRow === 0) cv.cell(x + i, cy, r === 0 ? 0x2581 : 0x20, tk.rule, tk.panel)
      else cv.cell(x + i, cy, EIGHTHS[inRow - 1]!, tk.accent, tk.panel)
    }
  }
}
