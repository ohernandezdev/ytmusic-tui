/** §6.5 nav item (sidebar), rail item (Laptop), bottom nav (Tablet with labels, Mobile icons only). */
import { BOLD, box, type Ctx, ellipsize, hit, hline, hov, type IconName, type OnHit, type State, width } from "./core.ts"
import { hoverFill, roundedRow } from "./buttons.ts"
import { pixelIcon } from "./pixel.ts"
import { shapeBox } from "./shape.ts"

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
    // The fill reaches the rounded outline on every side (image slices where shown).
    shapeBox(ctx, { x, y, w, h: 3 }, { line: tk.accent, fill: tk.activeFill, outer: bg, round: 0.28 })
    glyph(x + 2, y + 1, tk.accent, true, tk.activeFill)
    cv.put(x + 5, y + 1, ellipsize(p.label, w - 7), tk.accent, tk.activeFill, BOLD)
    hit(ctx, { x, y, w, h: 3 }, p.on)
    return 3
  }
  // E2: inactive icons in accent (the reference's bright line icons), labels in text. Hover: the
  // row tinted (raise), as a track row's.
  const iconFg = s === "disabled" ? tk.disabled : tk.accent
  const fg = s === "disabled" ? tk.disabled : tk.text
  const on = s === "hover" ? hoverFill(tk) : bg
  if (s === "hover") roundedRow(ctx, x + 1, y, w - 2, on, bg)
  glyph(x + 2, y, iconFg, false, on)
  cv.put(x + 5, y, ellipsize(p.label, w - 7), fg, on)
  hit(ctx, { x, y, w, h: 1 }, s === "disabled" ? undefined : p.on)
  return 1
}

