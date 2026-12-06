/** §6.9 keycaps and the hint bar (§11.3: drop from the left; `/` and `?` always last). */
import { BOLD, box, type Ctx, hit, type OnHit, type State, width } from "./core.ts"

export interface KeycapProps {
  key: string
  state?: State
  on?: OnHit
  bg?: number
}

/** §6.9 1-row keycap `▐Espacio▌`: fill `raise`, text `accent`. Hover bold; Active `accent` fill; Disabled `disabled`. */
export function keycap(ctx: Ctx, x: number, y: number, p: KeycapProps): number {
  const { cv, tk } = ctx
  const s = p.state ?? "normal"
  const bg = p.bg ?? tk.panel
  // E17: a tinted cap (active-fill) with the key in accent; a terminal row can't hold a full outline.
  // Owner rule: no solid accent block outside the active tab pill; a press raises the cap.
  const fill = s === "hover" || s === "active" ? tk.raise : tk.activeFill
  const fg = s === "disabled" ? tk.disabled : tk.accent
  let cx = cv.put(x, y, "▐", fill, bg)
  cx = cv.put(cx, y, p.key, fg, fill, s === "hover" || s === "active" ? BOLD : 0)
  cx = cv.put(cx, y, "▌", fill, bg)
  hit(ctx, { x, y, w: cx - x, h: 1 }, s === "disabled" ? undefined : p.on)
  return cx - x
}

/** §6.9 3-row keycap `╭──────╮ │Espacio│ ╰──────╯`. */
export function keycapTall(ctx: Ctx, x: number, y: number, p: KeycapProps): number {
  const { cv, tk } = ctx
  const s = p.state ?? "normal"
  const bg = p.bg ?? tk.panel
  const w = width(p.key) + 2
  const line = s === "disabled" ? tk.disabled : s === "hover" || s === "active" ? tk.accent : tk.accentDim
  box(ctx, { x, y, w, h: 3 }, line, bg)
  const fill = s === "active" ? tk.activeFill : bg
  cv.put(x + 1, y + 1, p.key, s === "disabled" ? tk.disabled : tk.accent, fill, s === "hover" || s === "active" ? BOLD : 0)
  hit(ctx, { x, y, w, h: 3 }, s === "disabled" ? undefined : p.on)
  return w
}

export const keycapWidth = (key: string) => width(key) + 2

export interface Hint {
  key: string
  desc: string
  on?: OnHit
  /** The fix of a fault: drawn first, in its color. */
  fault?: boolean
}

/**
 * The hint bar row: `keycap desc` groups 3 spaces apart. When they don't fit, groups drop from the
 * left, except the last `keep` (§11.3: `/ Buscar` and `? Ayuda`) and fault fixes.
 */
export function hintBar(ctx: Ctx, x: number, y: number, w: number, hints: Hint[], keep = 2, bg?: number): void {
  const { cv, tk } = ctx
  const back = bg ?? tk.panel
  const size = (h: Hint) => keycapWidth(h.key) + 1 + width(h.desc)
  const shown = hints.slice()
  const total = () => shown.reduce((s, h) => s + size(h), 0) + Math.max(0, shown.length - 1) * 3
  while (shown.length && total() > w) {
    const drop = shown.findIndex((h, i) => !h.fault && i < shown.length - keep)
    if (drop < 0) {
      shown.shift()
      continue
    }
    shown.splice(drop, 1)
  }
  cv.fill(x, y, w, 1, 0x20, tk.text2, back)
  // E17: the groups spread across the full width (space-between), never left-packed.
  const used = shown.reduce((s2, h) => s2 + size(h), 0)
  const gaps = Math.max(1, shown.length - 1)
  const gap = shown.length > 1 ? Math.max(3, Math.floor((w - used) / gaps)) : 0
  let cx = x
  for (const h of shown) {
    if (cx + size(h) > x + w) break
    cx += keycap(ctx, cx, y, { key: h.key, on: h.on, bg: back })
    cx = cv.put(cx + 1, y, h.desc, h.fault ? tk.warn : tk.text2, back)
    cx += gap
  }
}

