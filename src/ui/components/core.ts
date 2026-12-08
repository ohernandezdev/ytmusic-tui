/**
 * What every component shares (DESIGN.md §6): the drawing context, the four states, text fitting
 * (§4: `…`, never mid-word when a boundary is within 3 cells, by cells not code points) and icons (§7).
 * Components are the only code that draws cells; screens compose them (test/screens-lint.test.ts).
 */
import type { GlyphSet } from "../terminal.ts"
import { widthOf } from "tui"
import { BOLD, type Canvas, type Hit } from "../canvas.ts"
import type { Tokens } from "../tokens.ts"
import type { Image } from "tui"
import type { Surface } from "../surface.ts"

export { BOLD }

/** §6: Hover and Focus look the same. */
export type State = "normal" | "hover" | "active" | "disabled"
export const STATES: State[] = ["normal", "hover", "active", "disabled"]

export type IconSet = "nerd" | "unicode"

export interface Ctx {
  cv: Canvas
  tk: Tokens
  icons: IconSet
  /** ms, for what animates (indicator, caret, toast, blink). */
  now: number
  /** Where the pointer is, for hover. */
  pointer?: { x: number; y: number } | null
  /**
   * Frame style (the terminal profile and the Bordes setting): "heavy" (2 px, the reference's;
   * rounded light corners), "light" (1 px, joins everywhere) or "pixel" (one-eighth lines on the
   * cells' outer edges, square corners; octant-capable terminals).
   */
  frames?: "heavy" | "light" | "pixel"
  /** §17: an icon as an image (kitty graphics), `cols`×`rows` cells in `color`; null to draw the glyph. */
  iconImage?: (name: string, cols: number, rows: number, color: number, bg: number) => Image | null
  /**
   * The terminal draws Unicode 16 octants and the one-eighth blocks itself (Ghostty, kitty,
   * WezTerm): the half-row progress band and the outlined keycaps; sextant / chip fallbacks else.
   */
  octants?: boolean
  /** The terminal draws wedge blocks itself: big controls as multi-cell glyph icons. */
  wedges?: boolean
  /** The terminal's font has sextants (default yes); else bars in eighth blocks. */
  sextants?: boolean
  /** "mac": the profile draws only what SF Mono or Menlo has (Terminal.app, iTerm2; src/ui/glyphs.ts). */
  glyphs?: GlyphSet
  /** Controls without images: "tall" (one-eighth frame hugging a tinted row) or "chip" (half-block caps). */
  controls?: "tall" | "chip"
  /**
   * An image drawn in process (kitty/sixel terminals): `key` names its look; `draw` fills RGBA
   * at w×h px (twice the cells' pixels). Cached by key; null where images aren't shown.
   */
  pixImage?: (key: string, cols: number, rows: number, draw: (w: number, h: number) => Uint8Array | null) => Image | null
  /**
   * An animated image (the terrain, the waveforms) where the terminal shows kitty images: one
   * image id per `key`, its RGBA buffer redrawn in place at the cells' real pixel size and sent
   * compressed when `commit` is called (src/ui/surface.ts). Null elsewhere: draw glyphs.
   */
  surface?: (key: string, cols: number, rows: number) => Surface | null
  /** An icon's coverage mask at w×h px (for in-process buttons); null until it's rasterized. */
  iconMask?: (name: string, w: number, h: number, stroke?: number, fill?: number) => Uint8Array | null
}


export type OnHit = Hit["fn"]

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** The state from flags, with hover from the pointer when it's over `r`. */
export function stateOf(ctx: Ctx, r: Rect, f: { active?: boolean; focused?: boolean; disabled?: boolean }): State {
  if (f.disabled) return "disabled"
  if (f.active) return "active"
  if (f.focused) return "hover"
  const p = ctx.pointer
  if (p && p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h) return "hover"
  return "normal"
}

/** `state`, or Hover when it's Normal and the pointer is over `r` (§6: Hover looks like Focus). */
export function hov(ctx: Ctx, r: Rect, state: State | undefined): State {
  const s = state ?? "normal"
  if (s !== "normal") return s
  const p = ctx.pointer
  return p && p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h ? "hover" : "normal"
}

const segmenter = new Intl.Segmenter()

