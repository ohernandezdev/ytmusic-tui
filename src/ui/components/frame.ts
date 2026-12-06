/**
 * §5 frames: rounded single lines, `accent-dim` (focused: `accent`), the title on the top border
 * as `╭─ ▐▌ Reproduciendo ahora ─…─╮`; only the focused frame's title is `accent` (C6). The inside
 * is filled with `panel`. Also the §5 separator.
 */
import { BOLD, box, type Ctx, ellipsize, hit, hline, type OnHit, type Rect, type State, width } from "./core.ts"

export interface FrameProps {
  title?: string
  icon?: string
  state?: State
  /** Clicking the title (e.g. to focus the panel). */
  on?: OnHit
  /** Leave the inside as it is (an overlay draws over content). */
  noFill?: boolean
}

/** Draws a frame; the inner content rect: inside the border, 2 cols of padding each side (§2). */
export function frame(ctx: Ctx, r: Rect, p: FrameProps = {}): Rect {
  const { cv, tk } = ctx
  const state = p.state ?? "normal"
  // FIDELITY-SPEC gap 3: panel frames in the muted `frame` color; the focused one in accent.
  const line = state === "disabled" ? tk.disabled : state === "hover" || state === "active" ? tk.accent : tk.frame
  if (!p.noFill) cv.fill(r.x, r.y, r.w, r.h, 0x20, tk.text, tk.panel)
  box(ctx, r, line, tk.bg)
  if (r.h >= 2) {
    // The border's own cells sit on bg; the corners look rounded against it.
    const vt = ctx.frames === "light" ? 0x2502 : 0x2503
    for (let y = r.y + 1; y < r.y + r.h - 1; y++) {
      cv.cell(r.x, y, vt, line, tk.panel)
      cv.cell(r.x + r.w - 1, y, vt, line, tk.panel)
    }
  }
  if (p.title && r.w >= 8) {
    const titleFg = state === "disabled" ? tk.disabled : state === "hover" || state === "active" ? tk.accent : tk.text2
    const iconText = p.icon && r.w >= 12 ? `${p.icon} ` : ""
    const title = ellipsize(p.title, r.w - 6 - width(iconText))
    const start = r.x + 2
    let x = cv.put(start, r.y, " ", line, tk.bg)
    x = cv.put(x, r.y, iconText, titleFg, tk.bg, BOLD)
    x = cv.put(x, r.y, title, titleFg, tk.bg, BOLD)
    cv.put(x, r.y, " ", line, tk.bg)
    const label = iconText + title
    hit(ctx, { x: r.x + 2, y: r.y, w: width(label) + 2, h: 1 }, p.on)
  }
  return { x: r.x + 3, y: r.y + 1, w: Math.max(0, r.w - 6), h: Math.max(0, r.h - 2) }
}

/** §5 separator: `─` in `rule`. */
export function separator(ctx: Ctx, x: number, y: number, w: number, bg?: number): void {
  hline(ctx, x, y, w, 0x2500, ctx.tk.rule, bg ?? ctx.tk.panel)
}

/** FIDELITY-SPEC §1: the window shell, a rounded `frame`-colored outline around the whole screen on `bg`. */
export function shellFrame(ctx: Ctx, r: Rect): void {
  ctx.cv.fill(r.x, r.y, r.w, r.h, 0x20, ctx.tk.text, ctx.tk.bg)
  box(ctx, r, ctx.tk.frame, ctx.tk.bg)
}
