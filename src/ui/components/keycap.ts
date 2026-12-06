/** §6.9 keycaps and the hint bar (§11.3: drop from the left; `/` and `?` always last). */
import { shapeBox } from "./shape.ts"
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
  /** Higher stays longer when the row is short (default 5); the lowest goes first. */
  rank?: number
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

/** An outlined keycap's width: the key + 2 (its sides), + 2 more for a 1-character key. */
export const outlinedKeycapWidth = (key: string) => width(key) + (width(key) <= 1 ? 4 : 2)

/**
 * E17 outlined keycap: a light rounded box over three rows (`╭───╮` / `│key│` / `╰───╯`), like the
 * reference's rounded caps; the side lines sit mid-cell, so a word keeps half a cell of room and a
 * single character gets a space on each side. Outline accent-dim (accent on hover/active), key in
 * accent. Its width: outlinedKeycapWidth.
 */
export function outlinedKeycap(ctx: Ctx, x: number, y: number, p: KeycapProps): number {
  const { cv, tk } = ctx
  const s = p.state ?? "normal"
  const bg = p.bg ?? tk.panel
  const line = s === "disabled" ? tk.disabled : s === "hover" || s === "active" ? tk.accent : tk.accentDim
  const fg = s === "disabled" ? tk.disabled : tk.accent
  const w = outlinedKeycapWidth(p.key)
  // Rounded corners and a thin line (image slices where shown), the light arcs elsewhere.
  if (!shapeBox(ctx, { x, y: y - 1, w, h: 3 }, { line, fill: bg, outer: bg, insetY: 0.6, round: 0.32 })) box({ ...ctx, frames: "light" }, { x, y: y - 1, w, h: 3 }, line, bg)
  cv.put(x + (w - width(p.key)) / 2, y, p.key, fg, bg, s === "hover" || s === "active" ? BOLD : 0)
  hit(ctx, { x, y: y - 1, w, h: 3 }, s === "disabled" ? undefined : p.on)
  return w
}

/**
 * E17 keycap panel: 5 rows (the §5 frame around three rows: the caps' tops, keys and descriptions,
 * the caps' bottoms) with outlined keycaps, the groups spread across the width; under 5 rows, the
 * frame around a §11.3 hint bar of chips.
 */
export function hintPanel(ctx: Ctx, r: { x: number; y: number; w: number; h: number }, hints: Hint[], keep = 2): void {
  const { cv, tk } = ctx
  box(ctx, r, tk.frame, tk.bg)
  cv.fill(r.x + 1, r.y + 1, r.w - 2, r.h - 2, 0x20, tk.text, tk.panel)
  // The frame's sides on the panel (like every frame: no bg seam inside).
  if (r.h < 5) {
    hintBar(ctx, r.x + 2, r.y + 1, r.w - 4, hints, keep)
    return
  }
  const y = r.y + Math.floor(r.h / 2)
  // Two cells of room inside the frame on both sides: no key or text ever touches it.
  const inner = { x: r.x + 3, w: r.w - 6 }
  const size = (h: Hint) => outlinedKeycapWidth(h.key) + 1 + width(h.desc)
  const shown = hints.slice()
  const total = () => shown.reduce((s, h) => s + size(h), 0) + Math.max(0, shown.length - 1) * 2
  while (shown.length && total() > inner.w) {
    // The lowest rank goes first (Playlist, then Navegar), never a fault's fix or the last `keep`.
    let drop = -1
    shown.forEach((h, i) => {
      if (h.fault || i >= shown.length - keep) return
      if (drop < 0 || (h.rank ?? 5) < (shown[drop]!.rank ?? 5)) drop = i
    })
    shown.splice(drop < 0 ? 0 : drop, 1)
  }
  const used = shown.reduce((s2, h) => s2 + size(h), 0)
  const gap = shown.length > 1 ? Math.max(2, Math.floor((inner.w - used) / (shown.length - 1))) : 0
  let cx = inner.x
  for (const h of shown) {
    if (cx + size(h) > inner.x + inner.w) break
    cx += outlinedKeycap(ctx, cx, y, { key: h.key, on: h.on, bg: tk.panel })
    // E17: the descriptions in text (the reference's white).
    cx = cv.put(cx + 1, y, h.desc, h.fault ? tk.warn : tk.text, tk.panel)
    cx += gap
  }
}
