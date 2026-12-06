/**
 * §9 covers: a cell image (half / sextant / octant) with rounded corners (§5: each corner cell
 * overdrawn with a quadrant in `panel`) and, from 12 cols, a 1-cell `text-2` rounded outline.
 * Without art (or disabled): an empty rounded outline in `disabled` (§11.4, §11.5).
 */
import { mix } from "../tokens.ts"
import type { Image } from "tui"
import type { CellImage } from "../image.ts"
import { box, type Ctx, hit, type OnHit, type Rect, type State } from "./core.ts"

export interface CoverProps {
  /** The rendered cells, sized to the image area (see coverImageRect). */
  image?: CellImage | null
  /** §9.1 a sharp image (kitty graphics protocol), drawn by the terminal itself. */
  sharp?: Image | null
  state?: State
  on?: OnHit
}

/** Where the image goes inside a cover rect: inset 1 when the outline shows (≥ 12 cols). */
export function coverImageRect(r: Rect): Rect {
  return r.w >= 12 && r.h >= 3 ? { x: r.x + 1, y: r.y + 1, w: r.w - 2, h: r.h - 2 } : r
}

export function cover(ctx: Ctx, r: Rect, p: CoverProps): void {
  const { cv, tk } = ctx
  const state = p.state ?? "normal"
  const outlined = r.w >= 12 && r.h >= 3
  if (p.sharp && state !== "disabled") {
    const inner = coverImageRect(r)
    cv.fill(inner.x, inner.y, inner.w, inner.h, 0x20, tk.text, tk.panel)
    cv.images.push({ x: inner.x, y: inner.y, w: inner.w, h: inner.h, image: p.sharp })
    // QA: a lighter, round outline (thin arcs join cleanly at the corners).
    if (r.w >= 12 && r.h >= 3) box({ ...ctx, frames: ctx.frames === "pixel" ? "pixel" : "light" }, r, state === "hover" || state === "active" ? tk.accent : mix(tk.text, tk.panel, 0.3), tk.panel)
    hit(ctx, r, p.on)
    return
  }
  if (!p.image || state === "disabled") {
    cv.fill(r.x, r.y, r.w, r.h, 0x20, tk.text, tk.panel)
    if (r.w >= 2 && r.h >= 2) box(ctx, r, tk.disabled, tk.panel)
    else cv.fill(r.x, r.y, r.w, r.h, 0x2591, tk.disabled, tk.panel)
    return
  }
  const inner = coverImageRect(r)
  const img = p.image
  for (let y = 0; y < Math.min(inner.h, img.h); y++) {
    for (let x = 0; x < Math.min(inner.w, img.w); x++) {
      const i = y * img.w + x
      cv.cell(inner.x + x, inner.y + y, img.ch[i]!, img.fg[i]!, img.bg[i]!)
    }
  }
  // Rounded corners: the corner pixel is cut by a quadrant in `panel` over the cell's color.
  // §15.5: only images ≥ 6 cols wide; thumbnails keep square corners.
  if (inner.w >= 6 && inner.h >= 2) {
    const corner = (x: number, y: number, glyph: number) => {
      const i = (y - inner.y) * img.w + (x - inner.x)
      cv.cell(x, y, glyph, tk.panel, img.bg[i] ?? tk.panel)
    }
    corner(inner.x, inner.y, 0x2598)
    corner(inner.x + inner.w - 1, inner.y, 0x259d)
    corner(inner.x, inner.y + inner.h - 1, 0x2596)
    corner(inner.x + inner.w - 1, inner.y + inner.h - 1, 0x2597)
  }
  if (outlined) box(ctx, r, state === "hover" || state === "active" ? tk.accent : tk.text2, tk.panel)
  hit(ctx, r, p.on)
}
