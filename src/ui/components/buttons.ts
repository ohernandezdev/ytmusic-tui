/** §6.1 icon button, primary button; §6.2 bare icon, toggle, heart; §6.3 text button / pill. */
import { solidHeartsOnly } from "../glyphs.ts"
import { BOLD, box, type Ctx, ellipsize, hit, hov, type IconName, type OnHit, type State, width } from "./core.ts"
import { mix } from "../tokens.ts"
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

/**
 * §6.1 colors, as the reference draws them: Normal a dim control outline around the panel (no
 * fill: the reference's interiors are transparent) with the icon in accent; Hover the outline in
 * accent over the active-fill tint; Active (pressed) a step brighter; Disabled only when truly
 * unavailable. The primary (play/pause): a glowing accent outline around a near-black tint with
 * a light icon (E11); hover the active-fill tint; Active (pressed) the solid accent with on-accent
 * icon (the reference's design-system strip).
 */
export function iconButtonStyle(ctx: Ctx, state: State, primary = false): { line: number; fill: number; fg: number; bold: boolean } {
  const tk = ctx.tk
  const light = mix(tk.text, tk.accent, 0.3)
  switch (state) {
    case "normal":
      return primary ? { line: tk.accent, fill: mix(tk.panel, tk.accent, 0.06), fg: light, bold: true } : { line: tk.control, fill: tk.panel, fg: tk.accent, bold: false }
    case "hover":
      return { line: tk.accent, fill: primary ? mix(tk.panel, tk.accent, 0.24) : tk.activeFill, fg: primary ? light : tk.accent, bold: true }
    case "active":
      return primary ? { line: tk.accent, fill: tk.accent, fg: tk.onAccent, bold: true } : { line: tk.accent, fill: mix(tk.activeFill, tk.accent, 0.16), fg: tk.accent, bold: true }
    case "disabled":
      return { line: tk.disabled, fill: tk.panel, fg: tk.disabled, bold: false }
  }
}

