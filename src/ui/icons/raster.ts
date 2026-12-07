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
import { resolveTool } from "../../deps.ts"
import { FILLED, LUCIDE } from "./lucide.ts"
import { rasterIcon } from "./svg-raster.ts"

const PARALLEL = 6

function cacheDir(): string {
  return join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "ytm", "icons")
}

const hex = (c: number) => `#${(c & 0xffffff).toString(16).padStart(6, "0")}`

/** The SVG for an icon in a w×h px canvas: the 24-unit icon scaled to 90 % of the short side, centered. */
export function iconSvg(name: string, w: number, h: number, color: number, bg: number, stroke = 1.75, fill = 0.9): string | null {
  const inner = LUCIDE[name]
  if (!inner) return null
  const side = Math.min(w, h) * fill
  const scale = side / 24
  const ox = (w - side) / 2
  const oy = (h - side) / 2
  const c = hex(color)
  // Stroke 1.75 of 24: about a text stem at the sizes ytm draws.
  // Opaque on the cell's background: terminals show their default background through transparency.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${hex(bg)}"/><g transform="translate(${ox.toFixed(2)},${oy.toFixed(2)}) scale(${scale.toFixed(4)})" fill="${FILLED.has(name) ? c : "none"}" stroke="${c}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`
}

export class IconImages {
  private images: ByteLru<Image>
  private pending = new Set<string>()
  /** Masks whose render failed: tries so far and when (a loaded machine's ffmpeg can fail once). */
  private failed = new Map<string, { n: number; at: number }>()
  private queue: (() => Promise<void>)[] = []
  private running = 0
  // SVG needs ffmpeg's librsvg: ytm's own ffmpeg has none (docs/PROVISIONING.md), nor Homebrew's.
  private ffmpeg = ((r) => (r.source === "system" ? r.path : null))(resolveTool("ffmpeg"))
  /**
   * ffmpeg couldn't read an SVG (Homebrew's has no librsvg since 2026): the built-in rasterizer
   * draws the icons from then on (svg-raster.ts; within 8 % of librsvg's ink).
   */
  private svgFailed = false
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

  /** Coverage masks (0–255) by icon and pixel size: rasterized once, tinted for any color. */
  private masks = new Map<string, Uint8Array>()

  /**
   * An icon's coverage mask at w×h px (square icons centered), its stroke `stroke` units of 24
   * (the buttons ask for 2 screen px); null until rasterized.
   */
  mask(name: string, w: number, h: number, stroke = 1.75, fill = 0.9): Uint8Array | null {
    const mk = `${name}|${w}x${h}|${stroke}|${fill}`
    const found = this.masks.get(mk)
    if (found) return found
    if (!LUCIDE[name] || this.pending.has(mk) || this.gaveUp(mk)) return null
    this.pending.add(mk)
    this.queue.push(async () => {
      try {
        const rgba = await this.render(name, w, h, 0xffffff, 0x000000, stroke, fill)
        const m = new Uint8Array(w * h)
        for (let i = 0; i < m.length; i++) m[i] = rgba[i * 4]!
        this.masks.set(mk, m)
        this.onReady()
      } catch {
        this.fail(mk)
      } finally {
        this.pending.delete(mk)
      }
    })
    setImmediate(() => this.pump())
    return null
  }

  /**
   * The icon for `cols`×`rows` cells of `cell` px, in `color` on `bg`; null only until its mask
   * is first rasterized. Any later color (a theme change, a hover) is tinted in process at once,
   * so icons never fall back to glyphs while a new color renders.
   */
  get(name: string, cols: number, rows: number, color: number, bg: number, cell: { w: number; h: number }): Image | null {
    const w = Math.max(8, Math.round(cols * cell.w * 2))
    const h = Math.max(8, Math.round(rows * cell.h * 2))
    const key = `${name}|${w}x${h}|${color}|${bg}`
    const found = this.images.get(key)
    if (found) return found
    // One-row icons (nav, hearts, tabs, status) fill their square with a heavier stroke: at 90 % and
    // 1.75 they read half the reference's size and dim (judging #3, E2/E12/E16).
    const [stroke, fill] = rows === 1 ? [2.3, 1.12] : [1.75, 0.9]
    const mk = `${name}|${w}x${h}|${stroke}|${fill}`
    const mask = this.masks.get(mk)
    if (mask) {
      const rgba = tint(mask, color, bg)
      const image = this.makeImage(rgba, w, h)
      this.images.set(key, image, rgba.length)
      return image
    }
    if (!LUCIDE[name] || this.pending.has(mk) || this.gaveUp(mk)) return null
    this.pending.add(mk)
    this.queue.push(async () => {
      try {
        // White on black: the red channel is the coverage.
        const rgba = await this.render(name, w, h, 0xffffff, 0x000000, stroke, fill)
        const m = new Uint8Array(w * h)
        for (let i = 0; i < m.length; i++) m[i] = rgba[i * 4]!
        this.masks.set(mk, m)
        this.onReady()
      } catch {
        this.fail(mk)
      } finally {
        this.pending.delete(mk)
      }
    })
    setImmediate(() => this.pump())
    return null
  }

  /** A failed mask is tried again 2 s later, 3 times in all; then the glyph stays. */
  private gaveUp(mk: string): boolean {
    const f = this.failed.get(mk)
    return !!f && (f.n >= 3 || Date.now() - f.at < 2000)
  }

  private fail(mk: string): void {
    const f = this.failed.get(mk)
    this.failed.set(mk, { n: (f?.n ?? 0) + 1, at: Date.now() })
    // Ask for a frame then, so the icon is requested again.
    if ((f?.n ?? 0) + 1 < 3) setTimeout(() => this.onReady(), 2100).unref()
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

  private async render(name: string, w: number, h: number, color: number, bg: number, stroke = 1.75, fill = 0.9): Promise<Uint8Array> {
    if (!this.ffmpeg || this.svgFailed) return tint(rasterIcon(LUCIDE[name]!, w, h, stroke, fill, FILLED.has(name)), color, bg)
    try {
      return await this.renderFfmpeg(name, w, h, color, bg, stroke, fill)
    } catch {
      this.svgFailed = true
      return tint(rasterIcon(LUCIDE[name]!, w, h, stroke, fill, FILLED.has(name)), color, bg)
    }
  }

  private async renderFfmpeg(name: string, w: number, h: number, color: number, bg: number, stroke: number, fill: number): Promise<Uint8Array> {
    const svg = iconSvg(name, w, h, color, bg, stroke, fill)!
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

/** RGBA of `color` over `bg` by a coverage mask (opaque: terminals show their own background through alpha). */
export function tint(mask: Uint8Array, color: number, bg: number): Uint8Array {
  const out = new Uint8Array(mask.length * 4)
  const [cr, cg, cb] = [(color >> 16) & 255, (color >> 8) & 255, color & 255]
  const [br, bgg, bb] = [(bg >> 16) & 255, (bg >> 8) & 255, bg & 255]
  for (let i = 0; i < mask.length; i++) {
    const a = mask[i]! / 255
    out[i * 4] = Math.round(br + (cr - br) * a)
    out[i * 4 + 1] = Math.round(bgg + (cg - bgg) * a)
    out[i * 4 + 2] = Math.round(bb + (cb - bb) * a)
    out[i * 4 + 3] = 255
  }
  return out
}
