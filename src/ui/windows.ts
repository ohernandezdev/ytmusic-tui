/**
 * The "Classic 2026" windows, ported cell for cell from docs/mockups/retro.html (spec:
 * odd/tasks/skin-classic-2026.md). Every function draws from a `Ui`, the frame's model.
 */
import { widthOf } from "tui"
import type { EqState } from "../config.ts"
import { EQ_LABELS } from "../eq.ts"
import type { VisFrame } from "../vis.ts"
import type { Track } from "../ytmusic.ts"
import { BOLD, type Canvas, fit, spaced } from "./canvas.ts"
import { type StringId, t } from "../i18n/index.ts"
import { mixC, mulC, specAt, type Tokens } from "./skin.ts"

const SP = 0x20
export const GL = {
  full: 0x2588, up: 0x2580, left: 0x258c, right: 0x2590, top8: 0x2594, bot8: 0x2581, r8: 0x2595, l8: 0x258f,
  sq: 0x25aa, bar: 0x25ac, heavyH: 0x2501, lightH: 0x2500, dblH: 0x2550, lightV: 0x2502, heavyV: 0x2503, dashV: 0x250a,
  tl: 0x256d, tr: 0x256e, br: 0x256f, bl: 0x2570, play: 0x25b6, back: 0x25c0, pause: 0x275a, stop: 0x25a0, dia: 0x25c6,
  dot: 0x25cf, down: 0x25be, upT: 0x25b4, right3: 0x25b8, star4: 0x2726, check: 0x2713, star: 0x2605, prompt: 0x203a,
}
const EIGHTS = [SP, 0x2581, 0x2582, 0x2583, 0x2584, 0x2585, 0x2586, 0x2587, 0x2588]
const BRAILLE = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
]

export type PlayState = "stop" | "pause" | "play"

export interface Col {
  l: string
  w?: number
  f?: number
  r?: boolean
  x?: number
  ww?: number
}

export interface ListModel {
  cols: Col[]
  rows: string[][]
  sel: number
  play: number
  sort?: number
  dir?: number
  agentRow?: (i: number) => boolean
  /** Shown centered when there are no rows. */
  empty?: string
  loading?: boolean
  /** A left click on a row (the app tells single from double). */
  onRow?: (i: number) => void
  /** A right click on a row. */
  onMenu?: (i: number, x: number, y: number) => void
  /** A click on a header: sort by that column. */
  onHeader?: (k: number) => void
  /** The first row shown, when the wheel moved it; else the selection decides. */
  top?: number
  /** Told, each frame, the first row shown, how many fit and where the rows start on screen. */
  onScroll?: (top: number, vis: number, x: number, y: number) => void
  /** The wheel over the list: -1 up, 1 down. */
  onWheel?: (dir: number) => void
  /** The row's place in the upcoming queue (1 = next), or 0. */
  qmark?: (i: number) => number
  /** The row's flash, 0…1 (1 = just queued), or < 0. */
  flash?: (i: number) => number
  /** Rows the user added to the queue: `+` in the # column. */
  userRow?: (i: number) => boolean
  /** No # column (the small layout). */
  noIndex?: boolean
}

export interface TreeItem {
  t?: string
  sec?: boolean
  open?: boolean
  n?: number | string
  sel?: boolean
  agent?: boolean
  mood?: string
  go?: () => void
  /** The section's expander. */
  toggle?: () => void
  menu?: (x: number, y: number) => void
}

export interface LibModel {
  query: string
  typing: boolean
  /** Where the text cursor is, in cells from the start of the query. */
  cursor: number
  tree: TreeItem[]
  list: ListModel
  status: string
  title: string
  /** The tree's width (0: hidden). */
  treeW: number
  /** Keycaps for the hidden windows (`Alt+V vis`), shown where there's room. */
  hints?: [string, string][]
  /** A right click on the list's empty area. */
  onEmptyMenu?: (x: number, y: number) => void
}

export interface Ui {
  c: Canvas
  T: Tokens
  now: number
  /** The app's first frame, for the 88:88 power-on. */
  t0: number
  st: PlayState
  track: Track | null
  position: number
  duration: number
  showRemain: boolean
  kbps: number
  khz: number
  channels: number
  volume: number
  balance: number
  eq: EqState
  eqBand: number
  repeat: boolean
  shuffle: boolean
  liked: boolean
  focus: string
  /** The marquee's text and color: a toast, or the scrolling title. */
  marquee: Marquee
  /** The title-only marquee (mini, micro). */
  titleMarquee: Marquee
  agent: { active: boolean; mood: string }
  dj: { on: boolean; taste: string }
  vis: VisFrame | null
  miniPeaks: Float32Array
  vizMode: number
  palette: Int32Array
  paletteName: string
  phase: number
  queue: Track[]
  index: number
  account: string
  /** The account tier, "unknown" until the daemon knows. */
  tier: "premium" | "free" | "signed-out" | "unknown"
  lib: LibModel
  pressed: Map<string, number>
  act: Actions
  /** The tiled window being drawn (its title bar takes clicks and the Windows menu). */
  tile: string | null
}

export interface Marquee {
  text: string
  color: number
  off: number
  toast: boolean
}

/** What clicks do. */
export interface Actions {
  toggleRemain(): void
  play(): void
  pause(): void
  stop(): void
  next(): void
  prev(): void
  seek(seconds: number): void
  /** A seek bar under the mouse: down and move show the knob there; up seeks. */
  seekDrag(seconds: number, phase: "down" | "move" | "up"): void
  volume(level: number): void
  balance(value: number): void
  shuffle(): void
  repeat(): void
  like(): void
  eqOn(): void
  eqAuto(): void
  eqPreset(): void
  eqBand(band: number, db: number): void
  vizMode(mode: number): void
  palette(): void
  search(): void
  /** A click on a window's title bar (the app tells a double click). */
  title(id: string, double: boolean): void
  /** The Windows menu (a right click on a title bar). */
  windowsMenu(): void
}

// ── helpers ───────────────────────────────────────────────────────────────────