/** A toggled-on button (liked) looks like any other: only its icon fills (the caller picks it). */
function styleOf(ctx: Ctx, state: State, primary: boolean, _toggled?: boolean): ReturnType<typeof iconButtonStyle> {
  return iconButtonStyle(ctx, state, primary)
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

/** The cells an icon button takes: 6×2 as an image (about 1.5:1 in pixels), 7×3 as glyphs. */
export function iconButtonSize(ctx: Ctx): [number, number] {
  return ctx.pixImage && ctx.iconMask ? [6, 2] : ctx.controls === "chip" ? [7, 1] : [7, 3]
}

/** Bold, full-ink glyphs for the controls where there are no images. */
const BUTTON_GLYPHS: Partial<Record<string, string>> = { heart: "♡", heartFull: "♥", add: "＋", more: "•••", dots3: "•••", pause: "▐▐", play: "▶" }

/** A w×h button (§6.1 states) with an icon centered in it: one image, or the glyph forms. */
function boxedPixel(ctx: Ctx, x: number, y: number, w: number, h: number, p: ButtonProps & { blank?: boolean }, primary: boolean): void {
  const state = hov(ctx, { x, y, w, h }, p.state)
  const s = styleOf(ctx, state, primary, p.toggled)
  const bg = p.bg ?? ctx.tk.panel
  if (ctx.pixImage && ctx.iconMask && p.big && ctx.cv.inClip({ x, y, w, h })) {
    // The owner's spec where images show: radius 20 % of the height, a 2 px outline, the fill up
    // to it, the icon in a box 40 % of the width by 50 % of the height drawn with a 2 px stroke.
    // The reference's glyphs: ⋯ as square dots, + with long arms.
    const big = p.big === "more" ? "dots3" : p.big === "add" ? "plusBig" : p.big
    const image = ctx.pixImage(`button2|${big}|${w}x${h}|${s.line},${s.fill},${s.fg},${bg}|${p.blank ? 1 : 0}`, w, h, (pw, ph) => {
      // The icon fills a box 40 % of the width (the reference's heart; the + 35 %), at most 60 % of
      // the height, the same ratio at every cell size.
      // The compact primary (7×3, Tablet under 26 rows: QA r3 visual H1) keeps its icon the row's
      // biggest: half its width, 60 % of its height.
      const compact = primary && h < 4
      const isz = Math.round(compact ? Math.min(pw * 0.5, ph * 0.6) : Math.min(pw * (big === "plusBig" ? 0.35 : 0.4), ph * (primary ? 0.42 : 0.6)))
      // A 2-screen-px stroke: the image is at twice the screen's pixels, the icon spans all of isz.
      const stroke = Math.round(((4 * 24) / isz) * 100) / 100
      const mask = p.blank ? null : ctx.iconMask!(big, isz, isz, stroke, 1)
      if (!p.blank && !mask) return null
      // E11: the primary's outline glows (a soft accent-dim halo around it).
      return buttonPixels(pw, ph, { line: s.line, fill: s.fill, fg: s.fg, outer: bg, mask, iconSize: isz, glow: primary && state !== "disabled" ? ctx.tk.accentDim : undefined })
    })
    if (image) {
      ctx.cv.fill(x, y, w, h, 0x20, s.fg, bg)
      ctx.cv.images.push({ x, y, w, h, image })
      ctx.cv.frame({ x, y, w, h }, "button")
      ctx.cv.iconSlots.push({ x: x + 1, y, w: w - 2, h })
      hit(ctx, { x, y, w, h }, state === "disabled" ? undefined : p.on)
      return
    }
  }
  // The fullwidth ＋ (heavier) only where wedges show the font draws such blocks itself; else +.
  const glyph = (p.big === "add" && !ctx.wedges ? "+" : p.big && BUTTON_GLYPHS[p.big]) || p.icon
  if (!primary && ctx.controls === "chip") {
    // Chip: the fill between half-block caps, the glyph centered (Textual / lipgloss style).
    const cy = y + Math.floor(h / 2)
    ctx.cv.put(x, cy, "▐", s.fill, bg)
    ctx.cv.fill(x + 1, cy, w - 2, 1, 0x20, s.fg, s.fill)
    ctx.cv.put(x + w - 1, cy, "▌", s.fill, bg)
    if (!p.blank) ctx.cv.put(x + 1 + Math.floor((w - 2 - width(glyph)) / 2), cy, glyph, s.fg, s.fill, BOLD)
    hit(ctx, { x, y, w, h }, state === "disabled" ? undefined : p.on)
    return
  }
  // Without images (VTE, Terminal.app, iTerm2 < 3.5…): a rounded single-line box like every
  // frame (§5, §6.1 `╭───╮`; QA r3 M9: the eighth-block edges drew square boxes), the fill inside
  // it; the glyph on the middle row (exactly centered: buttons are 3 rows), the primary's two
  // solid bars on its middle rows.
  ctx.cv.fill(x, y, w, h, 0x20, s.fg, bg)
  ctx.cv.fill(x + 1, y + 1, w - 2, h - 2, 0x20, s.fg, s.fill)
  box({ ...ctx, frames: "light" }, { x, y, w, h }, s.line, bg)
  if (!p.blank) {
    if (primary && h < 4 && (p.big === "pause" || p.big === "play")) {
      // The compact primary: its one inner row, the bars or the triangle at full cell height.
      ctx.cv.put(x + Math.floor((w - 3) / 2), y + 1, p.big === "pause" ? "█ █" : " ▶ ", s.fg, s.fill, BOLD)
    } else if (primary && (p.big === "pause" || p.big === "play")) {
      const mid = y + Math.floor((h - 2) / 2)
      for (let r = 0; r < 2; r++) {
        // Full blocks join with no seam in every terminal that draws them itself.
        if (p.big === "pause") ctx.cv.put(x + Math.floor((w - 4) / 2), mid + r, "█  █", s.fg, s.fill)
        // No wedges (Terminal.app, iTerm2: no font has them): one bold triangle.
        else if (!ctx.wedges) {
          if (r === 0) ctx.cv.put(x + Math.floor((w - 1) / 2), y + Math.floor((h - 1) / 2), "▶", s.fg, s.fill, BOLD)
        } else ctx.cv.put(x + Math.floor((w - 4) / 2), mid + r, r ? "\u{1FB5E}\u{1FB5C}\u{1FB58}" : "\u{1FB4D}\u{1FB51}\u{1FB3D}", s.fg, s.fill)
      }
    } else if (primary) pixelIcon(ctx, x + Math.floor((w - 4) / 2), y + Math.floor((h - 2) / 2), { name: p.big!, size: "lg", fg: s.fg, bg: s.fill })
    else {
      // R3: where ♡ draws as ♥ (Windows' fonts), the not-liked heart is the gray one.
      const fg = p.big === "heart" && state === "normal" && solidHeartsOnly(ctx.glyphs) ? ctx.tk.text3 : s.fg
      ctx.cv.put(x + 1 + Math.floor((w - 2 - width(glyph)) / 2), y + Math.floor(h / 2), glyph, fg, s.fill, BOLD)
    }
  }
  hit(ctx, { x, y, w, h }, state === "disabled" ? undefined : p.on)
}

/** §6.1 icon button: with `big`, the spec'd button (6×2 image or 7×3 glyph forms); else 5×3 glyph box. */
export function iconButton(ctx: Ctx, x: number, y: number, p: ButtonProps): void {
  if (p.big) {
    const [w, h] = iconButtonSize(ctx)
    boxedPixel(ctx, x, y, w, h, p, false)
  } else boxed(ctx, x, y, 5, p, false)
}

export interface PrimaryProps extends ButtonProps {
  /** C10: while a track loads the icon blinks at 4 Hz (125/125 ms). */
  loading?: boolean
  /** With `big`: its cells (10×4 by default; 7×3 for Tablet under 26 rows). */
  size?: [number, number]
}

/** §6.1 primary (play/pause): 7×3, its Normal outline in `accent`; with `big`, 10×5 around a 6×3 icon. */
export function primaryButton(ctx: Ctx, x: number, y: number, p: PrimaryProps): void {
  const blinkOff = p.loading && Math.floor(ctx.now / 125) % 2 === 1
  if (p.big) boxedPixel(ctx, x, y, p.size?.[0] ?? 10, p.size?.[1] ?? 4, { ...p, blank: blinkOff }, true)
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
  // The reference's bright accent either way; "on" adds a dot under it (the transport draws it).
  const fg = state === "disabled" ? tk.disabled : tk.accent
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
  /** The big heart's size (the gallery shows it at 4×2). */
  size?: "sm" | "lg"
}

/** §6.2 heart: ♡ `accent-dim` = not liked; ♥ `accent` = liked (also `active`); hover ♡ `accent`. */
export function heart(ctx: Ctx, x: number, y: number, p: HeartProps): number {
  const tk = ctx.tk
  const state = p.state ?? "normal"
  const liked = p.liked || state === "active"
  // R3: where ♡ draws as ♥ (Windows' fonts), "not liked" is the gray one.
  const fg = state === "disabled" ? tk.disabled : liked || state === "hover" ? tk.accent : solidHeartsOnly(ctx.glyphs) && !(p.big && ctx.pixImage) ? tk.text3 : tk.accentDim
  if (p.big) {
    // Hover shows on a tinted tile (E22: clearly not Normal).
    const size = p.size ?? "sm"
    const [hw, hh] = size === "lg" ? [4, 2] : [2, 1]
    // Hover: a rounded tinted tile behind the heart (judging #4: a square tile read as a block).
    if (state === "hover" && ctx.pixImage && ctx.iconMask && ctx.cv.inClip({ x, y, w: hw, h: hh })) {
      const name = liked ? "heartFull" : "heart"
      const bg = p.bg ?? tk.panel
      const image = ctx.pixImage(`hearttile|${name}|${size}|${fg},${tk.activeFill},${bg}`, hw, hh, (pw, ph) => {
        const isz = Math.round(Math.min(pw, ph) * 0.78)
        const mask = ctx.iconMask!(name, isz, isz, 2.2, 1)
        return mask ? buttonPixels(pw, ph, { line: tk.activeFill, fill: tk.activeFill, fg, outer: bg, mask, iconSize: isz }) : null
      })
      if (image) {
        ctx.cv.fill(x, y, hw, hh, 0x20, fg, bg)
        ctx.cv.images.push({ x, y, w: hw, h: hh, image })
        hit(ctx, { x, y, w: hw, h: hh }, p.on)
        return hw
      }
    }
    pixelIcon(ctx, x, y, { name: liked ? "heartFull" : "heart", size, fg, bg: state === "hover" ? tk.activeFill : (p.bg ?? tk.panel) })
    hit(ctx, { x, y, w: hw, h: hh }, state === "disabled" ? undefined : p.on)
    return hw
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
  const fill = state === "hover" ? tk.activeFill : state === "active" ? tk.accent : bg
  const fg = state === "disabled" ? tk.disabled : state === "active" ? tk.onAccent : tk.text
  const iconFg = state === "disabled" ? tk.disabled : state === "active" ? tk.onAccent : tk.accent
  const bold = state === "active" ? BOLD : 0
  const iconText = p.icon ? `${p.icon} ` : ""
  const room = (p.max ?? 999) - 4 - width(iconText)
  const label = ellipsize(p.label, Math.max(1, room))
  const { cv } = ctx
  // Rounded ends where images show (judging #3: the pill read as a square block).
  const cap = (side: "l" | "r") => (fill !== bg && ctx.pixImage && cv.inClip({ x, y, w: 1, h: 1 }) ? ctx.pixImage(`pillcap|${side}|${fill}|${bg}`, 1, 1, (w, h) => capPixels(w, h, fill, bg, side)) : null)
  const capL = cap("l")
  let cx = capL ? (cv.fill(x, y, 1, 1, 0x20, fill, bg), cv.images.push({ x, y, w: 1, h: 1, image: capL }), x + 1) : cv.put(x, y, fill === bg ? " " : "▐", fill, bg)
  cx = cv.put(cx, y, " ", fg, fill)
  if (iconText) cx = cv.put(cx, y, iconText, iconFg, fill, bold)
  cx = cv.put(cx, y, label, fg, fill, bold)
  cx = cv.put(cx, y, " ", fg, fill)
  const capR = cap("r")
  if (capR) {
    cv.fill(cx, y, 1, 1, 0x20, fill, bg)
    cv.images.push({ x: cx, y, w: 1, h: 1, image: capR })
    cx++
  } else cx = cv.put(cx, y, fill === bg ? " " : "▌", fill, bg)
  hit(ctx, { x, y, w: cx - x, h: 1 }, state === "disabled" ? undefined : p.on)
  return cx - x
}

/**
 * A hover tint over a row (judging #6: hovers read as Normal): `fill` from x to x + w - 1 with
 * rounded ends where images show; the caller draws its content over the cells between them.
 */
export function roundedRow(ctx: Ctx, x: number, y: number, w: number, fill: number, bg: number): void {
  const { cv } = ctx
  cv.fill(x, y, w, 1, 0x20, ctx.tk.text, fill)
  if (!ctx.pixImage || w < 3) return
  for (const [side, cx] of [["l", x], ["r", x + w - 1]] as const) {
    if (!cv.inClip({ x: cx, y, w: 1, h: 1 })) continue
    const image = ctx.pixImage(`pillcap|${side}|${fill}|${bg}`, 1, 1, (pw, ph) => capPixels(pw, ph, fill, bg, side))
    if (image) {
      cv.fill(cx, y, 1, 1, 0x20, fill, bg)
      cv.images.push({ x: cx, y, w: 1, h: 1, image })
    }
  }
}

/** The hover tint: between the raised fill and the active one (visible, never the playing row's). */
export const hoverFill = (tk: Ctx["tk"]) => mix(tk.raise, tk.activeFill, 0.6)

/** A pill's rounded end in one cell: the fill with its outer corners rounded, anti-aliased. */
function capPixels(w: number, h: number, fill: number, bg: number, side: "l" | "r"): Uint8Array {
  const out = new Uint8Array(w * h * 4)
  const F = [(fill >> 16) & 255, (fill >> 8) & 255, fill & 255]
  const B = [(bg >> 16) & 255, (bg >> 8) & 255, bg & 255]
  const r = Math.min(w, h * 0.42)
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      // Distance into the rounded end (its straight side at the cell's inner edge).
      const x = side === "l" ? w - (px + 0.5) : px + 0.5
      const y = py + 0.5
      const qx = Math.max(0, x - (w - r))
      const qy = Math.max(0, Math.abs(y - h / 2) - (h / 2 - r))
      const a = Math.max(0, Math.min(1, r + 0.5 - Math.hypot(qx, qy)))
      const i = (py * w + px) * 4
      for (let c = 0; c < 3; c++) out[i + c] = B[c]! + (F[c]! - B[c]!) * a
      out[i + 3] = 255
    }
  }
  return out
}