/** Graphemes with their cell widths. */
export function cellsOf(s: string): { g: string; w: number }[] {
  if (s.includes("️")) s = s.replaceAll("️", "")
  const out: { g: string; w: number }[] = []
  for (const { segment } of segmenter.segment(s)) {
    const w = widthOf(segment)
    if (w > 0) out.push({ g: segment, w })
  }
  return out
}

export const width = (s: string) => widthOf(s.includes("️") ? s.replaceAll("️", "") : s)

/**
 * `s` in at most `w` cells (§4): cut by cells, ending in `…`; when a word boundary is within 3 cells
 * of the cut, cut there instead of mid-word.
 */
export function ellipsize(s: string, w: number): string {
  if (w <= 0) return ""
  if (width(s) <= w) return s
  if (w === 1) return "…"
  const cells = cellsOf(s)
  let used = 0
  let k = 0
  while (k < cells.length && used + cells[k]!.w <= w - 1) used += cells[k++]!.w
  let cut = cells.slice(0, k)
  // A boundary within 3 cells of the cut: end the text there.
  let back = 0
  for (let j = cut.length - 1; j >= 0 && back <= 3; j--) {
    if (/\s/.test(cut[j]!.g) && j > 0) {
      cut = cut.slice(0, j)
      break
    }
    back += cut[j]!.w
  }
  let text = cut.map((c) => c.g).join("")
  text = text.replace(/[\s\-·,(—–]+$/u, "")
  return text + "…"
}

/** `s` cut or padded to exactly `w` cells. */
export function padTo(s: string, w: number, align: "left" | "right" | "center" = "left"): string {
  const t = ellipsize(s, w)
  const gap = Math.max(0, w - width(t))
  if (align === "right") return " ".repeat(gap) + t
  if (align === "center") return " ".repeat(Math.floor(gap / 2)) + t + " ".repeat(gap - Math.floor(gap / 2))
  return t + " ".repeat(gap)
}

/** Fills `r` with spaces on `bg`. */
export function clear(ctx: Ctx, r: Rect, bg: number): void {
  ctx.cv.fill(r.x, r.y, r.w, r.h, 0x20, ctx.tk.text, bg)
}

/** Text at (x, y) fitted to `w` cells (no padding); the column after it. */
export function text(ctx: Ctx, x: number, y: number, w: number, s: string, fg: number, bg: number, bold = false): number {
  if (w <= 0) return x
  return ctx.cv.put(x, y, ellipsize(s, w), fg, bg, bold ? BOLD : 0)
}

/** §7 icons: Nerd Font (nf-md-*) or the single-width Unicode fallback. */
const ICONS = {
  home: ["\u{F02DC}", "⌂"],
  search: ["\u{F0349}", "⌕"],
  library: ["\u{F0328}", "≡"],
  playlists: ["\u{F0CB8}", "♫"],
  liked: ["\u{F02D5}", "♡"],
  heart: ["\u{F02D5}", "♡"],
  heartFull: ["\u{F02D1}", "♥"],
  add: ["\u{F0415}", "+"],
  more: ["\u{F01D8}", "⋯"],
  dots3: ["\u{F01D8}", "⋯"],
  plusBig: ["\u{F0415}", "＋"],
  chevronLeft: ["\u{F0141}", "❮"],
  chevronRight: ["\u{F0142}", "❯"],
  play: ["\u{F040A}", "▶"],
  pause: ["\u{F03E4}", "❚❚"],
  prev: ["\u{F04AE}", "⏮"],
  next: ["\u{F04AD}", "⏭"],
  shuffle: ["\u{F049F}", "⇄"],
  repeat: ["\u{F0456}", "↻"],
  queue: ["\u{F0279}", "≣"],
  recommended: ["\u{F0674}", "✦"],
  explore: ["\u{F018C}", "◎"],
  radio: ["\u{F043B}", "((·))"],
  nowPlaying: ["\u{F0EA2}", "▐▌"],
  album: ["\u{F0025}", "◉"],
  "mood.focus": ["\u{F04FE}", "◎"],
  "mood.coding": ["\u{F0174}", "‹›"],
  "mood.gaming": ["\u{F0297}", "◈"],
  "mood.workout": ["\u{F01E6}", "↯"],
  "mood.travel": ["\u{F001D}", "✈"],
  "mood.deep-work": ["◉", "◉"],
  "mood.debugging": ["✱", "✱"],
  "mood.refactor": ["↻", "↻"],
  "mood.writing": ["✎", "✎"],
  "mood.shipping": ["⇪", "⇪"],
  "mood.celebrate": ["★", "★"],
  "mood.late-night": ["☾", "☾"],
  "mood.incident": ["▲", "▲"],
  "mood.break": ["♨", "♨"],
  signal: ["\u{F04A2}", "▂▄▆█"],
  network: ["\u{F05A9}", "⇅"],
  clock: ["\u{F0150}", "◷"],
  close: ["\u{F0156}", "✕"],
  check: ["✓", "✓"],
  agent: ["◆", "◆"],
  settings: ["\u{F0493}", "⚙"],
} as const

export type IconName = keyof typeof ICONS
export const ICON_NAMES = Object.keys(ICONS) as IconName[]

export function icon(ctx: Pick<Ctx, "icons">, name: IconName): string {
  return ICONS[name][ctx.icons === "nerd" ? 0 : 1]
}

/** Rounded single-line box (§5) in `fg` on `bg`; the interior is left alone. */
/** The glyphs of a frame in the context's style: top, bottom, left, right, and the 4 corners. */
export function edges(ctx: Pick<Ctx, "frames">): { top: number; bottom: number; left: number; right: number; tl: number; tr: number; bl: number; br: number } {
  if (ctx.frames === "pixel") return { top: 0x2594, bottom: 0x2581, left: 0x258f, right: 0x2595, tl: 0x1fb7d, tr: 0x1fb7e, bl: 0x1fb7c, br: 0x1fb7f }
  // FIDELITY-SPEC gap 3: heavy edges (the stroke of a glyph stem), rounded corners (light arcs,
  // which meet the heavy lines at their centres: the corners join where the terminal draws them).
  const heavy = ctx.frames !== "light"
  const hz = heavy ? 0x2501 : 0x2500
  const vt = heavy ? 0x2503 : 0x2502
  return { top: hz, bottom: hz, left: vt, right: vt, tl: 0x256d, tr: 0x256e, bl: 0x2570, br: 0x256f }
}

export function box(ctx: Ctx, r: Rect, fg: number, bg: number): void {
  const { cv } = ctx
  if (r.w < 2 || r.h < 2) return
  const x1 = r.x + r.w - 1
  const y1 = r.y + r.h - 1
  const e = edges(ctx)
  cv.frame(r, "box")
  cv.cell(r.x, r.y, e.tl, fg, bg)
  cv.cell(x1, r.y, e.tr, fg, bg)
  cv.cell(r.x, y1, e.bl, fg, bg)
  cv.cell(x1, y1, e.br, fg, bg)
  for (let x = r.x + 1; x < x1; x++) {
    cv.cell(x, r.y, e.top, fg, bg)
    cv.cell(x, y1, e.bottom, fg, bg)
  }
  for (let y = r.y + 1; y < y1; y++) {
    cv.cell(r.x, y, e.left, fg, bg)
    cv.cell(x1, y, e.right, fg, bg)
  }
}

/** A horizontal run of one glyph. */
export function hline(ctx: Ctx, x: number, y: number, w: number, ch: number, fg: number, bg: number): void {
  for (let i = 0; i < w; i++) ctx.cv.cell(x + i, y, ch, fg, bg)
}

/** Registers a click target (and optionally its right-click menu and wheel). */
export function hit(ctx: Ctx, r: Rect, on: OnHit | undefined, drag = false, menu?: () => void, wheel?: (dir: number) => void): void {
  if ((on || menu || wheel) && r.w > 0 && r.h > 0) ctx.cv.hit(r.x, r.y, r.w, r.h, on ?? (() => undefined), drag, menu, wheel)
}

/** An invisible mouse region: a list's wheel, a panel's right click, a click that focuses it. */
export function region(ctx: Ctx, r: Rect, p: { on?: OnHit; menu?: () => void; wheel?: (dir: number) => void }): void {
  hit(ctx, r, p.on, false, p.menu, p.wheel)
}

/** Names an element's rect for the fidelity crops (docs/FIDELITY.md); draws nothing. */
export function mark(ctx: Ctx, name: string, r: Rect): void {
  if (r.w > 0 && r.h > 0 && !ctx.cv.marks.has(name)) ctx.cv.marks.set(name, { ...r })
}