const MMSS = (s: number) => {
  s = Math.max(0, Math.floor(s))
  return `${String(Math.min(99, Math.floor(s / 60))).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`
}
export const mmss = (s: number) => {
  s = Math.max(0, Math.floor(s))
  const h = Math.floor(s / 3600)
  const m = Math.floor(s / 60) % 60
  const ss = String(s % 60).padStart(2, "0")
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`
}

/** The loudest of the 64 bands from `from` to `to`, split in `n`: the `i`-th. */
export function bandRange(values: readonly number[] | undefined, i: number, n: number, from = 0, to = 64): number {
  if (!values || !values.length) return 0
  const a = from + Math.floor((i * (to - from)) / n)
  const b = Math.max(a + 1, from + Math.floor(((i + 1) * (to - from)) / n))
  let m = 0
  for (let k = a; k < b && k < values.length; k++) if (values[k]! > m) m = values[k]!
  return m
}

/**
 * A window: title bar `╭ ◆ T I T L E ═─═─…╮`, rails `│`, bottom `╰───╯`, all joining box glyphs;
 * the bevel is in the colors (left and top-left metal-hi, right and bottom metal-shadow, `╰` hi).
 * With `open`, no bottom edge (the rails run to the window's last row). Clips to the body.
 */
export function win(u: Ui, id: string, x: number, y: number, w: number, h: number, title: string, agent = false, open = false): void {
  const { c, T } = u
  c.noClip()
  c.region(id, x, y, w, h, true, open)
  const foc = u.focus === id || (id === "ml" && u.focus === "tree")
  c.fill(x, y + 1, w, h - 1, SP, T.ink, T.metal)
  for (let i = 1; i < w - 1; i++) {
    const X = x + i
    c.cell(X, y, X % 2 === 0 ? GL.dblH : GL.lightH, X % 2 === 0 ? T.groove1 : T.groove2, T.titleBg)
  }
  c.cell(x, y, GL.tl, T.hi, T.titleBg)
  c.cell(x + w - 1, y, GL.tr, T.shadow, T.titleBg)
  if (title && w >= 6) {
    c.cell(x + 2, y, GL.dia, agent ? (foc ? T.amber : T.amber2) : foc ? T.lit : T.ledOff, T.titleBg)
    if (w >= 9) c.put(x + 3, y, fit(` ${spaced(title)} `, w - 5), foc ? T.titleText : T.titleDim, T.titleBg, BOLD)
  }
  const last = open ? y + h - 1 : y + h - 2
  for (let j = y + 1; j <= last; j++) {
    c.cell(x, j, GL.lightV, T.hi, T.metal)
    c.cell(x + w - 1, j, GL.lightV, T.shadow, T.metal)
  }
  if (!open) {
    c.cell(x, y + h - 1, GL.bl, T.hi, T.metal)
    for (let i = 1; i < w - 1; i++) c.cell(x + i, y + h - 1, GL.lightH, T.shadow, T.metal)
    c.cell(x + w - 1, y + h - 1, GL.br, T.shadow, T.metal)
  }
  const tl = u.tile
  if (tl && id !== "menu") c.hit(x, y, w, 1, (_x, _y, p) => p === "down" && u.act.title(tl, false), false, () => u.act.windowsMenu())
  c.setClip(x + 1, y + 1, x + w - 1, open ? y + h : y + h - 1)
}

function well(u: Ui, x: number, y: number, w: number, h: number, o: { noTop?: boolean; noBottom?: boolean } = {}): void {
  const { c, T } = u
  c.fill(x, y, w, h, SP, T.lit, T.lcd)
  for (let i = x; i < x + w; i++) {
    if (!o.noTop) c.cell(i, y - 1, GL.bot8, T.shadow, T.metal)
    if (!o.noBottom) c.cell(i, y + h, GL.top8, T.hi, T.metal)
  }
  for (let j = y; j < y + h; j++) {
    c.cell(x - 1, j, GL.r8, T.shadow, T.metal)
    c.cell(x + w, j, GL.l8, T.hi, T.metal)
  }
}

/** `▐ face ▌`; toggles keep the pressed look while on; a `●` in the label is the LED. */
function button(u: Ui, x: number, y: number, label: string, id: string, o: { on?: boolean; fn?: () => void } = {}): number {
  const { c, T } = u
  const pressed = o.on || u.now - (u.pressed.get(id) ?? -1e9) < 120
  const face = pressed ? T.pressed : T.face
  c.cell(x, y, GL.right, pressed ? T.shadow : T.hi, T.metal)
  c.put(x + 1, y, label, pressed ? T.lit : T.ink, face, BOLD)
  const li = label.indexOf("●")
  if (li >= 0) c.cell(x + 1 + li, y, GL.dot, o.on ? T.lit : T.ledOff, face, 0)
  const w = widthOf(label)
  c.cell(x + 1 + w, y, GL.left, pressed ? T.hi : T.shadow, T.metal)
  if (o.fn) {
    const fn = o.fn
    c.hit(x, y, w + 2, 1, (_x, _y, phase) => {
      if (phase !== "down") return
      u.pressed.set(id, u.now)
      fn()
    })
  }
  return x + w + 2
}

function keycaps(u: Ui, x: number, y: number, pairs: [string, string][], right = false): number {
  const { c, T } = u
  const w = pairs.reduce((a, p, i) => a + p[0].length + 2 + 1 + p[1].length + (i ? 2 : 0), 0)
  let cx = right ? x - w + 1 : x
  pairs.forEach((p, i) => {
    if (i) cx += 2
    cx = c.put(cx, y, ` ${p[0]} `, T.ink, T.face, BOLD)
    cx = c.put(cx + 1, y, p[1], T.ink3, T.metal)
  })
  return w
}

// ── components ────────────────────────────────────────────────────────────────

const SEGS: Record<string, [number, number][]> = {
  a: [[1, 0], [2, 0], [3, 0], [4, 0]],
  b: [[5, 1], [5, 2], [5, 3], [5, 4]],
  c: [[5, 6], [5, 7], [5, 8], [5, 9]],
  d: [[1, 10], [2, 10], [3, 10], [4, 10]],
  e: [[0, 6], [0, 7], [0, 8], [0, 9]],
  f: [[0, 1], [0, 2], [0, 3], [0, 4]],
  g: [[1, 5], [2, 5], [3, 5], [4, 5]],
}
const DIG = ["abcdef", "bc", "abdeg", "abcdg", "bcfg", "acdfg", "acdefg", "abc", "abcdefg", "abcdfg"]

/** The 7-segment clock: ghost segments, bloom, scanlines; blinks while paused; 88:88 at power-on. */
function drawClock(u: Ui, x: number, y: number, s: number, yoff: number): void {
  const { c, T } = u
  const W = 38 * s
  const Hp = 11 * s
  const rows = Math.ceil((Hp + yoff) / 2)
  const PH = rows * 2
  const m = new Uint8Array(W * PH)
  const set = (px: number, py: number, v: number) => {
    for (let a = 0; a < s; a++)
      for (let b = 0; b < s; b++) {
        const k = (py * s + b + yoff) * W + px * s + a
        if (v > m[k]!) m[k] = v
      }
  }
  const power = u.now - u.t0 < 150
  const off = u.st === "pause" && u.now % 1000 >= 500
  const shown = u.showRemain ? u.duration - u.position : u.position
  const str = MMSS(u.st === "stop" && !u.track ? 0 : shown)
  const lit = (v: boolean) => (power ? 2 : off ? 1 : v ? 2 : 1)
  for (let k = 0; k < 4; k++) set(k, 5, lit(u.showRemain))
  ;[6, 14, 24, 32].forEach((ox, k) => {
    const d = DIG[Number(str[k === 0 ? 0 : k === 1 ? 1 : k === 2 ? 3 : 4])]!
    for (const sg in SEGS) for (const [px, py] of SEGS[sg]!) set(ox + px, py, lit(d.includes(sg)))
  })
  for (const py of [3, 4, 7, 8]) for (const px of [21, 22]) set(px, py, lit(true))
  const col = new Int32Array(W * PH)
  for (let py = 0; py < PH; py++)
    for (let px = 0; px < W; px++) {
      const k = py * W + px
      const v = m[k]
      if (v === 2) {
        col[k] = T.lit
        continue
      }
      const nb = (px > 0 && m[k - 1] === 2) || (px < W - 1 && m[k + 1] === 2) || (py > 0 && m[k - W] === 2) || (py < PH - 1 && m[k + W] === 2)
      col[k] = nb ? T.bloom : v === 1 ? T.ghost : T.lcd
    }
  c.pix(x, y, W, rows, (i, j) => col[j * W + i]!, true, true)
  c.hit(x, y, W, rows, (_x, _y, p) => p === "down" && u.act.toggleRemain())
}

function statusGlyph(u: Ui, x: number, y: number, bg: number): void {
  const { c, T } = u
  if (u.st === "play") c.cell(x, y, GL.play, T.lit, bg)
  else if (u.st === "pause") {
    c.cell(x, y, GL.pause, T.lit, bg)
    c.cell(x + 1, y, GL.pause, T.lit, bg)
  } else c.cell(x, y, GL.stop, T.lit, bg)
}

export const MQ_SEP = "  ✦  "

function marquee(u: Ui, x: number, y: number, w: number, bg: number, m: Marquee = u.marquee): void {
  const { c, T } = u
  if (m.toast || widthOf(m.text) <= w || u.st !== "play") {
    const s = fit(m.text, w)
    const sx = x + Math.floor((w - widthOf(s)) / 2)
    c.put(sx, y, s, m.color, bg, m.toast ? BOLD : 0)
    return
  }
  const loop = m.text + MQ_SEP
  const chars = Array.from(loop + loop)
  const s = chars.slice(m.off, m.off + w)
  let cx = x
  for (const ch of s) {
    const star = ch === "✦"
    cx = c.put(cx, y, ch, star ? T.lit2 : m.color, bg)
  }
}

function mini(u: Ui, x: number, y: number): void {
  const { c, T } = u
  const bands = u.vis?.bands
  for (let i = 0; i < 24; i++) {
    const h = Math.min(1, bandRange(bands, i, 24, 2, 60) * 0.92) * 4
    for (let r = 0; r < 4; r++) {
      const Y = y + 3 - r
      const f = Math.max(0, Math.min(1, h - r))
      const k = Math.round(f * 8)
      if (k > 0) c.cell(x + i, Y, EIGHTS[k]!, specAt((r + Math.min(1, h - r)) / 4 - 1e-6), T.lcd)
    }
    const pk = u.miniPeaks[i]!
    const pr = Math.floor(pk)
    if (pk > 0.15 && pr < 4 && pr >= Math.ceil(h - 0.01)) c.cell(x + i, y + 3 - pr, GL.sq, T.peak, T.lcd)
  }
}

/** A seek area: a click jumps there, a drag moves the knob live and seeks on release. */
function seekHit(u: Ui, x: number, y: number, w: number): void {
  u.c.hit(x, y, w, 1, (cx, _y, p) => u.act.seekDrag(Math.max(0, Math.min(1, (cx - x) / Math.max(1, w - 1))) * u.duration, p), true)
}

function seekBar(u: Ui, x: number, y: number, w: number): void {
  const { c, T } = u
  const f = u.duration ? Math.min(1, u.position / u.duration) : 0
  const kx = x + Math.round(f * (w - 3))
  for (let i = 0; i < w; i++) c.cell(x + i, y, GL.heavyH, x + i < kx + 1 ? T.lit2 : T.groove, T.metal)
  c.cell(kx, y, GL.right, T.knob, T.metal)
  c.cell(kx + 1, y, GL.full, T.knob, T.metal)
  c.cell(kx + 2, y, GL.left, T.knob, T.metal)
  seekHit(u, x, y, w)
}

const volColor = (T: Tokens, v: number) => (v < 0.6 ? T.lit : v <= 0.85 ? T.volMid : T.volHigh)

function volBar(u: Ui, x: number, y: number, w: number): void {
  const { c, T } = u
  const v = u.volume / 100
  const kx = x + Math.round(v * (w - 2))
  for (let i = 0; i < w; i++) c.cell(x + i, y, GL.heavyH, x + i < kx ? volColor(T, v) : T.groove, T.metal)
  c.cell(kx, y, GL.right, T.knob, T.metal)
  c.cell(kx + 1, y, GL.left, T.knob, T.metal)
  c.hit(x, y, w, 1, (cx, _y, p) => p !== "move" && u.act.volume(Math.round(Math.max(0, Math.min(1, (cx - x) / (w - 2))) * 100)), true)
}

function balBar(u: Ui, x: number, y: number, w: number): void {
  const { c, T } = u
  const mid = x + w / 2
  for (let i = 0; i < w; i++) c.cell(x + i, y, GL.heavyH, T.groove, T.metal)
  c.cell(Math.floor(mid), y, GL.dashV, T.ink2, T.metal)
  const kx = Math.round(mid - 1 + u.balance * (w / 2 - 1))
  c.cell(kx, y, GL.right, T.knob, T.metal)
  c.cell(kx + 1, y, GL.left, T.knob, T.metal)
  c.hit(x, y, w, 1, (cx, _y, p) => {
    if (p === "move") return
    const b = (cx - mid + 0.5) / (w / 2 - 1)
    u.act.balance(Math.abs(b) < 0.2 ? 0 : Math.max(-1, Math.min(1, b)))
  }, true)
}

function transport(u: Ui, x: number, y: number, big: boolean): number {
  const B: [string, string, () => void, boolean?][] = [
    ["◀◀", "prev", () => u.act.prev()],
    ["▶", "play", () => u.act.play(), u.st === "play"],
    ["❚❚", "pause", () => u.act.pause(), u.st === "pause"],
    ["■", "stop", () => u.act.stop()],
    ["▶▶", "next", () => u.act.next()],
  ]
  const pad = big ? "  " : " "
  for (const b of B) x = button(u, x, y, pad + b[0] + pad, b[1] + y, { on: b[3], fn: b[2] })
  return x
}

function layoutCols(cols: Col[], total: number): Col[] {
  const fixed = cols.reduce((a, c) => a + (c.w ?? 0), 0) + cols.length - 1
  const fl = cols.reduce((a, c) => a + (c.f ?? 0), 0)
  const rem = total - fixed
  let acc = 0
  for (const c of cols) {
    c.ww = c.f ? Math.floor((rem * c.f) / fl) : c.w!
    if (c.f) acc += c.ww
  }
  const first = cols.find((c) => c.f)
  if (first) first.ww! += rem - acc
  let x = 0
  for (const c of cols) {
    c.x = x
    x += c.ww! + 1
  }
  return cols
}

function indicator(u: Ui): number[] {
  if (u.st !== "play") return [3, 3, 3]
  const b = u.vis?.bands
  return [bandRange(b, 0, 1, 2, 14), bandRange(b, 0, 1, 14, 34), bandRange(b, 0, 1, 34, 60)].map((v) => Math.max(1, Math.min(8, Math.round(1 + Math.min(1, v * 1.25) * 7))))
}

export function drawList(u: Ui, x: number, y: number, w: number, h: number, o: ListModel): void {
  const { c, T } = u
  const cols = layoutCols(o.cols.map((col) => ({ ...col })), w - 1)
  const rows = o.rows
  const vis = h - 1
  c.fill(x, y, w, 1, SP, T.ink, T.face)
  cols.forEach((col, k) => {
    const lab = (col.l === "#" ? "#" : t(col.l as StringId)) + (o.sort === k ? " " + ((o.dir ?? 1) > 0 ? "▴" : "▾") : "")
    const s = fit(lab, col.ww! - 2)
    const sx = col.r ? x + col.x! + col.ww! - 1 - widthOf(s) : x + col.x! + 1
    c.put(sx, y, s, T.ink, T.face, BOLD)
    if (o.sort === k && widthOf(s) === widthOf(lab)) c.cell(sx + widthOf(s) - 1, y, (o.dir ?? 1) > 0 ? GL.upT : GL.down, T.ink, T.face, 0)
    if (k < cols.length - 1) c.cell(x + col.x! + col.ww!, y, GL.lightV, T.shadow, T.face)
    if (o.onHeader) {
      const fn = o.onHeader
      c.hit(x + col.x!, y, col.ww!, 1, (_x, _y, p) => p === "down" && fn(k))
    }
  })
  const total = rows.length
  const maxTop = Math.max(0, total - vis)
  const scroll = o.top !== undefined ? Math.max(0, Math.min(maxTop, o.top)) : Math.max(0, Math.min(maxTop, o.sel - vis + 2))
  o.onScroll?.(scroll, vis, x, y + 1)
  if (o.onWheel) {
    const fn = o.onWheel
    c.hit(x, y, w, h, () => undefined, false, undefined, fn)
  }
  const marks = !!o.qmark && rows.some((_r, i) => o.qmark!(i) > 0)
  const idx0 = o.noIndex ? -1 : 0
  for (let r = 0; r < vis; r++) {
    const idx = r + scroll
    const Y = y + 1 + r
    if (idx >= total) break
    const isSel = idx === o.sel
    const isPlay = idx === o.play
    let bg = isSel ? T.select : idx % 2 ? T.zebra : T.lcd
    const fl = o.flash?.(idx) ?? -1
    if (fl >= 0 && !isSel) bg = mixC(T.lit2, bg, 1 - Math.pow(1 - (1 - fl), 3))
    const fg = isSel ? T.white : isPlay ? T.litWhite : T.lit2
    const at = isPlay ? BOLD : 0
    c.fill(x, Y, w - 1, 1, SP, fg, bg)
    cols.forEach((col, k) => {
      if (k === idx0) {
        if (isPlay) {
          indicator(u).forEach((v, j) => c.cell(x + col.x! + col.ww! - 4 + j, Y, EIGHTS[v]!, isSel ? T.white : T.lit, bg))
          return
        }
        if (o.userRow?.(idx)) {
          c.rput(x + col.x! + col.ww! - 2, Y, "+", isSel ? T.white : T.lit, bg, BOLD)
          return
        }
        const agent = o.agentRow?.(idx)
        c.rput(x + col.x! + col.ww! - 2, Y, String(idx + 1), isSel ? T.white : agent ? T.amber2 : T.ghostBright, bg, 0)
        return
      }
      let cx = x + col.x! + 1
      let room = col.ww! - 2
      if (o.noIndex && k === 0 && isPlay) {
        indicator(u).forEach((v, j) => c.cell(cx + j, Y, EIGHTS[v]!, isSel ? T.white : T.lit, bg))
        cx += 4
        room -= 4
      }
      if (marks && k === idx0 + 1 && room > 8) {
        const q = o.qmark!(idx)
        if (q > 0) c.put(cx, Y, `Q${q}`.slice(0, 3), isSel ? T.white : q === 1 ? T.lit : T.lit2, bg, q === 1 ? BOLD : 0)
        cx += 4
        room -= 4
      }
      const s = fit(rows[idx]![k + (o.noIndex ? 0 : -1)] ?? "", room)
      if (col.r) c.rput(x + col.x! + col.ww! - 2, Y, s, fg, bg, at)
      else c.put(cx, Y, s, fg, bg, at)
    })
    if (o.onRow || o.onMenu) {
      const fn = o.onRow
      const menu = o.onMenu
      c.hit(x, Y, w - 1, 1, (_x, _y, p) => p === "down" && fn?.(idx), false, menu ? () => menu(idx, x, Y) : undefined)
    }
  }
  if (!total) {
    const msg = o.loading ? t("c.list.loading") : (o.empty ?? "")
    if (msg && vis > 0) c.cput(x, w - 1, y + 1 + Math.floor((vis - 1) / 2), msg, o.loading ? T.lit2 : T.ghostBright, T.lcd)
  }
  const sx = x + w - 1
  const thumb = total <= vis ? vis : Math.max(1, Math.round((vis * vis) / total))
  const tp = total <= vis ? 0 : Math.round((scroll / (total - vis)) * (vis - thumb))
  for (let r = 0; r < vis; r++) {
    const on = r >= tp && r < tp + thumb
    c.cell(sx, y + 1 + r, on ? GL.heavyV : GL.lightV, on ? T.lit2 : T.groove, T.lcd)
  }
  c.cell(sx, y, SP, T.ink, T.face)
}

function agentLine(u: Ui, x: number, y: number, w: number, bg: number): void {
  const { c, T } = u
  const on = u.agent.active
  let cx = c.put(x, y, t("c.agent"), on ? T.amber : T.ghostBright, bg, BOLD)
  cx = c.put(cx, y, " ▸ ", on ? T.amber2 : T.ghost, bg)
  c.put(cx, y, fit(on ? u.agent.mood : u.dj.on ? t("c.agent.standby") : t("c.agent.off"), x + w - cx), on ? T.amber : T.ghostBright, bg)
}

function djLine(u: Ui, x: number, y: number, w: number, bg: number): void {
  const { c, T } = u
  const cx = c.put(c.put(x, y, t("c.dj"), u.dj.on ? T.lit : T.ghostBright, bg, BOLD), y, " ▸ ", T.lit2, bg)
  c.put(cx, y, fit(u.dj.on ? (u.dj.taste ? t("c.dj.taste", { a: u.dj.taste }) : t("c.dj.on")) : t("c.agent.off"), x + w - cx), u.dj.on ? T.lit2 : T.ghostBright, bg)
}

function streamInfo(u: Ui): { kbps: string; khz: string; on: boolean } {
  const on = u.st !== "stop" && u.kbps > 0
  return { kbps: on ? String(u.kbps) : "---", khz: u.khz ? String(u.khz) : "--", on }
}

// ── windows ───────────────────────────────────────────────────────────────────

/** The main window, 16 rows, `W` ≥ 56 cols (the extra width goes to the well, marquee and bars). */
export function drawMain(u: Ui, X: number, Y: number, W = 56): void {
  const { c, T } = u
  const d = Math.max(0, W - 56)
  win(u, "main", X, Y, 56 + d, 16, t("c.win.main.title"))
  well(u, X + 3, Y + 2, 50 + d, 10)
  statusGlyph(u, X + 4, Y + 2, T.lcd)
  drawClock(u, X + 6, Y + 2, 1, 1)
  const info = streamInfo(u)
  const kx = X + 51 + d
  c.rput(kx, Y + 2, info.kbps, info.on ? T.lit : T.ghostBright, T.lcd, BOLD)
  c.rput(kx, Y + 3, t("c.unit.kbps"), T.lit2, T.lcd)
  c.rput(kx, Y + 4, info.khz, u.khz ? T.lit : T.ghostBright, T.lcd, BOLD)
  c.rput(kx, Y + 5, t("c.unit.khz"), T.lit2, T.lcd)
  c.rput(kx, Y + 6, t("c.main.mono"), u.channels === 1 ? T.lit : T.ghost, T.lcd, u.channels === 1 ? BOLD : 0)
  c.rput(kx, Y + 7, t("c.main.stereo"), u.channels >= 2 ? T.lit : T.ghost, T.lcd, u.channels >= 2 ? BOLD : 0)
  mini(u, X + 4, Y + 8)
  marquee(u, X + 29, Y + 9, 23 + d, T.lcd)
  agentLine(u, X + 29, Y + 10, 23 + d, T.lcd)
  djLine(u, X + 29, Y + 11, 23 + d, T.lcd)
  seekBar(u, X + 3, Y + 13, 30 + d)
  button(u, X + 34 + d, Y + 13, ` ● ${t("c.main.shuf")} `, "shuf", { on: u.shuffle, fn: () => u.act.shuffle() })
  button(u, X + 44 + d, Y + 13, ` ● ${t("c.main.rep")} `, "rep", { on: u.repeat, fn: () => u.act.repeat() })
  transport(u, X + 3, Y + 14, false)
  volBar(u, X + 32, Y + 14, 12 + d)
  balBar(u, X + 45 + d, Y + 14, 8)
}

/** The Equalizer: `W` ≥ 56 (content centered), `H` 9–13 (the sliders get H − 6 rows; the curve from 11). */
export function drawEQ(u: Ui, X0: number, Y: number, W = 56, H = 13): void {
  const { c, T } = u
  const eq = u.eq
  win(u, "eq", X0, Y, W, H, t("c.win.eq.title"))
  const X = X0 + Math.floor((W - 56) / 2)
  const tr = H - 6
  const bottom = Y + H - 3
  const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - widthOf(s)))
  button(u, X + 2, Y + 1, pad(` ● ${t("c.eq.on")}`, 9), "eqon", { on: eq.on, fn: () => u.act.eqOn() })
  button(u, X + 2, Y + 2, pad(` ● ${t("c.eq.auto")}`, 9), "eqauto", { on: eq.auto, fn: () => u.act.eqAuto() })
  button(u, X + 2, Y + 3, pad(`${t("c.eq.presets")} ▾`, 9), "eqpre", { fn: () => u.act.eqPreset() })
  const wx = X + 14
  const ww = 39
  const wy = Y + 2
  const curve = H >= 11
  if (curve) well(u, wx, wy, ww, 2, { noBottom: true })
  const bx = (i: number) => X + 15 + 4 * i
  const DW = ww * 2
  const DH = 8
  const pts = eq.gains.slice(1).map((g, i) => [(bx(i) - wx) * 2 + 0.5, (1 - (g + 12) / 24) * (DH - 1)] as [number, number])
  const P = [[pts[0]![0] - 8, pts[0]![1]], ...pts, [pts[9]![0] + 8, pts[9]![1]]] as [number, number][]
  const ys = new Float32Array(DW)
  for (let dx = 0; dx < DW; dx++) {
    let k = 1
    while (k < P.length - 3 && dx > P[k + 1]![0]) k++
    const [p0, p1, p2, p3] = [P[k - 1]!, P[k]!, P[k + 1]!, P[k + 2]!]
    const t = Math.max(0, Math.min(1, (dx - p1[0]) / (p2[0] - p1[0])))
    ys[dx] = 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t * t + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t * t * t)
  }
  const dots = new Uint8Array(DW * DH)
  for (let dx = 0; dx < DW; dx++) {
    const y1 = Math.round(Math.max(0, Math.min(DH - 1, ys[dx]!)))
    const y0 = dx ? Math.round(Math.max(0, Math.min(DH - 1, ys[dx - 1]!))) : y1
    for (let yy = Math.min(y0, y1); yy <= Math.max(y0, y1); yy++) dots[yy * DW + dx] = 1
  }
  for (let r = 0; r < (curve ? 2 : 0); r++)
    for (let col = 0; col < ww; col++) {
      let b = 0
      for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 2; xx++) if (dots[(r * 4 + yy) * DW + col * 2 + xx]) b |= BRAILLE[yy]![xx]!
      if (b) c.cell(wx + col, wy + r, 0x2800 + b, eq.on ? T.lit : T.lit2, T.lcd)
      else if (col % 4 === 2) c.cell(wx + col, wy + r, 0x2800 + (r === 0 ? 0x40 : 0x01), T.ghost, T.lcd)
    }
  const focused = u.focus === "eq"
  const slider = (x: number, g: number, label: string, i: number) => {
    const k = Math.round(((g + 12) / 24) * (tr - 1))
    const chosen = focused && u.eqBand === i
    for (let r = 0; r < tr; r++) {
      const yy = bottom - r
      if (r === k) c.cell(x, yy, GL.bar, chosen ? T.lit : T.knob, T.metal)
      else if (r < k) c.cell(x, yy, GL.heavyV, eq.on ? specAt((r + 0.5) / tr) : T.ink3, T.metal)
      else c.cell(x, yy, GL.lightV, T.groove, T.metal)
    }
    c.cput(x - 1, 3, bottom + 1, label, chosen ? T.lit : T.ink2, T.metal, chosen ? BOLD : 0)
    c.hit(x - 1, bottom - tr + 1, 3, tr, (_cx, cy, p) => {
      if (p === "move" || p === "down") u.act.eqBand(i, Math.round((Math.max(0, Math.min(tr - 1, bottom - cy)) / (tr - 1)) * 24 - 12))
    }, true)
  }
  slider(X + 7, eq.gains[0]!, t("c.eq.pre"), 0)
  EQ_LABELS.slice(1).forEach((l, i) => slider(bx(i), eq.gains[i + 1]!, l, i + 1))
  c.rput(X + 11, bottom - tr + 1, "+12", T.ink3, T.metal)
  c.rput(X + 11, bottom - Math.floor((tr - 1) / 2), "0", T.ink3, T.metal)
  c.rput(X + 11, bottom, "-12", T.ink3, T.metal)
}

/** The EQ as a windowshade bar: `◆ EQ ON · Electronic ▁▂▄▆▄▂▁▂▄▅` (the curve as a spark). */
export function drawEqShade(u: Ui, X: number, Y: number, W: number): void {
  const { c, T } = u
  c.noClip()
  c.region("eq", X, Y, W, 1)
  const bg = T.titleBg
  c.fill(X, Y, W, 1, SP, T.ink, bg)
  c.cell(X + 1, Y, GL.dia, u.focus === "eq" ? T.lit : T.ledOff, bg)
  let x = c.put(X + 3, Y, t("c.win.eq.short"), T.titleText, bg, BOLD) + 1
  x = c.put(x, Y, u.eq.on ? t("c.eq.on") : t("c.eq.off"), u.eq.on ? T.lit : T.ghostBright, bg, BOLD) + 1
  const spark = 11
  const name = fit(u.eq.preset, Math.max(0, X + W - 2 - spark - 1 - x))
  c.put(x, Y, name, T.ink2, bg)
  const sx = X + W - 1 - spark
  if (sx > x + widthOf(name)) u.eq.gains.forEach((g, i) => c.cell(sx + i, Y, EIGHTS[Math.max(1, Math.round(((g + 12) / 24) * 8))]!, u.eq.on ? specAt((g + 12) / 24 - 1e-6) : T.ink3, bg))
  c.hit(X, Y, W, 1, (_x, _y, p) => p === "down" && u.act.title("eq", false), false, () => u.act.windowsMenu())
}

/** The Playlist as a windowshade bar: `◆ PLAYLIST  12 tracks · 48:10`. */
export function drawPLShade(u: Ui, X: number, Y: number, W: number): void {
  const { c, T } = u
  c.noClip()
  c.region("playlist", X, Y, W, 1)
  const bg = T.titleBg
  c.fill(X, Y, W, 1, SP, T.ink, bg)
  c.cell(X + 1, Y, GL.dia, u.focus === "pl" ? T.lit : T.ledOff, bg)
  const x = c.put(X + 3, Y, t("c.win.playlist.short"), T.titleText, bg, BOLD) + 2
  const total = u.queue.reduce((a, tr) => a + tr.duration, 0)
  c.put(x, Y, fit(t("c.pl.count", { a: u.queue.length, b: mmss(total) }), X + W - 1 - x), T.ink2, bg)
  c.hit(X, Y, W, 1, (_x, _y, p) => p === "down" && u.act.title("playlist", false), false, () => u.act.windowsMenu())
}

/** The window manager's tab strip: `[Browser] [Vis] [EQ]`, the selected one lit bold. */
export function drawWinTabs(u: Ui, Y: number, W: number, tabs: [string, string][], sel: string, go: (id: string) => void): void {
  const { c, T } = u
  c.noClip()
  c.region("wmtabs", 0, Y, W, 1)
  c.fill(0, Y, W, 1, SP, T.ink, T.titleBg)
  let x = 1
  for (const [label, id] of tabs) {
    const on = id === sel
    const s = `[${label}]`
    if (x + widthOf(s) > W - 1) break
    const end = c.put(x, Y, s, on ? T.lit : T.ink2, T.titleBg, on ? BOLD : 0)
    c.hit(x, Y, end - x, 1, (_x, _y, p) => p === "down" && go(id))
    x = end + 1
  }
}

const MODES = ["c.viz.bars", "c.viz.scope", "c.viz.plasma"] as const

/** The Visualization window at any size: under 5 rows (or 12 cols) just the picture, no chrome. */
export function drawViz(u: Ui, X: number, Y: number, W: number, H: number): void {
  const { c, T } = u
  if (H < 5 || W < 12) {
    c.region("viz", X, Y, W, H)
    c.fill(X, Y, W, H, SP, T.lit, T.lcd)
    vizBody(u, X, Y, W, H)
    return
  }
  win(u, "viz", X, Y, W, H, t("c.win.viz.title"))
  const buttons = H >= 8 && W >= 40
  const wx = X + 3
  const wy = Y + 2
  const ww = W - 6
  const wh = buttons ? H - 5 : H - 4
  well(u, wx, wy, ww, wh)
  vizBody(u, wx, wy, ww, wh)
  if (!buttons) return
  const by = Y + H - 2
  let bx = X + 3
  const pl = ` ${u.paletteName.toUpperCase()} ▾ `
  const px = X + W - 4 - widthOf(pl) - 1
  MODES.forEach((l, m) => {
    const label = ` ● ${t(l as StringId)} `
    if (bx + widthOf(label) + 2 < px - 1) bx = button(u, bx, by, label, `vz${m}`, { on: u.vizMode === m, fn: () => u.act.vizMode(m) })
  })
  // The palette label and the keycaps only where they fit before the palette button.
  const label = t("c.viz.palette")
  const labelX = px - 2 - widthOf(label) + 1
  const caps: [string, string][] = [["v", t("c.cap.mode")], ["c", t("c.cap.palette")], ["F", t("c.cap.full")]]
  const capsW = caps.reduce((a, p, i) => a + widthOf(p[0]) + 3 + widthOf(p[1]) + (i ? 2 : 0), 0)
  const showLabel = labelX > bx + 1
  if (bx + 3 + capsW < (showLabel ? labelX : px) - 2) keycaps(u, bx + 3, by, caps)
  button(u, px, by, pl, "vzpal", { fn: () => u.act.palette() })
  if (showLabel) c.put(labelX, by, label, T.ink2, T.metal)
}

/** The visualizer inside a well: Bars, Scope or Plasma from the real analysis. */
export function vizBody(u: Ui, wx: number, wy: number, ww: number, wh: number): void {
  const { c, T } = u
  const pal = u.palette
  const vis = u.vis
  if (!vis) return
  if (u.vizMode === 0) {
    const n = Math.floor((ww + 1) / 3)
    const x0 = wx + Math.floor((ww - (n * 3 - 1)) / 2)
    for (let b = 0; b < n; b++) {
      const v = Math.min(1, bandRange(vis.bands, b, n, 0, 62) * 1.05)
      const hgt = v * wh
      const full = Math.floor(hgt)
      const frac = Math.round((hgt - full) * 8)
      const x = x0 + b * 3
      for (let r = 0; r < wh; r++) {
        const ch = r < full ? GL.full : r === full && frac ? EIGHTS[frac]! : 0
        if (!ch) continue
        const color = pal[Math.min(255, Math.floor(60 + 195 * (r / wh)))]!
        c.cell(x, wy + wh - 1 - r, ch, color, T.lcd)
        c.cell(x + 1, wy + wh - 1 - r, ch, color, T.lcd)
      }
      const pk = Math.min(1, bandRange(vis.peaks, b, n, 0, 62) * 1.05)
      const pr = Math.round(pk * wh)
      if (pk > 0.03 && pr < wh && pr >= Math.ceil(hgt)) {
        c.cell(x, wy + wh - 1 - pr, GL.bot8, pal[255]!, T.lcd)
        c.cell(x + 1, wy + wh - 1 - pr, GL.bot8, pal[255]!, T.lcd)
      }
    }
  } else if (u.vizMode === 1) {
    const DW = ww * 2
    const DH = wh * 4
    const dots = new Uint8Array(DW * DH)
    const mid = DH / 2
    const wave = vis.wave
    let prev: number | null = null
    for (let dx = 0; dx < DW; dx++) {
      const v = wave.length ? wave[Math.floor((dx * wave.length) / DW)]! : 0
      const yy = Math.round(Math.max(0, Math.min(DH - 1, mid + v * DH * 0.9 * (1 + vis.beat * 0.4))))
      const a = prev ?? yy
      for (let q = Math.min(a, yy); q <= Math.max(a, yy); q++) dots[q * DW + dx] = 1
      prev = yy
    }
    for (let r = 0; r < wh; r++)
      for (let col = 0; col < ww; col++) {
        let b = 0
        for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 2; xx++) if (dots[(r * 4 + yy) * DW + col * 2 + xx]) b |= BRAILLE[yy]![xx]!
        if (b) c.cell(wx + col, wy + r, 0x2800 + b, pal[220]!, T.lcd)
      }
  } else {
    const PW = ww
    const PH = wh * 2
    const cx = PW / 2
    const cy = PH
    const k0 = 0.5 + vis.beat * 0.25
    const bands = vis.bands
    const phase = u.phase
    c.pix(
      wx,
      wy,
      ww,
      wh,
      (x, y) => {
        const d = Math.hypot(x - cx, y - cy) * (96 / PW)
        const xs = x * (96 / PW)
        const ysx = y * (28 / PH)
        const v = Math.sin(xs * 0.18 + phase) + Math.sin(ysx * 0.27 + phase * 1.3) + Math.sin((xs + ysx) * 0.13 + phase * 0.7) + Math.sin(d * 0.26 - phase * 2)
        let idx = Math.floor(((v + 4) / 8 * 2 + phase * 0.12) * 255) % 510
        if (idx < 0) idx += 510
        if (idx > 255) idx = 510 - idx
        const bf = (x / PW) * 23
        const bi = Math.floor(bf)
        const lo = bands[bi] ?? 0
        const band = lo + ((bands[bi + 1] ?? lo) - lo) * (bf - bi)
        return mulC(pal[idx]!, k0 + band * 0.45)
      },
      true,
    )
  }
}

function drawTree(u: Ui, x: number, y: number, w: number, h: number): void {
  const { c, T } = u
  c.fill(x, y, w, 1, SP, T.ink, T.face)
  c.put(x + 1, y, fit(t("c.tree.browse"), w - 2), T.ink, T.face, BOLD)
  const items = u.lib.tree
  // Keeps the selected node in view.
  const selAt = items.findIndex((it) => it.sel)
  const rows = h - 1
  const scroll = Math.max(0, Math.min(items.length - rows, selAt - rows + 3))
  for (let r = 0; r < rows; r++) {
    const it = items[r + scroll]
    const Y = y + 1 + r
    if (!it || !it.t) continue
    const bg = it.sel ? T.select : T.lcd
    if (it.sel) c.fill(x, Y, w, 1, SP, T.white, bg)
    const cnt = it.n !== undefined && it.n !== "" ? String(it.n) : ""
    if (cnt) c.rput(x + w - 2, Y, cnt, it.sel ? T.white : T.ghostBright, bg)
    const room = w - 1 - (cnt ? cnt.length + 1 : 0)
    if (it.sec) {
      c.cell(x + 1, Y, it.open ? GL.down : GL.right3, it.sel ? T.white : T.ink2, bg)
      const cx = c.put(x + 3, Y, fit(it.t, room - 3), it.sel ? T.white : T.lit, bg, BOLD)
      if (it.agent) c.put(cx, Y, fit(t("c.tree.agent"), x + room - cx), T.amber2, bg)
    } else if (it.mood !== undefined) {
      const cx = c.put(x + 4, Y, t("c.tree.mood") + " ", it.sel ? T.white : T.lit2, bg)
      c.put(cx, Y, fit(it.mood || t("c.tree.none"), x + w - 1 - cx), it.mood ? T.amber : T.ghostBright, bg)
    } else c.put(x + 4, Y, fit(it.t, room - 4), it.sel ? T.white : T.lit2, bg)
    const menu = it.menu
    if (it.go || menu) {
      const go = it.go
      c.hit(x, Y, w, 1, (_x, _y, p) => p === "down" && go?.(), false, menu ? () => menu(x + 3, Y) : undefined)
    }
    if (it.toggle) {
      const toggle = it.toggle
      c.hit(x, Y, 3, 1, (_x, _y, p) => p === "down" && toggle())
    }
  }
}

/** The Media Library: search field, BROWSE tree (`lib.treeW` cols, 0 hides it), list, status bar. */
export function drawML(u: Ui, X: number, Y: number, W: number, H: number): void {
  const { c, T } = u
  const compact = W < 100
  win(u, "ml", X, Y, W, H, u.lib.title)
  const sw = Math.min(compact ? 38 : 44, W - 8)
  const sx = X + 3
  const sy = Y + 2
  well(u, sx, sy, sw, 1)
  c.cell(sx + 1, sy, GL.prompt, T.lit, T.lcd, BOLD)
  const blinkOn = u.now % 1000 < 500
  if (u.lib.query || u.lib.typing) {
    const room = sw - 4
    const q = u.lib.query
    const start = Math.max(0, u.lib.cursor - room + 1)
    c.put(sx + 3, sy, fit(Array.from(q).slice(start, start + room).join(""), room), T.lit, T.lcd)
    if (u.lib.typing && blinkOn) c.cell(sx + 3 + u.lib.cursor - start, sy, GL.full, T.lit, T.lcd)
  } else c.put(sx + 3, sy, fit(t("c.search.placeholder"), sw - 4), T.ghostBright, T.lcd)
  c.hit(sx, sy, sw, 1, (_x, _y, p) => p === "down" && u.act.search())
  const capsEnd = compact ? sx + sw : sx + sw + 3 + keycaps(u, sx + sw + 3, sy, [["/", t("c.cap.search")], [t("c.key.esc"), t("c.cap.clear")]])
  const ax = X + W - 4
  let right = ax
  if (u.account && ax - capsEnd - 3 >= 6) {
    const name = fit(u.account, ax - capsEnd - 3)
    c.rput(ax, sy, name, T.ink, T.metal)
    c.cell(ax - widthOf(name) - 1, sy, GL.dot, T.lit, T.metal)
    right = ax - widthOf(name) - 3
  }
  tierBadge(u, right, sy, capsEnd + 2)
  const treeW = u.lib.treeW
  const top = Y + 5
  const bot = Y + H - 4
  const wh = bot - top + 1
  let lx = sx
  if (treeW > 0) {
    well(u, sx, top, treeW, wh)
    drawTree(u, sx, top, treeW, wh)
    lx = sx + treeW + 3
  }
  const lw = X + W - 3 - lx
  well(u, lx, top, lw, wh)
  if (u.lib.onEmptyMenu) {
    const fn = u.lib.onEmptyMenu
    c.hit(lx, top, lw, wh, () => undefined, false, () => fn(lx + 2, top + 2))
  }
  drawList(u, lx, top, lw, wh, u.lib.list)
  const st = Y + H - 2
  const caps: [string, string][] = [[t("c.key.enter"), t("c.cap.play")], ["a", t("c.cap.queue")], ["m", t("c.cap.menu")], ["W", t("c.cap.windows")], ...(compact ? [] : [[t("c.key.tab"), t("c.cap.focus")] as [string, string]])]
  const capsWidth = (cs: [string, string][]) => cs.reduce((a, p, i) => a + widthOf(p[0]) + 3 + widthOf(p[1]) + (i ? 2 : 0), 0)
  // The hidden windows' Alt keys, while the status text keeps 24 cols.
  for (const h of u.lib.hints ?? []) if (capsWidth([...caps, h]) <= W - 6 - 26) caps.push(h)
  const capsW = capsWidth(caps)
  const room = W - 6 - capsW - 2
  c.put(sx, st, fit(u.lib.status, Math.max(0, room)), T.ink2, T.metal)
  if (capsW <= W - 6) keycaps(u, X + W - 4, st, caps, true)
}

/**
 * The account tier, right-aligned at `x`: Premium in an accent outline, Free in a dim one, or a
 * dim "Not signed in". Skipped when it doesn't fit after `min`.
 */
function tierBadge(u: Ui, x: number, y: number, min: number): void {
  const { c, T } = u
  if (u.tier === "unknown") return
  const label = t(u.tier === "premium" ? "tier.premium" : u.tier === "free" ? "tier.free" : "tier.none")
  const w = widthOf(label)
  if (u.tier === "signed-out") {
    if (x - w + 1 >= min) c.rput(x, y, label, T.ink3, T.metal)
    return
  }
  if (x - w - 1 < min) return
  const color = u.tier === "premium" ? T.lit : T.ink3
  c.cell(x - w - 1, y, GL.r8, color, T.metal)
  c.put(x - w, y, label, color, T.metal, u.tier === "premium" ? BOLD : 0)
  c.cell(x, y, GL.l8, color, T.metal)
}

/** The picture's side in cols (rows = side / 2: square pixels) for an Album Art window. */
export const artSide = (W: number, H: number) => Math.max(2, Math.min(2 * (H - 5), W - 4)) & ~1
/** The size the cover is decoded at for a picture `side` cols wide: a multiple of 16, so resizes reuse it. */
export const artDecodeSize = (side: number) => Math.min(256, Math.max(16, Math.ceil(side / 16) * 16))

export function drawArt(u: Ui, X: number, Y: number, W: number, H: number, pixels: Uint8Array | null): void {
  const { c, T } = u
  win(u, "art", X, Y, W, H, t("c.win.art.title"))
  const side = artSide(W, H)
  const ph = side / 2
  const px = X + 2 + Math.floor((W - 4 - side) / 2)
  const py = Y + 2 + Math.floor((H - 5 - ph) / 2)
  well(u, px, py, side, ph)
  // The pixels come at a size of their own (a multiple of 16): sampled to the picture's side.
  const S = pixels ? Math.round(Math.sqrt(pixels.length / 4)) : 0
  if (pixels && S >= 2) {
    c.pix(px, py, side, ph, (i, j) => {
      const k = (Math.min(S - 1, Math.floor((j * S) / side)) * S + Math.min(S - 1, Math.floor((i * S) / side))) * 4
      return (pixels[k]! << 16) | (pixels[k + 1]! << 8) | pixels[k + 2]!
    }, false)
  } else c.cput(px, side, py + Math.floor(ph / 2), u.track ? "♪" : t("c.art.none"), T.ghostBright, T.lcd)
  const trk = u.track
  c.cput(X + 2, W - 4, Y + H - 2, trk ? [trk.album, trk.year].filter(Boolean).join(" · ") || trk.artists : "", T.ink2, T.metal)
}

function nowInfo(u: Ui, ix: number, y: number, iw: number): void {
  const { c, T } = u
  const ir = ix + iw - 1
  statusGlyph(u, ix, y, T.lcd)
  c.put(ix + (u.st === "pause" ? 3 : 2), y, u.st === "play" ? t("c.np.playing") : u.st === "pause" ? t("c.np.paused") : t("c.np.stopped"), T.lit, T.lcd, BOLD)
  if (u.track) c.rput(ir, y, `${String(u.index + 1).padStart(2, "0")}/${String(u.queue.length).padStart(2, "0")}`, T.lit2, T.lcd)
  marquee(u, ix, y + 2, iw, T.lcd)
  const info = streamInfo(u)
  let cx = c.put(ix, y + 4, info.kbps, info.on ? T.lit : T.ghostBright, T.lcd, BOLD)
  cx = c.put(cx, y + 4, ` ${t("c.unit.kbps")} · `, T.lit2, T.lcd)
  cx = c.put(cx, y + 4, info.khz, u.khz ? T.lit : T.ghostBright, T.lcd, BOLD)
  c.put(cx, y + 4, ` ${t("c.unit.khz")}`, T.lit2, T.lcd)
  c.put(ix, y + 5, t("c.main.mono"), u.channels === 1 ? T.lit : T.ghost, T.lcd, u.channels === 1 ? BOLD : 0)
  c.put(ix + 6, y + 5, t("c.main.stereo"), u.channels >= 2 ? T.lit : T.ghost, T.lcd, u.channels >= 2 ? BOLD : 0)
}

function titleBlock(u: Ui, wx: number, y: number, ww: number): void {
  const { c, T } = u
  const trk = u.track
  if (!trk) {
    c.put(wx, y, t("c.np.nothing"), T.titleDim, T.metal, BOLD)
    c.put(wx, y + 1, t("c.np.hint"), T.ink2, T.metal)
    return
  }
  c.put(wx, y, fit(trk.title, ww), T.titleText, T.metal, BOLD)
  c.put(wx, y + 1, fit(trk.artists, ww), T.ink, T.metal)
  const cx = c.put(wx, y + 2, fit([trk.album, trk.year].filter(Boolean).join(" · "), ww - 20), T.ink2, T.metal)
  if (u.liked) {
    c.cell(cx + 3, y + 2, GL.star, T.ink, T.metal)
    c.put(cx + 5, y + 2, t("c.np.liked"), T.ink2, T.metal)
  }
}

function segmented(u: Ui, wx: number, y: number, ww: number): void {
  const { c, T } = u
  well(u, wx, y, ww, 1)
  const f = u.duration ? Math.min(1, u.position / u.duration) : 0
  const litN = Math.round(f * ww)
  for (let i = 0; i < ww; i++) c.cell(wx + i, y, GL.left, i < litN ? T.lit : T.ghost, T.lcd)
  seekHit(u, wx, y, ww)
  c.put(wx, y + 2, MMSS(u.position), T.ink, T.metal, BOLD)
  c.rput(wx + ww - 1, y + 2, "-" + MMSS(u.duration - u.position), T.ink, T.metal, BOLD)
  c.cput(wx, ww, y + 2, `${Math.round(f * 100)}%`, T.ink3, T.metal)
}

function upNext(u: Ui, wx: number, y: number, ww: number): void {
  const { c, T } = u
  const next = u.queue[u.index + 1]
  let cx = c.put(wx, y, t("c.upnext"), T.ink2, T.metal, BOLD)
  c.cell(cx + 1, y, GL.right3, T.ink2, T.metal)
  if (!next) {
    c.put(cx + 3, y, "—", T.ink3, T.metal)
    return
  }
  const tail = " · " + next.artists + (next.duration ? " · " + mmss(next.duration) : "")
  cx = c.put(cx + 3, y, fit(next.title, Math.max(10, wx + ww - cx - 3 - widthOf(tail))), next.by === "agent" ? T.amber : T.ink, T.metal)
  c.put(cx, y, fit(tail, wx + ww - cx), T.ink2, T.metal)
}

export function drawNP(u: Ui, X: number, Y: number, W: number, H = 28, withTransport = true): void {
  const { c, T } = u
  win(u, "np", X, Y, W, H, t("c.win.np.title"), u.agent.active)
  const wx = X + 3
  const ww = W - 6
  well(u, wx, Y + 2, ww, 13)
  drawClock(u, X + 5, Y + 3, 2, 0)
  const ix = X + W - 26
  const iw = 22
  for (let r = Y + 3; r <= Y + 13; r++) c.cell(ix - 2, r, GL.dashV, T.ghost, T.lcd)
  nowInfo(u, ix, Y + 3, iw)
  c.put(ix, Y + 10, t("c.np.total"), T.lit2, T.lcd)
  c.rput(ix + iw - 1, Y + 10, MMSS(u.duration), T.lit, T.lcd, BOLD)
  agentLine(u, ix, Y + 12, iw, T.lcd)
  djLine(u, ix, Y + 13, iw, T.lcd)
  titleBlock(u, wx, Y + 16, ww)
  segmented(u, wx, Y + 20, ww)
  let cx = withTransport ? transport(u, wx, Y + 24, true) : wx - 3
  c.put(cx + 3, Y + 24, t("c.vol"), T.ink2, T.metal, BOLD)
  volBar(u, cx + 7, Y + 24, 20)
  let rx = wx + ww
  const like = ` ★ ${t("c.np.like")} `
  const rep = ` ● ${t("c.main.rep")} `
  const shuf = ` ● ${t("c.main.shuf")} `
  rx -= widthOf(like) + 2
  button(u, rx, Y + 24, like, "like", { on: u.liked, fn: () => u.act.like() })
  rx -= widthOf(rep) + 2 + 1
  button(u, rx, Y + 24, rep, "rep2", { on: u.repeat, fn: () => u.act.repeat() })
  rx -= widthOf(shuf) + 2 + 1
  button(u, rx, Y + 24, shuf, "shuf2", { on: u.shuffle, fn: () => u.act.shuffle() })
  upNext(u, wx, Y + 26, ww)
  upNextRest(u, wx, Y + 27, ww, H - 29)
}

/** The tracks after the next one, one a row, under UP NEXT: `n` rows from `y`. */
function upNextRest(u: Ui, wx: number, y: number, ww: number, n: number): void {
  const { c, T } = u
  for (let r = 0; r < n; r++) {
    const t = u.queue[u.index + 2 + r]
    if (!t) return
    const num = `${r + 2}`.padStart(2)
    const cx = c.put(wx + 7, y + r, num + "  ", T.ink3, T.metal)
    const tail = ` · ${t.artists}`
    const end = c.put(cx, y + r, fit(t.title, Math.max(8, wx + ww - cx - widthOf(tail))), t.by === "agent" ? T.amber : T.ink, T.metal)
    c.put(end, y + r, fit(tail, wx + ww - end), T.ink2, T.metal)
  }
}

export function drawPL(u: Ui, X: number, Y: number, W: number, H: number, list: ListModel): void {
  const { c, T } = u
  const agentRows = u.queue.some((t) => t.by === "agent")
  win(u, "pl", X, Y, W, H, t("c.win.playlist.title"), agentRows)
  const wx = X + 3
  const ww = W - 6
  const wy = Y + 2
  const wh = H - 5
  well(u, wx, wy, ww, wh)
  drawList(u, wx, wy, ww, wh, list)
  const total = u.queue.reduce((a, t) => a + t.duration, 0)
  const selected = list.sel >= 0 ? u.queue[list.sel] : undefined
  if (selected?.reason) {
    // The DJ's reason for the selected row.
    c.put(wx, Y + H - 2, fit(`▸ ${selected.reason}`, ww), selected.by === "agent" ? T.amber : T.ink2, T.metal)
    return
  }
  const cx = c.put(wx, Y + H - 2, fit(t("c.pl.count", { a: u.queue.length, b: mmss(total) }) + (agentRows ? " · " : ""), ww), T.ink2, T.metal)
  if (agentRows) c.put(cx, Y + H - 2, fit(t("c.pl.agent") + (u.agent.mood ? ` (${u.agent.mood})` : ""), wx + ww - cx), T.amber, T.metal)
}

/** Under this marquee width the windowshade bar scrolls the title alone. */
export const SHADE_TITLE_ONLY = 32
/** The windowshade bar's marquee width at `W` cols. */
export const shadeMarquee = (W: number) => Math.max(1, W - 41)

/**
 * The windowshade bar (1 row): `◆ ▶ 01:23  Artist - Title ✦  ▕━━━━●──▏ ◀◀ ▶ ❚❚ ■ ▶▶`, `◆` at col 1,
 * no rails, 1 col of margin after the transport.
 */
export function drawShade(u: Ui, X: number, Y: number, W: number): void {
  const { c, T } = u
  c.noClip()
  c.region("shade", X, Y, W, 1)
  const foc = u.focus === "shade"
  const bg = T.titleBg
  c.fill(X, Y, W, 1, SP, T.ink, bg)
  c.cell(X + 1, Y, GL.dia, u.agent.active ? T.amber : foc ? T.lit : T.ledOff, bg)
  statusGlyph(u, X + 3, Y, bg)
  const off = u.st === "pause" && u.now % 1000 >= 500
  const ts = (u.showRemain ? "-" : "") + MMSS(u.showRemain ? u.duration - u.position : u.position)
  c.rput(X + 10, Y, ts, off ? T.ghost : T.lit, bg, BOLD)
  c.hit(X + 5, Y, 6, 1, (_x, _y, p) => p === "down" && u.act.toggleRemain())
  const mw = shadeMarquee(W)
  // Narrow: the title alone, so it stays readable.
  marquee(u, X + 13, Y, mw, bg, mw < SHADE_TITLE_ONLY ? u.titleMarquee : u.marquee)
  const sx = X + 13 + mw + 2
  c.cell(sx, Y, GL.r8, T.shadow, bg)
  c.cell(sx + 11, Y, GL.l8, T.hi, bg)
  const f = u.duration ? Math.min(1, u.position / u.duration) : 0
  const kx = sx + 1 + Math.round(f * 9)
  for (let i = 0; i < 10; i++) {
    const x = sx + 1 + i
    c.cell(x, Y, x < kx ? GL.heavyH : GL.lightH, x < kx ? T.lit2 : T.groove1, bg)
  }
  c.cell(kx, Y, GL.dot, T.knob, bg)
  seekHit(u, sx + 1, Y, 10)
  plainTransport(u, sx + 13, Y, bg)
}

/** `◀◀ ▶ ❚❚ ■ ▶▶` as plain glyphs (12 cols), the active one lit; clickable. */
function plainTransport(u: Ui, x: number, y: number, bg: number): number {
  const { c, T } = u
  const tr: [string, string, () => void, boolean][] = [
    ["◀◀", "prev", () => u.act.prev(), false],
    ["▶", "play", () => u.act.play(), u.st === "play"],
    ["❚❚", "pause", () => u.act.pause(), u.st === "pause"],
    ["■", "stop", () => u.act.stop(), false],
    ["▶▶", "next", () => u.act.next(), false],
  ]
  for (const [g, id, fn, on] of tr) {
    const k = id + y
    const lit = on || u.now - (u.pressed.get(k) ?? -1e9) < 120
    c.put(x, y, g, lit ? T.lit : T.ink, bg, lit ? BOLD : 0)
    c.hit(x, y, widthOf(g), 1, (_x, _y, p) => {
      if (p !== "down") return
      u.pressed.set(k, u.now)
      fn()
    })
    x += widthOf(g) + 1
  }
  return x - 1
}

/** Now Playing at 80×24 (not in the mockup): one window with the clock, the info and the queue's head. */
export function drawCompactNP(u: Ui, X: number, Y: number, W: number, H: number, withTransport = true): void {
  const { c, T } = u
  win(u, "np", X, Y, W, H, t("c.win.np.title"), u.agent.active)
  const wx = X + 3
  const ww = W - 6
  well(u, wx, Y + 2, ww, 7)
  drawClock(u, X + 5, Y + 2, 1, 1)
  const ix = X + W - 32
  const iw = 28
  for (let r = Y + 2; r <= Y + 8; r++) c.cell(ix - 2, r, GL.dashV, T.ghost, T.lcd)
  nowInfo(u, ix, Y + 2, iw)
  agentLine(u, ix, Y + 7, iw, T.lcd)
  djLine(u, ix, Y + 8, iw, T.lcd)
  titleBlock(u, wx, Y + 10, ww)
  segmented(u, wx, Y + 14, ww)
  const cx = withTransport ? transport(u, wx, Y + 17, false) : wx - 2
  c.put(cx + 2, Y + 17, t("c.vol"), T.ink2, T.metal, BOLD)
  volBar(u, cx + 6, Y + 17, Math.max(6, wx + ww - cx - 6))
  upNext(u, wx, Y + 19, ww)
  upNextRest(u, wx, Y + 20, ww, H - 23)
  keycaps(u, wx + ww, Y + H - 2, [[t("c.key.space"), t("c.cap.play")], ["t", t("c.cap.time")], ["s", t("c.cap.skin")], ["5", t("c.cap.back")]], true)
}

// ── small layouts (odd/tasks/responsive.md) ───────────────────────────────────

/** The 3×3 clock: 7 segments on a 3×5 px grid (a row 5 px blank), lit or ghost, as █ ▀ ▄. */
const SEG3: Record<string, [number, number][]> = {
  a: [[0, 0], [1, 0], [2, 0]],
  b: [[2, 0], [2, 1], [2, 2]],
  c: [[2, 2], [2, 3], [2, 4]],
  d: [[0, 4], [1, 4], [2, 4]],
  e: [[0, 2], [0, 3], [0, 4]],
  f: [[0, 0], [0, 1], [0, 2]],
  g: [[0, 2], [1, 2], [2, 2]],
}
/** The 3×3 clock's width: mm:ss, 3-col digits, 1-col gaps, a 1-col colon. */
export const CLOCK3_W = 17

export function clock3(u: Ui, x: number, y: number): void {
  const { c, T } = u
  const W = CLOCK3_W
  const m = new Uint8Array(W * 6)
  const power = u.now - u.t0 < 150
  const off = u.st === "pause" && u.now % 1000 >= 500
  const str = MMSS(u.st === "stop" && !u.track ? 0 : u.showRemain ? u.duration - u.position : u.position)
  const lit = (v: boolean) => (power ? 2 : off ? 1 : v ? 2 : 1)
  const set = (px: number, py: number, v: number) => {
    const k = py * W + px
    if (v > m[k]!) m[k] = v
  }
  ;[0, 4, 10, 14].forEach((ox, k) => {
    const d = DIG[Number(str[k < 2 ? k : k + 1])]!
    for (const sg in SEG3) for (const [px, py] of SEG3[sg]!) set(ox + px, py, lit(d.includes(sg)))
  })
  set(8, 1, lit(true))
  set(8, 3, lit(true))
  const col = (v: number) => (v === 2 ? T.lit : v === 1 ? T.ghost : T.lcd)
  for (let r = 0; r < 3; r++)
    for (let i = 0; i < W; i++) {
      const top = m[r * 2 * W + i]!
      const bot = m[(r * 2 + 1) * W + i]!
      if (top === 2 && bot === 2) c.cell(x + i, y + r, GL.full, T.lit, T.lcd)
      else if (top === 2) c.cell(x + i, y + r, GL.up, T.lit, col(bot))
      else if (bot === 2) c.cell(x + i, y + r, 0x2584, T.lit, col(top))
      else if (top || bot) c.cell(x + i, y + r, GL.up, col(top), col(bot))
      else c.cell(x + i, y + r, SP, T.lit, T.lcd)
    }
  c.hit(x, y, W, 3, (_x, _y, p) => p === "down" && u.act.toggleRemain())
}

/** `● AGENT` in amber when the agent picked the track. */
function agentLed(u: Ui, x: number, y: number, bg: number): void {
  if (!u.agent.active) return
  u.c.cell(x, y, GL.dot, u.T.amber, bg)
  u.c.put(x + 2, y, t("c.agent"), u.T.amber, bg, BOLD)
}

/**
 * The mini player window: title bar; an LCD panel with the 3×3 clock and the state glyph on the
 * left, the marquee, artist and stream info on the right; segmented progress; transport + volume.
 * `H` 7 (with the bottom edge), 6 (open bottom) or 5 (no transport row either).
 */
export function drawMini(u: Ui, X: number, Y: number, W: number, H: number, withTransport = true): void {
  const { c, T } = u
  const h = Math.min(7, H)
  win(u, "mini", X, Y, W, h, t("c.win.main.title"), u.agent.active, h < 7)
  c.fill(X + 1, Y + 1, W - 2, Math.min(4, h - 1), SP, T.lit, T.lcd)
  statusGlyph(u, X + 2, Y + 2, T.lcd)
  clock3(u, X + 5, Y + 1)
  const rx = X + 5 + CLOCK3_W + 2
  const rw = X + W - 2 - rx
  if (rw > 0) {
    marquee(u, rx, Y + 1, rw, T.lcd, u.titleMarquee)
    const trk = u.track
    c.put(rx, Y + 2, fit(trk ? trk.artists : t("c.np.hint"), rw), T.lit2, T.lcd)
    const info = streamInfo(u)
    c.put(rx, Y + 3, fit(`${info.kbps} ${t("c.unit.kbps")} · ${info.khz} ${t("c.unit.khz")}`, rw), info.on ? T.lit2 : T.ghostBright, T.lcd)
  }
  if (h >= 5) {
    const f = u.duration ? Math.min(1, u.position / u.duration) : 0
    const pw = W - 4
    const litN = Math.round(f * pw)
    for (let i = 0; i < pw; i++) c.cell(X + 2 + i, Y + 4, GL.left, i < litN ? T.lit : T.ghost, T.lcd)
    seekHit(u, X + 2, Y + 4, pw)
  }
  if (h >= 6) {
    const y = Y + 5
    let x = X + 2
    if (withTransport) x = plainTransport(u, x, y, T.metal) + 2
    else {
      c.put(x, y, t("c.vol"), T.ink2, T.metal, BOLD)
      x += 4
    }
    const agentW = u.agent.active ? 8 : 0
    const vw = X + W - 2 - x - agentW
    if (vw >= 4) volBar(u, x, y, vw)
    agentLed(u, X + W - 2 - 7, y, T.metal)
  }
}

/** The tracks after the current one, in a window of their own (under the mini player). */
export function drawUpNextWin(u: Ui, X: number, Y: number, W: number, H: number): void {
  const { c, T } = u
  win(u, "upnext", X, Y, W, H, t("c.win.upnext.title"))
  const ww = W - 4
  for (let r = 0; r < H - 2; r++) {
    const t = u.queue[u.index + 1 + r]
    const y = Y + 1 + r
    if (!t) {
      if (r === 0) c.put(X + 2, y, "—", T.ink3, T.metal)
      return
    }
    const cx = c.put(X + 2, y, `${r + 1}`.padStart(2) + " ", T.ink3, T.metal)
    const tail = ` · ${t.artists}`
    const end = c.put(cx, y, fit(t.title, Math.max(6, X + 2 + ww - cx - Math.min(widthOf(tail), 20))), t.by === "agent" ? T.amber : T.ink, T.metal)
    c.put(end, y, fit(tail, X + 2 + ww - end), T.ink2, T.metal)
  }
}

/** What micro's row 0 holds, by priority, at `W` cols: the widths the title and progress get. */
export function microPlan(W: number, glyphW: number, elapsed: string, title: string, artist: string, dur: string): { title: number; progress: number; artist: number; dur: number } {
  const avail = W - 2
  const tw = widthOf(title)
  let room = avail - (glyphW + 1 + elapsed.length + 1)
  const keep = Math.min(tw, 8)
  const plan = { title: 0, progress: 0, artist: 0, dur: 0 }
  if (room - 7 >= keep) {
    plan.progress = 6
    room -= 7
  }
  const aw = Math.min(widthOf(artist), 24)
  if (aw && room - (aw + 1) >= keep) {
    plan.artist = aw
    room -= aw + 1
  }
  if (dur && room - (dur.length + 1) >= keep) {
    plan.dur = dur.length
    room -= dur.length + 1
  }
  plan.title = Math.max(0, Math.min(tw, room))
  if (plan.progress) plan.progress += room - plan.title
  return plan
}

/** Windowshade lines (layout 7): rows 0–3 by what fits, on title-bg. */
export function drawMicro(u: Ui, W: number, H: number): void {
  const { c, T } = u
  const rows = Math.min(H, 4)
  const bg = T.titleBg
  c.region("micro", 0, 0, W, rows)
  c.fill(0, 0, W, rows, SP, T.ink, bg)
  const trk = u.track
  const glyphW = u.st === "pause" ? 2 : 1
  const off = u.st === "pause" && u.now % 1000 >= 500
  const elapsed = (u.showRemain ? "-" : "") + mmss(u.showRemain ? u.duration - u.position : u.position)
  const dur = u.duration ? mmss(u.duration) : ""
  const plan = microPlan(W, glyphW, elapsed, u.titleMarquee.text, trk?.artists.split(",")[0]?.trim() ?? "", trk ? dur : "")
  let x = 1
  statusGlyph(u, x, 0, bg)
  x += glyphW + 1
  x = c.put(x, 0, elapsed, off ? T.ghost : T.lit, bg, BOLD)
  c.hit(x - elapsed.length, 0, elapsed.length, 1, (_x, _y, p) => p === "down" && u.act.toggleRemain())
  x += 1
  if (plan.title) {
    marquee(u, x, 0, plan.title, bg, u.titleMarquee)
    x += plan.title + 1
  }
  if (plan.progress) {
    const f = u.duration ? Math.min(1, u.position / u.duration) : 0
    const kx = Math.round(f * (plan.progress - 1))
    for (let i = 0; i < plan.progress; i++) c.cell(x + i, 0, i < kx ? GL.heavyH : GL.lightH, i < kx ? T.lit2 : T.groove1, bg)
    c.cell(x + kx, 0, GL.dot, T.knob, bg)
    seekHit(u, x, 0, plan.progress)
    x += plan.progress + 1
  }
  if (plan.artist) {
    x = c.put(x, 0, fit(trk!.artists.split(",")[0]!.trim(), plan.artist), T.lit2, bg) + 1
  }
  if (plan.dur) c.put(x, 0, dur, T.ink2, bg)
  if (rows >= 2) {
    const next = u.queue[u.index + 1]
    const cx = c.put(1, 1, t("c.micro.next"), T.lit2, bg)
    c.put(cx, 1, fit(next ? next.title : "—", W - 1 - cx), T.lit2, bg)
  }
  if (rows >= 3) {
    const sets: [string, string][][] = [
      [[t("c.key.space"), t("c.cap.play")], ["n", t("c.cap.next")], ["p", t("c.cap.prev")]],
      [[t("c.key.space"), t("c.cap.play")], ["n", t("c.cap.next")]],
      [[t("c.key.space"), ""], ["n", ""], ["p", ""]],
      [[t("c.key.space"), ""]],
    ]
    const widthOfCaps = (pairs: [string, string][]) => pairs.reduce((a, p, i) => a + p[0].length + 2 + (p[1] ? 1 + p[1].length : 0) + (i ? 2 : 0), 0)
    const pick = sets.find((p) => widthOfCaps(p) <= W - 2)
    if (pick) {
      let cx = 1
      pick.forEach((p, i) => {
        if (i) cx += 2
        cx = c.put(cx, 2, ` ${p[0]} `, T.ink, T.face, BOLD)
        if (p[1]) cx = c.put(cx + 1, 2, p[1], T.ink3, bg)
      })
    }
  }
  if (rows >= 4) {
    const bands = u.vis?.bands
    const bw = Math.max(1, Math.floor((W - 2 + 1) / 8) - 1)
    const total = 8 * bw + 7
    const x0 = Math.floor((W - total) / 2)
    for (let b = 0; b < 8; b++) {
      const v = Math.min(1, bandRange(bands, b, 8, 2, 60) * 1.05)
      const k = u.st === "play" ? Math.max(1, Math.round(v * 8)) : 1
      for (let i = 0; i < bw; i++) c.cell(x0 + b * (bw + 1) + i, 3, EIGHTS[k]!, specAt(v - 1e-6), bg)
    }
  }
}

/** One centered line (layout 8): `▶ 1:23 ♪`. */
export function drawNano(u: Ui, W: number, H: number): void {
  const { c, T } = u
  const y = Math.floor((H - 1) / 2)
  if (u.titleMarquee.toast) {
    c.region("nano", 0, y, W, 1)
    c.cput(0, W, y, u.titleMarquee.text, u.titleMarquee.color, T.desk, BOLD)
    return
  }
  const glyph = u.st === "play" ? "▶" : u.st === "pause" ? "❚❚" : "■"
  const time = mmss(u.position)
  const base = `${glyph} ${time}`
  const s = widthOf(base) + 2 <= W ? `${base} ♪` : base
  const x = Math.floor((W - widthOf(s)) / 2)
  c.region("nano", 0, y, W, 1)
  const off = u.st === "pause" && u.now % 1000 >= 500
  const gx = c.put(x, y, glyph, T.lit, T.desk, BOLD)
  const tx = c.put(gx + 1, y, fit(time, W - gx - 1), off ? T.ghost : T.lit, T.desk, BOLD)
  if (s !== base) c.put(tx + 1, y, "♪", T.lit2, T.desk)
}

export const TABS: [string, string][] = [["c.tab.home", "home"], ["c.tab.search", "search"], ["c.tab.library", "library"], ["c.tab.queue", "queue"], ["c.tab.now", "now"]]

/** The small layout's tab strip: `Home Search Library Queue Now`, the active one lit bold. */
export function drawTabs(u: Ui, Y: number, W: number, active: string, go: (tab: string) => void, X = 0): void {
  const { c, T } = u
  c.noClip()
  c.region("tabs", X, Y, W, 1)
  c.fill(X, Y, W, 1, SP, T.lit2, T.lcd)
  let x = X + 1
  for (const [id, tab] of TABS) {
    const on = tab === active
    const label = t(id as StringId)
    if (x + widthOf(label) > X + W - 1) break
    const end = c.put(x, Y, label, on ? T.lit : T.lit2, T.lcd, on ? BOLD : 0)
    c.hit(x, Y, end - x, 1, (_x, _y, p) => p === "down" && go(tab))
    x = end + 1
  }
}

/** The small layout's search input row: `› query█`. */
export function drawSearchRow(u: Ui, Y: number, W: number, X = 0): void {
  const { c, T } = u
  c.region("searchrow", X, Y, W, 1)
  c.fill(X, Y, W, 1, SP, T.lit, T.lcd)
  c.cell(X + 1, Y, GL.prompt, T.lit, T.lcd, BOLD)
  const room = W - 4
  if (u.lib.query || u.lib.typing) {
    const start = Math.max(0, u.lib.cursor - room + 1)
    c.put(X + 3, Y, fit(Array.from(u.lib.query).slice(start, start + room).join(""), room), T.lit, T.lcd)
    if (u.lib.typing && u.now % 1000 < 500) c.cell(X + 3 + u.lib.cursor - start, Y, GL.full, T.lit, T.lcd)
  } else c.put(X + 3, Y, fit(t("c.search.placeholder"), room), T.ghostBright, T.lcd)
  c.hit(X, Y, W, 1, (_x, _y, p) => p === "down" && u.act.search())
}

/** The small layout's list: one LCD list, no window chrome, header + rows. */
export function drawSmallList(u: Ui, Y: number, W: number, H: number, list: ListModel, X = 0): void {
  u.c.region("list", X, Y, W, H)
  u.c.fill(X, Y, W, H, SP, u.T.lit2, u.T.lcd)
  if (u.lib.onEmptyMenu) {
    const fn = u.lib.onEmptyMenu
    u.c.hit(X, Y, W, H, () => undefined, false, () => fn(X + 2, Y + 2))
  }
  drawList(u, X, Y, W, H, list)
}

export interface MenuItem {
  label: string
  key?: string
  sep?: boolean
  disabled?: boolean
  run?: () => void
}

export interface MenuModel {
  x: number
  y: number
  items: MenuItem[]
  sel: number
  /** A 1-row strip (micro, nano). */
  strip: boolean
}

/** The menu's size: width = longest item + longest keycap + 4 inside the rails. */
export function menuSize(m: MenuModel): { w: number; h: number } {
  const items = m.items.filter((i) => !i.sep)
  const lw = Math.max(...items.map((i) => widthOf(i.label)))
  const kw = Math.max(0, ...items.map((i) => (i.key ? widthOf(i.key) : 0)))
  return { w: lw + kw + 4 + 2, h: m.items.length + 2 }
}

/** The right-click menu: a popup window (title strip without text), items, keycaps, separators. */
export function drawMenu(u: Ui, m: MenuModel, W: number, H: number, choose: (i: number) => void): { x: number; y: number; w: number; h: number } {
  const { c, T } = u
  c.noClip()
  if (m.strip) {
    const y = Math.max(0, Math.min(H - 1, m.y))
    c.region("menu", 0, y, W, 1)
    c.fill(0, y, W, 1, SP, T.ink, T.metal)
    let x = 1
    m.items.forEach((it, i) => {
      if (it.sep || x >= W - 1) return
      const on = i === m.sel
      const label = fit(it.label, W - 1 - x)
      const end = c.put(x, y, label, it.disabled ? T.ink3 : on ? T.white : T.ink, on ? T.select : T.metal)
      c.hit(x, y, end - x, 1, (_x, _y, p) => p === "down" && !it.disabled && choose(i))
      x = end + 2
    })
    return { x: 0, y, w: W, h: 1 }
  }
  const size = menuSize(m)
  const w = Math.min(W, size.w)
  const h = Math.min(H, size.h)
  const x = Math.max(0, Math.min(W - w, m.x))
  const y = Math.max(0, Math.min(H - h, m.y))
  win(u, "menu", x, y, w, h, "")
  const kw = Math.max(0, ...m.items.map((i) => (i.key ? widthOf(i.key) : 0)))
  for (let r = 0; r < Math.min(m.items.length, h - 2); r++) {
    const it = m.items[r]!
    const Y = y + 1 + r
    if (it.sep) {
      for (let i = x + 1; i < x + w - 1; i++) c.cell(i, Y, GL.lightH, T.shadow, T.metal)
      continue
    }
    const on = r === m.sel && !it.disabled
    const bg = on ? T.select : T.metal
    c.fill(x + 1, Y, w - 2, 1, SP, T.ink, bg)
    c.put(x + 2, Y, fit(it.label, w - 4 - (kw ? kw + 2 : 0)), it.disabled ? T.ink3 : on ? T.white : T.ink, bg)
    if (it.key) c.rput(x + w - 3, Y, it.key, on ? T.white : T.ink3, bg)
    c.hit(x + 1, Y, w - 2, 1, (_x, _y, p) => p === "down" && !it.disabled && choose(r))
  }
  return { x, y, w, h }
}

/** Below 12×1: the message, shortened to fit, else blank. */
export function drawTooSmall(u: Ui, W: number, H: number): void {
  const { c, T } = u
  c.fill(0, 0, W, H, SP, T.ink, T.desk)
  const msg = [t("c.toosmall.long"), t("c.toosmall.short")].find((m) => widthOf(m) <= W)
  if (!msg) return
  const y = Math.max(0, Math.floor(H / 2) - (H >= 2 ? 1 : 0))
  c.region("toosmall", 0, y, W, Math.min(2, H - y))
  c.cput(0, W, y, msg, T.titleText, T.desk, BOLD)
  const need = t("c.toosmall.need", { a: W, b: H })
  if (H >= 2 && widthOf(need) <= W) c.cput(0, W, y + 1, need, T.ink3, T.desk)
}
