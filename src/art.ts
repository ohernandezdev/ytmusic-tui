import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import type { Image } from "tui"
import { toolEnv, toolPath } from "./deps.ts"

const PARALLEL = 4
/** Art in memory is capped by bytes (≤ 8 MB in all); what's evicted reloads from the disk cache. */
const IMAGE_BYTES = 4 << 20
const RAW_BYTES = 3 << 20
const PIXEL_BYTES = 1 << 20

/** A least-recently-used map capped by the bytes of its values. */
export class ByteLru<V> {
  private map = new Map<string, { value: V; bytes: number }>()
  private total = 0
  private cap: number
  constructor(cap: number) {
    this.cap = cap
  }
  get(key: string): V | undefined {
    const hit = this.map.get(key)
    if (!hit) return undefined
    this.map.delete(key)
    this.map.set(key, hit)
    return hit.value
  }
  set(key: string, value: V, bytes: number): void {
    const old = this.map.get(key)
    if (old) {
      this.total -= old.bytes
      this.map.delete(key)
    }
    this.map.set(key, { value, bytes })
    this.total += bytes
    // The newest entry always stays, even when it alone is over the cap.
    while (this.total > this.cap && this.map.size > 1) {
      const [oldest, entry] = this.map.entries().next().value!
      this.map.delete(oldest)
      this.total -= entry.bytes
    }
  }
  get bytes(): number {
    return this.total
  }
  get size(): number {
    return this.map.size
  }
}

export function cacheDir(): string {
  return join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "ytm", "art")
}

/** A thumbnail URL asking for `size`×`size` pixels where the host allows it (Google image URLs). */
export function sizedUrl(url: string, size: number): string {
  if (/googleusercontent\.com|ggpht\.com/.test(url)) {
    if (/=w\d+-h\d+/.test(url)) return url.replace(/=w\d+-h\d+/, `=w${size}-h${size}`)
    if (/=s\d+/.test(url)) return url.replace(/=s\d+/, `=s${size}`)
    if (!url.includes("=")) return `${url}=w${size}-h${size}`
  }
  return url
}

function sha1(value: string): string {
  return createHash("sha1").update(value).digest("hex")
}

interface Job {
  key: string
  run: () => Promise<void>
}

/**
 * Album art: downloaded once, decoded with ffmpeg to RGBA at the size it's drawn, cached on disk
 * and in memory. `image` never blocks: it answers null until the image is ready, then calls
 * `onReady` so the view draws it.
 */
export class Art {
  private images = new ByteLru<Image>(IMAGE_BYTES)
  private pixels = new ByteLru<Uint8Array>(PIXEL_BYTES)
  private pending = new Set<string>()
  private failed = new Set<string>()
  private queue: Job[] = []
  private running = 0
  private ffmpeg = toolPath("ffmpeg")
  private sources = new Map<string, Promise<string>>()

  private onReady: () => void
  /** tui's createImage, from the TUI (the daemon only asks for pixels: it never loads tui). */
  private makeImage: ((pixels: Uint8Array, width: number, height: number) => Image) | null

  constructor(onReady: () => void, makeImage: ((pixels: Uint8Array, width: number, height: number) => Image) | null = null) {
    this.onReady = onReady
    this.makeImage = makeImage
  }

  /** The last size of each url's image that loaded (a stand-in while another size loads). */
  private lastSize = new Map<string, string>()

  /**
   * The image of `url` at `width`×`height` pixels; while that size loads, the same art at a size
   * already loaded (the terminal scales it to the cells: QA r3 motion M2, the cover blanked or
   * turned to coarse blocks after every resize step), or null the first time (or when it can't).
   */
  image(url: string, width: number, height: number): Image | null {
    if (!url || width <= 0 || height <= 0) return null
    const key = `${url}|${width}x${height}`
    const found = this.images.get(key)
    if (found) {
      this.lastSize.set(url, key)
      return found
    }
    if (!this.makeImage) return null
    const make = this.makeImage
    this.load(url, width, height, key, (rgba) => {
      this.images.set(key, make(rgba, width, height), rgba.length)
      this.lastSize.set(url, key)
    })
    const stand = this.lastSize.get(url)
    if (this.lastSize.size > 256) this.lastSize.delete(this.lastSize.keys().next().value!)
    return stand ? (this.images.get(stand) ?? null) : null
  }

  /** The RGBA pixels of `url` at `size`×`size`, or null while they load: for the accent. */
  rgba(url: string, size: number): Uint8Array | null {
    if (!url) return null
    const key = `${url}|${size}x${size}|px`
    const found = this.pixels.get(key)
    if (found) return found
    this.load(url, size, size, key, (rgba) => this.pixels.set(key, rgba, rgba.length))
    return null
  }

  private raws = new ByteLru<{ width: number; height: number; data: Uint8Array }>(RAW_BYTES)

