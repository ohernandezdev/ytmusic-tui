import { type ChildProcess, spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { connect, type Socket } from "node:net"
import { join } from "node:path"
import { caFile, jsRuntimes, toolPath, ytdlpCwd } from "./deps.ts"
import { findExecutable, toolHint } from "./doctor.ts"
import { runCookies, spawnPrivate } from "./config.ts"
import { ipcDir, isPipe, removeSocket, runtimeDir } from "./paths.ts"
import { KEY_MESSAGE } from "./mediakeys.ts"
import { HLS_FORMAT } from "./stream.ts"

export interface PlayerEvents {
  /** Something the view shows changed: pause, duration, idle, loading. */
  onChange: () => void
  /** The file ended on its own (`eof`) or failed (`error`). */
  onEnd: (reason: "eof" | "error", message: string) => void
  /** A `script-message` mpv sent (the media keys' bindings, src/mediakeys.ts). */
  onMessage?: (args: string[]) => void
}

let instances = 0

/**
 * Windows: mpv's SMTC session (the media keys, the flyout) maps next and previous to mpv's own
 * playlist (osdep/win32/smtc.cpp: playlist-next / playlist-prev), and greys them out for a playlist
 * of one. ytm keeps a short silent entry on each side of the song: mpv moving onto one is the key,
 * sent to the daemon as the media key message (src/mediakeys.ts).
 */
const SENTINEL = "av://lavfi:anullsrc=d=0.05"

/** mpv, spawned once and driven over its JSON IPC socket. */
export class Player {
  readonly available: boolean
  readonly socketPath: string
  timePos = 0
  /** When `timePos` was last heard, in ms (performance.now). */
  timeAt = 0
  duration = 0
  paused = false
  idle = true
  loading = false
  volume: number
  /** When the current file was asked for, and when its audio started, in ms. */
  loadStartedAt = 0
  audioStartedAt = 0
  /** The last ask-to-audio time, in ms. */
  lastStartup = 0
  /** Live stream info from mpv: bits a second, samples a second, channels. */
  bitrate = 0
  samplerate = 0
  channels = 0
  /** The audio filter chain (mpv `af`): the EQ and balance. */
  af = ""
  /** mpv's media key bindings (commands sent on every start), and whether mpv takes the keys. */
  keyBindings: string[][] = []
  mediaKeys = true
  // Between pending() and the new file's start-file, time-pos still describes the old file.
  private awaitingStart = false

  private process: ChildProcess | null = null
  private socket: Socket | null = null
  private ready: Promise<void> | null = null
  private buffer = ""
  private nextId = 1
  private waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  // end-file for a file we replaced says `stop`; only the loaded file's own end counts.
  private loadSerial = 0
  /** Windows: the sentinel entries' playlist ids, and when the song last ended on its own. */
  private sentinels = new Map<number, "prev" | "next">()
  private eofAt = 0
  private closed = false

  private cookies: string | null
  private mpvCookies: ReturnType<typeof runCookies> | null = null
  private events: PlayerEvents

  /** yt-dlp's options for mpv's ytdl hook: no config files of others (H1), this mpv's cookie copy. */
  private rawOptions(): string[] {
    return [...(this.mpvCookies ? [`cookies=${this.mpvCookies.path}`] : []), "ignore-config=", `js-runtimes=${jsRuntimes()}`]
  }

  /**
   * Signed in or out (auth.reload): mpv's ytdl hook reads its options at each load, so the next one
   * gets the new session (or none); the old copy goes now. A yt-dlp of mpv's still running can't
   * write it back: its directory is gone (red-team N2).
   */
  async setCookies(cookies: string | null): Promise<void> {
    this.cookies = cookies
    const old = this.mpvCookies
    this.mpvCookies = null
    try {
      if (cookies && this.process) this.mpvCookies = runCookies(cookies, runtimeDir())
    } catch (error) {
      // The file is gone: no cookies. Anything else is said (P1).
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    }
    if (this.process) await this.send(["set_property", "ytdl-raw-options", this.rawOptions().join(",")]).catch(() => undefined)
    old?.done()
  }

  constructor(volume: number, cookies: string | null, events: PlayerEvents) {
    this.cookies = cookies
    this.events = events
    this.volume = volume
    this.available = toolPath("mpv") !== null
    instances++
    const name = instances === 1 ? `ytm-${process.pid}.sock` : `ytm-${process.pid}-${instances}.sock`
    this.socketPath = join(ipcDir(name), name)
  }

  /** Starts mpv when it's first needed (or ahead of time, to save its start-up later). */
  start(): Promise<void> {
    if (this.ready) return this.ready
    this.ready = new Promise<void>((resolve, reject) => {
      const mpv = toolPath("mpv")
      if (!mpv) return reject(new Error(`mpv not found: ${toolHint("mpv")}`))
      removeSocket(this.socketPath)
      const ytdlp = toolPath("yt-dlp")
      // ignore-config: the yt-dlp mpv runs reads no yt-dlp.conf either (red-team H1, deps.ts).
      // mpv's own copy of the cookies (config.ts runCookies): the yt-dlp it runs writes its jar
      // back there; it goes when mpv exits or the session changes (setCookies).
      this.mpvCookies?.done()
      this.mpvCookies = null
      try {
        if (this.cookies) this.mpvCookies = runCookies(this.cookies, runtimeDir())
      } catch (error) {
        // Signed out meanwhile (the file is gone). Anything else (Windows: the copy can't be made
        // the user's alone) stops the start with its reason (P1).
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") return reject(error)
      }
      const raw = this.rawOptions()
      const args = [
        "--idle=yes",
        "--no-video",
        "--no-terminal",
        `--input-ipc-server=${this.socketPath}`,
        `--volume=${this.volume}`,
        // A song is a few MB: mpv's default 150 MiB read-ahead (and 50 MiB behind) only costs RSS.
        "--demuxer-max-bytes=16MiB",
        "--demuxer-max-back-bytes=4MiB",
        // No window, so no on-screen controller or stats scripts (options mpv ≥ 0.28 knows).
        "--osc=no",
        "--load-stats-overlay=no",
        // mpv's own ytdl fallback: the HLS audio too (direct URLs stop after ~1 MB, stream.ts).
        `--ytdl-format=${HLS_FORMAT}`,
        `--ytdl-raw-options=${raw.join(",")}`,
      ]
      // -append takes one key=value as is (a path with a comma stays whole).
      if (ytdlp) args.push(`--script-opts-append=ytdl_hook-ytdl_path=${ytdlp}`)
      // ytm's own mpv (src/deps.ts): its curl checks HTTPS against a CA file in its build's path.
      const ca = caFile("mpv", mpv)
      if (ca) args.push(`--tls-ca-file=${ca}`)
      if (this.af) args.push(`--af=${this.af}`)
      // macOS and Windows: mpv takes the media keys unless told not to (Linux: the session bus does).
      if (!this.mediaKeys && process.platform !== "linux") args.push("--input-media-keys=no")
      // Windows: the keys reach a windowless mpv through its SMTC session (osdep/win32/smtc.cpp),
      // which plays and pauses mpv itself (ytm follows mpv's pause); its next/previous move mpv's
      // own playlist, which ytm doesn't use (docs/PLATFORMS.md W7).
      if (!this.mediaKeys && process.platform === "win32") args.push("--media-controls=no")
      // QA r3 first run H1: on Linux mpv dies with the daemon even when it's killed (SIGKILL, a
      // crash): util-linux's setpriv sets its parent-death signal, then runs mpv itself (same pid).
      const setpriv = process.platform === "linux" ? (findExecutable("setpriv") ?? ["/usr/bin/setpriv", "/bin/setpriv"].find((f) => existsSync(f)) ?? null) : null
      // From a private dir: the yt-dlp mpv runs starts in it (no yt-dlp.conf of a project's).
      // umask 077: anything mpv or its yt-dlp creates is the user's alone (N2).
      const child = spawnPrivate(() => (setpriv ? spawn(setpriv, ["--pdeathsig", "TERM", "--", mpv, ...args], { stdio: "ignore", cwd: ytdlpCwd() }) : spawn(mpv, args, { stdio: "ignore", windowsHide: true, cwd: ytdlpCwd() })))
      this.process = child
      // mpv never outlives this process, even when it crashes.
      const reap = () => child.kill("SIGKILL")
      process.once("exit", reap)
      child.once("exit", () => process.off("exit", reap))
      child.on("exit", () => {
        this.mpvCookies?.done()
        this.mpvCookies = null
        this.process = null
        this.socket = null
        this.ready = null
        if (!this.closed) {
          this.idle = true
          this.loading = false
          this.events.onChange()
        }
      })
      const started = Date.now()
      const attempt = () => {
        if (this.closed) return reject(new Error("closed"))
        // A named pipe (Windows) can't be stat'ed: connecting is the test, retried below.
        if (!isPipe(this.socketPath) && !existsSync(this.socketPath)) {
          if (Date.now() - started > 5000) return reject(new Error("mpv did not start"))
          setTimeout(attempt, 20)
          return
        }
        const socket = connect(this.socketPath)
        socket.setEncoding("utf8")
        socket.on("connect", () => {
          this.socket = socket
          for (const [i, name] of ["time-pos", "duration", "pause", "idle-active", "volume", "audio-bitrate", "audio-params/samplerate", "audio-params/channel-count"].entries()) {
            this.send(["observe_property", i + 1, name]).catch(() => undefined)
          }
          for (const command of this.keyBindings) this.send(command).catch(() => undefined)
          resolve()
        })
        socket.on("data", (chunk: string) => this.read(chunk))
        socket.on("error", () => {
          if (this.socket) return
          if (Date.now() - started > 5000) reject(new Error("mpv did not start"))
          else setTimeout(attempt, 20)
        })
      }
      attempt()
    })
    this.ready.catch(() => {
      this.ready = null
    })
    return this.ready
  }

  private read(chunk: string): void {
    this.buffer += chunk
    let at: number
    while ((at = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, at)
      this.buffer = this.buffer.slice(at + 1)
      if (!line.trim()) continue
      let message: Record<string, any>
      try {
        message = JSON.parse(line)
      } catch {
        continue
      }
      if (typeof message.request_id === "number" && this.waiting.has(message.request_id)) {
        const waiter = this.waiting.get(message.request_id)!
        this.waiting.delete(message.request_id)
        if (message.error === "success") waiter.resolve(message.data)
        else waiter.reject(new Error(String(message.error)))
        continue
      }
      this.event(message)
    }
  }

  private event(message: Record<string, any>): void {
    switch (message.event) {
      case "property-change": {
        const { name, data } = message
        if (name === "time-pos") {
          if (typeof data === "number" && !this.awaitingStart) {
            this.timePos = data
            this.timeAt = performance.now()
            if (this.loading && data > 0) {
              this.loading = false
              this.audioStartedAt = performance.now()
              this.lastStartup = this.audioStartedAt - this.loadStartedAt
              this.loadStartedAt = 0
              this.events.onChange()
            }
          }
          return
        }
        if (name === "audio-bitrate") {
          // VBR: it changes several times a second; read on demand, no redraw.
          this.bitrate = typeof data === "number" ? data : 0
          return
        }
        if (name === "audio-params/samplerate") this.samplerate = typeof data === "number" ? data : 0
        else if (name === "audio-params/channel-count") this.channels = typeof data === "number" ? data : 0
        else if (name === "duration") this.duration = typeof data === "number" ? data : 0
        else if (name === "pause") this.paused = data === true
        else if (name === "idle-active") this.idle = data === true
        else if (name === "volume" && typeof data === "number") this.volume = Math.round(data)
        this.events.onChange()
        return
      }
      case "start-file": {
        const sentinel = this.sentinels.get(message.playlist_entry_id)
        if (sentinel) {
          // After the song's own end mpv just moves on: the daemon's end-of-track already did.
          if (performance.now() - this.eofAt > 2000) this.events.onMessage?.([KEY_MESSAGE, sentinel])
          return
        }
        this.awaitingStart = false
        return
      }
      case "client-message":
        if (Array.isArray(message.args)) this.events.onMessage?.(message.args.map(String))
        return
      case "end-file": {
        const reason = message.reason
        if (this.sentinels.has(message.playlist_entry_id)) return
        if (reason === "eof") this.eofAt = performance.now()
        if (this.awaitingStart) return
        if (reason === "eof" || reason === "error") {
          this.loading = false
          this.events.onEnd(reason, String(message.file_error ?? "playback failed"))
        }
        return
      }
    }
  }

  send(command: unknown[]): Promise<unknown> {
    const socket = this.socket
    if (!socket) return Promise.reject(new Error("mpv not running"))
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject })
      socket.write(JSON.stringify({ command, request_id: id }) + "\n")
    })
  }

  async get(name: string): Promise<unknown> {
    await this.start()
    return this.send(["get_property", name])
  }

  /**
   * Marks a track as loading before its URL is known, so the view shows it at once. The track
   * before it stops now, and its last time-pos reports no longer count.
   */
  pending(): void {
    this.awaitingStart = true
    if (this.socket) this.send(["stop"]).catch(() => undefined)
    this.loading = true
    this.timePos = 0
    this.timeAt = performance.now()
    this.duration = 0
    this.loadStartedAt = performance.now()
    this.audioStartedAt = 0
    this.events.onChange()
  }

  /**
   * Plays a URL: a direct stream, or a watch URL for mpv's ytdl hook. `title` is what mpv calls it
   * (its media-title): macOS' Now Playing and Windows' media overlay show it, not "videoplayback".
   */
  async load(url: string, title = ""): Promise<void> {
    this.loadSerial++
    this.loading = true
    this.timePos = 0
    this.timeAt = performance.now()
    this.duration = 0
    if (!this.loadStartedAt) this.loadStartedAt = performance.now()
    this.audioStartedAt = 0
    this.events.onChange()
    await this.start()
    await this.send(["set_property", "force-media-title", title]).catch(() => undefined)
    await this.send(["loadfile", url, "replace"])
    await this.send(["set_property", "pause", false])
    if (process.platform === "win32" && this.mediaKeys) await this.addSentinels()
  }

  /** Windows: the silent entries before and after the song that stand for previous and next. */
  private async addSentinels(): Promise<void> {
    this.sentinels.clear()
    const id = (r: unknown) => (r as { playlist_entry_id?: number } | null)?.playlist_entry_id
    const next = id(await this.send(["loadfile", SENTINEL, "append"]).catch(() => null))
    const prev = id(await this.send(["loadfile", SENTINEL, "insert-at", 0]).catch(() => null))
    if (next) this.sentinels.set(next, "next")
    if (prev) this.sentinels.set(prev, "prev")
  }

  async stop(): Promise<void> {
    this.loading = false
    this.loadStartedAt = 0
    this.timePos = 0
    this.duration = 0
    this.events.onChange()
    if (this.socket) await this.send(["stop"])
  }

  /**
   * Pauses or plays, and says so as soon as mpv has answered: its property event comes later (on a
   * busy machine, late enough that MPRIS' Stop reported Paused and status said playing).
   */
  async setPaused(paused: boolean): Promise<void> {
    await this.send(["set_property", "pause", paused])
    if (this.paused === paused) return
    this.paused = paused
    this.events.onChange()
  }

  async togglePause(): Promise<void> {
    if (!this.socket) return
    await this.send(["cycle", "pause"])
  }

  async seek(seconds: number, mode: "relative" | "absolute" = "relative"): Promise<void> {
    if (!this.socket || this.idle) return
    if (mode === "absolute") this.timePos = seconds
    else this.timePos = Math.max(0, this.timePos + seconds)
    this.timeAt = performance.now()
    await this.send(["seek", seconds, mode])
  }

  async setAf(af: string): Promise<void> {
    this.af = af
    if (this.socket) await this.send(["set_property", "af", af])
  }

  /** Binds (or swallows) mpv's media keys, now and on every later start of mpv. */
  async setKeyBindings(commands: string[][], takeKeys: boolean): Promise<void> {
    this.keyBindings = commands
    this.mediaKeys = takeKeys
    if (!this.socket) return
    for (const command of commands) await this.send(command).catch(() => undefined)
    if (process.platform !== "linux") await this.send(["set_property", "input-media-keys", takeKeys]).catch(() => undefined)
    // Windows: mpv's own SMTC session (the media flyout and the keys) follows the setting too.
    if (process.platform === "win32") await this.send(["set_property", "media-controls", takeKeys]).catch(() => undefined)
  }

  async setVolume(volume: number): Promise<void> {
    this.volume = volume
    if (this.socket) await this.send(["set_property", "volume", volume])
  }

  /** Where playback is now, moved on from the last `time-pos` while playing: for a smooth knob. */
  position(now = performance.now()): number {
    if (this.paused || this.idle || this.loading) return this.timePos
    const moved = this.timePos + (now - this.timeAt) / 1000
    // mpv reports a few times a second: never run more than a second past the last report.
    const capped = Math.min(moved, this.timePos + 1)
    return this.duration > 0 ? Math.min(capped, this.duration) : capped
  }

  quit(): void {
    this.closed = true
    try {
      this.socket?.write(JSON.stringify({ command: ["quit"] }) + "\n")
    } catch {
      // Already gone.
    }
    const child = this.process
    if (child) {
      const timer = setTimeout(() => child.kill("SIGKILL"), 500)
      timer.unref()
      child.once("exit", () => clearTimeout(timer))
      child.kill("SIGTERM")
    }
    this.socket?.destroy()
    this.socket = null
    removeSocket(this.socketPath)
  }
}