export const pillWidth = (label: string, icon?: string) => width(label) + 4 + (icon ? width(icon) + 1 : 0)

/**
 * An icon button's pixels: a rounded rectangle (radius 20 % of the height) with a continuous
 * 2 px outline, the fill up to it, and the icon mask centered in `fg`. Anti-aliased.
 */
export function buttonPixels(w: number, h: number, o: { line: number; fill: number; fg: number; outer: number; mask: Uint8Array | null; iconSize: number; glow?: number }): Uint8Array {
  const out = new Uint8Array(w * h * 4)
  const rgb = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255]
  const L = rgb(o.line)
  const F = rgb(o.fill)
  const G = rgb(o.fg)
  const O = rgb(o.outer)
  const GL = o.glow === undefined ? null : rgb(o.glow)
  // The spec: radius 20 % of the height; a 2-screen-px outline (the image is at 2× the pixels).
  // A glow needs room around the shape: it's inset by 3 screen px.
  const inset = GL ? 6 : 0
  const r = (h - 2 * inset) * 0.2
  const lw = 4
  const ix = Math.round((w - o.iconSize) / 2)
  const iy = Math.round((h - o.iconSize) / 2)
  const mix = (a: number[], b: number[], t: number) => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t]
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const x = px + 0.5
      const y = py + 0.5
      // Signed distance to the rounded rectangle inset by half the line, and 2 px more (judging #6:
      // at the image's very edge, the terminal's scaling halved the top line).
      const half = lw / 2 + 2.5 + inset
      const qx = Math.abs(x - w / 2) - (w / 2 - r - half)
      const qy = Math.abs(y - h / 2) - (h / 2 - r - half)
      const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
      const inside = Math.max(0, Math.min(1, 0.5 - d))
      const onLine = Math.max(0, Math.min(1, lw / 2 + 0.5 - Math.abs(d)))
      let c = GL && d > lw / 2 ? mix(O, GL, Math.max(0, 1 - (d - lw / 2) / (inset + 2)) ** 1.6 * 0.75) : O
      // A faint inner glow too, as the reference's lit outline.
      if (GL && d < -lw / 2) c = mix(F, GL, Math.max(0, 1 + (d + lw / 2) / 5) ** 2 * 0.35)
      else c = mix(c, F, inside)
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

