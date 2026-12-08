import { type ChildProcess, execFile } from "node:child_process"
import { runCookies, spawnPrivate } from "./config.ts"
import { jsRuntimes, toolPath, YTDLP_ISOLATION, ytdlpCwd } from "./deps.ts"
import { runtimeDir } from "./paths.ts"

const PREFETCH_PARALLEL = 2
// The web music client, without the watch page and its configs: about 2.5 s instead of 4.5 s per
// track (measured). If it fails, yt-dlp's defaults are tried once.
const FAST = ["--extractor-args", "youtube:player_client=web_music;player_skip=webpage,configs"]
/**
 * YouTube answers 403 to mpv and ffmpeg on the plain audio URLs past their first ~1 MB (only
 * yt-dlp's own chunked download gets through): without an account since 2025, and since
 * 2026-12 signed in too, for youtubei.js' deciphered URLs and `yt-dlp -g`'s alike (measured:
 * `bytes=0-999999` 206, `bytes=0-1499999` 403). The HLS audio (234: AAC 128 kbps) plays to the
 * end for everyone, so it's the stream: signed out and signed in.
 */
export const HLS_FORMAT = "234/bestaudio[protocol^=m3u8]/bestaudio"
export const SIGNED_OUT_FORMAT = HLS_FORMAT

/**
 * Direct audio URLs from yt-dlp (`-f bestaudio -g`), resolved once per video and kept while they're
 * valid. `url` resolves now; `prefetch` resolves in the background, two at a time.
 */
export class Streams {
  private known = new Map<string, { url: Promise<string>; expires: number }>()
  private waiting: string[] = []
  private running = 0
  private ytdlp = toolPath("yt-dlp")
  /** yt-dlp runs in flight (stopped on a sign-out). */
  private children = new Set<ChildProcess>()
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
    // "{v}" in it: one of the recorded tests' eight songs, the same one for a video id every run.
    const fixed = process.env.YTM_TEST_CLOCK === "1" ? process.env.YTM_TEST_STREAM_URL : undefined
    if (fixed) return Promise.resolve(fixed.replace("{v}", String([...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 8)))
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

  /** Drops a video's URL (it failed to play): the next `url` resolves a fresh one. */
  forget(id: string): void {
    this.known.delete(id)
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
    // The web music client offers no HLS: yt-dlp's default clients find it, signed in or out.
    if (!this.cookies || this.format().startsWith("234")) return await this.run(id, [])
    try {
      return await this.run(id, FAST)
    } catch {
      return await this.run(id, [])
    }
  }

  private run(id: string, extra: string[]): Promise<string> {
    const ytdlp = this.ytdlp
    if (!ytdlp) return Promise.reject(new Error("yt-dlp not found"))
    const args = [...YTDLP_ISOLATION, "-f", this.format(), "-g", "--js-runtimes", jsRuntimes(), "--no-warnings", "--no-playlist", ...extra]
    // This run's own copy: yt-dlp writes its jar back into it on exit, and it goes then (N2).
    let copy: ReturnType<typeof runCookies> | null = null
    try {
      if (this.cookies) copy = runCookies(this.cookies, runtimeDir())
    } catch (error) {
      // Signed out meanwhile (the file is gone): signed out it is. Anything else (Windows: the
      // copy can't be made the user's alone) is said, never a silent run without the cookies (P1).
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return Promise.reject(error)
    }
    if (copy) args.push("--cookies", copy.path)
    args.push(`https://music.youtube.com/watch?v=${id}`)
    return new Promise((resolve, reject) => {
      const child = spawnPrivate(() =>
        execFile(ytdlp, args, { timeout: 30_000, maxBuffer: 1024 * 1024, windowsHide: true, cwd: ytdlpCwd() }, (error, stdout, stderr) => {
        this.children.delete(child)
        copy?.done()
        const url = String(stdout).split("\n").find((line) => line.startsWith("http"))
        if (url) return resolve(url.trim())
        const reason = String(stderr).split("\n").find((line) => line.startsWith("ERROR:"))
        reject(new Error(reason ? reason.replace(/^ERROR:\s*(\[[^\]]*\]\s*)?(\S+:\s*)?/, "") : (error?.message ?? "no audio")))
        }),
      )
      this.children.add(child)
    })
  }

  /**
   * Signed in or out (auth.reload): the cookies the next runs get. The runs in flight hold the old
   * session: they're stopped, and this resolves once they've exited (their copies gone with them).
   */
  async setCookies(cookies: string | null): Promise<void> {
    this.cookies = cookies
    this.known.clear()
    const running = [...this.children]
    await Promise.all(
      running.map(
        (c) =>
          new Promise<void>((done) => {
            if (c.exitCode !== null || c.signalCode !== null) return done()
            c.once("exit", () => done())
            c.kill()
          }),
      ),
    )
    // Their callbacks ran: the copies went with them.
    await new Promise((r) => setImmediate(r))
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
