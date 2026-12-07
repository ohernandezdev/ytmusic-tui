/**
 * iTerm2's inline images (OSC 1337 File=, iTerm2 3.5+): an RGBA image as a PNG placed over
 * `cols`×`rows` cells from the cursor, stretched to them by the terminal (so its cell size in px
 * never matters), the cursor left where it was. Always opaque: iTerm2 shows transparent pixels
 * of an inline image white, not as the cell's background.
 */
import { deflateSync } from "node:zlib"

const CRC = new Int32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})

function crc32(buf: Uint8Array): number {
  let c = -1
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]!) & 255]! ^ (c >>> 8)
  return (c ^ -1) >>> 0
}

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, "latin1")
  out.set(data, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}

/** A PNG (RGBA, 8 bits) of `w`×`h` pixels. */
export function encodePng(rgba: Uint8Array, w: number, h: number): Buffer {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(w, 0)
  header.writeUInt32BE(h, 4)
  header.set([8, 6, 0, 0, 0], 8)
  const raw = Buffer.alloc(h * (w * 4 + 1))
  for (let y = 0; y < h; y++) raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw, { level: 6 })), chunk("IEND", new Uint8Array(0))])
}

/**
 * The OSC 1337 sequence for RGBA pixels over cols×rows cells, every pixel opaque: any alpha is
 * composited onto `bg` (the cell's own background) first. The owner's iTerm2 drew the transparent
 * pixels of an inline image as a white box (2026-12-07): never send it a transparent pixel.
 */
export function encodeIterm(rgba: Uint8Array, w: number, h: number, cols: number, rows: number, bg = 0): string {
  const px = Uint8Array.from(rgba)
  const br = (bg >> 16) & 255
  const bgg = (bg >> 8) & 255
  const bb = bg & 255
  for (let i = 0; i < w * h; i++) {
    const a = px[i * 4 + 3]! / 255
    if (a < 1) {
      px[i * 4] = Math.round(px[i * 4]! * a + br * (1 - a))
      px[i * 4 + 1] = Math.round(px[i * 4 + 1]! * a + bgg * (1 - a))
      px[i * 4 + 2] = Math.round(px[i * 4 + 2]! * a + bb * (1 - a))
    }
    px[i * 4 + 3] = 255
  }
  const png = encodePng(px, w, h)
  return `\x1b]1337;File=inline=1;size=${png.length};width=${cols};height=${rows};preserveAspectRatio=0;doNotMoveCursor=1:${png.toString("base64")}\x07`
}
