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
      // Distinct from Active (accent on the green tint): a neutral raise with the icon in text.
      return { line: tk.accent, fill: tk.raise, fg: tk.text, bold: true }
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
  if (ctx.pixImage && ctx.iconMask && p.big && ctx.cv.inClip({ x, y, w, h })) {
    // E7 / E11 where images show: the whole button as one image: a continuous rounded outline,
    // the fill reaching it, the icon optically centered at about half the height.
    const big = p.big
    // Null while the icon's mask renders (the cells below meanwhile; the image once it's ready).
    const image = ctx.pixImage(`button|${big}|${w}x${h}|${s.line},${s.fill},${s.fg},${bg}|${p.blank ? 1 : 0}`, w, h, (pw, ph) => {
      const isz = Math.round(ph * (primary ? 0.42 : 0.5))
      const mask = p.blank ? null : ctx.iconMask!(big, isz, isz)
      if (!p.blank && !mask) return null
      return buttonPixels(pw, ph, { line: s.line, fill: s.fill, fg: s.fg, outer: bg, mask, iconSize: isz })
    })
    if (image) {
      ctx.cv.fill(x, y, w, h, 0x20, s.fg, bg)
      ctx.cv.images.push({ x, y, w, h, image })
      ctx.cv.iconSlots.push({ x: x + 1, y: y + 1, w: w - 2, h: h - 2 })
      hit(ctx, { x, y, w, h }, state === "disabled" ? undefined : p.on)
      return
    }
  }
  box(ctx, { x, y, w, h }, s.line, bg)
  ctx.cv.fill(x + 1, y + 1, w - 2, h - 2, 0x20, s.fg, s.fill)
  // The outline's straight edges on the fill: no dark ring between the outline and the fill.
  for (let i = x + 1; i < x + w - 1; i++) {
    ctx.cv.cell(i, y, ctx.cv.ch[y * ctx.cv.cols + i]!, s.line, s.fill)
    ctx.cv.cell(i, y + h - 1, ctx.cv.ch[(y + h - 1) * ctx.cv.cols + i]!, s.line, s.fill)
  }
  for (let j = y + 1; j < y + h - 1; j++) {
    ctx.cv.cell(x, j, ctx.cv.ch[j * ctx.cv.cols + x]!, s.line, s.fill)
    ctx.cv.cell(x + w - 1, j, ctx.cv.ch[j * ctx.cv.cols + x + w - 1]!, s.line, s.fill)
  }
  // E11: the primary's icon about half its inner area (4×2 in 10×5), clear padding around it.
  const size = primary ? "lg" : "sm"
  const [iw, ih] = size === "lg" ? [4, 2] : [2, 1]
  if (!p.blank) pixelIcon(ctx, x + Math.floor((w - iw) / 2), y + Math.floor((h - ih) / 2), { name: p.big!, size, fg: s.fg, bg: s.fill })
  hit(ctx, { x, y, w, h }, state === "disabled" ? undefined : p.on)
}

/** §6.1: 5×3, `╭───╮ │ ▶ │ ╰───╯`; with `big`, 8×4 around a 4×2 icon (§17 at the ref's size). */
export function iconButton(ctx: Ctx, x: number, y: number, p: ButtonProps): void {
  if (p.big) boxedPixel(ctx, x, y, 7, 3, p, false)
  else boxed(ctx, x, y, 5, p, false)
}

export interface PrimaryProps extends ButtonProps {
  /** C10: while a track loads the icon blinks at 4 Hz (125/125 ms). */
  loading?: boolean
}

/** §6.1 primary (play/pause): 7×3, its Normal outline in `accent`; with `big`, 10×5 around a 6×3 icon. */
export function primaryButton(ctx: Ctx, x: number, y: number, p: PrimaryProps): void {
  const blinkOff = p.loading && Math.floor(ctx.now / 125) % 2 === 1
  if (p.big) boxedPixel(ctx, x, y, 10, 4, { ...p, blank: blinkOff }, true)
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

/**
 * An icon button's pixels: a rounded rectangle (radius a quarter of the height) with a continuous
 * outline about 2 px wide, the fill up to it, and the icon mask centered in `fg`. Anti-aliased.
 */
export function buttonPixels(w: number, h: number, o: { line: number; fill: number; fg: number; outer: number; mask: Uint8Array | null; iconSize: number }): Uint8Array {
  const out = new Uint8Array(w * h * 4)
  const rgb = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255]
  const L = rgb(o.line)
  const F = rgb(o.fill)
  const G = rgb(o.fg)
  const O = rgb(o.outer)
  const r = Math.min(w, h) * 0.26
  const lw = Math.max(3, Math.round(h * 0.035))
  const ix = Math.round((w - o.iconSize) / 2)
  const iy = Math.round((h - o.iconSize) / 2)
  const mix = (a: number[], b: number[], t: number) => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t]
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const x = px + 0.5
      const y = py + 0.5
      // Signed distance to the rounded rectangle inset by half the line.
      const half = lw / 2 + 0.5
      const qx = Math.abs(x - w / 2) - (w / 2 - r - half)
      const qy = Math.abs(y - h / 2) - (h / 2 - r - half)
      const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
      const inside = Math.max(0, Math.min(1, 0.5 - d))
      const onLine = Math.max(0, Math.min(1, lw / 2 + 0.5 - Math.abs(d)))
      let c = mix(O, F, inside)
      c = mix(c, L, onLine)
      const mx = px - ix
      const my = py - iy
      if (o.mask && mx >= 0 && my >= 0 && mx < o.iconSize && my < o.iconSize) c = mix(c, G, (o.mask[my * o.iconSize + mx]! / 255) * inside)
      const i = (py * w + px) * 4
      out[i] = c[0]!
      out[i + 1] = c[1]!
      out[i + 2] = c[2]!
      out[i + 3] = 255
    }
  }
  return out
}
