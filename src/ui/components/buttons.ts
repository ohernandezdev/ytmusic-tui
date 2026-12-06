/** §6.1 icon button, primary button; §6.2 bare icon, toggle, heart; §6.3 text button / pill. */
import { BOLD, box, type Ctx, ellipsize, hit, hov, type IconName, type OnHit, type State, width } from "./core.ts"
import { pixelIcon } from "./pixel.ts"

export interface ButtonProps {
  icon: string
  /** §17: the pixel icon to draw instead of the glyph (bigger container). */
  big?: IconName
  state?: State
  on?: OnHit
  bg?: number
  /**
   * A toggle that is on (liked): the outline goes accent and the icon changes, the
   * button is never filled (owner rule, ref E7/E11/E16).
   */
  toggled?: boolean
}

/** §6.1 colors: outline, interior fill, icon, icon bold. */
export function iconButtonStyle(ctx: Ctx, state: State, primary = false): { line: number; fill: number; fg: number; bold: boolean } {
  const tk = ctx.tk
  switch (state) {
    case "normal":
      return { line: primary ? tk.accent : tk.accentDim, fill: tk.panel, fg: tk.accent, bold: false }
    case "hover":
      return { line: tk.accent, fill: tk.raise, fg: tk.accent, bold: true }
    case "active":
      // FIDELITY-SPEC gap 2: active = an accent outline over active-fill, the icon in accent.
      return { line: tk.accent, fill: tk.activeFill, fg: tk.accent, bold: true }
    case "disabled":
      return { line: tk.disabled, fill: tk.panel, fg: tk.disabled, bold: false }
  }
}

/** A toggled-on button keeps the panel fill: only its outline (accent) and icon say it is on. */
function styleOf(ctx: Ctx, state: State, primary: boolean, toggled?: boolean): ReturnType<typeof iconButtonStyle> {
  const s = iconButtonStyle(ctx, state, primary)
  if (toggled && state === "normal") return { ...s, line: ctx.tk.accent, fg: ctx.tk.accent }
  return s
}

function boxed(ctx: Ctx, x: number, y: number, w: number, p: ButtonProps, primary: boolean): void {
  const state = hov(ctx, { x, y, w, h: 3 }, p.state)
  const s = styleOf(ctx, state, primary, p.toggled)
  const bg = p.bg ?? ctx.tk.panel
  box(ctx, { x, y, w, h: 3 }, s.line, bg)
  ctx.cv.fill(x + 1, y + 1, w - 2, 1, 0x20, s.fg, s.fill)
  const iw = width(p.icon)
  ctx.cv.put(x + 1 + Math.floor((w - 2 - iw) / 2), y + 1, p.icon, s.fg, s.fill, s.bold ? BOLD : 0)
  hit(ctx, { x, y, w, h: 3 }, state === "disabled" ? undefined : p.on)
}

/** A rounded w×h frame (§6.1 states) with a pixel icon in its middle. */
function boxedPixel(ctx: Ctx, x: number, y: number, w: number, h: number, p: ButtonProps & { blank?: boolean }, primary: boolean): void {
  const state = hov(ctx, { x, y, w, h }, p.state)
  const s = styleOf(ctx, state, primary, p.toggled)
  const bg = p.bg ?? ctx.tk.panel
  box(ctx, { x, y, w, h }, s.line, bg)
  ctx.cv.fill(x + 1, y + 1, w - 2, h - 2, 0x20, s.fg, s.fill)
  // E11: the primary's icon about half its inner area (4×2 in 10×5), clear padding around it.
  const size = primary ? "lg" : "sm"
  const [iw, ih] = size === "lg" ? [4, 2] : [2, 1]
  if (!p.blank) pixelIcon(ctx, x + Math.floor((w - iw) / 2), y + Math.floor((h - ih) / 2), { name: p.big!, size, fg: s.fg, bg: s.fill })
  hit(ctx, { x, y, w, h }, state === "disabled" ? undefined : p.on)
}

/** §6.1: 5×3, `╭───╮ │ ▶ │ ╰───╯`; with `big`, 8×4 around a 4×2 icon (§17 at the ref's size). */
export function iconButton(ctx: Ctx, x: number, y: number, p: ButtonProps): void {
  if (p.big) boxedPixel(ctx, x, y, 8, 3, p, false)
  else boxed(ctx, x, y, 5, p, false)
}

export interface PrimaryProps extends ButtonProps {
  /** C10: while a track loads the icon blinks at 4 Hz (125/125 ms). */
  loading?: boolean
}

/** §6.1 primary (play/pause): 7×3, its Normal outline in `accent`; with `big`, 10×5 around a 6×3 icon. */
export function primaryButton(ctx: Ctx, x: number, y: number, p: PrimaryProps): void {
  const blinkOff = p.loading && Math.floor(ctx.now / 125) % 2 === 1
  if (p.big) boxedPixel(ctx, x, y, 10, 5, { ...p, blank: blinkOff }, true)
  else boxed(ctx, x, y, 7, blinkOff ? { ...p, icon: " " } : p, true)
}

export interface BareProps {
  icon: string
  /** §17: a 3×2 pixel icon instead of the glyph (no padding cells; layouts space them). */
  big?: IconName
  state?: State
  on?: OnHit
  bg?: number
}

/** A bare 4×2 icon in `fg`; its width. */
function barePixel(ctx: Ctx, x: number, y: number, p: BareProps, state: State, fg: number): number {
  pixelIcon(ctx, x, y, { name: p.big!, size: "lg", fg, bg: p.bg ?? ctx.tk.panel })
  hit(ctx, { x, y, w: 4, h: 2 }, state === "disabled" ? undefined : p.on)
  return 4
}

