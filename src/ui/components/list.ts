/**
 * §6.6 list row (track), its header and playing indicator; §6.14 scrollbar.
 * Columns: `#` 4 right-aligned · thumbnail 4×2 · gap 2 · Title (flex) · Artist (28 %) · heart 2 ·
 * Duration 6 right · indicator 3. 3 rows (2 content + a `rule` row), or 1 without thumbnails.
 */
import type { Image } from "tui"
import type { CellImage } from "../image.ts"
import { BOLD, box, type Ctx, edges, ellipsize, hit, hline, hov, type IconName, type OnHit, padTo, type State, width } from "./core.ts"
import { cover } from "./cover.ts"
import { pixelIcon } from "./pixel.ts"
import { shapeBox, shapeCrop, type ShapeStyle } from "./shape.ts"

export interface TrackRowProps {
  index: number
  title: string
  artist: string
  duration: string
  liked?: boolean
  /** The playing row (its frame, ▶, bold title, animated indicator). */
  playing?: boolean
  paused?: boolean
  /** Keyboard selection: focused list (`▌` accent + raise fill) or not (`▌` accent-dim). */
  selected?: "focused" | "unfocused" | null
  /** Hover / active / disabled; `active` = pressed (raise + bold). */
  state?: State
  /** `Q1`, `Q2`… for songs already upcoming. */
  queuedAt?: number | null
  /** §15.4: the album on content row 2, `text-3`, under the title. */
  album?: string
  /** An agent pick: `◆`, and its reason after the album on row 2. */
  agent?: boolean
  reason?: string
  /** 0–1 left of the 600 ms queue flash (1 = just queued). */
  flash?: number
  thumb?: CellImage | null
  /** The thumbnail as a kitty image (the same engine as the main cover): sharp, scrolls with the row. */
  sharp?: Image | null
  /** With thumbnails: 3 rows; else 1. */
  tall: boolean
  glyphs: { play: string; heart: [string, string]; agent: string }
  on?: OnHit
  onArtist?: OnHit
  /** Right click: the context menu. */
  onMenu?: () => void
  /** Rows that aren't songs (albums, playlists): no heart. */
  noHeart?: boolean
  /** F13: an album, playlist or artist row: its icon in the # column instead of a number. */
  kindIcon?: string
}

export interface Columns {
  num: number
  thumb: number
  title: number
  artist: number
  heart: number
  dur: number
  ind: number
}

/** Column widths for a row `w` cells wide. */
export function columns(w: number, tall: boolean): Columns {
  const num = 4
  // E14: a square thumbnail about 1.8 rows tall (a 4×3 image where shown), a cell each side.
  const thumb = tall ? 6 : 1
  // §18: tall rows carry a 2×1 icon heart, 2 cols before it (judging #4: it hugged the artist).
  const heart = tall ? 5 : 2
  const dur = 6
  const ind = 3
  const artist = w >= 48 ? Math.floor(w * 0.28) : 0
  const title = Math.max(4, w - num - thumb - artist - heart - dur - ind - (artist ? 1 : 0))
  return { num, thumb, title, artist, heart, dur, ind }
}

/** The §6.6 / E15 indicator: rising bars `▃▅▇ → ▂▆█ → ▄▅▆` every 300 ms, still `▃▅▇` when paused. */
export function indicatorFrame(now: number, paused: boolean): string {
  if (paused) return "▃▅▇"
  return ["▃▅▇", "▂▆█", "▄▅▆"][Math.floor(now / 300) % 3]!
}

/**
 * §18 / E15 the indicator's three bar heights (0…1): rising left to right like the reference's,
 * breathing a little every 300 ms; still when paused.
 */
export function indicatorLevels(now: number, paused: boolean): [number, number, number] {
  if (paused) return [0.4, 0.65, 0.9]
  return ([[0.4, 0.65, 0.9], [0.32, 0.7, 1], [0.45, 0.6, 0.85]] as [number, number, number][])[Math.floor(now / 300) % 3]!
}

/** Rows a track row takes: tall = 2 (the content row, the rule row). */
export const rowHeight = (tall: boolean) => (tall ? 2 : 1)

/**
 * Draws a track row whose content row is y, `w` wide. Tall (E14, the reference's): the content
 * row and the rule row under it, the thumbnail a square 1.6 rows tall centered on the content row
 * (its image spans the row above too, clipped inside the band between the rules); the playing
 * row (E15) a rounded accent outline through the rules above and below, the fill reaching it.
 */
