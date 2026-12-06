/** §6.5 nav item (sidebar), rail item (Laptop), bottom nav (Tablet with labels, Mobile icons only). */
import { BOLD, box, type Ctx, ellipsize, hit, hline, hov, type IconName, type OnHit, type State, width } from "./core.ts"
import { pixelIcon } from "./pixel.ts"

export interface NavProps {
  icon: string
  /** §17: a 3×2 pixel icon (2-row items, 7×4 rail boxes, the bottom nav's icon above its label). */
  big?: IconName
  label: string
  state?: State
  on?: OnHit
}

/**
 * §6.5 nav item: icon (2 cells) + 2 spaces + label. Active: inside a rounded `accent` outline over
 * 3 rows, icon and label `accent`. Inactive: `text`; hover: icon `accent`. Returns rows used.
 */
export function navItem(ctx: Ctx, x: number, y: number, w: number, p: NavProps): number {
  const { cv, tk } = ctx
  const bg = tk.panel
  const s = hov(ctx, { x, y, w, h: 1 }, p.state)
  // §17: a 2×1 icon (an image where the terminal shows them) in place of the glyph.
  const glyph = (gx: number, gy: number, fg: number, bold: boolean, on = bg) => (p.big ? pixelIcon(ctx, gx, gy, { name: p.big, size: "sm", fg, bg: on }) : cv.put(gx, gy, p.icon, fg, on, bold ? BOLD : 0))
  if (s === "active") {
    // FIDELITY-SPEC gap 2 / E2: an accent outline over active-fill.
    box(ctx, { x, y, w, h: 3 }, tk.accent, bg)
    cv.fill(x + 1, y + 1, w - 2, 1, 0x20, tk.accent, tk.activeFill)
    glyph(x + 2, y + 1, tk.accent, true, tk.activeFill)
    cv.put(x + 6, y + 1, ellipsize(p.label, w - 8), tk.accent, tk.activeFill, BOLD)
    hit(ctx, { x, y, w, h: 3 }, p.on)
    return 3
  }
  // E2: inactive icons in accent-dim, labels in text.
  const iconFg = s === "disabled" ? tk.disabled : s === "hover" ? tk.accent : tk.accentDim
  const fg = s === "disabled" ? tk.disabled : tk.text
  glyph(x + 2, y, iconFg, false)
  cv.put(x + 6, y, ellipsize(p.label, w - 8), fg, bg)
  hit(ctx, { x, y, w, h: 1 }, s === "disabled" ? undefined : p.on)
  return 1
}

/** §6.5 rail item: a 5×3 box per item; active outlined in `accent`, hover outlined in `accent-dim`. */
export function railItem(ctx: Ctx, x: number, y: number, p: Omit<NavProps, "label">): void {
  const { cv, tk } = ctx
  const bg = tk.panel
  if (p.big) {
    // §17: a 6×3 box around a 2×1 icon; every item boxed (accent-dim), the active one accent.
    const s = hov(ctx, { x, y, w: 6, h: 3 }, p.state)
    box(ctx, { x, y, w: 6, h: 3 }, s === "active" || s === "hover" ? tk.accent : s === "disabled" ? tk.disabled : tk.accentDim, bg)
    const fg = s === "disabled" ? tk.disabled : s === "active" || s === "hover" ? tk.accent : tk.text
    pixelIcon(ctx, x + 2, y + 1, { name: p.big, size: "sm", fg, bg })
    hit(ctx, { x, y, w: 6, h: 3 }, s === "disabled" ? undefined : p.on)
    return
  }
  const s = hov(ctx, { x, y, w: 5, h: 3 }, p.state)
  if (s === "active") box(ctx, { x, y, w: 5, h: 3 }, tk.accent, bg)
  else if (s === "hover") box(ctx, { x, y, w: 5, h: 3 }, tk.accentDim, bg)
  const fg = s === "disabled" ? tk.disabled : s === "active" || s === "hover" ? tk.accent : tk.text
  cv.put(x + 2 - (width(p.icon) > 1 ? 1 : 0), y + 1, p.icon, fg, bg, s === "active" ? BOLD : 0)
  hit(ctx, { x, y, w: 5, h: 3 }, s === "disabled" ? undefined : p.on)
}

/**
 * §8.3 / §8.4 bottom nav, 3 rows: a `rule` line, the items, then (Tablet) a `▔` underline in
 * `accent` under the active one. With `iconsOnly` (Mobile) the active icon is outlined over the 3 rows.
 */
export function bottomNav(ctx: Ctx, x: number, y: number, w: number, items: NavProps[], iconsOnly: boolean): void {
  const { cv, tk } = ctx
  const bg = tk.panel
  const n = items.length
  if (!n) return
  if (!iconsOnly) hline(ctx, x, y, w, 0x2500, tk.rule, bg)
  const slot = Math.floor(w / n)
  items.forEach((item, i) => {
    const s = item.state ?? "normal"
    const sx = x + i * slot
    // §17: a 2×1 icon (an image where shown) before the label, or alone (Mobile).
    const iconW = item.big ? 2 : width(item.icon)
    const label = iconsOnly ? "" : ellipsize(item.label, slot - iconW - 2)
    const tw = iconW + (label ? 1 + width(label) : 0)
    const cx = sx + Math.max(0, Math.floor((slot - tw) / 2))
    const fg = s === "disabled" ? tk.disabled : s === "active" || s === "hover" ? tk.accent : tk.text
    if (iconsOnly && s === "active") box(ctx, { x: cx - 2, y, w: tw + 4, h: 3 }, tk.accent, bg)
    if (item.big) pixelIcon(ctx, cx, y + 1, { name: item.big, size: "sm", fg, bg })
    else cv.put(cx, y + 1, item.icon, fg, bg, s === "active" ? BOLD : 0)
    if (label) cv.put(cx + iconW + 1, y + 1, label, fg, bg, s === "active" ? BOLD : 0)
    if (!iconsOnly && s === "active") hline(ctx, cx, y + 2, tw, 0x2594, tk.accent, bg)
    hit(ctx, { x: sx, y, w: slot, h: 3 }, s === "disabled" ? undefined : item.on)
  })
}
