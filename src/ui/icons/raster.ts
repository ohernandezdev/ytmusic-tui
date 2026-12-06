/**
 * Line icons as images (DESIGN.md §17 / §18 at the reference's look): a Lucide SVG in the icon's
 * color, rasterized by ffmpeg's librsvg at 2× the cells' pixel size, centered and square in its
 * cell rect, with transparency. Cached on disk (~/.cache/ytm/icons) and in memory by bytes; `get`
 * never blocks: null until the image is ready, then `onReady`.
 */
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import type { Image } from "tui"
import { ByteLru } from "../../art.ts"
import { findExecutable } from "../../doctor.ts"
import { FILLED, LUCIDE } from "./lucide.ts"

const PARALLEL = 6

function cacheDir(): string {
  return join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "ytm", "icons")
}

const hex = (c: number) => `#${(c & 0xffffff).toString(16).padStart(6, "0")}`

/** The SVG for an icon in a w×h px canvas: the 24-unit icon scaled to 90 % of the short side, centered. */
export function iconSvg(name: string, w: number, h: number, color: number, bg: number): string | null {
  const inner = LUCIDE[name]
  if (!inner) return null
  const side = Math.min(w, h) * 0.9
  const scale = side / 24
  const ox = (w - side) / 2
  const oy = (h - side) / 2
  const c = hex(color)
  // Stroke 1.75 of 24: about a text stem at the sizes ytm draws.
  // Opaque on the cell's background: terminals show their default background through transparency.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${hex(bg)}"/><g transform="translate(${ox.toFixed(2)},${oy.toFixed(2)}) scale(${scale.toFixed(4)})" fill="${FILLED.has(name) ? c : "none"}" stroke="${c}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`
}

export class IconImages {
  private images: ByteLru<Image>
  private pending = new Set<string>()
  private failed = new Set<string>()
  private queue: (() => Promise<void>)[] = []
  private running = 0
  private ffmpeg = findExecutable("ffmpeg")
  private onReady: () => void
  private makeImage: (pixels: Uint8Array, width: number, height: number) => Image

  /**
   * `capBytes` must hold every icon on screen at once: an evicted visible icon would be rendered
   * again as a new image (a new id) and sent again, frame after frame.
   */
  constructor(onReady: () => void, makeImage: (pixels: Uint8Array, width: number, height: number) => Image, capBytes = 8 << 20) {
    this.onReady = onReady
    this.makeImage = makeImage
    this.images = new ByteLru<Image>(capBytes)
  }

  /** The icon for `cols`×`rows` cells of `cell` px, in `color`; null while it renders (or when it can't). */
  get(name: string, cols: number, rows: number, color: number, bg: number, cell: { w: number; h: number }): Image | null {
    const w = Math.max(8, Math.round(cols * cell.w * 2))
    const h = Math.max(8, Math.round(rows * cell.h * 2))
    const key = `${name}|${w}x${h}|${color}|${bg}`
    const found = this.images.get(key)
    if (found) return found
    if (!this.ffmpeg || !LUCIDE[name] || this.pending.has(key) || this.failed.has(key)) return null
    this.pending.add(key)
    this.queue.push(async () => {
      try {
        const rgba = await this.render(name, w, h, color, bg)
        this.images.set(key, this.makeImage(rgba, w, h), rgba.length)
        this.onReady()
      } catch {
        this.failed.add(key)
      } finally {
        this.pending.delete(key)
      }
    })
    setImmediate(() => this.pump())
    return null
  }

  private pump(): void {
    while (this.running < PARALLEL && this.queue.length) {
      const job = this.queue.shift()!
      this.running++
      job().finally(() => {
        this.running--
        this.pump()
      })
    }
  }

  private async render(name: string, w: number, h: number, color: number, bg: number): Promise<Uint8Array> {
    const svg = iconSvg(name, w, h, color, bg)!
    const dir = cacheDir()
    const id = createHash("sha1").update(svg).digest("hex")
    const file = join(dir, `${id}.rgba`)
    try {
      const cached = readFileSync(file)
      if (cached.length === w * h * 4) return new Uint8Array(cached.buffer, cached.byteOffset, cached.length)
    } catch {
      // Not rendered yet.
    }
    mkdirSync(dir, { recursive: true })
    const src = join(dir, `${id}.${process.pid}.svg`)
    writeFileSync(src, svg)
    try {
      const rgba = await new Promise<Buffer>((resolve, reject) => {
        const child = spawn(this.ffmpeg!, ["-loglevel", "error", "-i", src, "-f", "rawvideo", "-pix_fmt", "rgba", "-"], { stdio: ["ignore", "pipe", "ignore"] })
        const chunks: Buffer[] = []
        child.stdout!.on("data", (c: Buffer) => chunks.push(c))
        child.on("error", reject)
        child.on("close", (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg exited ${code}`))))
      })
      if (rgba.length !== w * h * 4) throw new Error("bad render")
      const tmp = `${file}.${process.pid}.tmp`
      writeFileSync(tmp, rgba)
      renameSync(tmp, file)
      return new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.length)
    } finally {
      rmSync(src, { force: true })
    }
  }
}
