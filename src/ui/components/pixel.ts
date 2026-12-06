/**
 * §17 / §18 icons at their sizes, matched to the reference: a line icon drawn as an image where the
 * terminal shows images (`ctx.iconImage`: kitty graphics), square in pixels and centered in its
 * cells; elsewhere the single-cell §7 glyph centered in the same cells (the layout doesn't move).
 */
import { BOLD, type Ctx, hit, icon, type IconName, type OnHit, width } from "./core.ts"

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
  else if (p.size !== "sm" && bigGlyph(ctx, x, y, w, h, p)) {
    // Drawn from block glyphs.
  } else {
    // A text glyph wider than its cells ("((·))") gives way to a one-cell one.
    let g = p.name === "logo" ? "▶" : icon(ctx, p.name)
    if (width(g) > w) g = p.name === "radio" ? "◉" : [...g][0]!
    ctx.cv.put(x + Math.max(0, Math.floor((w - width(g)) / 2)), y + Math.floor((h - 1) / 2), g, p.fg, p.bg)
  }
  hit(ctx, { x, y, w, h }, p.on)
  return w
}

/**
 * Multi-cell glyph icons for the big controls where there are no images (owner-approved study,
 * docs/screens/ghostty/glyph-study-ptyxis-xterm.png): 4×2 cells. Wedge-block triangles where the
 * terminal draws them itself (VTE, foot, WezTerm, kitty, Ghostty); heavy box-drawn shuffle and
 * repeat everywhere, so the transport row reads as one set.
 */
const WEDGE_ICONS: Partial<Record<string, [string, string]>> = {
  play: [" \u{1FB4D}\u{1FB51}\u{1FB3D}", " \u{1FB5E}\u{1FB5C}\u{1FB58}"],
  pause: ["▐▌▐▌", "▐▌▐▌"],
  prev: ["▐\u{1FB48}\u{1FB46}\u{1FB42}", "▐\u{1FB63}\u{1FB67}\u{1FB53}"],
  next: ["\u{1FB4D}\u{1FB51}\u{1FB3D}▌", "\u{1FB5E}\u{1FB5C}\u{1FB58}▌"],
}
const BOX_ICONS: Partial<Record<string, [string, string]>> = {
  // Sextant middle-third bars: the weight of the wedge prev/next beside them.
  shuffle: ["🬋🬋🬋▶", "◀🬋🬋🬋"],
  repeat: ["▗🬋🬋▶", "◀🬋🬋▘"],
}
/** Heavier one-row glyphs (B) for terminals that draw wedges from fonts. */
const BOLD_GLYPHS: Partial<Record<string, string>> = { play: "▶", pause: "▐▐", prev: "▐◀", next: "▶▌" }

function bigGlyph(ctx: Ctx, x: number, y: number, w: number, h: number, p: PixelProps): boolean {
  const rows = BOX_ICONS[p.name] ?? (ctx.wedges ? WEDGE_ICONS[p.name] : undefined)
  const top = y + Math.floor((h - 2) / 2)
  if (rows && h >= 2 && w >= 4) {
    const ox = x + Math.floor((w - 4) / 2)
    ctx.cv.put(ox, top, rows[0], p.fg, p.bg, BOLD)
    ctx.cv.put(ox, top + 1, rows[1], p.fg, p.bg, BOLD)
    return true
  }
  const g = BOLD_GLYPHS[p.name]
  if (!g || width(g) > w) return false
  ctx.cv.put(x + Math.floor((w - width(g)) / 2), y + Math.floor((h - 1) / 2), g, p.fg, p.bg, BOLD)
  return true
}
