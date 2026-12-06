import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { createImage, type Image } from "tui"
import { findExecutable } from "./doctor.ts"

const LRU_SIZE = 200
const PARALLEL = 4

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
  private images = new Map<string, Image>()
  private pixels = new Map<string, Uint8Array>()
  private pending = new Set<string>()
  private failed = new Set<string>()
  private queue: Job[] = []
  private running = 0
  private ffmpeg = findExecutable("ffmpeg")
  private sources = new Map<string, Promise<string>>()

  private onReady: () => void

  constructor(onReady: () => void) {
    this.onReady = onReady
  }

  /** The image of `url` at `width`×`height` pixels, or null while it loads (or when it can't). */
  image(url: string, width: number, height: number): Image | null {
    if (!url || width <= 0 || height <= 0) return null
    const key = `${url}|${width}x${height}`
    const found = this.images.get(key)
    if (found) {
      this.images.delete(key)
      this.images.set(key, found)
      return found
    }
    this.load(url, width, height, key, (rgba) => {
      this.images.set(key, createImage(rgba, width, height))
      while (this.images.size > LRU_SIZE) this.images.delete(this.images.keys().next().value!)
    })
    return null
  }

  /** The RGBA pixels of `url` at `size`×`size`, or null while they load: for the accent. */
  rgba(url: string, size: number): Uint8Array | null {
    if (!url) return null
    const key = `${url}|${size}x${size}|px`
    const found = this.pixels.get(key)
    if (found) return found
    this.load(url, size, size, key, (rgba) => {
      this.pixels.set(key, rgba)
      while (this.pixels.size > 50) this.pixels.delete(this.pixels.keys().next().value!)
    })
    return null
  }

  private raws = new Map<string, { width: number; height: number; data: Uint8Array }>()

  /**
   * The pixels of `url` `width` wide at its own aspect (not cropped), or null while they load: the
   * UI trims dark bars and crops to square itself (DESIGN.md C16).
   */
  raw(url: string, width: number): { width: number; height: number; data: Uint8Array } | null {
    if (!url) return null
    const key = `${url}|${width}|raw`
    const found = this.raws.get(key)
    if (found) {
      this.raws.delete(key)
      this.raws.set(key, found)
      return found
    }
    this.load(url, width, 0, key, (rgba) => {
      this.raws.set(key, { width, height: Math.floor(rgba.length / (width * 4)), data: rgba })
      while (this.raws.size > LRU_SIZE) this.raws.delete(this.raws.keys().next().value!)
    })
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
    const file = join(dir, `${sha1(url)}-${width}x${raw ? "raw" : height}.rgba`)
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
          "-vf", raw ? `scale=${width}:-2:flags=lanczos` : `crop='min(iw,ih)':'min(iw,ih)',scale=${width}:${height}:flags=lanczos`,
          "-frames:v", "1",
          "-f", "rawvideo", "-pix_fmt", "rgba", "-",
        ],
        { stdio: ["ignore", "pipe", "ignore"] },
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
