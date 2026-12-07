/**
 * §9 covers: a cell image (half / sextant / octant) with rounded corners (§5: each corner cell
 * overdrawn with a quadrant in `panel`) and, from 12 cols, a 1-cell `text-2` rounded outline.
 * Without art (or disabled): an empty rounded outline in `disabled` (§11.4, §11.5).
 */
import { mix } from "../tokens.ts"
import type { Image } from "tui"
import type { CellImage } from "../image.ts"
import { box, type Ctx, hit, type OnHit, type Rect, type State } from "./core.ts"

export interface CoverProps {
  /** The rendered cells, sized to the image area (see coverImageRect). */
  image?: CellImage | null
  /** §9.1 a sharp image (kitty graphics protocol), drawn by the terminal itself. */
  sharp?: Image | null
  state?: State
  on?: OnHit
}

/**
 * Where the image goes inside a cover rect: inset 1 when the outline shows (≥ 12 cols), and square
 * (§9.3: 2 cols a row at 1:2 cells), centered in what the outline leaves. QA r2 Now Playing M9:
 * the inset 24×11 of a 26×13 cover stretched the art about 10 % wide.
 */
export function coverImageRect(r: Rect): Rect {
  if (!(r.w >= 12 && r.h >= 3)) return r
  const h = Math.max(1, Math.min(r.h - 2, Math.floor((r.w - 2) / 2)))
  const w = 2 * h
  return { x: r.x + 1 + Math.floor((r.w - 2 - w) / 2), y: r.y + 1 + Math.floor((r.h - 2 - h) / 2), w, h }
}

export function cover(ctx: Ctx, r: Rect, p: CoverProps): void {
  const { cv, tk } = ctx
  const state = p.state ?? "normal"
  const outlined = r.w >= 12 && r.h >= 3
  if (p.sharp && state !== "disabled") {
    const inner = coverImageRect(r)
    const line = state === "hover" || state === "active" ? tk.accent : mix(tk.text, tk.panel, 0.15)
    if (outlined && ctx.pixImage && cv.inClip(r)) {
      // Judging #6: the art itself with clearly rounded corners (≈ 8 screen px) and a thin light
      // outline hugging it, as the reference's, in one image over the whole rect.
      const art = p.sharp
      const image = ctx.pixImage(`cover|${art.id}|${line}|${tk.panel}`, r.w, r.h, (pw, ph) => coverPixels(pw, ph, r.w, art, line, tk.panel))
      if (image) {
        cv.fill(r.x, r.y, r.w, r.h, 0x20, tk.text, tk.panel)
        cv.images.push({ ...r, image })
        cv.frame(r, "cover")
        hit(ctx, r, p.on)
        return
      }
    }
    if (!outlined && r.w >= 6 && ctx.pixImage && cv.inClip(r)) {
      // §15 #5: a small cover (Mini's 6×3) keeps its rounded corners as an image too.
      const art = p.sharp
      const image = ctx.pixImage(`coverSm|${art.id}|${tk.panel}`, r.w, r.h, (pw, ph) => smallCoverPixels(pw, ph, r.w, art, tk.panel))
      if (image) {
        cv.fill(r.x, r.y, r.w, r.h, 0x20, tk.text, tk.panel)
        cv.images.push({ ...r, image })
        hit(ctx, r, p.on)
        return
      }
    }
    cv.fill(r.x, r.y, r.w, r.h, 0x20, tk.text, tk.panel)
    cv.images.push({ x: inner.x, y: inner.y, w: inner.w, h: inner.h, image: p.sharp })
    // QA: a lighter, round outline (thin arcs join cleanly at the corners).
    if (r.w >= 12 && r.h >= 3) box({ ...ctx, frames: ctx.frames === "pixel" ? "pixel" : "light" }, r, line, tk.panel)
    hit(ctx, r, p.on)
    return
  }
  if (!p.image || state === "disabled") {
    cv.fill(r.x, r.y, r.w, r.h, 0x20, tk.text, tk.panel)
    if (r.w >= 2 && r.h >= 2) box(ctx, r, tk.disabled, tk.panel)
    else cv.fill(r.x, r.y, r.w, r.h, 0x2591, tk.disabled, tk.panel)
    return
  }
  const inner = coverImageRect(r)
  const img = p.image
  // The columns the square art leaves beside it, inside the outline.
  cv.fill(r.x, r.y, r.w, r.h, 0x20, tk.text, tk.panel)
  for (let y = 0; y < Math.min(inner.h, img.h); y++) {
    for (let x = 0; x < Math.min(inner.w, img.w); x++) {
      const i = y * img.w + x
      cv.cell(inner.x + x, inner.y + y, img.ch[i]!, img.fg[i]!, img.bg[i]!)
    }
  }
  // Rounded corners: the corner pixel is cut by a quadrant in `panel` over the cell's color.
  // §15.5: only images ≥ 6 cols wide; thumbnails keep square corners.
  if (inner.w >= 6 && inner.h >= 2) {
    const corner = (x: number, y: number, glyph: number) => {
      const i = (y - inner.y) * img.w + (x - inner.x)
      cv.cell(x, y, glyph, tk.panel, img.bg[i] ?? tk.panel)
    }
    corner(inner.x, inner.y, 0x2598)
    corner(inner.x + inner.w - 1, inner.y, 0x259d)
    corner(inner.x, inner.y + inner.h - 1, 0x2596)
    corner(inner.x + inner.w - 1, inner.y + inner.h - 1, 0x2597)
  }
  if (outlined) box(ctx, r, state === "hover" || state === "active" ? tk.accent : tk.text2, tk.panel)
  hit(ctx, r, p.on)
}

