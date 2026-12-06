/**
 * §17 / §18 pixel icons through the cell image engine: two colors (the icon's on its fill), no
 * dithering; sextants by default, half blocks as the fallback (`ctx.pixels`).
 */
import { barsBitmap, glyphsOf, PIXEL_CELLS, pixelGlyphs, type PixelSize } from "../icons/pixel.ts"
import { type Ctx, hit, icon, type IconName, type OnHit } from "./core.ts"

export interface PixelProps {
  name: IconName | "logo"
  size: PixelSize
  fg: number
  bg: number
  on?: OnHit
}

/** Cells a pixel icon takes. */
export const pixelSize = (size: PixelSize): [number, number] => PIXEL_CELLS[size]

/** Draws a pixel icon at (x, y); its width in cells. */
export function pixelIcon(ctx: Ctx, x: number, y: number, p: PixelProps): number {
  const engine = ctx.pixels ?? "sextant"
  const [w, h] = PIXEL_CELLS[p.size]
  // Tab and status icons in half blocks (2×2 px) lose their shape: the single-cell glyph instead.
  const glyphs = engine === "half" && p.size === "sm" ? null : pixelGlyphs(p.name, p.size, engine)
  if (!glyphs) {
    const g = p.name === "logo" ? "▶" : icon(ctx, p.name)
    ctx.cv.fill(x, y, w, h, 0x20, p.fg, p.bg)
    ctx.cv.put(x, y + Math.floor((h - 1) / 2), g, p.fg, p.bg)
  } else draw(ctx, x, y, glyphs, p.fg, p.bg)
  hit(ctx, { x, y, w, h }, p.on)
  return w
}

/** §18 the playing indicator as a 3×2-cell icon: three bars, heights 0…1. */
export function barsIcon(ctx: Ctx, x: number, y: number, p: { heights: [number, number, number]; fg: number; bg: number }): number {
  const engine = ctx.pixels ?? "sextant"
  const bits = barsBitmap(p.heights, engine === "half" ? 3 : 6, engine === "half" ? 4 : 6)
  draw(ctx, x, y, glyphsOf(bits, engine), p.fg, p.bg)
  return 3
}

function draw(ctx: Ctx, x: number, y: number, glyphs: number[][], fg: number, bg: number): void {
  glyphs.forEach((row, cy) => row.forEach((g, cx) => ctx.cv.cell(x + cx, y + cy, g, fg, bg)))
}
