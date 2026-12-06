/**
 * §17 / §18 icons at their sizes, matched to the reference: a line icon drawn as an image where the
 * terminal shows images (`ctx.iconImage`: kitty graphics), square in pixels and centered in its
 * cells; elsewhere the single-cell §7 glyph centered in the same cells (the layout doesn't move).
 */
import { type Ctx, hit, icon, type IconName, type OnHit, width } from "./core.ts"

/** Sizes in cells (square in pixels: a cell is about twice as tall as wide). */
export type IconSize = "sm" | "lg" | "xl"
export const ICON_CELLS: Record<IconSize, [number, number]> = { sm: [2, 1], lg: [4, 2], xl: [6, 3] }

export interface PixelProps {
  name: IconName | "logo"
  size: IconSize
  fg: number
  bg: number
  on?: OnHit
}

/** Draws an icon at (x, y); its width in cells. */
export function pixelIcon(ctx: Ctx, x: number, y: number, p: PixelProps): number {
  const [w, h] = ICON_CELLS[p.size]
  ctx.cv.fill(x, y, w, h, 0x20, p.fg, p.bg)
  if (ctx.cv.inClip({ x, y, w, h })) ctx.cv.iconSlots.push({ x, y, w, h })
  const image = ctx.cv.inClip({ x, y, w, h }) ? (ctx.iconImage?.(p.name, w, h, p.fg, p.bg) ?? null) : null
  if (image) ctx.cv.images.push({ x, y, w, h, image })
  else {
    // A text glyph wider than its cells ("((·))") gives way to a one-cell one.
    let g = p.name === "logo" ? "▶" : icon(ctx, p.name)
    if (width(g) > w) g = p.name === "radio" ? "◉" : [...g][0]!
    ctx.cv.put(x + Math.max(0, Math.floor((w - width(g)) / 2)), y + Math.floor((h - 1) / 2), g, p.fg, p.bg)
  }
  hit(ctx, { x, y, w, h }, p.on)
  return w
}