export interface TransportItem {
  name: "shuffle" | "prev" | "play" | "pause" | "next" | "repeat"
  state?: State
  on?: OnHit
  /** The play/pause button (accent outline). */
  primary?: boolean
  /** A toggle that is on (shuffle, repeat): its outline and glyph in accent. */
  toggled?: boolean
}

/**
 * The transport where there are no images on a macOS terminal (Terminal.app, iTerm2 < 3.5): five
 * equal rounded 7×3 buttons, one glyph each from what SF Mono or Menlo has, of one weight (the
 * owner's Terminal.app capture: tiny prev/next beside a big pause, odd wide shuffle/repeat).
 * Chosen from captures of 4 variants (odd/tasks/macos-terminals.md): ⇄ and ↻ (as the toasts),
 * ◀◀ ▶▶ heavy like the pause, the pause's bars centered.
 */
export const MAC_TRANSPORT_GLYPHS: Record<TransportItem["name"], string> = { shuffle: "⇄", prev: "◀◀", play: "▶", pause: "▐ ▌", next: "▶▶", repeat: "↻" }

/** Draws the transport row of glyph buttons over `w` cells from (x, y), 3 rows tall. */
export function glyphTransport(ctx: Ctx, x: number, y: number, w: number, items: TransportItem[]): void {
  const tk = ctx.tk
  const bw = 7
  const slot = Math.max(bw + 1, Math.min(Math.floor(w / items.length), 13))
  const x0 = x + Math.max(0, Math.floor((w - slot * items.length) / 2))
  items.forEach((it, i) => {
    const bx = x0 + slot * i + Math.floor((slot - bw) / 2)
    const r = { x: bx, y, w: bw, h: 3 }
    const state = hov(ctx, r, it.state)
    const g = MAC_TRANSPORT_GLYPHS[it.name]
    const s = styleOf(ctx, state, !!it.primary)
    // A toggle that is on: its outline and glyph in accent (the image buttons' "on").
    const line = it.toggled && state === "normal" ? tk.accent : s.line
    ctx.cv.fill(bx, y, bw, 3, 0x20, s.fg, tk.panel)
    ctx.cv.fill(bx + 1, y + 1, bw - 2, 1, 0x20, s.fg, s.fill)
    box({ ...ctx, frames: "light" }, r, line, tk.panel)
    const fg = state === "disabled" ? tk.disabled : it.toggled || it.primary || state !== "normal" ? s.fg : tk.text
    ctx.cv.put(bx + 1 + Math.floor((bw - 2 - width(g)) / 2), y + 1, g, fg, s.fill, BOLD)
    hit(ctx, r, state === "disabled" ? undefined : it.on)
  })
}
