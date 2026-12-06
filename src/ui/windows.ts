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
import { t } from "../i18n.ts"
import { mulC, specAt, type Tokens } from "./skin.ts"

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
  onRow?: (i: number) => void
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
  marquee: { text: string; color: number; off: number; toast: boolean }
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
  libPlay(): void
  libQueue(): void
  libRadio(): void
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

function win(u: Ui, id: string, x: number, y: number, w: number, h: number, title: string, agent = false): void {
  const { c, T } = u
  c.noClip()
  const foc = u.focus === id || (id === "ml" && u.focus === "tree")
  c.fill(x, y + 1, w, h - 1, SP, T.ink, T.metal)
  for (let i = 1; i < w - 1; i++) {
    const X = x + i
    c.cell(X, y, X % 2 === 0 ? GL.dblH : GL.lightH, X % 2 === 0 ? T.groove1 : T.groove2, T.titleBg)
  }
  c.cell(x, y, GL.tl, T.hi, T.titleBg)
  c.cell(x + w - 1, y, GL.tr, T.shadow, T.titleBg)
  c.cell(x + 2, y, GL.dia, agent ? (foc ? T.amber : T.amber2) : foc ? T.lit : T.ledOff, T.titleBg)
  c.put(x + 3, y, ` ${spaced(title)} `, foc ? T.titleText : T.titleDim, T.titleBg, BOLD)
  c.put(x + w - 7, y, " – ", T.ink2, T.titleBg)
  c.put(x + w - 4, y, " × ", T.ink2, T.titleBg)
  for (let j = y + 1; j < y + h - 1; j++) {
    c.cell(x, j, GL.l8, T.hi, T.metal)
    c.cell(x + w - 1, j, GL.r8, T.shadow, T.metal)
  }
  c.cell(x, y + h - 1, GL.bl, T.hi, T.metal)
  for (let i = 1; i < w - 1; i++) c.cell(x + i, y + h - 1, GL.bot8, T.shadow, T.metal)
  c.cell(x + w - 1, y + h - 1, GL.br, T.shadow, T.metal)
  c.setClip(x + 1, y + 1, x + w - 1, y + h - 1)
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

function marquee(u: Ui, x: number, y: number, w: number, bg: number): void {
  const { c, T } = u
  const m = u.marquee
  if (m.toast || widthOf(m.text) <= w) {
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

function seekBar(u: Ui, x: number, y: number, w: number): void {
  const { c, T } = u
  const f = u.duration ? Math.min(1, u.position / u.duration) : 0
  const kx = x + Math.round(f * (w - 3))
  for (let i = 0; i < w; i++) c.cell(x + i, y, GL.heavyH, x + i < kx + 1 ? T.lit2 : T.groove, T.metal)
  c.cell(kx, y, GL.right, T.knob, T.metal)
  c.cell(kx + 1, y, GL.full, T.knob, T.metal)
  c.cell(kx + 2, y, GL.left, T.knob, T.metal)
  c.hit(x, y, w, 1, (cx, _y, p) => p === "up" && u.act.seek(Math.max(0, Math.min(1, (cx - x) / (w - 1))) * u.duration), true)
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

function drawList(u: Ui, x: number, y: number, w: number, h: number, o: ListModel): void {
  const { c, T } = u
  const cols = layoutCols(o.cols.map((col) => ({ ...col })), w - 1)
  const rows = o.rows
  const vis = h - 1
  c.fill(x, y, w, 1, SP, T.ink, T.face)
  cols.forEach((col, k) => {
    const lab = col.l + (o.sort === k ? " " + ((o.dir ?? 1) > 0 ? "▴" : "▾") : "")
    const s = fit(lab, col.ww! - 2)
    const sx = col.r ? x + col.x! + col.ww! - 1 - widthOf(s) : x + col.x! + 1
    c.put(sx, y, s, T.ink, T.face, BOLD)
    if (o.sort === k) c.cell(sx + widthOf(s) - 1, y, (o.dir ?? 1) > 0 ? GL.upT : GL.down, T.ink, T.face, 0)
    if (k < cols.length - 1) c.cell(x + col.x! + col.ww!, y, GL.lightV, T.shadow, T.face)
  })
  const total = rows.length
  const scroll = Math.max(0, Math.min(total - vis, o.sel - vis + 2))
  for (let r = 0; r < vis; r++) {
    const idx = r + scroll
    const Y = y + 1 + r
    if (idx >= total) break
    const isSel = idx === o.sel
    const isPlay = idx === o.play
    const bg = isSel ? T.select : idx % 2 ? T.zebra : T.lcd
    const fg = isSel ? T.white : isPlay ? T.litWhite : T.lit2
    const at = isPlay ? BOLD : 0
    c.fill(x, Y, w - 1, 1, SP, fg, bg)
    cols.forEach((col, k) => {
      if (k === 0) {
        if (isPlay) {
          indicator(u).forEach((v, j) => c.cell(x + col.x! + col.ww! - 4 + j, Y, EIGHTS[v]!, isSel ? T.white : T.lit, bg))
          return
        }
        const agent = o.agentRow?.(idx)
        c.rput(x + col.x! + col.ww! - 2, Y, String(idx + 1), isSel ? T.white : agent ? T.amber2 : T.ghostBright, bg, 0)
        return
      }
      const s = fit(rows[idx]![k - 1] ?? "", col.ww! - 2)
      if (col.r) c.rput(x + col.x! + col.ww! - 2, Y, s, fg, bg, at)
      else c.put(x + col.x! + 1, Y, s, fg, bg, at)
    })
    if (o.onRow) {
      const fn = o.onRow
      c.hit(x, Y, w - 1, 1, (_x, _y, p) => p === "down" && fn(idx))
    }
  }
  if (!total) {
    const msg = o.loading ? "Loading…" : (o.empty ?? "")
    if (msg) c.cput(x, w - 1, y + 1 + Math.floor((vis - 1) / 2), msg, o.loading ? T.lit2 : T.ghostBright, T.lcd)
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
  let cx = c.put(x, y, "AGENT", on ? T.amber : T.ghostBright, bg, BOLD)
  cx = c.put(cx, y, " ▸ ", on ? T.amber2 : T.ghost, bg)
  c.put(cx, y, fit(on ? u.agent.mood : u.dj.on ? "standby" : "off", x + w - cx), on ? T.amber : T.ghostBright, bg)
}

function djLine(u: Ui, x: number, y: number, w: number, bg: number): void {
  const { c, T } = u
  const cx = c.put(c.put(x, y, "DJ", u.dj.on ? T.lit : T.ghostBright, bg, BOLD), y, " ▸ ", T.lit2, bg)
  c.put(cx, y, fit(u.dj.on ? (u.dj.taste ? `taste: ${u.dj.taste}` : "on") : "off", x + w - cx), u.dj.on ? T.lit2 : T.ghostBright, bg)
}

function streamInfo(u: Ui): { kbps: string; khz: string; on: boolean } {
  const on = u.st !== "stop" && u.kbps > 0
  return { kbps: on ? String(u.kbps) : "---", khz: u.khz ? String(u.khz) : "--", on }
}

// ── windows ───────────────────────────────────────────────────────────────────

export function drawMain(u: Ui, X: number, Y: number): void {
  const { c, T } = u
  win(u, "main", X, Y, 56, 16, "YTM")
  well(u, X + 3, Y + 2, 50, 10)
  statusGlyph(u, X + 4, Y + 2, T.lcd)
  drawClock(u, X + 6, Y + 2, 1, 1)
  const info = streamInfo(u)
  c.rput(X + 51, Y + 2, info.kbps, info.on ? T.lit : T.ghostBright, T.lcd, BOLD)
  c.rput(X + 51, Y + 3, "kbps", T.lit2, T.lcd)
  c.rput(X + 51, Y + 4, info.khz, u.khz ? T.lit : T.ghostBright, T.lcd, BOLD)
  c.rput(X + 51, Y + 5, "kHz", T.lit2, T.lcd)
  c.rput(X + 51, Y + 6, "mono", u.channels === 1 ? T.lit : T.ghost, T.lcd, u.channels === 1 ? BOLD : 0)
  c.rput(X + 51, Y + 7, "stereo", u.channels >= 2 ? T.lit : T.ghost, T.lcd, u.channels >= 2 ? BOLD : 0)
  mini(u, X + 4, Y + 8)
  marquee(u, X + 29, Y + 9, 23, T.lcd)
  agentLine(u, X + 29, Y + 10, 23, T.lcd)
  djLine(u, X + 29, Y + 11, 23, T.lcd)
  seekBar(u, X + 3, Y + 13, 30)
  button(u, X + 34, Y + 13, " ● SHUF ", "shuf", { on: u.shuffle, fn: () => u.act.shuffle() })
  button(u, X + 44, Y + 13, " ● REP ", "rep", { on: u.repeat, fn: () => u.act.repeat() })
  transport(u, X + 3, Y + 14, false)
  volBar(u, X + 32, Y + 14, 12)
  balBar(u, X + 45, Y + 14, 8)
}

export function drawEQ(u: Ui, X: number, Y: number): void {
  const { c, T } = u
  const eq = u.eq
  win(u, "eq", X, Y, 56, 13, "EQUALIZER")
  button(u, X + 2, Y + 1, " ● ON    ", "eqon", { on: eq.on, fn: () => u.act.eqOn() })
  button(u, X + 2, Y + 2, " ● AUTO  ", "eqauto", { on: eq.auto, fn: () => u.act.eqAuto() })
  button(u, X + 2, Y + 3, "PRESETS ▾", "eqpre", { fn: () => u.act.eqPreset() })
  const wx = X + 14
  const ww = 39
  const wy = Y + 2
  well(u, wx, wy, ww, 2, { noBottom: true })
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
  for (let r = 0; r < 2; r++)
    for (let col = 0; col < ww; col++) {
      let b = 0
      for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 2; xx++) if (dots[(r * 4 + yy) * DW + col * 2 + xx]) b |= BRAILLE[yy]![xx]!
      if (b) c.cell(wx + col, wy + r, 0x2800 + b, eq.on ? T.lit : T.lit2, T.lcd)
      else if (col % 4 === 2) c.cell(wx + col, wy + r, 0x2800 + (r === 0 ? 0x40 : 0x01), T.ghost, T.lcd)
    }
  const focused = u.focus === "eq"
  const slider = (x: number, g: number, label: string, i: number) => {
    const k = Math.round(((g + 12) / 24) * 6)
    const chosen = focused && u.eqBand === i
    for (let r = 0; r < 7; r++) {
      const yy = Y + 10 - r
      if (r === k) c.cell(x, yy, GL.bar, chosen ? T.lit : T.knob, T.metal)
      else if (r < k) c.cell(x, yy, GL.heavyV, eq.on ? specAt((r + 0.5) / 7) : T.ink3, T.metal)
      else c.cell(x, yy, GL.lightV, T.groove, T.metal)
    }
    c.cput(x - 1, 3, Y + 11, label, chosen ? T.lit : T.ink2, T.metal, chosen ? BOLD : 0)
    c.hit(x - 1, Y + 4, 3, 7, (_cx, cy, p) => {
      if (p === "move" || p === "down") u.act.eqBand(i, Math.round((Math.max(0, Math.min(6, Y + 10 - cy)) / 6) * 24 - 12))
    }, true)
  }
  slider(X + 7, eq.gains[0]!, "PRE", 0)
  EQ_LABELS.slice(1).forEach((l, i) => slider(bx(i), eq.gains[i + 1]!, l, i + 1))
  c.rput(X + 11, Y + 4, "+12", T.ink3, T.metal)
  c.rput(X + 11, Y + 7, "0", T.ink3, T.metal)
  c.rput(X + 11, Y + 10, "-12", T.ink3, T.metal)
}

const MODES = ["BARS", "SCOPE", "PLASMA"]

export function drawViz(u: Ui, X: number, Y: number, W: number, H: number): void {
  const { c, T } = u
  win(u, "viz", X, Y, W, H, "VISUALIZATION")
  const wx = X + 3
  const wy = Y + 2
  const ww = W - 6
  const wh = H - 5
  well(u, wx, wy, ww, wh)
  vizBody(u, wx, wy, ww, wh)
  const by = Y + H - 2
  let bx = X + 3
  MODES.forEach((l, m) => {
    bx = button(u, bx, by, ` ● ${l} `, `vz${m}`, { on: u.vizMode === m, fn: () => u.act.vizMode(m) })
  })
  if (W > 80) keycaps(u, bx + 3, by, [["v", "mode"], ["c", "palette"], ["f", "fullscreen"]])
  const pl = ` ${u.paletteName.toUpperCase()} ▾ `
  button(u, X + W - 4 - widthOf(pl) - 1, by, pl, "vzpal", { fn: () => u.act.palette() })
  if (W > 80) c.rput(X + W - 4 - widthOf(pl) - 3, by, "PALETTE", T.ink2, T.metal)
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
  c.put(x + 1, y, "BROWSE", T.ink, T.face, BOLD)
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
      if (it.agent) c.put(cx, Y, fit(" · agent", x + room - cx), T.amber2, bg)
    } else if (it.mood !== undefined) {
      const cx = c.put(x + 4, Y, "Mood ", it.sel ? T.white : T.lit2, bg)
      c.put(cx, Y, fit(it.mood || "none", x + w - 1 - cx), it.mood ? T.amber : T.ghostBright, bg)
    } else c.put(x + 4, Y, fit(it.t, room - 4), it.sel ? T.white : T.lit2, bg)
    if (it.go) {
      const go = it.go
      c.hit(x, Y, w, 1, (_x, _y, p) => p === "down" && go())
    }
  }
}

export function drawML(u: Ui, X: number, Y: number, W: number, H: number): void {
  const { c, T } = u
  const compact = W < 100
  win(u, "ml", X, Y, W, H, u.lib.title)
  const sw = compact ? 38 : 44
  const sx = X + 3
  const sy = Y + 2
  well(u, sx, sy, sw, 1)
  c.cell(sx + 1, sy, GL.prompt, T.lit, T.lcd, BOLD)
  const blinkOn = u.now % 1000 < 500
  if (u.lib.query || u.lib.typing) {
    const room = sw - 4
    const q = u.lib.query
    const start = Math.max(0, u.lib.cursor - room + 1)
    c.put(sx + 3, sy, Array.from(q).slice(start, start + room).join(""), T.lit, T.lcd)
    if (u.lib.typing && blinkOn) c.cell(sx + 3 + u.lib.cursor - start, sy, GL.full, T.lit, T.lcd)
  } else c.put(sx + 3, sy, fit("Search songs, albums, artists", sw - 4), T.ghostBright, T.lcd)
  c.hit(sx, sy, sw, 1, (_x, _y, p) => p === "down" && u.act.search())
  const capsEnd = compact ? sx + sw : sx + sw + 3 + keycaps(u, sx + sw + 3, sy, [["/", "search"], ["Esc", "clear"]])
  const ax = X + W - 4
  let right = ax
  if (u.account) {
    const name = fit(u.account, Math.max(4, ax - capsEnd - 3))
    c.rput(ax, sy, name, T.ink, T.metal)
    c.cell(ax - widthOf(name) - 1, sy, GL.dot, T.lit, T.metal)
    right = ax - widthOf(name) - 3
  }
  tierBadge(u, right, sy, capsEnd + 2)
  const treeW = compact ? 20 : 25
  const top = Y + 5
  const bot = Y + H - 4
  const wh = bot - top + 1
  well(u, sx, top, treeW, wh)
  drawTree(u, sx, top, treeW, wh)
  const lx = sx + treeW + 3
  const lw = X + W - 3 - lx
  well(u, lx, top, lw, wh)
  drawList(u, lx, top, lw, wh, u.lib.list)
  const st = Y + H - 2
  const caps: [string, string][] = compact ? [["Enter", "play"], ["a", "queue"]] : [["Enter", "play"], ["a", "queue"], ["Tab", "focus"]]
  const capsW = caps.reduce((a, p, i) => a + p[0].length + 3 + p[1].length + (i ? 2 : 0), 0)
  const buttonsW = 3 + 10 + 11 + (compact ? 0 : 11)
  const room = X + W - 4 - capsW - 2 - sx - buttonsW
  let cx = c.put(sx, st, fit(u.lib.status, Math.max(0, room)), T.ink2, T.metal) + 3
  cx = button(u, cx, st, " ▶ PLAY ", "mlplay", { fn: () => u.act.libPlay() })
  cx = button(u, cx, st, " + QUEUE ", "mlq", { fn: () => u.act.libQueue() })
  if (!compact) button(u, cx, st, " ◎ RADIO ", "mlradio", { fn: () => u.act.libRadio() })
  keycaps(u, X + W - 4, st, caps, true)
}

/**
 * The account tier, right-aligned at `x`: Premium in an accent outline, Free in a dim one, or a
 * dim "Not signed in". Skipped when it doesn't fit after `min`.
 */
function tierBadge(u: Ui, x: number, y: number, min: number): void {
  const { c, T } = u
  if (u.tier === "unknown") return
  const label = t(u.tier === "premium" ? "tier.premium" : u.tier === "free" ? "tier.free" : "tier.signedOut")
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

export function drawArt(u: Ui, X: number, Y: number, pixels: Uint8Array | null): void {
  const { c, T } = u
  win(u, "art", X, Y, 50, 28, "ALBUM ART")
  well(u, X + 2, Y + 2, 46, 23)
  if (pixels && pixels.length >= 46 * 46 * 4) {
    c.pix(X + 2, Y + 2, 46, 23, (i, j) => {
      const k = (j * 46 + i) * 4
      return (pixels[k]! << 16) | (pixels[k + 1]! << 8) | pixels[k + 2]!
    }, false)
  } else c.cput(X + 2, 46, Y + 13, u.track ? "♪" : "NO TRACK", T.ghostBright, T.lcd)
  const t = u.track
  c.cput(X + 2, 46, Y + 26, t ? [t.album, t.year].filter(Boolean).join(" · ") || t.artists : "", T.ink2, T.metal)
}

function nowInfo(u: Ui, ix: number, y: number, iw: number): void {
  const { c, T } = u
  const ir = ix + iw - 1
  statusGlyph(u, ix, y, T.lcd)
  c.put(ix + (u.st === "pause" ? 3 : 2), y, u.st === "play" ? "PLAYING" : u.st === "pause" ? "PAUSED" : "STOPPED", T.lit, T.lcd, BOLD)
  if (u.track) c.rput(ir, y, `${String(u.index + 1).padStart(2, "0")}/${String(u.queue.length).padStart(2, "0")}`, T.lit2, T.lcd)
  marquee(u, ix, y + 2, iw, T.lcd)
  const info = streamInfo(u)
  let cx = c.put(ix, y + 4, info.kbps, info.on ? T.lit : T.ghostBright, T.lcd, BOLD)
  cx = c.put(cx, y + 4, " kbps · ", T.lit2, T.lcd)
  cx = c.put(cx, y + 4, info.khz, u.khz ? T.lit : T.ghostBright, T.lcd, BOLD)
  c.put(cx, y + 4, " kHz", T.lit2, T.lcd)
  c.put(ix, y + 5, "mono", u.channels === 1 ? T.lit : T.ghost, T.lcd, u.channels === 1 ? BOLD : 0)
  c.put(ix + 6, y + 5, "stereo", u.channels >= 2 ? T.lit : T.ghost, T.lcd, u.channels >= 2 ? BOLD : 0)
}

function titleBlock(u: Ui, wx: number, y: number, ww: number): void {
  const { c, T } = u
  const t = u.track
  if (!t) {
    c.put(wx, y, "Nothing playing", T.titleDim, T.metal, BOLD)
    c.put(wx, y + 1, "Press / to search", T.ink2, T.metal)
    return
  }
  c.put(wx, y, fit(t.title, ww), T.titleText, T.metal, BOLD)
  c.put(wx, y + 1, fit(t.artists, ww), T.ink, T.metal)
  const cx = c.put(wx, y + 2, fit([t.album, t.year].filter(Boolean).join(" · "), ww - 20), T.ink2, T.metal)
  if (u.liked) {
    c.cell(cx + 3, y + 2, GL.star, T.ink, T.metal)
    c.put(cx + 5, y + 2, "In Liked songs", T.ink2, T.metal)
  }
}

function segmented(u: Ui, wx: number, y: number, ww: number): void {
  const { c, T } = u
  well(u, wx, y, ww, 1)
  const f = u.duration ? Math.min(1, u.position / u.duration) : 0
  const litN = Math.round(f * ww)
  for (let i = 0; i < ww; i++) c.cell(wx + i, y, GL.left, i < litN ? T.lit : T.ghost, T.lcd)
  c.hit(wx, y, ww, 1, (cx, _y, p) => p === "up" && u.act.seek(Math.max(0, Math.min(1, (cx - wx) / (ww - 1))) * u.duration), true)
  c.put(wx, y + 2, MMSS(u.position), T.ink, T.metal, BOLD)
  c.rput(wx + ww - 1, y + 2, "-" + MMSS(u.duration - u.position), T.ink, T.metal, BOLD)
  c.cput(wx, ww, y + 2, `${Math.round(f * 100)}%`, T.ink3, T.metal)
}

function upNext(u: Ui, wx: number, y: number, ww: number): void {
  const { c, T } = u
  const next = u.queue[u.index + 1]
  let cx = c.put(wx, y, "UP NEXT", T.ink2, T.metal, BOLD)
  c.cell(cx + 1, y, GL.right3, T.ink2, T.metal)
  if (!next) {
    c.put(cx + 3, y, "—", T.ink3, T.metal)
    return
  }
  const tail = ` · ${next.artists}${next.duration ? ` · ${mmss(next.duration)}` : ""}`
  cx = c.put(cx + 3, y, fit(next.title, Math.max(10, wx + ww - cx - 3 - widthOf(tail))), next.by ? T.amber : T.ink, T.metal)
  c.put(cx, y, fit(tail, wx + ww - cx), T.ink2, T.metal)
}

export function drawNP(u: Ui, X: number, Y: number, W: number): void {
  const { c, T } = u
  win(u, "np", X, Y, W, 28, "NOW PLAYING", u.agent.active)
  const wx = X + 3
  const ww = W - 6
  well(u, wx, Y + 2, ww, 13)
  drawClock(u, X + 5, Y + 3, 2, 0)
  const ix = X + W - 26
  const iw = 22
  for (let r = Y + 3; r <= Y + 13; r++) c.cell(ix - 2, r, GL.dashV, T.ghost, T.lcd)
  nowInfo(u, ix, Y + 3, iw)
  c.put(ix, Y + 10, "TOTAL", T.lit2, T.lcd)
  c.rput(ix + iw - 1, Y + 10, MMSS(u.duration), T.lit, T.lcd, BOLD)
  agentLine(u, ix, Y + 12, iw, T.lcd)
  djLine(u, ix, Y + 13, iw, T.lcd)
  titleBlock(u, wx, Y + 16, ww)
  segmented(u, wx, Y + 20, ww)
  let cx = transport(u, wx, Y + 24, true)
  c.put(cx + 3, Y + 24, "VOL", T.ink2, T.metal, BOLD)
  volBar(u, cx + 7, Y + 24, 20)
  let rx = wx + ww
  rx -= " ★ LIKE ".length + 2
  button(u, rx, Y + 24, " ★ LIKE ", "like", { on: u.liked, fn: () => u.act.like() })
  rx -= " ● REP ".length + 2 + 1
  button(u, rx, Y + 24, " ● REP ", "rep2", { on: u.repeat, fn: () => u.act.repeat() })
  rx -= " ● SHUF ".length + 2 + 1
  button(u, rx, Y + 24, " ● SHUF ", "shuf2", { on: u.shuffle, fn: () => u.act.shuffle() })
  upNext(u, wx, Y + 26, ww)
  cx = 0
}

export function drawPL(u: Ui, X: number, Y: number, W: number, H: number, list: ListModel): void {
  const { c, T } = u
  const agentRows = u.queue.some((t) => t.by === "agent")
  win(u, "pl", X, Y, W, H, "PLAYLIST", agentRows)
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
    c.put(wx, Y + H - 2, fit(`▸ ${selected.reason}`, ww), selected.by ? T.amber : T.ink2, T.metal)
    return
  }
  const cx = c.put(wx, Y + H - 2, `${u.queue.length} tracks · ${mmss(total)}${agentRows ? " · " : ""}`, T.ink2, T.metal)
  if (agentRows) c.put(cx, Y + H - 2, fit(`queued by agent${u.agent.mood ? ` (${u.agent.mood})` : ""}`, wx + ww - cx), T.amber, T.metal)
}

export function drawShade(u: Ui, X: number, Y: number, W: number): void {
  const { c, T } = u
  c.noClip()
  const foc = u.focus === "shade"
  const bg = T.titleBg
  c.fill(X, Y, W, 1, SP, T.ink, bg)
  c.cell(X, Y, GL.l8, T.hi, bg)
  c.cell(X + W - 1, Y, GL.r8, T.shadow, bg)
  c.cell(X + 2, Y, GL.dia, u.agent.active ? T.amber : foc ? T.lit : T.ledOff, bg)
  statusGlyph(u, X + 4, Y, bg)
  const off = u.st === "pause" && u.now % 1000 >= 500
  const ts = (u.showRemain ? "-" : "") + MMSS(u.showRemain ? u.duration - u.position : u.position)
  c.rput(X + 11, Y, ts, off ? T.ghost : T.lit, bg, BOLD)
  c.hit(X + 6, Y, 6, 1, (_x, _y, p) => p === "down" && u.act.toggleRemain())
  const mw = W - 48
  marquee(u, X + 14, Y, mw, bg)
  const sx = X + 14 + mw + 2
  c.cell(sx, Y, GL.r8, T.shadow, bg)
  c.cell(sx + 11, Y, GL.l8, T.hi, bg)
  const f = u.duration ? Math.min(1, u.position / u.duration) : 0
  const kx = sx + 1 + Math.round(f * 9)
  for (let i = 0; i < 10; i++) {
    const x = sx + 1 + i
    c.cell(x, Y, x < kx ? GL.heavyH : GL.lightH, x < kx ? T.lit2 : T.groove1, bg)
  }
  c.cell(kx, Y, GL.dot, T.knob, bg)
  c.hit(sx + 1, Y, 10, 1, (cx, _y, p) => p === "up" && u.act.seek(Math.max(0, Math.min(1, (cx - sx - 1) / 9)) * u.duration), true)
  const tr: [string, () => void, boolean][] = [
    ["◀◀", () => u.act.prev(), false],
    ["▶", () => u.act.play(), u.st === "play"],
    ["❚❚", () => u.act.pause(), u.st === "pause"],
    ["■", () => u.act.stop(), false],
    ["▶▶", () => u.act.next(), false],
  ]
  let cx = sx + 13
  for (const [g, fn, on] of tr) {
    c.put(cx, Y, g, on ? T.lit : T.ink, bg)
    c.hit(cx, Y, widthOf(g), 1, (_x, _y, p) => p === "down" && fn())
    cx += widthOf(g) + 1
  }
  c.put(X + W - 7, Y, " – ", T.ink2, bg)
  c.put(X + W - 4, Y, " × ", T.ink2, bg)
}

/** Now Playing at 80×24 (not in the mockup): one window with the clock, the info and the queue's head. */
export function drawCompactNP(u: Ui, X: number, Y: number, W: number, H: number): void {
  const { c, T } = u
  win(u, "np", X, Y, W, H, "NOW PLAYING", u.agent.active)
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
  const cx = transport(u, wx, Y + 17, false)
  c.put(cx + 2, Y + 17, "VOL", T.ink2, T.metal, BOLD)
  volBar(u, cx + 6, Y + 17, Math.max(6, wx + ww - cx - 6))
  upNext(u, wx, Y + 19, ww)
  keycaps(u, wx + ww, Y + H - 2, [["space", "play"], ["t", "time"], ["s", "skin"], ["5", "back"]], true)
}

export function drawTooSmall(u: Ui, W: number, H: number): void {
  const { c, T } = u
  c.fill(0, 0, W, H, SP, T.ink, T.desk)
  const y = Math.max(0, Math.floor(H / 2) - 1)
  c.cput(0, W, y, "Terminal too small", T.titleText, T.desk, BOLD)
  c.cput(0, W, y + 1, `need 80×24 · have ${W}×${H}`, T.ink3, T.desk)
}