/** §6.5 rail item: a 5×3 box per item; active outlined in `accent`, hover outlined in `accent-dim`. */
export function railItem(ctx: Ctx, x: number, y: number, p: Omit<NavProps, "label">): void {
  const { cv, tk } = ctx
  const bg = tk.panel
  if (p.big) {
    // E19: a 6×3 slot around a 2×1 icon; only the active one boxed (accent over active-fill),
    // hover accent-dim, the rest bare icons in accent (the reference's rail).
    // E19: an 8×4 box around a 4×2 icon (the reference's rail icons are about twice the text),
    // with the §17 safe cell on each side of the icon.
    const s = hov(ctx, { x, y, w: 8, h: 4 }, p.state)
    const fill = s === "active" ? tk.activeFill : bg
    if (s === "active" || s === "hover") {
      // Judging #4: the fill reaches the rounded outline (no inner tile), image slices where shown.
      if (!shapeBox(ctx, { x, y, w: 8, h: 4 }, { line: s === "active" ? tk.accent : tk.accentDim, fill, outer: bg, round: 0.22 })) {
        box(ctx, { x, y, w: 8, h: 4 }, s === "active" ? tk.accent : tk.accentDim, bg)
        cv.fill(x + 1, y + 1, 6, 2, 0x20, tk.text, fill)
      }
    }
    const fg = s === "disabled" ? tk.disabled : tk.accent
    pixelIcon(ctx, x + 2, y + 1, { name: p.big, size: "lg", fg, bg: fill })
    hit(ctx, { x, y, w: 8, h: 4 }, s === "disabled" ? undefined : p.on)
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
export function bottomNav(ctx: Ctx, x: number, y: number, w: number, items: NavProps[], iconsOnly: boolean, stacked = false): void {
  const { cv, tk } = ctx
  const bg = tk.panel
  const n = items.length
  if (!n) return
  if (stacked) return stackedNav(ctx, x, y, w, items)
  hline(ctx, x, y, w, 0x2500, tk.rule, bg)
  const slot = Math.floor(w / n)
  if (iconsOnly) {
    // E21: 4×2 icons under a rule; the active one on the tint with an accent underline.
    items.forEach((item, i) => {
      const sx = x + i * slot
      const s = hov(ctx, { x: sx, y: y + 1, w: slot, h: 3 }, item.state)
      // E21 (judging #4): the inactive icons in accent too (the reference's).
      const fg = s === "disabled" ? tk.disabled : tk.accent
      const fill = s === "active" ? tk.activeFill : bg
      const bw = Math.min(slot - 1, 8)
      const bx = sx + Math.floor((slot - bw) / 2)
      if (s === "active") cv.fill(bx, y + 1, bw, 2, 0x20, fg, fill)
      if (item.big) pixelIcon(ctx, sx + Math.floor((slot - 4) / 2), y + 1, { name: item.big, size: "lg", fg, bg: fill })
      else cv.put(sx + Math.floor((slot - width(item.icon)) / 2), y + 1, item.icon, fg, fill, s === "active" ? BOLD : 0)
      if (s === "active") hline(ctx, bx, y + 3, bw, 0x2594, tk.accent, bg)
      hit(ctx, { x: sx, y: y + 1, w: slot, h: 3 }, s === "disabled" ? undefined : item.on)
    })
    return
  }
  items.forEach((item, i) => {
    const s = item.state ?? "normal"
    const sx = x + i * slot
    // §17: a 2×1 icon (an image where shown) before the label.
    const iconW = item.big ? 2 : width(item.icon)
    const label = ellipsize(item.label, slot - iconW - 2)
    const tw = iconW + (label ? 1 + width(label) : 0)
    const cx = sx + Math.max(0, Math.floor((slot - tw) / 2))
    const fg = s === "disabled" ? tk.disabled : s === "active" || s === "hover" ? tk.accent : tk.text
    if (item.big) pixelIcon(ctx, cx, y + 1, { name: item.big, size: "sm", fg, bg })
    else cv.put(cx, y + 1, item.icon, fg, bg, s === "active" ? BOLD : 0)
    if (label) cv.put(cx + iconW + 1, y + 1, label, fg, bg, s === "active" ? BOLD : 0)
    if (s === "active") hline(ctx, cx, y + 2, tw, 0x2594, tk.accent, bg)
    hit(ctx, { x: sx, y, w: slot, h: 3 }, s === "disabled" ? undefined : item.on)
  })
}

/**
 * The nav on one row (Mobile when the player needs the height): each item's glyph and label,
 * the active one in accent on the active-fill tint.
 */
export function navLine(ctx: Ctx, x: number, y: number, w: number, items: NavProps[]): void {
  const { cv, tk } = ctx
  const n = items.length
  if (!n) return
  const slot = Math.floor(w / n)
  items.forEach((item, i) => {
    const sx = x + i * slot
    const s = hov(ctx, { x: sx, y, w: slot, h: 1 }, item.state)
    const fg = s === "disabled" ? tk.disabled : s === "active" || s === "hover" ? tk.accent : tk.text2
    const fill = s === "active" ? tk.activeFill : tk.panel
    cv.fill(sx, y, slot, 1, 0x20, fg, fill)
    const label = ellipsize(item.label, Math.max(0, slot - width(item.icon) - 3))
    const text = label ? `${item.icon} ${label}` : item.icon
    cv.put(sx + Math.max(0, Math.floor((slot - width(text)) / 2)), y, text, fg, fill, s === "active" ? BOLD : 0)
    hit(ctx, { x: sx, y, w: slot, h: 1 }, s === "disabled" ? undefined : item.on)
  })
}

/**
 * E20 Tablet bottom nav, 4 rows: a `rule` line, then per item a 2×1 icon above its label; the
 * active item on an active-fill tint with an accent `▔` underline.
 */
function stackedNav(ctx: Ctx, x: number, y: number, w: number, items: NavProps[]): void {
  const { cv, tk } = ctx
  const bg = tk.panel
  hline(ctx, x, y, w, 0x2500, tk.rule, bg)
  const slot = Math.floor(w / items.length)
  items.forEach((item, i) => {
    const sx = x + i * slot
    const s = hov(ctx, { x: sx, y: y + 1, w: slot, h: 4 }, item.state)
    const fg = s === "disabled" ? tk.disabled : s === "active" || s === "hover" ? tk.accent : tk.text
    const label = ellipsize(item.label, slot - 2)
    const lw = width(label)
    const bw = Math.min(slot - 1, Math.max(lw, 4) + 4)
    const bx = sx + Math.floor((slot - bw) / 2)
    const fill = s === "active" ? tk.activeFill : bg
    // E20: a 4×2 icon above the label; the active one on the tint with an accent underline.
    if (s === "active") cv.fill(bx, y + 1, bw, 3, 0x20, fg, fill)
    if (item.big) pixelIcon(ctx, sx + Math.floor((slot - 4) / 2), y + 1, { name: item.big, size: "lg", fg, bg: fill })
    else cv.put(sx + Math.floor((slot - width(item.icon)) / 2), y + 2, item.icon, fg, fill, s === "active" ? BOLD : 0)
    cv.put(sx + Math.floor((slot - lw) / 2), y + 3, label, fg, fill, s === "active" ? BOLD : 0)
    if (s === "active") hline(ctx, bx, y + 4, bw, 0x2594, tk.accent, bg)
    hit(ctx, { x: sx, y: y + 1, w: slot, h: 4 }, s === "disabled" ? undefined : item.on)
  })
}