/**
 * The cover as one image over its rect (`cols` wide): the panel, the art inset half a cell with
 * corners of 0.8 cell (≈ 8 px at 12 pt), and a thin light outline 2 px outside it.
 */
function coverPixels(w: number, h: number, cols: number, art: Image, line: number, panel: number): Uint8Array {
  const out = new Uint8Array(w * h * 4)
  const cw = w / cols
  const P = [(panel >> 16) & 255, (panel >> 8) & 255, panel & 255]
  const L = [(line >> 16) & 255, (line >> 8) & 255, line & 255]
  for (let i = 0; i < w * h; i++) {
    out[i * 4] = P[0]!
    out[i * 4 + 1] = P[1]!
    out[i * 4 + 2] = P[2]!
    out[i * 4 + 3] = 255
  }
  const m = Math.round(cw * 0.5)
  const side = Math.min(w, h) - 2 * m
  const top = Math.round((h - side) / 2)
  const rad = cw * 0.8
  // The outline: a rounded square ring around the art, `lw` px wide, `gap` px out.
  const lw = Math.max(2, Math.round(cw / 9))
  const gap = Math.max(2, Math.round(cw / 8))
  const x0 = (w - side) / 2 - gap - lw / 2
  const y0 = top - gap - lw / 2
  const s2 = side + 2 * gap + lw
  const R = rad + gap + lw / 2
  for (let y = Math.max(0, Math.floor(y0 - lw)); y < Math.min(h, Math.ceil(y0 + s2 + lw)); y++) {
    for (let x = Math.max(0, Math.floor(x0 - lw)); x < Math.min(w, Math.ceil(x0 + s2 + lw)); x++) {
      // Distance to the rounded square's edge.
      const qx = Math.max(0, Math.abs(x + 0.5 - (x0 + s2 / 2)) - (s2 / 2 - R))
      const qy = Math.max(0, Math.abs(y + 0.5 - (y0 + s2 / 2)) - (s2 / 2 - R))
      const inside = Math.max(Math.abs(x + 0.5 - (x0 + s2 / 2)) - s2 / 2, Math.abs(y + 0.5 - (y0 + s2 / 2)) - s2 / 2)
      const d = qx > 0 && qy > 0 ? Math.hypot(qx, qy) - R : inside
      const a = Math.max(0, Math.min(1, lw / 2 + 0.5 - Math.abs(d)))
      if (a <= 0) continue
      const o = (y * w + x) * 4
      for (let c = 0; c < 3; c++) out[o + c] = Math.round(out[o + c]! + (L[c]! - out[o + c]!) * a)
    }
  }
  composeArt(out, w, h, art, side, top, [0, h - 1], rad)
  return out
}

/** A small cover as one image: the square art centered on the panel, corners of half a cell. */
function smallCoverPixels(w: number, h: number, cols: number, art: Image, panel: number): Uint8Array {
  const out = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    out[i * 4] = (panel >> 16) & 255
    out[i * 4 + 1] = (panel >> 8) & 255
    out[i * 4 + 2] = panel & 255
    out[i * 4 + 3] = 255
  }
  const side = Math.min(w, h)
  composeArt(out, w, h, art, side, Math.round((h - side) / 2), [0, h - 1], (w / cols) * 0.5)
  return out
}

/**
 * Draws `art` (square) as a `side` px square with slightly rounded corners, centered across, at
 * `top`; only its rows inside `clip` [first, last] px; corners of `radius` px.
 */
export function composeArt(out: Uint8Array, w: number, h: number, art: Image, side: number, top: number, clip: [number, number] = [0, h - 1], radius = side * 0.08): void {
  const x0 = Math.round((w - side) / 2)
  const y0 = top
  const rad = radius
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

