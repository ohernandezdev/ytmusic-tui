/**
 * Sixel images (level 2 of the image engines, for terminals with sixel but without kitty
 * graphics: foot, xterm -ti vt340, mlterm, Windows Terminal…): RGBA → a DCS sixel sequence at an
 * exact pixel size, ≤ 255 colors chosen by popularity (exact for icons, which have few).
 */

export interface Pixels {
  width: number
  height: number
  pixels: Uint8Array
}

/** `img` area-resampled to fit `w`×`h` px, centered on `bg` (shape kept). */
export function fitPixels(img: Pixels, w: number, h: number, bg: number): Uint8Array {
  const out = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    out[i * 4] = (bg >> 16) & 255
    out[i * 4 + 1] = (bg >> 8) & 255
    out[i * 4 + 2] = bg & 255
    out[i * 4 + 3] = 255
  }
  if (!img.width || !img.height) return out
  const scale = Math.min(w / img.width, h / img.height)
  // Drawn for these cells (a slice, a button) at a cell size off by a fraction of a px: stretched to
  // fill them exactly, else neighbouring slices would show a 1 px seam. Other shapes (a square cover
  // in a 2:1 cell rect) keep theirs, centered.
  const close = Math.abs((w / h) * (img.height / img.width) - 1) < 0.08
  const tw = close ? w : Math.max(1, Math.round(img.width * scale))
  const th = close ? h : Math.max(1, Math.round(img.height * scale))
  const ox = Math.floor((w - tw) / 2)
  const oy = Math.floor((h - th) / 2)
  for (let y = 0; y < th; y++) {
    const y0 = Math.floor((y * img.height) / th)
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * img.height) / th))
    for (let x = 0; x < tw; x++) {
      const x0 = Math.floor((x * img.width) / tw)
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * img.width) / tw))
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      let n = 0
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * img.width + sx) * 4
          const al = img.pixels[i + 3]! / 255
          r += img.pixels[i]! * al
          g += img.pixels[i + 1]! * al
          b += img.pixels[i + 2]! * al
          a += al
          n++
        }
      }
      const o = ((oy + y) * w + ox + x) * 4
      const cover = a / n
      // Alpha over the background.
      out[o] = Math.round(r / n + ((bg >> 16) & 255) * (1 - cover))
      out[o + 1] = Math.round(g / n + ((bg >> 8) & 255) * (1 - cover))
      out[o + 2] = Math.round(b / n + (bg & 255) * (1 - cover))
    }
  }
  return out
}

/** The sixel sequence for `w`×`h` RGBA pixels. */
export function encodeSixel(rgba: Uint8Array, w: number, h: number, transparent?: number): string {
  // Palette: the most common 15-bit colors (≤ 255), each pixel to the nearest of them.
  const key = (i: number) => ((rgba[i]! >> 3) << 10) | ((rgba[i + 1]! >> 3) << 5) | (rgba[i + 2]! >> 3)
  const counts = new Map<number, number>()
  for (let i = 0; i < w * h * 4; i += 4) counts.set(key(i), (counts.get(key(i)) ?? 0) + 1)
  const palette = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 254).map(([k]) => k)
  const rgbOf = (k: number) => [((k >> 10) & 31) * 8 + 4, ((k >> 5) & 31) * 8 + 4, (k & 31) * 8 + 4] as const
  const index = new Map<number, number>()
  palette.forEach((k, i) => index.set(k, i))
  const nearest = (k: number): number => {
    const hit = index.get(k)
    if (hit !== undefined) return hit
    const [r, g, b] = rgbOf(k)
    let best = 0
    let bd = Infinity
    palette.forEach((p, i) => {
      const [pr, pg, pb] = rgbOf(p)
      const d = (pr - r) ** 2 + (pg - g) ** 2 + (pb - b) ** 2
      if (d < bd) {
        bd = d
        best = i
      }
    })
    index.set(k, best)
    return best
  }
  // Pixels exactly the cell's background stay unset (P2 = 1): the terminal's own cell color shows,
  // so no square of a slightly different (quantized) shade appears behind an icon.
  const SKIP = 255
  const isBg = (i: number) => transparent !== undefined && rgba[i * 4] === ((transparent >> 16) & 255) && rgba[i * 4 + 1] === ((transparent >> 8) & 255) && rgba[i * 4 + 2] === (transparent & 255)
  const px = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) px[i] = isBg(i) ? SKIP : nearest(key(i * 4))
  let out = `\x1bP0;1;0q"1;1;${w};${h}`
  palette.forEach((k, i) => {
    const [r, g, b] = rgbOf(k)
    out += `#${i};2;${Math.round((r * 100) / 255)};${Math.round((g * 100) / 255)};${Math.round((b * 100) / 255)}`
  })
  for (let band = 0; band < h; band += 6) {
    const used = new Set<number>()
    for (let y = band; y < Math.min(h, band + 6); y++) for (let x = 0; x < w; x++) if (px[y * w + x] !== SKIP) used.add(px[y * w + x]!)
    let first = true
    for (const c of used) {
      let line = ""
      let run = ""
      let count = 0
      const flush = () => {
        if (!count) return
        line += count >= 4 ? `!${count}${run}` : run.repeat(count)
        count = 0
      }
      for (let x = 0; x < w; x++) {
        let bits = 0
        for (let r = 0; r < 6 && band + r < h; r++) if (px[(band + r) * w + x] === c) bits |= 1 << r
        const ch = String.fromCharCode(63 + bits)
        if (ch === run) count++
        else {
          flush()
          run = ch
          count = 1
        }
      }
      flush()
      out += `${first ? "" : "$"}#${c}${line}`
      first = false
    }
    out += "-"
  }
  return `${out}\x1b\\`
}