  /** Bytes of art held in memory (tests: the budget). */
  get bytes(): number {
    return this.images.bytes + this.raws.bytes + this.pixels.bytes
  }

  /**
   * The pixels of `url` `width` wide at its own aspect (not cropped), or null while they load: the
   * UI trims dark bars and crops to square itself (DESIGN.md C16).
   */
  raw(url: string, width: number): { width: number; height: number; data: Uint8Array } | null {
    if (!url) return null
    const key = `${url}|${width}|raw`
    const found = this.raws.get(key)
    if (found) return found
    this.load(url, width, 0, key, (rgba) => this.raws.set(key, { width, height: Math.floor(rgba.length / (width * 4)), data: rgba }, rgba.length))
    return null
  }

  private load(url: string, width: number, height: number, key: string, done: (rgba: Uint8Array) => void): void {
    if (this.pending.has(key) || this.failed.has(key) || !this.ffmpeg) return
    this.pending.add(key)
    this.queue.push({
      key,
      run: async () => {
        try {
          done(await this.decode(url, width, height))
          this.onReady()
        } catch {
          this.failed.add(key)
        } finally {
          this.pending.delete(key)
        }
      },
    })
    // Never inside a frame: reading the cache or starting ffmpeg would add milliseconds to it.
    setImmediate(() => this.pump())
  }

  private pump(): void {
    while (this.running < PARALLEL && this.queue.length) {
      // Newest first: what was just scrolled to matters more than what scrolled away.
      const job = this.queue.pop()!
      this.running++
      job.run().finally(() => {
        this.running--
        this.pump()
      })
    }
  }

  private async decode(url: string, width: number, height: number): Promise<Uint8Array> {
    const dir = cacheDir()
    const raw = height === 0
    const file = join(dir, `${sha1(url)}-${width}x${raw ? "raw" : height}.v2.rgba`)
    try {
      const cached = readFileSync(file)
      if (raw ? cached.length > 0 && cached.length % (width * 4) === 0 : cached.length === width * height * 4) return new Uint8Array(cached.buffer, cached.byteOffset, cached.length)
    } catch {
      // Not cached yet.
    }
    const source = await this.source(url, Math.max(width, height || width))
    const rgba = await new Promise<Buffer>((resolve, reject) => {
      const child = spawn(
        this.ffmpeg!,
        [
          "-loglevel", "error",
          "-i", source,
          // Video thumbnails are 16:9: the square in their middle, then the size.
          // Lanczos down to the size, and for small targets a light unsharp mask (≈ radius 0.6, 0.5).
          "-vf", (raw ? `scale=${width}:-2:flags=lanczos` : `crop='min(iw,ih)':'min(iw,ih)',scale=${width}:${height}:flags=lanczos`) + (width <= 160 ? ",unsharp=3:3:0.5:3:3:0" : ""),
          "-frames:v", "1",
          "-f", "rawvideo", "-pix_fmt", "rgba", "-",
        ],
        { stdio: ["ignore", "pipe", "ignore"], env: toolEnv("ffmpeg", this.ffmpeg) },
      )
      const chunks: Buffer[] = []
      const timer = setTimeout(() => child.kill("SIGKILL"), 20_000)
      child.stdout!.on("data", (chunk: Buffer) => chunks.push(chunk))
      child.on("error", reject)
      child.on("close", (code) => {
        clearTimeout(timer)
        if (code === 0) resolve(Buffer.concat(chunks))
        else reject(new Error(`ffmpeg exited ${code}`))
      })
    })
    if (raw ? rgba.length === 0 || rgba.length % (width * 4) !== 0 : rgba.length !== width * height * 4) throw new Error("bad decode")
    mkdirSync(dir, { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    writeFileSync(tmp, rgba)
    renameSync(tmp, file)
    return new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.length)
  }

  /** The cover's file in the cache (downloaded at 256 px if it isn't there): MPRIS' artUrl. */
  file(url: string): Promise<string> {
    return this.source(url, 256)
  }

  /** The downloaded original, once per URL and size class. */
  private source(url: string, size: number): Promise<string> {
    // Ask for at least 64 px, rounded up to a few sizes, so sizes share downloads.
    const want = [64, 128, 256, 512].find((s) => s >= size) ?? 544
    const remote = sizedUrl(url, want)
    let known = this.sources.get(remote)
    if (!known) {
      known = (async () => {
        const dir = cacheDir()
        const file = join(dir, `${sha1(remote)}.img`)
        try {
          readFileSync(file)
          return file
        } catch {
          // Download it.
        }
        const response = await fetch(remote, { signal: AbortSignal.timeout(15_000) })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const bytes = Buffer.from(await response.arrayBuffer())
        mkdirSync(dir, { recursive: true })
        const tmp = `${file}.${process.pid}.tmp`
        writeFileSync(tmp, bytes)
        renameSync(tmp, file)
        return file
      })()
      known.catch(() => this.sources.delete(remote))
      this.sources.set(remote, known)
    }
    return known
  }
}
