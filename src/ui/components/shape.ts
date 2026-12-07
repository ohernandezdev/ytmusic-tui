/**
 * Rounded outlines whose fill reaches the line (the reference's active nav item, playing row, tab
 * pill, keycaps, Premium pill): one anti-aliased rounded rectangle cut into nine slices where the
 * terminal shows images. The border cells (the top and bottom rows, the side columns) are image
 * slices; the interior cells stay text on the fill color, so labels sit inside it. Elsewhere the
 * box-drawing outline with the fill on the interior cells (the layout doesn't move).
 */
import { box, type Ctx, type Rect } from "./core.ts"

export interface ShapeStyle {
  /** Outline color (= `fill` for a solid pill). */
  line: number
  fill: number
  /** What's around the shape (the panel). */
  outer: number
  /** Outline width in screen px. */
  lineW?: number
  /** Corner radius as a fraction of the shape's height on screen. */
  round?: number
  /** Where the top and bottom edges sit in their rows (0 = cell edge, 0.5 = middle, 0.75 = low). */
  insetY?: number
  /** Where the side edges sit in their columns. */
  insetX?: number
  /** A soft halo outside the outline in this color (the reference's glow). */
  glow?: number
  /** A 1 px rule in this color across the middle of the bottom row, outside the shape (a tab row's). */
  under?: number
}

const rgb = (c: number): [number, number, number] => [(c >> 16) & 255, (c >> 8) & 255, c & 255]

/** The whole shape's pixels at w×h (cells cw×ch px each). */
export function shapePixels(w: number, h: number, cw: number, ch: number, s: ShapeStyle): Uint8Array {
  const out = new Uint8Array(w * h * 4)
  const L = rgb(s.line)
  const F = rgb(s.fill)
  const O = rgb(s.outer)
  const G = s.glow === undefined ? null : rgb(s.glow)
  const U = s.under === undefined ? null : rgb(s.under)
  // Images are drawn at twice the screen's pixels.
  const lw = (s.lineW ?? 1.5) * 2
  const x0 = (s.insetX ?? 0.5) * cw
  const y0 = (s.insetY ?? 0.5) * ch
  const bw = w - 2 * x0
  const bh = h - 2 * y0
  const r = Math.min(bw / 2, bh / 2, bh * (s.round ?? 0.3))
  const cx = w / 2
  const cy = h / 2
  const mix = (a: number[], b: number[], t: number) => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t]
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      // Signed distance to the rounded rectangle through the line's center.
      const qx = Math.abs(px + 0.5 - cx) - (bw / 2 - r)
      const qy = Math.abs(py + 0.5 - cy) - (bh / 2 - r)
      const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
      let c: number[] = O
      if (U && Math.abs(py + 0.5 - (h - ch / 2)) <= 1) c = U
      if (G && d > 0) c = mix(O, G, Math.max(0, 1 - d / (lw * 2.2)) ** 2 * 0.55)
      c = mix(c, F, Math.max(0, Math.min(1, 0.5 - d)))
      if (s.line !== s.fill || lw === 0) c = mix(c, L, Math.max(0, Math.min(1, lw / 2 + 0.5 - Math.abs(d))))
      const i = (py * w + px) * 4
      out[i] = c[0]!
      out[i + 1] = c[1]!
      out[i + 2] = c[2]!
      out[i + 3] = 255
    }
  }
  return out
}

/** Crops a w×h RGBA image to (x, y, cw, ch). */
function crop(px: Uint8Array, w: number, x: number, y: number, cw: number, ch: number): Uint8Array {
  const out = new Uint8Array(cw * ch * 4)
  for (let j = 0; j < ch; j++) out.set(px.subarray(((y + j) * w + x) * 4, ((y + j) * w + x + cw) * 4), j * cw * 4)
  return out
}

/**
 * The shape's pixels under `sub` (cells inside `r`), at cells cw×ch px: for an image drawn in a
 * hole of the shape (a thumbnail in the playing row) that must carry the outline and fill on.
 */
export function shapeCrop(r: Rect, s: ShapeStyle, sub: Rect, cw: number, ch: number): Uint8Array {
  return crop(shapePixels(r.w * cw, r.h * ch, cw, ch, s), r.w * cw, (sub.x - r.x) * cw, (sub.y - r.y) * ch, sub.w * cw, sub.h * ch)
}

/**
 * Draws the shape over `r` (at least 2×2 cells): image slices where the terminal shows images,
 * else the rounded box-drawing outline. The interior cells (r inset by one) are filled with
 * `fill` either way; the caller draws its text there. `hole`: columns of the top and bottom rows
 * left to the caller (an image of its own, drawn from shapeCrop). Returns whether images were used.
 */
export function shapeBox(ctx: Ctx, r: Rect, s: ShapeStyle, hole?: { x: number; w: number; bottomOnly?: boolean }): boolean {
  const { cv } = ctx
  if (r.w < 2 || r.h < 2) return false
  cv.fill(r.x + 1, r.y + 1, r.w - 2, r.h - 2, 0x20, s.fill, s.fill)
  if (ctx.pixImage && cv.inClip(r)) {
    const key = `shape|${r.w}x${r.h}|${s.line},${s.fill},${s.outer},${s.lineW ?? ""},${s.round ?? ""},${s.insetY ?? ""},${s.insetX ?? ""},${s.glow ?? ""},${s.under ?? ""}`
    // The whole shape once, at the slice's cell size, then cut.
    let whole: { px: Uint8Array; w: number; cw: number; ch: number } | null = null
    const full = (cw: number, ch: number) => {
      if (!whole || whole.cw !== cw || whole.ch !== ch) whole = { px: shapePixels(r.w * cw, r.h * ch, cw, ch, s), w: r.w * cw, cw, ch }
      return whole
    }
    const slices: [string, Rect][] = []
    // The top and bottom rows, around the hole if there is one.
    const spans = hole ? [{ x: r.x, w: hole.x - r.x }, { x: hole.x + hole.w, w: r.x + r.w - hole.x - hole.w }].filter((q) => q.w > 0) : [{ x: r.x, w: r.w }]
    // `bottomOnly`: the hole is in the bottom row alone (an image over the inside and that row).
    for (const q of hole?.bottomOnly ? [{ x: r.x, w: r.w }] : spans) slices.push([`t${q.x - r.x}`, { x: q.x, y: r.y, w: q.w, h: 1 }])
    for (const q of spans) slices.push([`b${q.x - r.x}`, { x: q.x, y: r.y + r.h - 1, w: q.w, h: 1 }])
    if (r.h > 2) slices.push(["l", { x: r.x, y: r.y + 1, w: 1, h: r.h - 2 }], ["r", { x: r.x + r.w - 1, y: r.y + 1, w: 1, h: r.h - 2 }])
    const images = slices.map(([name, sr]) =>
      ctx.pixImage!(`${key}|${name}`, sr.w, sr.h, (pw, ph) => {
        const cw = Math.round(pw / sr.w)
        const ch = Math.round(ph / sr.h)
        const f = full(cw, ch)
        return crop(f.px, f.w, (sr.x - r.x) * cw, (sr.y - r.y) * ch, sr.w * cw, sr.h * ch)
      }),
    )
    if (images.every((im) => im)) {
      cv.frame(r, "shape")
      slices.forEach(([, sr], i) => {
        cv.fill(sr.x, sr.y, sr.w, sr.h, 0x20, s.outer, s.outer)
        cv.images.push({ ...sr, image: images[i]! })
      })
      return true
    }
  }
  box(ctx, r, s.line, s.outer)
  return false
}