export function trackRow(ctx: Ctx, x: number, y: number, w: number, p: TrackRowProps): void {
  const { cv, tk } = ctx
  const area = p.tall ? { x, y, w, h: 2 } : { x, y, w, h: 1 }
  const state = p.on ? hov(ctx, area, p.state) : (p.state ?? "normal")
  // The last column stays free for the playing row's frame.
  const c = columns(w - 1, p.tall)
  const disabled = state === "disabled"
  let fill = tk.panel
  if (state === "hover" || state === "active" || p.selected === "focused") fill = tk.raise
  if (p.flash && p.flash > 0) fill = mixFlash(tk.panel, tk.accent, 0.35 * p.flash)
  // E14: one content row, then the rule (2 rows a song); E15: the playing row on active-fill.
  if (p.playing && p.tall && state !== "disabled") fill = tk.activeFill
  const rows = 1
  cv.fill(x, y, w, rows, 0x20, tk.text, fill)
  // E14 (judging #3): 2 rows a song, as the reference's 12 in the queue: the content row and the
  // rule row (a light line through its middle).
  if (p.tall) hline(ctx, x, y + 1, w, 0x2500, tk.rule, tk.panel)

  let cx = x + c.num
  const playingTall = !!p.playing && p.tall && state !== "disabled"
  // The playing row's outline runs through the rule rows above and below (where the rules are).
  const shape: ShapeStyle = { line: tk.accent, fill, outer: tk.panel, insetY: 0.5, round: 0.3 }
  const outline = { x, y: y - 1, w, h: 3 }
  // E15 (judging #5): the thumbnail is centered on the content row (the band between the rules
  // above and below), so its image spans the row above too: 3 rows, clipped inside the band. The
  // row above is shared with the previous song's thumbnail (its lower edge, its outline when it
  // plays): this image carries that part as well, since it replaces those cells.
  const thumbRect = { x: cx + 1, y: y - 1, w: 4, h: 3 }
  let thumbDone = false
  if (p.tall && p.sharp && !disabled && ctx.pixImage && y > 0 && cv.inClip(thumbRect)) {
    const art = p.sharp
    const last = lastThumb.get(cv)
    const prev = last && last.images === cv.images && last.x === thumbRect.x && last.ruleY === y - 1 ? last : null
    const above = (y - 1) * cv.cols + thumbRect.x
    const aboveBg = cv.bg[above] ?? tk.panel
    const ruleAbove = cv.ch[above] === 0x2500 ? (cv.fg[above] ?? tk.rule) : -1
    const own = playingTall ? `${shape.line},${fill}` : `${fill},${tk.rule}`
    const key = `thumb3|${art.id}|${own}|${prev ? `${prev.art.id},${prev.playing ? `${prev.shape.line},${prev.shape.fill}` : prev.fill}` : `${aboveBg},${ruleAbove}`}`
    const image = ctx.pixImage(key, 4, 3, (pw, ph) => {
      if (!art.width || !art.height) return null
      const cw = Math.round(pw / 4)
      const ch = Math.round(ph / 3)
      let out: Uint8Array
      if (playingTall) out = shapeCrop(outline, shape, thumbRect, cw, ch)
      else {
        out = solid(pw, ph, fill, tk.panel, tk.rule, ch, prev ? tk.panel : aboveBg, prev ? tk.rule : ruleAbove)
        // The previous song plays: the row above is its outline's bottom row.
        if (prev?.playing) out.set(shapeCrop(prev.outline, prev.shape, { x: thumbRect.x, y: y - 1, w: 4, h: 1 }, cw, ch), 0)
      }
      const g = thumbGeometry(ch)
      if (prev) composeArt(out, pw, ph, prev.art, g.side, g.top - 2 * ch, [0, Math.min(ch - 1, g.clip[1] - 2 * ch)])
      composeArt(out, pw, ph, art, g.side, g.top, g.clip)
      return out
    })
    if (image) {
      cv.fill(thumbRect.x, y, 4, 2, 0x20, tk.text, fill)
      cv.images.push({ ...thumbRect, image })
      thumbDone = true
      lastThumb.set(cv, { images: cv.images, x: thumbRect.x, ruleY: y + 1, art, playing: playingTall, outline, shape, fill })
    }
  }
  if (p.playing && p.tall) {
    // E15: the rounded accent outline around the 3 rows, the fill reaching it (image slices where
    // shown; the thumbnail's image carries its part); the box-drawing outline elsewhere.
    if (!(playingTall && shapeBox(ctx, outline, shape, thumbDone ? { x: thumbRect.x, w: 4 } : undefined))) {
      box(ctx, outline, tk.accent, tk.panel)
      const e = edges(ctx)
      cv.cell(x, y, e.left, tk.accent, fill)
      cv.cell(x + w - 1, y, e.right, tk.accent, fill)
    }
  }
  // # column: ▶ + number when playing; Qn when queued; ▌ when selected.
  const numFg = disabled ? tk.disabled : p.playing ? tk.accent : tk.text2
  let numText = p.kindIcon ?? String(p.index)
  if (p.playing) numText = p.index > 0 ? `${p.glyphs.play} ${p.index}` : p.glyphs.play
  else if (p.queuedAt) numText = `Q${p.queuedAt}`
  const qFg = p.queuedAt === 1 ? tk.accent : tk.text2
  cv.put(x + 1, y, padTo(numText, c.num - 1, "right"), p.queuedAt && !p.playing ? qFg : numFg, fill, p.playing ? BOLD : 0)
  // The cursor mark only while the list has the focus (E14: no stray tick otherwise).
  if (p.selected === "focused" && !p.playing) cv.put(x, y, "▌", tk.accent, fill)

  if (p.tall) {
    if (!thumbDone) cover(ctx, { x: cx + 2, y, w: 2, h: 1 }, { image: p.thumb ?? null, sharp: p.sharp ?? null, state: disabled ? "disabled" : "normal" })
    cx += c.thumb
  } else cx += c.thumb
  const titleBold = p.playing || p.selected === "focused" || state === "active"
  // An agent's reason follows the title in text-3 (the reference has one line a song).
  const titleW = cv.put(cx, y, ellipsize(p.title, c.title), disabled ? tk.disabled : tk.text, fill, titleBold ? BOLD : 0) - cx
  if (p.agent && p.reason && c.title - titleW > 6) cv.put(cx + titleW, y, ellipsize(` · ${p.reason}`, c.title - titleW), disabled ? tk.disabled : tk.text3, fill)
  cx += c.title + (c.artist ? 1 : 0)
  if (c.artist) {
    cv.put(cx, y, padTo(p.artist, c.artist), disabled ? tk.disabled : tk.text, fill)
    hit(ctx, { x: cx, y, w: Math.min(c.artist, width(p.artist)), h: 1 }, disabled ? undefined : p.onArtist)
    cx += c.artist
  }
  const liked = !!p.liked
  const heartFg = disabled ? tk.disabled : liked ? tk.accent : tk.accentDim
  if (!p.noHeart && p.tall) pixelIcon(ctx, cx + 2, y, { name: liked ? "heartFull" : "heart", size: "sm", fg: heartFg, bg: fill })
  else if (!p.noHeart) cv.put(cx, y, liked ? p.glyphs.heart[1] : p.glyphs.heart[0], heartFg, fill)
  cx += c.heart
  // E15: the playing row's duration in text (the reference's white).
  cv.put(cx, y, padTo(p.duration, c.dur - 1, "right"), disabled ? tk.disabled : p.playing ? tk.text : tk.text2, fill)
  cx += c.dur
  if (p.playing) {
    // E15: three distinct rising bars (an image where shown), the glyph stairs elsewhere.
    const lv = indicatorLevels(ctx.now, !!p.paused)
    const color = p.paused ? tk.text2 : tk.accent
    const image = ctx.pixImage?.(`eq|${lv.join(",")}|${color}|${fill}`, 3, 1, (w, h) => eqBarsPixels(w, h, lv, color, fill))
    if (image && cv.inClip({ x: cx, y, w: 3, h: 1 })) {
      cv.fill(cx, y, 3, 1, 0x20, color, fill)
      cv.images.push({ x: cx, y, w: 3, h: 1, image })
    } else cv.put(cx, y, indicatorFrame(ctx.now, !!p.paused), color, fill)
  }
  else if (p.agent) cv.put(cx + 1, y, p.glyphs.agent, tk.warn, fill)

  hit(ctx, area, disabled ? undefined : p.on, false, p.onMenu)
}

