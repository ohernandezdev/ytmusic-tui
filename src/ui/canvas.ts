import { drawImage, type Frame, type Image, setCell, truncate, widthOf, write } from "tui"

export const BOLD = 1
/** A half-block pixel cell, its colors kept packed (32 levels a channel): art, plasma. */
export const PIX = 2
/** A half-block pixel cell with exact colors: the clock. */
export const PIXX = 4

const SPACE = 0x20
/** A cell whose text is a cluster (wide or several code points): kept in `clusters`. */
const CLUSTER = -1
/** The right half of a wide character. */
const CONT = -2

const ASCII = /^[\x20-\x7e]*$/
/** Anything that could make a cluster or a wide cell: combining marks, joiners, selectors, surrogates, CJK. */
const COMPLEX = /[\u0300-\u036f\u0483-\u0489\u0591-\u05bd\u0610-\u061a\u064b-\u065f\u0e31-\u0e3a\u1100-\u115f\u200b-\u200f\u2028-\u202e\u2060-\u206f\u20d0-\u20ff\u2e80-\ua4cf\uac00-\ud7a3\ud800-\udfff\uf900-\ufaff\ufe00-\ufe0f\ufe20-\ufe2f\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/
const segmenter = new Intl.Segmenter()

/** Text cut to `w` cells, ending in `…`, without dangling separators before it (as the mockup). */
export function fit(s: string, w: number): string {
  if (w <= 0) return ""
  if (s.includes("\uFE0F")) s = s.replaceAll("\uFE0F", "")
  if (widthOf(s) <= w) return s
  if (w === 1) return "…"
  return truncate(s, w).replace(/[\s\-·,(]+…$/, "…")
}

/** Letter-spaced window titles: "N O W   P L A Y I N G". */
export const spaced = (s: string) =>
  s
    .split(" ")
    .map((w) => w.split("").join(" "))
    .join("   ")

export interface Hit {
  x: number
  y: number
  w: number
  h: number
  fn: (x: number, y: number, phase: "down" | "move" | "up") => void
  drag?: boolean
  /** A right click here opens this context menu. */
  menu?: () => void
  /** The wheel here: -1 up, 1 down. Such a hit takes no clicks. */
  wheel?: (dir: number) => void
}

/** Where a window or another component was drawn: the tests check every cell is inside one. */
export interface Region {
  id: string
  x: number
  y: number
  w: number
  h: number
  /** A window with the joined frame: ╭╮╰╯ corners, │ rails, ─ bottom. */
  framed: boolean
  /** No bottom edge (the mini window at 5–6 rows). */
  open?: boolean
}

/**
 * The screen as the mockup draws it: a cell buffer (character, fg, bg, attributes) with a clip
 * rect, text, fills, half-block pixel regions and the metal grain, written to tui's cells at the end.
 */
export class Canvas {
  cols = 0
  rows = 0
  ch = new Int32Array(0)
  fg = new Int32Array(0)
  bg = new Int32Array(0)
  at = new Uint8Array(0)
  clusters = new Map<number, string>()
  hits: Hit[] = []
  regions: Region[] = []
  private clip = [0, 0, 0, 0]
  private styleIds = new Map<number, number>()

  resize(cols: number, rows: number): void {
    if (cols === this.cols && rows === this.rows) return
    this.cols = cols
    this.rows = rows
    // The buffers only grow: a resize sweep allocates (and collects) nothing per size.
    const n = cols * rows
    if (n > this.ch.length) {
      const cap = Math.max(n, this.ch.length * 2)
      this.ch = new Int32Array(cap)
      this.fg = new Int32Array(cap)
      this.bg = new Int32Array(cap)
      this.at = new Uint8Array(cap)
    }
  }

  /**
   * Every icon's slot this frame (image or glyph): the icon safe-area rule (DESIGN.md §17) is
   * checked against them: nothing else draws in a slot or the cell on each side of it.
   */
  iconSlots: { x: number; y: number; w: number; h: number }[] = []
  /**
   * Every outlined frame drawn whole this frame (box glyphs, shape images, buttons, the cover):
   * FIDELITY.md checks each corner joins on the capture. Drawn nowhere.
   */
  frames: { x: number; y: number; w: number; h: number; kind: string }[] = []
  /** Named element rects (FIDELITY.md crops, E1–E22): drawn nowhere. */
  marks = new Map<string, { x: number; y: number; w: number; h: number }>()
  /** Sharp images (kitty graphics), placed after the cells in flush. */
  images: { x: number; y: number; w: number; h: number; image: Image }[] = []

  /** "sixel": images aren't handed to tui (it would draw them in half blocks): the app sends them. */
  imageMode: "kitty" | "sixel" = "kitty"
  /** The images of the last flush (sixel mode sends them itself). */
  placed: { x: number; y: number; w: number; h: number; image: Image }[] = []
  private prevCh = new Int32Array(0)
  private prevBg = new Int32Array(0)
  private prevCols = 0
  /** Whether any cell in `r` differs from the previous flush (text drawn over a sixel image erases it). */
  changed(r: { x: number; y: number; w: number; h: number }): boolean {
    if (this.prevCols !== this.cols || this.prevCh.length < this.cols * this.rows) return true
    for (let y = r.y; y < r.y + r.h && y < this.rows; y++) {
      for (let x = r.x; x < r.x + r.w && x < this.cols; x++) {
        const i = y * this.cols + x
        if (this.ch[i] !== this.prevCh[i] || this.bg[i] !== this.prevBg[i]) return true
      }
    }
    return false
  }

  /** Whether `r` lies wholly inside the clip (an image half outside would draw over what's there). */
  inClip(r: { x: number; y: number; w: number; h: number }): boolean {
    const c = this.clip
    return r.x >= c[0]! && r.y >= c[1]! && r.x + r.w <= c[2]! && r.y + r.h <= c[3]!
  }

  /** Records an outlined frame drawn whole (the corner check); nothing when it's clipped. */
  frame(r: { x: number; y: number; w: number; h: number }, kind: string): void {
    if (r.w >= 2 && r.h >= 2 && this.inClip(r)) this.frames.push({ x: r.x, y: r.y, w: r.w, h: r.h, kind })
  }

  /**
   * What covers images drawn before it (an overlay, a menu, a toast), in drawing order: `at` is how
   * many images were drawn when it came. Kitty images are text (Unicode placeholders), so the
   * cells of an occluder are written again over the earlier images' placeholders: an image half
   * under an overlay keeps its visible part (QA r3 visual M1), and a toast over the terrain shows
   * (QA r3 flows M4). Sixel draws pixels over cells: there an image under an occluder goes.
   */
  occluders: { x: number; y: number; w: number; h: number; at: number }[] = []

  /**
   * A modal's backdrop (QA r3 review): everything drawn so far outside `r` fades `k` of the way to
   * `to`; the images drawn so far are to be shown as dimmed copies (`dimmed`, the app makes them:
   * a placement's pixels can't be dimmed in the terminal).
   */
  dimmed: { at: number; k: number; to: number } | null = null
  backdrop(r: { x: number; y: number; w: number; h: number }, to: number, k: number): void {
    const fade = (c: number) => {
      const r0 = (c >> 16) & 255
      const g0 = (c >> 8) & 255
      const b0 = c & 255
      return (Math.round(r0 + (((to >> 16) & 255) - r0) * k) << 16) | (Math.round(g0 + (((to >> 8) & 255) - g0) * k) << 8) | Math.round(b0 + ((to & 255) - b0) * k)
    }
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) continue
        const i = y * this.cols + x
        this.fg[i] = fade(this.fg[i]!)
        this.bg[i] = fade(this.bg[i]!)
      }
    }
    this.dimmed = { at: this.images.length, k, to }
  }

  /** An overlay covers `r`: images drawn before it show only outside it; a wholly covered one goes. */
  coverImages(r: { x: number; y: number; w: number; h: number }): void {
    const outside = (im: { x: number; y: number; w: number; h: number }) => im.x + im.w <= r.x || im.x >= r.x + r.w || im.y + im.h <= r.y || im.y >= r.y + r.h
    const inside = (im: { x: number; y: number; w: number; h: number }) => im.x >= r.x && im.y >= r.y && im.x + im.w <= r.x + r.w && im.y + im.h <= r.y + r.h
    // A wholly covered image isn't sent at all; the earlier occluders keep their place in the order.
    for (let i = this.images.length - 1; i >= 0; i--) {
      if (!inside(this.images[i]!)) continue
      this.images.splice(i, 1)
      for (const o of this.occluders) if (o.at > i) o.at--
      if (this.dimmed && this.dimmed.at > i) this.dimmed.at--
    }
    this.occluders.push({ ...r, at: this.images.length })
    this.iconSlots = this.iconSlots.filter(outside)
    this.frames = this.frames.filter(outside)
  }

  /** Clears bold on cells whose text color is one of `colors` (16-color terminals brighten it). */
  unboldDark(colors: number[]): void {
    const set = new Set(colors)
    for (let i = 0; i < this.at.length; i++) if (this.at[i]! & BOLD && set.has(this.fg[i]!)) this.at[i] = this.at[i]! & ~BOLD
  }

  begin(cols: number, rows: number): void {
    this.resize(cols, rows)
    this.clusters.clear()
    this.images = []
    this.dimmed = null
    this.occluders = []
    this.iconSlots = []
    this.frames = []
    this.marks.clear()
    this.hits = []
    this.regions = []
    this.noClip()
  }

  setClip(x0: number, y0: number, x1: number, y1: number): void {
    this.clip = [x0, y0, x1, y1]
  }

  noClip(): void {
    this.clip = [0, 0, this.cols, this.rows]
  }

  cell(x: number, y: number, ch: number, fg?: number, bg?: number, at = 0): void {
    const c = this.clip
    if (x < c[0]! || x >= c[2]! || y < c[1]! || y >= c[3]!) return
    const i = y * this.cols + x
    this.ch[i] = ch
    if (fg !== undefined) this.fg[i] = fg
    if (bg !== undefined) this.bg[i] = bg
    this.at[i] = at
  }

  /** Writes text from `x`; returns the column after it. */
  put(x: number, y: number, s: string, fg?: number, bg?: number, at = 0): number {
    // Emoji presentation selectors: terminals disagree on their width (xterm.js 1, tui 2), so
    // "♥️" draws as "♥", one cell everywhere.
    if (s.includes("\uFE0F")) s = s.replaceAll("\uFE0F", "")
    if (ASCII.test(s) || !COMPLEX.test(s)) {
      // One cell a UTF-16 unit: no segmenting (it allocates), the hot path for UI text.
      for (let k = 0; k < s.length; k++) this.cell(x + k, y, s.charCodeAt(k), fg, bg, at)
      return x + s.length
    }
    for (const { segment } of segmenter.segment(s)) {
      const w = widthOf(segment)
      if (w <= 0) continue
      const cp = segment.codePointAt(0)!
      if (w === 1 && segment.length === String.fromCodePoint(cp).length) this.cell(x, y, cp, fg, bg, at)
      else {
        this.cell(x, y, CLUSTER, fg, bg, at)
        this.clusters.set(y * this.cols + x, segment)
        if (w === 2) this.cell(x + 1, y, CONT, fg, bg, at)
      }
      x += w
    }
    return x
  }

  rput(xr: number, y: number, s: string, fg?: number, bg?: number, at = 0): number {
    return this.put(xr - widthOf(s) + 1, y, s, fg, bg, at)
  }

  cput(x: number, w: number, y: number, s: string, fg?: number, bg?: number, at = 0): number {
    const t = fit(s, w)
    return this.put(x + Math.floor((w - widthOf(t)) / 2), y, t, fg, bg, at)
  }

  fill(x: number, y: number, w: number, h: number, ch: number, fg: number, bg: number): void {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.cell(i, j, ch, fg, bg, 0)
  }

  /**
   * A region of half-block pixels, `w` cols by `2h` pixels: `get(x, y)` is a pixel's color. With
   * `scan`, each cell's bottom pixel is ×0.9 (scanlines).
   */
  pix(x: number, y: number, w: number, h: number, get: (x: number, y: number) => number, scan: boolean, exact = false): void {
    const c = this.clip
    for (let j = 0; j < h; j++) {
      const Y = y + j
      if (Y < c[1]! || Y >= c[3]!) continue
      for (let i = 0; i < w; i++) {
        const X = x + i
        if (X < c[0]! || X >= c[2]!) continue
        const k = Y * this.cols + X
        let b = get(i, j * 2 + 1)
        if (scan) b = (Math.round(((b >> 16) & 255) * 0.9) << 16) | (Math.round(((b >> 8) & 255) * 0.9) << 8) | Math.round((b & 255) * 0.9)
        this.ch[k] = 0x2580
        this.fg[k] = get(i, j * 2)
        this.bg[k] = b
        this.at[k] = exact ? PIXX : PIX
      }
    }
  }

  hit(x: number, y: number, w: number, h: number, fn: Hit["fn"], drag = false, menu?: () => void, wheel?: (dir: number) => void): void {
    this.hits.push({ x, y, w, h, fn, drag, menu, wheel })
  }

  region(id: string, x: number, y: number, w: number, h: number, framed = false, open = false): void {
    this.regions.push({ id, x, y, w, h, framed, open })
  }

  /** `░` in the grain color on empty metal where (x·7 + y·13) mod 5 = 0. */
  grain(metal: number, grain: number): void {
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const i = y * this.cols + x
        if (this.ch[i] === SPACE && this.bg[i] === metal && this.at[i] === 0 && (x * 7 + y * 13) % 5 === 0) {
          this.ch[i] = 0x2591
          this.fg[i] = grain
        }
      }
    }
  }

  /** Writes the buffer into the frame's cells. tui's renderer then writes only what changed. */
  flush(frame: Frame): void {
    const cells = frame.cells
    const styles = frame.styles
    if (this.styleIds.size > 20000) this.styleIds.clear()
    const cols = Math.min(this.cols, cells.columns)
    const rows = Math.min(this.rows, cells.rows)
    const put = (x: number, y: number) => {
      const i = y * this.cols + x
      const ch = this.ch[i]!
      if (ch === CONT) return
      const fg = this.fg[i]!
      const bg = this.bg[i]!
      const at = this.at[i]!
      let style: number
      if (at & PIX) style = styles.rgb(fg, bg)
      else {
        const bold = at & BOLD
        const key = (bold ? 281474976710656 : 0) + fg * 16777216 + bg
        let id = this.styleIds.get(key)
        if (id === undefined) {
          id = styles.style({ fg: hexOf(fg), bg: hexOf(bg), bold: bold !== 0 })
          this.styleIds.set(key, id)
        }
        style = id
      }
      if (ch === CLUSTER) write(cells, x, y, this.clusters.get(i) ?? " ", style, Math.min(cols, x + 2))
      else setCell(cells, x, y, ch, style)
    }
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) put(x, y)
    const under = (im: { x: number; y: number; w: number; h: number }, o: { x: number; y: number; w: number; h: number }) => im.x < o.x + o.w && o.x < im.x + im.w && im.y < o.y + o.h && o.y < im.y + im.h
    if (this.imageMode === "kitty") {
      // In drawing order: each occluder's cells go back over the images drawn before it.
      let k = 0
      const occlude = (upTo: number) => {
        for (; k < this.occluders.length && this.occluders[k]!.at <= upTo; k++) {
          const o = this.occluders[k]!
          if (!this.images.slice(0, o.at).some((im) => under(im, o))) continue
          for (let y = Math.max(0, o.y); y < Math.min(rows, o.y + o.h); y++) {
            // A wide character cut at the occluder's left edge: from its left half.
            let x0 = Math.max(0, o.x)
            if (x0 > 0 && this.ch[y * this.cols + x0] === CONT) x0--
            for (let x = x0; x < Math.min(cols, o.x + o.w); x++) put(x, y)
          }
        }
      }
      this.images.forEach((im, i) => {
        occlude(i)
        drawImage(frame, { x: im.x, y: im.y, columns: im.w, rows: im.h }, im.image)
      })
      occlude(this.images.length)
      this.placed = this.images
    } else this.placed = this.images.filter((im, i) => !this.occluders.some((o) => o.at > i && under(im, o)))
  }

  /**
   * Every character through `map` (a terminal's fonts lack some: macGlyph). A wide one mapped to a
   * narrow one leaves a space in its right half.
   */
  mapGlyphs(map: (cp: number) => number): void {
    const n = this.cols * this.rows
    for (let i = 0; i < n; i++) {
      const ch = this.ch[i]!
      if (ch > 0x7e) {
        const to = map(ch)
        if (to !== ch) this.ch[i] = to
      } else if (ch === CLUSTER) {
        const s = this.clusters.get(i)
        if (!s) continue
        let out = ""
        for (const c of s) out += String.fromCodePoint(map(c.codePointAt(0)!))
        if (out === s) continue
        if (widthOf(out) < widthOf(s) && this.ch[i + 1] === CONT) this.ch[i + 1] = SPACE
        if ([...out].length === 1) {
          this.ch[i] = out.codePointAt(0)!
          this.clusters.delete(i)
        } else this.clusters.set(i, out)
      }
    }
  }

  /**
   * The cells of row `y` from `x`, `w` wide, as the bytes that draw them (cursor placed, 24-bit
   * SGR): what tui drew there, written again after something outside tui (a sixel erase) wiped it.
   */
  ansiCells(x: number, y: number, w: number): string {
    if (y < 0 || y >= this.rows) return ""
    const x0 = Math.max(0, x)
    const x1 = Math.min(this.cols, x + w)
    if (x1 <= x0) return ""
    // A wide character's right half: start at its left half.
    let start = x0
    while (start > 0 && this.ch[y * this.cols + start] === CONT) start--
    let out = `\x1b[${y + 1};${start + 1}H`
    let last = -1
    for (let cx = start; cx < x1; cx++) {
      const i = y * this.cols + cx
      const ch = this.ch[i]!
      if (ch === CONT) continue
      const fg = this.fg[i]!
      const bg = this.bg[i]!
      const bold = (this.at[i]! & BOLD) !== 0 && !(this.at[i]! & (PIX | PIXX))
      const key = (bold ? 1 : 0) * 281474976710656 + fg * 16777216 + bg
      if (key !== last) {
        out += `\x1b[0;${bold ? "1;" : ""}38;2;${(fg >> 16) & 255};${(fg >> 8) & 255};${fg & 255};48;2;${(bg >> 16) & 255};${(bg >> 8) & 255};${bg & 255}m`
        last = key
      }
      out += ch === CLUSTER ? (this.clusters.get(i) ?? " ") : ch <= 0 ? " " : String.fromCodePoint(ch)
    }
    return out + "\x1b[0m"
  }

  /** After the app has read `changed`: this flush becomes the previous one. */
  settle(): void {
    const n = this.cols * this.rows
    if (this.prevCh.length < n) {
      this.prevCh = new Int32Array(n)
      this.prevBg = new Int32Array(n)
    }
    this.prevCh.set(this.ch.subarray(0, n))
    this.prevBg.set(this.bg.subarray(0, n))
    this.prevCols = this.cols
  }
}

function hexOf(c: number): `#${string}` {
  return `#${(c & 0xffffff).toString(16).padStart(6, "0")}`
}
