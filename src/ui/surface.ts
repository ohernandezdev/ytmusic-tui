/**
 * Animated kitty images (judging #4: the terrain and the waveforms as anti-aliased line art):
 * one image id per surface, its pixels redrawn in place at the cells' real pixel size, and sent
 * zlib-compressed (o=z) under the same id, so the terminal's storage stays flat however long it
 * animates. tui only places it (its `sent` is kept true, its size set): ytm writes the data.
 */
import { deflate } from "node:zlib"
import { createImage, type Image } from "tui"

const MAX_PIXELS = 75_000

export interface Surface {
  /** Pixel size of the buffer. */
  w: number
  h: number
  /** RGBA, row by row. */
  rgba: Uint8Array
  /** Marks the buffer for sending this frame and places it over (x, y) in `cols`×`rows` cells. */
  commit: (place: (image: Image) => void) => void
  /** Places it as it was last committed (no redraw, nothing sent). */
  show: (place: (image: Image) => void) => void
  /** When it was last committed (performance.now()), 0 if never at this size. */
  at: number
}

interface Entry {
  image: Image
  cols: number
  rows: number
  w: number
  h: number
  dirty: boolean
  used: boolean
  at: number
  /** A compression on its way (one at a time: a slow terminal drops frames, never queues them). */
  flying: boolean
  /**
   * The copy the compression reads (the next render reuses the pixels): one buffer per surface,
   * reused, not a new one a frame (QA r3 motion M3: 300 kB × 30 fps of garbage grew the TUI's RSS
   * by tens of MB between collections).
   */
  copy: Buffer | null
}

export class Surfaces {
  private map = new Map<string, Entry>()
  /** Where the compressed data goes once it's ready (the terminal). */
  private write: (data: string) => void
  constructor(write: (data: string) => void = (d) => void process.stdout.write(d)) {
    this.write = write
  }
  /** Bytes written in the last frame (for the budget check). */
  lastBytes = 0

  /**
   * The surface for `key` at cols×rows cells of cell.w×cell.h px, its buffer at most MAX_PIXELS
   * (a big panel renders smaller and the terminal scales it up: the frame budget at 250×80).
   */
  get(key: string, cols: number, rows: number, cell: { w: number; h: number }): Surface {
    const full = cols * cell.w * rows * cell.h
    const scale = Math.min(1, Math.sqrt(MAX_PIXELS / Math.max(1, full)))
    const w = Math.max(1, Math.round(cols * cell.w * scale))
    const h = Math.max(1, Math.round(rows * cell.h * scale))
    let e = this.map.get(key)
    if (!e || e.w !== w || e.h !== h) {
      const image = createImage(new Uint8Array(w * h * 4), w, h)
      // ytm sends it (compressed); tui must never send the raw pixels.
      image.sent = false
      e = { image, cols, rows, w, h, dirty: true, used: false, at: 0, flying: false, copy: null }
      this.map.set(key, e)
    }
    const entry = e
    entry.used = true
    return {
      w,
      h,
      rgba: entry.image.pixels as Uint8Array,
      at: entry.at,
      commit: (place) => {
        entry.dirty = true
        entry.cols = cols
        entry.rows = rows
        entry.at = performance.now()
        place(entry.image)
      },
      show: (place) => {
        entry.cols = cols
        entry.rows = rows
        place(entry.image)
      },
    }
  }

  /**
   * Before the frame is flushed: what to write for the surfaces drawn this frame (their data when
   * redrawn or unsent, their placement when new or resized), and tui told they're placed.
   */
  frame(): string {
    let out = ""
    this.lastBytes = 0
    for (const [key, e] of this.map) {
      if (!e.used) {
        // Not drawn this frame: forgotten after a while (a view or size that's gone).
        continue
      }
      e.used = false
      const im = e.image
      if ((e.dirty || !im.sent) && !e.flying) {
        // Compressed off the frame (zlib's thread pool), from a copy (the next render reuses the
        // buffer); the data and, when new or resized, the placement go out when it's ready.
        const place = !im.sent || im.columns !== e.cols || im.rows !== e.rows ? `\x1b_Ga=p,U=1,i=${im.id},p=1,c=${e.cols},r=${e.rows},q=2\x1b\\` : ""
        const px = im.pixels as Uint8Array
        if (!e.copy || e.copy.length !== px.length) e.copy = Buffer.allocUnsafeSlow(px.length)
        e.copy.set(px)
        const copy = e.copy
        const { w, h } = e
        e.flying = true
        deflate(copy, { level: 1 }, (err, z) => {
          e.flying = false
          if (err) return
          const data = z.toString("base64")
          let msg = ""
          for (let at = 0; at === 0 || at < data.length; at += 4096) {
            const more = at + 4096 < data.length ? 1 : 0
            const keys = at === 0 ? `a=t,f=32,o=z,s=${w},v=${h},i=${im.id},q=2,m=${more}` : `m=${more}`
            msg += `\x1b_G${keys};${data.slice(at, at + 4096)}\x1b\\`
          }
          this.lastBytes += data.length
          this.write(msg + place)
        })
        im.sent = true
        im.columns = e.cols
        im.rows = e.rows
        e.dirty = false
      }
      void key
    }
    return out
  }
}