/** The thumbnail drawn last (this frame): the next row's image carries its lower edge. */
const lastThumb = new WeakMap<object, { images: unknown; x: number; ruleY: number; art: Image; playing: boolean; outline: { x: number; y: number; w: number; h: number }; shape: ShapeStyle; fill: number }>()

/**
 * The thumbnail in its 3-row image (cell height `ch` px): a square 1.6 rows tall whose center is
 * the content row's (row 1), its rows clipped to the band between the rules (the middles of rows 0
 * and 2) less the outline's width.
 */
function thumbGeometry(ch: number): { side: number; top: number; clip: [number, number] } {
  const side = Math.round(ch * 1.6)
  const lineW = Math.max(2, Math.round(ch / 14))
  return { side, top: Math.round(ch * 1.5 - side / 2), clip: [Math.ceil(ch * 0.5) + lineW + 1, Math.floor(ch * 2.5) - lineW - 1] }
}

/**
 * A thumbnail's 3-row background: the row above (its background, its rule), the content row in
 * `fill`, the rule row in `panel` with the rule through its middle (2 px: images are at twice the
 * pixels, `─` is about 1 screen px).
 */
function solid(w: number, h: number, fill: number, panel: number, rule: number, ch: number, aboveBg: number, ruleAbove: number): Uint8Array {
  const out = new Uint8Array(w * h * 4)
  // Rows: above (its background, its rule), the content row (fill), the rule row (the rule).
  const top = Math.floor(ch / 2)
  const mid = 2 * ch + Math.floor(ch / 2)
  for (let py = 0; py < h; py++) {
    const c = py < ch ? (ruleAbove >= 0 && py >= top - 1 && py <= top ? ruleAbove : aboveBg) : py >= mid - 1 && py <= mid ? rule : py < 2 * ch ? fill : panel
    for (let px = 0; px < w; px++) {
      const i = (py * w + px) * 4
      out[i] = (c >> 16) & 255
      out[i + 1] = (c >> 8) & 255
      out[i + 2] = c & 255
      out[i + 3] = 255
    }
  }
  return out
}

