import { widthOf, truncate } from "tui"

export const BG = "#0E0E10"
export const SURFACE = "#16161A"
export const SURFACE2 = "#222228"
export const BORDER = "#2C2C34"
export const TEXT = "#EDEDF0"
export const TEXT2 = "#A0A0AB"
export const TEXT3 = "#62626E"
export const ACCENT = "#FF3B5C"
export const SUCCESS = "#3DDC97"
export const ERROR = "#FF6B6B"

export const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]
export const INDICATOR = ["▁▃▅", "▃▅▁", "▅▁▃"]

export type Hex = `#${string}`

export function toInt(hex: string): number {
  return parseInt(hex.slice(1), 16)
}

export function toHex(value: number): Hex {
  return `#${(value & 0xffffff).toString(16).padStart(6, "0")}` as Hex
}

/** `a` toward `b` by `t` (0 = a, 1 = b), in RGB. */
export function mix(a: number, b: number, t: number): number {
  const ch = (shift: number) => {
    const x = (a >> shift) & 255
    const y = (b >> shift) & 255
    return Math.round(x + (y - x) * t) & 255
  }
  return (ch(16) << 16) | (ch(8) << 8) | ch(0)
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  return [h / 6, s, l]
}

export function hslToRgb(h: number, s: number, l: number): number {
  const hue = (p: number, q: number, t: number) => {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  let r: number, g: number, b: number
  if (s === 0) r = g = b = l
  else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s
    const p = 2 * l - q
    r = hue(p, q, h + 1 / 3)
    g = hue(p, q, h)
    b = hue(p, q, h - 1 / 3)
  }
  return (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255)
}

/**
 * The accent from album art (RGBA): the most common color among pixels with saturation ≥ 0.35 and
 * lightness 0.25–0.85, then saturation max(s, 0.55) and lightness clamped to 0.58–0.70. "Most
 * common" counts colors in bins of 5 bits a channel and takes the busiest bin's mean. Null when
 * no pixel qualifies.
 */
export function accentFrom(pixels: Uint8Array): number | null {
  const counts = new Map<number, { n: number; r: number; g: number; b: number }>()
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const r = pixels[i]!
    const g = pixels[i + 1]!
    const b = pixels[i + 2]!
    if (pixels[i + 3]! < 128) continue
    const [, s, l] = rgbToHsl(r, g, b)
    if (s < 0.35 || l < 0.25 || l > 0.85) continue
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
    const bin = counts.get(key)
    if (bin) {
      bin.n++
      bin.r += r
      bin.g += g
      bin.b += b
    } else counts.set(key, { n: 1, r, g, b })
  }
  let best: { n: number; r: number; g: number; b: number } | null = null
  for (const bin of counts.values()) if (!best || bin.n > best.n) best = bin
  if (!best) return null
  const [h, s, l] = rgbToHsl(best.r / best.n, best.g / best.n, best.b / best.n)
  return hslToRgb(h, Math.max(s, 0.55), Math.min(0.7, Math.max(0.58, l)))
}

/** `m:ss`, or `h:mm:ss` from an hour. */
export function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds || 0))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`
}

/** Text cut to `width` cells, ending in `…` when cut. */
export function fit(value: string, width: number): string {
  if (width <= 0) return ""
  return widthOf(value) <= width ? value : truncate(value, width)
}

/** Text cut or padded to exactly `width` cells. */
export function pad(value: string, width: number, align: "left" | "right" = "left"): string {
  const cut = fit(value, width)
  const space = " ".repeat(Math.max(0, width - widthOf(cut)))
  return align === "right" ? space + cut : cut + space
}