/**
 * E17 outlined keycap for the hint panel: `▕ Espacio ▏` on the text row, its top (▁) in the row
 * above and its bottom (▔) in the row below, so the outline hugs the key like the reference's
 * rounded caps. The caller draws the rows above and below (they share the panel's frame lines).
 * Outline accent-dim (accent on hover/active), key in accent. Its width: the key + 4.
 */
export function outlinedKeycap(ctx: Ctx, x: number, y: number, p: KeycapProps): number {
  const { cv, tk } = ctx
  const s = p.state ?? "normal"
  const bg = p.bg ?? tk.panel
  const line = s === "disabled" ? tk.disabled : s === "hover" || s === "active" ? tk.accent : tk.accentDim
  const fg = s === "disabled" ? tk.disabled : tk.accent
  let cx = cv.put(x, y, "▕", line, bg)
  cx = cv.put(cx, y, ` ${p.key} `, fg, bg, s === "hover" || s === "active" ? BOLD : 0)
  cx = cv.put(cx, y, "▏", line, bg)
  // Top and bottom edges over the inner cells: one cell holds both the panel's line and the cap's.
  for (let i = x + 1; i < cx - 1; i++) {
    cv.cell(i, y - 1, 0x1fb80, line, bg)
    cv.cell(i, y + 1, 0x1fb80, line, bg)
  }
  hit(ctx, { x, y: y - 1, w: cx - x, h: 3 }, s === "disabled" ? undefined : p.on)
  return cx - x
}

/**
 * E17 keycap panel (3 rows): with octant-capable terminals a frame of one-eighth lines on the
 * cells' outer edges and outlined keycaps on the middle row, the groups spread across the width;
 * elsewhere the §5 frame around a §11.3 hint bar.
 */
export function hintPanel(ctx: Ctx, r: { x: number; y: number; w: number; h: number }, hints: Hint[], keep = 2): void {
  const { cv, tk } = ctx
  if (!ctx.octants || r.h < 3) {
    box(ctx, r, tk.frame, tk.bg)
    cv.fill(r.x + 1, r.y + 1, r.w - 2, r.h - 2, 0x20, tk.text, tk.panel)
    hintBar(ctx, r.x + 2, r.y + 1, r.w - 4, hints, keep)
    return
  }
  const { x, y, w } = r
  const c = tk.frame
  cv.fill(x, y, w, 3, 0x20, tk.text, tk.panel)
  cv.cell(x, y, 0x1fb7d, c, tk.bg)
  cv.cell(x + w - 1, y, 0x1fb7e, c, tk.bg)
  cv.cell(x, y + 2, 0x1fb7c, c, tk.bg)
  cv.cell(x + w - 1, y + 2, 0x1fb7f, c, tk.bg)
  for (let i = x + 1; i < x + w - 1; i++) {
    cv.cell(i, y, 0x2594, c, tk.panel)
    cv.cell(i, y + 2, 0x2581, c, tk.panel)
  }
  cv.cell(x, y + 1, 0x258f, c, tk.panel)
  cv.cell(x + w - 1, y + 1, 0x2595, c, tk.panel)
  // The groups on the middle row.
  const inner = { x: x + 2, w: w - 4 }
  const size = (h: Hint) => width(h.key) + 4 + 1 + width(h.desc)
  const shown = hints.slice()
  const total = () => shown.reduce((s, h) => s + size(h), 0) + Math.max(0, shown.length - 1) * 3
  while (shown.length && total() > inner.w) {
    const drop = shown.findIndex((h, i) => !h.fault && i < shown.length - keep)
    shown.splice(drop < 0 ? 0 : drop, 1)
  }
  const used = shown.reduce((s2, h) => s2 + size(h), 0)
  const gap = shown.length > 1 ? Math.max(3, Math.floor((inner.w - used) / (shown.length - 1))) : 0
  let cx = inner.x
  for (const h of shown) {
    if (cx + size(h) > inner.x + inner.w) break
    cx += outlinedKeycap(ctx, cx, y + 1, { key: h.key, on: h.on, bg: tk.panel })
    cx = cv.put(cx + 1, y + 1, h.desc, h.fault ? tk.warn : tk.text2, tk.panel)
    cx += gap
  }
}