/**
 * Draws `art` (square) as a `side` px square with slightly rounded corners, centered across, at
 * `top`; only its rows inside `clip` [first, last] px.
 */
export function composeArt(out: Uint8Array, w: number, h: number, art: Image, side: number, top: number, clip: [number, number] = [0, h - 1]): void {
  const x0 = Math.round((w - side) / 2)
  const y0 = top
  const rad = side * 0.08
  const src = art.pixels
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      // Area average of the source pixels this one covers.
      const sx0 = Math.floor((i * art.width) / side)
      const sx1 = Math.max(sx0 + 1, Math.floor(((i + 1) * art.width) / side))
      const sy0 = Math.floor((j * art.height) / side)
      const sy1 = Math.max(sy0 + 1, Math.floor(((j + 1) * art.height) / side))
      let r = 0
      let g = 0
      let b = 0
      let n = 0
      for (let sy = sy0; sy < sy1; sy++) for (let sx = sx0; sx < sx1; sx++) {
        const k = (sy * art.width + sx) * 4
        r += src[k]!
        g += src[k + 1]!
        b += src[k + 2]!
        n++
      }
      // Corner rounding: coverage by the distance to the corner circle.
      const qx = Math.max(0, Math.abs(i + 0.5 - side / 2) - (side / 2 - rad))
      const qy = Math.max(0, Math.abs(j + 0.5 - side / 2) - (side / 2 - rad))
      const a = Math.max(0, Math.min(1, rad + 0.5 - Math.hypot(qx, qy)))
      if (y0 + j < clip[0] || y0 + j > clip[1]) continue
      const o = ((y0 + j) * w + x0 + i) * 4
      if (o < 0 || o + 3 >= out.length) continue
      out[o] = out[o]! + (r / n - out[o]!) * a
      out[o + 1] = out[o + 1]! + (g / n - out[o + 1]!) * a
      out[o + 2] = out[o + 2]! + (b / n - out[o + 2]!) * a
    }
  }
}

function mixFlash(a: number, b: number, t: number): number {
  const ch = (s: number) => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * t) & 255
  return (ch(16) << 16) | (ch(8) << 8) | ch(0)
}

/** The header row `#  Título  Artista  Duración` in caption (`text-3`). */
export function listHeader(ctx: Ctx, x: number, y: number, w: number, tall: boolean, labels: { num: string; title: string; artist: string; duration: string }): void {
  const { cv, tk } = ctx
  const c = columns(w - 1, tall)
  cv.fill(x, y, w, 1, 0x20, tk.text3, tk.panel)
  cv.put(x + 1, y, padTo(labels.num, c.num - 1, "right"), tk.text3, tk.panel)
  let cx = x + c.num + c.thumb
  cv.put(cx, y, padTo(labels.title, c.title), tk.text3, tk.panel)
  cx += c.title + (c.artist ? 1 : 0)
  if (c.artist) cv.put(cx, y, padTo(labels.artist, c.artist), tk.text3, tk.panel)
  cx += c.artist + c.heart
  cv.put(cx, y, padTo(labels.duration, c.dur + c.ind - 1, "left"), tk.text3, tk.panel)
}

