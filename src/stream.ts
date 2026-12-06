import { execFile } from "node:child_process"
import { findExecutable } from "./doctor.ts"

const PREFETCH_PARALLEL = 2
// The web music client, without the watch page and its configs: about 2.5 s instead of 4.5 s per
// track (measured). If it fails, yt-dlp's defaults are tried once.
const FAST = ["--extractor-args", "youtube:player_client=web_music;player_skip=webpage,configs"]
/**
 * Without an account, YouTube answers 403 to mpv and ffmpeg on the plain audio URLs (only yt-dlp's
 * own chunked download gets through), but serves the HLS audio (234: AAC 128 kbps) to anyone.
 */
export const SIGNED_OUT_FORMAT = "234/bestaudio[protocol^=m3u8]/bestaudio"

/**
 * Direct audio URLs from yt-dlp (`-f bestaudio -g`), resolved once per video and kept while they're
 * valid. `url` resolves now; `prefetch` resolves in the background, two at a time.
 */
export class Streams {
  private known = new Map<string, { url: Promise<string>; expires: number }>()
  private waiting: string[] = []
  private running = 0
  private ytdlp = findExecutable("yt-dlp")
  private cookies: string | null
  private fast: ((id: string) => Promise<string>) | null

  private format: () => string

  /** `fast` resolves first (youtubei.js); yt-dlp is the fallback, with `format` as its `-f`. */
  constructor(cookies: string | null, fast: ((id: string) => Promise<string>) | null = null, format: () => string = () => "bestaudio") {
    this.cookies = cookies
    this.fast = fast
    this.format = format
  }

  url(id: string): Promise<string> {
    // Tests: every song streams from one local HTTP URL (mpv and ffmpeg still stream it over the
    // network), so the memory budget runs without YouTube's bot checks.
    const fixed = process.env.YTM_TEST_CLOCK === "1" ? process.env.YTM_TEST_STREAM_URL : undefined
    if (fixed) return Promise.resolve(fixed)
    const found = this.known.get(id)
    if (found && found.expires > Date.now() + 5 * 60_000) return found.url
    const url = this.resolve(id)
    const entry = { url, expires: Date.now() + 5 * 3600_000 }
    this.known.set(id, entry)
    url.then(
      (direct) => {
        const expire = Number(new URL(direct).searchParams.get("expire"))
        if (expire > 0) entry.expires = expire * 1000
      },
      () => {
        if (this.known.get(id) === entry) this.known.delete(id)
      },
    )
    return url
  }

  /** Whether the URL is resolved or on its way. */
  has(id: string): boolean {
    return this.known.has(id)
  }

  prefetch(id: string): void {
    if (!id || this.known.has(id) || this.waiting.includes(id)) return
    this.waiting.push(id)
    this.pump()
  }

  private pump(): void {
    while (this.running < PREFETCH_PARALLEL && this.waiting.length) {
      // Newest first: the row the cursor is on now.
      const id = this.waiting.pop()!
      if (this.known.has(id)) continue
      this.running++
      this.url(id)
        .catch(() => undefined)
        .finally(() => {
          this.running--
          this.pump()
        })
    }
  }

  private async resolve(id: string): Promise<string> {
    if (this.fast) {
      try {
        return await withTimeout(this.fast(id), 5000)
      } catch {
        // yt-dlp below.
      }
    }
    // The web music client only helps signed in; signed out, yt-dlp's defaults find the HLS audio.
    if (!this.cookies) return await this.run(id, [])
    try {
      return await this.run(id, FAST)
    } catch {
      return await this.run(id, [])
    }
  }

  private run(id: string, extra: string[]): Promise<string> {
    const ytdlp = this.ytdlp
    if (!ytdlp) return Promise.reject(new Error("yt-dlp not found"))
    const args = ["-f", this.format(), "-g", "--js-runtimes", "node", "--no-warnings", "--no-playlist", ...extra]
    if (this.cookies) args.push("--cookies", this.cookies)
    args.push(`https://music.youtube.com/watch?v=${id}`)
    return new Promise((resolve, reject) => {
      execFile(ytdlp, args, { timeout: 30_000, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
        const url = String(stdout).split("\n").find((line) => line.startsWith("http"))
        if (url) return resolve(url.trim())
        const reason = String(stderr).split("\n").find((line) => line.startsWith("ERROR:"))
        reject(new Error(reason ? reason.replace(/^ERROR:\s*(\[[^\]]*\]\s*)?(\S+:\s*)?/, "") : (error?.message ?? "no audio")))
      })
    })
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms)
    promise.then(
      (v) => {
        clearTimeout(timer)
        resolve(v)
      },
      (e) => {
        clearTimeout(timer)
        reject(e)
      },
    )
  })
}