/** §6.2 bare icon (⏮ ⏭): the glyph, Normal `text`, Hover `accent`; 1 cell of padding each side. */
export function bareIcon(ctx: Ctx, x: number, y: number, p: BareProps): number {
  const tk = ctx.tk
  const state = hov(ctx, p.big ? { x, y, w: 4, h: 2 } : { x, y, w: width(p.icon) + 2, h: 1 }, p.state)
  const fg = state === "disabled" ? tk.disabled : state === "normal" ? tk.text : tk.accent
  if (p.big) return barePixel(ctx, x, y, p, state, fg)
  const bg = p.bg ?? tk.panel
  const w = width(p.icon)
  ctx.cv.put(x, y, " ", fg, bg)
  ctx.cv.put(x + 1, y, p.icon, fg, bg, state === "hover" ? BOLD : 0)
  ctx.cv.put(x + 1 + w, y, " ", fg, bg)
  hit(ctx, { x, y, w: w + 2, h: 1 }, state === "disabled" ? undefined : p.on)
  return w + 2
}

/**
 * §6.2 toggle (shuffle, repeat): on (`active`) = accent, off = accent-dim (E11: the reference's
 * green controls), hover = accent. The icon changes color, never a filled box (owner rule).
 */
export function toggleIcon(ctx: Ctx, x: number, y: number, p: BareProps): number {
  const tk = ctx.tk
  const state = hov(ctx, p.big ? { x, y, w: 4, h: 2 } : { x, y, w: width(p.icon) + 2, h: 1 }, p.state)
  const fg = state === "disabled" ? tk.disabled : state === "normal" ? tk.accentDim : tk.accent
  if (p.big) return barePixel(ctx, x, y, p, state, fg)
  const bg = p.bg ?? tk.panel
  const w = width(p.icon)
  ctx.cv.put(x, y, " ", fg, bg)
  ctx.cv.put(x + 1, y, p.icon, fg, bg, state === "active" ? BOLD : 0)
  ctx.cv.put(x + 1 + w, y, " ", fg, bg)
  hit(ctx, { x, y, w: w + 2, h: 1 }, state === "disabled" ? undefined : p.on)
  return w + 2
}

export interface HeartProps {
  liked: boolean
  state?: State
  on?: OnHit
  bg?: number
  /** The two glyphs (♡ ♥ or the Nerd Font ones). */
  glyphs: [string, string]
  /** §18: a 2×1 icon heart (tall list rows). */
  big?: boolean
}

/** §6.2 heart: ♡ `accent-dim` = not liked; ♥ `accent` = liked (also `active`); hover ♡ `accent`. */
export function heart(ctx: Ctx, x: number, y: number, p: HeartProps): number {
  const tk = ctx.tk
  const state = p.state ?? "normal"
  const liked = p.liked || state === "active"
  const fg = state === "disabled" ? tk.disabled : liked || state === "hover" ? tk.accent : tk.accentDim
  if (p.big) {
    pixelIcon(ctx, x, y, { name: liked ? "heartFull" : "heart", size: "sm", fg, bg: p.bg ?? tk.panel })
    hit(ctx, { x, y, w: 2, h: 1 }, state === "disabled" ? undefined : p.on)
    return 2
  }
  ctx.cv.put(x, y, liked ? p.glyphs[1] : p.glyphs[0], fg, p.bg ?? tk.panel, state === "hover" ? BOLD : 0)
  hit(ctx, { x, y, w: 1, h: 1 }, state === "disabled" ? undefined : p.on)
  return 1
}

export interface PillProps {
  label: string
  icon?: string
  state?: State
  on?: OnHit
  bg?: number
  /** Max cells, caps included. */
  max?: number
}

/** §6.3 pill: `▐ label ▌`. Normal ghost (no fill; text `text`, icon `accent`), Hover `raise`, Active `accent` + on-accent bold. */
export function pill(ctx: Ctx, x: number, y: number, p: PillProps): number {
  const tk = ctx.tk
  const state = p.on ? hov(ctx, { x, y, w: pillWidth(p.label, p.icon), h: 1 }, p.state) : (p.state ?? "normal")
  const bg = p.bg ?? tk.panel
  const fill = state === "hover" ? tk.raise : state === "active" ? tk.accent : bg
  const fg = state === "disabled" ? tk.disabled : state === "active" ? tk.onAccent : tk.text
  const iconFg = state === "disabled" ? tk.disabled : state === "active" ? tk.onAccent : tk.accent
  const bold = state === "active" ? BOLD : 0
  const iconText = p.icon ? `${p.icon} ` : ""
  const room = (p.max ?? 999) - 4 - width(iconText)
  const label = ellipsize(p.label, Math.max(1, room))
  const { cv } = ctx
  let cx = cv.put(x, y, fill === bg ? " " : "▐", fill, bg)
  cx = cv.put(cx, y, " ", fg, fill)
  if (iconText) cx = cv.put(cx, y, iconText, iconFg, fill, bold)
  cx = cv.put(cx, y, label, fg, fill, bold)
  cx = cv.put(cx, y, " ", fg, fill)
  cx = cv.put(cx, y, fill === bg ? " " : "▌", fill, bg)
  hit(ctx, { x, y, w: cx - x, h: 1 }, state === "disabled" ? undefined : p.on)
  return cx - x
}

export const pillWidth = (label: string, icon?: string) => width(label) + 4 + (icon ? width(icon) + 1 : 0)