/** One-line list item (playlists, albums, moods, menus without keycaps): ▌ + text, raise when selected. */
export interface ItemProps {
  text: string
  meta?: string
  icon?: string
  /** §17: the icon as a 2×1 slot (image or centered glyph) with a blank cell before the text. */
  iconName?: IconName
  state?: State
  selected?: "focused" | "unfocused" | null
  on?: OnHit
  onMenu?: () => void
}

export function listItem(ctx: Ctx, x: number, y: number, w: number, p: ItemProps): void {
  const { cv, tk } = ctx
  const s = p.on ? hov(ctx, { x, y, w, h: 1 }, p.state) : (p.state ?? "normal")
  const fill = s === "hover" || s === "active" || p.selected === "focused" ? tk.raise : tk.panel
  cv.fill(x, y, w, 1, 0x20, tk.text, fill)
  if (p.selected) cv.put(x, y, "▌", p.selected === "focused" ? tk.accent : tk.accentDim, fill)
  let cx = x + 2
  if (p.iconName) {
    // §17 safe area: a 2×1 icon slot (an image where shown, the glyph centered in it), then a blank.
    pixelIcon(ctx, cx, y, { name: p.iconName, size: "sm", fg: s === "disabled" ? tk.disabled : tk.accent, bg: fill })
    cx += 3
  } else if (p.icon) cx = cv.put(cx, y, p.icon + " ", s === "disabled" ? tk.disabled : tk.accent, fill)
  const metaW = p.meta ? Math.min(width(p.meta), Math.floor(w / 3)) : 0
  cv.put(cx, y, ellipsize(p.text, x + w - cx - (metaW ? metaW + 2 : 0)), s === "disabled" ? tk.disabled : tk.text, fill, p.selected === "focused" || s === "active" ? BOLD : 0)
  if (p.meta) cv.put(x + w - metaW, y, ellipsize(p.meta, metaW), s === "disabled" ? tk.disabled : tk.text2, fill)
  hit(ctx, { x, y, w, h: 1 }, s === "disabled" ? undefined : p.on, false, p.onMenu)
}

export interface ScrollProps {
  /** First visible row, visible rows, total rows. */
  top: number
  visible: number
  total: number
  /** The list has focus: thumb in `accent`. */
  focused?: boolean
  state?: State
  on?: OnHit
}

/** §6.14 scrollbar at column x, rows y…y+h−1: none when everything fits. */
export function scrollbar(ctx: Ctx, x: number, y: number, h: number, p: ScrollProps): boolean {
  const { cv, tk } = ctx
  if (p.total <= p.visible || h <= 0) return false
  const thumb = Math.max(1, Math.round((p.visible * p.visible) / p.total))
  const span = Math.max(1, p.total - p.visible)
  const at = Math.round((Math.min(p.top, span) / span) * (h - Math.min(thumb, h)))
  const s = p.state ?? "normal"
  const thumbFg = s === "disabled" ? tk.disabled : p.focused || s === "hover" || s === "active" ? tk.accent : tk.accentDim
  for (let j = 0; j < h; j++) {
    const on = j >= at && j < at + thumb
    cv.cell(x, y + j, on ? 0x2503 : 0x2502, on ? thumbFg : tk.rule, tk.panel)
  }
  hit(ctx, { x, y, w: 1, h }, p.on, true)
  return true
}

/** E15's indicator: three bars with gaps, bottom-aligned, heights `lv` of the cell's height. */
export function eqBarsPixels(w: number, h: number, lv: number[], color: number, bg: number): Uint8Array {
  const out = new Uint8Array(w * h * 4)
  const n = lv.length
  const bw = Math.max(2, Math.round((w * 0.48) / n))
  const gap = Math.round((w - bw * n) / (n + 1))
  const top = (k: number) => Math.round(h * 0.88 - h * 0.76 * lv[k]!)
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      let on = false
      for (let k = 0; k < n; k++) {
        const x0 = gap + k * (bw + gap)
        if (px >= x0 && px < x0 + bw && py >= top(k) && py < Math.round(h * 0.88)) on = true
      }
      const c = on ? color : bg
      const i = (py * w + px) * 4
      out[i] = (c >> 16) & 255
      out[i + 1] = (c >> 8) & 255
      out[i + 2] = c & 255
      out[i + 3] = 255
    }
  }
  return out
}
