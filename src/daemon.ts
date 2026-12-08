import { appendFileSync, chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type Socket } from "node:net"
import { join } from "node:path"
import { Analyzer, PcmStore, RATE, RING_SECONDS } from "./analysis.ts"
import { ChartBuilder } from "./arcade/chart.ts"
import { t } from "./i18n/index.ts"
import { Art } from "./art.ts"
import { cookieHeader } from "./auth.ts"
import { DEMO, DemoMusic, OFFLINE, OfflineMusic } from "./demo.ts"
import { detectTier, type Tier } from "./tier.ts"
import { clampVolume, configDir, cookiesPath, type EqState, hasCookies, loadState, saveState } from "./config.ts"
import { afOf, MOOD_PRESETS, PRESETS } from "./eq.ts"
import { daemonAlive } from "./launch.ts"
import { FeatureStore } from "./features.ts"
import { callOf, KEY_MESSAGE, keyBindings, mediaKeysEnabled } from "./mediakeys.ts"
import { dedupeKey, findMood, firstWithinCap, isMix, type Mood, MOOD_BUDGET_MS, MOODS, resolveMood, withinCap } from "./moods.ts"
import type { MediaHost, MediaState, Mpris } from "./mpris.ts"
import { isPipe, pidPath, removeSocket, socketPath, stateDir } from "./paths.ts"
import { classify, decide, locksAgents } from "./policy.ts"
import { Player } from "./player.ts"
import { readLines, RpcError, send } from "./rpc.ts"
import { HLS_FORMAT, Streams } from "./stream.ts"
import {
  appendHistory,
  buildTaste,
  dislikedIds,
  loadTaste,
  playedSince,
  readHistory,
  type Taste,
  tasteIsStale,
  toEntry,
} from "./taste.ts"
import { bestMatch, type Track, YTMusic } from "./ytmusic.ts"

type Source = "user" | "agent"

/** The user's own pick: queued by hand, or by an agent the user asked (twittero: A, B, C in order). */
const isPick = (t: Track) => t.by === "user" || t.asked === true
type Params = Record<string, unknown>

const MINUTE = 60_000
const IDLE_EXIT_MS = 10 * MINUTE
const POLICY_CODES: Record<string, number> = { "dj-off": -32001, "user-asked-required": -32005, "user-picked": -32006, "rate-limited": -32007, "reason-required": -32011 }

export async function runDaemon(): Promise<number> {
  const path = socketPath()
  if (await daemonAlive(path)) return 0
  removeSocket(path)
  // QA r3 first run H1: an mpv a killed daemon left playing stops before this one starts its own
  // (R in the player, `ytm stop`, any command that starts the daemon).
  const { stopStrayMpv } = await import("./repair.ts")
  for (const socket of await stopStrayMpv().catch(() => [] as string[])) log(`stopped the mpv a gone daemon left playing: ${socket}`)
  // The per-run cookie copies a killed daemon left (its yt-dlp and mpv are gone with it).
  ;(await import("./config.ts")).sweepRunCookies((await import("./paths.ts")).runtimeDir())
  const daemon = new Daemon()
  await daemon.listen(path)
  writeFileSync(pidPath(), `${process.pid}\n`, { mode: 0o600 })
  daemon.ready()
  // Windows delivers no SIGTERM (`kill` there terminates): ytm stops it with the quit RPC; SIGBREAK
  // is Ctrl+Break in a console that runs it in the foreground (`ytm daemon`).
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP", ...(process.platform === "win32" ? (["SIGBREAK"] as const) : [])] as const) process.once(signal, () => daemon.shutdown())
  process.on("uncaughtException", (error) => {
    log(`uncaught: ${error.stack ?? error}`)
  })
  return new Promise<number>(() => undefined)
}

class Daemon {
  private clients = new Set<Socket>()
  private subscribers = new Set<Socket>()
  // The demo library plays without cookies, even when there are some.
  private music = OFFLINE ? new OfflineMusic(uiLang()) : DEMO ? new DemoMusic(uiLang()) : new YTMusic(cookieHeader(), undefined, uiLang())
  private cookies = !DEMO && hasCookies() ? cookiesPath() : null
  private tier: Tier | "unknown" = "unknown"
  // youtubei.js' direct URLs (and yt-dlp's) answer 403 to mpv past the first ~1 MB, signed in or
  // out (stream.ts): yt-dlp's HLS audio for everyone, the account's cookies when signed in.
  private streams = new Streams(this.cookies, null, () => HLS_FORMAT)
  private pcm = Object.assign(new PcmStore(), {
    onFail: async (id: string, failure: { code: number | null; stderr: string }) => {
      log(`pcm ${id}: ffmpeg exited ${failure.code}: ${failure.stderr.replace(/\s+/g, " ").trim()}`)
      return this.streams.url(id).catch(() => null)
    },
  })
  private analyzer = new Analyzer()
  private art = new Art(() => undefined)
  // The analysis decodes a song's first 20 s: signed in, youtubei.js' direct URL (0.2 s against
  // yt-dlp's 2–4 s) asked for its first MB only (`&range=`: the whole file answers 403 past ~1 MB,
  // stream.ts); signed out, yt-dlp's HLS audio.
  private features = new FeatureStore(
    this.music,
    this.cookies ? (id) => this.music.stream(id).then((s) => ({ ...s, url: `${s.url}&range=0-999999` })) : (id) => this.streams.url(id).then((url) => ({ url, duration: 0 })),
  )
  private player: Player
  private server = createServer((socket) => this.connection(socket))

  private queue: Track[] = []
  private current = -1
  private source: Source = "user"
  private mood: string | null = null
  private moodReason = ""
  private moodHistory: string[] = []
  private dj = true
  private volume: number
  private userPaused = false
  private eq: EqState
  private repeat = false
  private shuffle = false
  private liked = new Set<string>()
  private likedLoaded = false
  /** The last queue edits, newest last, for `u` (add, remove, move, mood). */
  private undo: Undo[] = []
  /** A4/C1: what's broken (a state, not a toast), until a successful play clears it. */
  private fault: "mpv" | "audio" | "offline" | "blocked" | null = null
  /** Consecutive streams YouTube refused (bot check, sign-in): 2 make the `blocked` fault. */
  private refusals = 0

  // Test hook (YTM_TEST_CLOCK=1): moves the etiquette clock forward.
  private clockOffset = 0
  private lastUserAction = -Infinity
  private lastAgentChange = -Infinity

  private playStarted = 0
  private playSource: Source = "user"
  private playSerial = 0
  /** The play (serial) that is already a retry of a failed start: it gets no second one. */
  private retriedSerial = -1
  // Bumped by every call that replaces the queue: a late automix doesn't land on a newer queue.
  private querySerial = 0
  private prefetchedNext = ""
  private idleSince = Date.now()
  private lastVisAt = 0
  private vis: Record<string, unknown> | null = null
  /** Keyboard media keys: MPRIS on Linux, mpv's own on macOS and Windows (src/mediakeys.ts). */
  private mediaKeys = true
  private mpris: Mpris | null = null
  private mprisStarting: Promise<void> | null = null
  /** The playing track's cover file, for MPRIS' artUrl. */
  private coverFor = ""
  private coverFile: string | null = null
  private taste: Taste | null = loadTaste()
  private tasteBuilding: Promise<Taste> | null = null
  private heartbeat: NodeJS.Timeout

  constructor() {
    const state = loadState()
    this.volume = state.volume
    this.eq = state.eq
    this.mediaKeys = mediaKeysEnabled(state.mediaKeys)
    this.player = new Player(this.volume, this.cookies, {
      onMessage: (args) => this.mediaKey(args),
      onChange: () => this.emit("state-changed", this.statusPayload()),
      onEnd: (reason, message) => {
        if (reason === "error") {
          log(`mpv end-file error: ${message}`)
          const id = errorId(message)
          this.emit("error", { id, message: shortError(message) })
          if (this.refused(id)) {
            this.finishTrack(false)
            return
          }
          // A4: no sound device is a state; skipping through the whole queue would hide it.
          if (id === "err.audio") {
            this.setFault("audio")
            this.finishTrack(false)
            this.player.stop().catch(() => undefined)
            return
          }
          // The song failed as it started (a stale or refused stream URL, a network blip): once,
          // a fresh URL and the same song again, before skipping the user's pick.
          const track = this.current >= 0 ? this.queue[this.current] : undefined
          if (track && this.retriedSerial !== this.playSerial && this.player.position() < 3) {
            log(`retry ${track.id} with a fresh stream URL`)
            this.streams.forget(track.id)
            this.retriedSerial = this.playSerial + 1
            this.playIndex(this.current)
            return
          }
        }
        this.finishTrack(reason === "eof")
        this.advance()
      },
    })
    this.heartbeat = setInterval(() => this.everySecond(), 1000)
    setTimeout(() => {
      if (tasteIsStale(this.taste)) this.refreshTaste().catch(() => undefined)
    }, 20_000).unref()
    // §18 instant moods: the sidebar's queues, warmed in the background (not in tests unless asked).
    if (process.env.YTM_TEST_CLOCK !== "1" || process.env.YTM_WARM === "1") setTimeout(() => void this.warmMoods(), 30_000).unref()
  }

  /** Listening: mpv starts now (~100 ms), not on the first Enter. */
  ready(): void {
    this.player.af = afOf(this.eq)
    // Signed out, streams come from yt-dlp: the player (and its 200 MB parse) is never loaded.
    if (this.cookies) this.music.warmPlayer().catch((error) => log(`player client: ${error}`))
    this.checkTier()
    // Cached for 24 h: this re-reads the cache hourly and checks again when it's stale.
    setInterval(() => this.checkTier(), 3600_000).unref()
    void this.applyMediaKeys()
    if (this.player.available) this.player.start().catch((error) => log(`mpv: ${error}`))
  }

  // ── Media keys ────────────────────────────────────────────────────────────

  /** Turns the media keys on or off where they come from: mpv's bindings, and MPRIS on Linux. */
  private async applyMediaKeys(): Promise<void> {
    await this.player.setKeyBindings(keyBindings(this.mediaKeys), this.mediaKeys)
    if (process.platform !== "linux") return
    if (!this.mediaKeys) {
      this.mpris?.close()
      this.mpris = null
      return
    }
    if (this.mpris || this.mprisStarting) return
    this.mprisStarting = (async () => {
      // Loaded only here: the TUI and the CLI never pay for D-Bus.
      const { Mpris, MPRIS_NAME } = await import("./mpris.ts")
      const mpris = await Mpris.start(this.mediaHost(), process.env.YTM_MPRIS_NAME || MPRIS_NAME)
      if (!mpris) return log("media keys: no D-Bus session bus")
      if (!this.mediaKeys) return mpris.close()
      this.mpris = mpris
      // The session bus went away: forget it (turning the setting off and on reconnects).
      mpris.onClose = () => {
        if (this.mpris === mpris) this.mpris = null
        log("media keys: D-Bus connection lost")
      }
      log(`media keys: MPRIS as ${mpris.name}`)
      this.mpris.changed()
    })()
      .catch((error) => log(`media keys: ${error}`))
      .finally(() => {
        this.mprisStarting = null
      })
    await this.mprisStarting
  }

  private mediaHost(): MediaHost {
    return {
      state: (): MediaState => {
        const track = this.current >= 0 ? (this.queue[this.current] ?? null) : null
        return {
          track: track ? { id: track.id, title: track.title, artists: track.artists, album: track.album, duration: track.duration || this.player.duration || 0 } : null,
          paused: this.player.paused,
          position: this.player.position(),
          volume: this.volume,
          shuffle: this.shuffle,
          repeat: this.repeat,
          artFile: track && this.coverFor === track.id ? this.coverFile : null,
        }
      },
      call: (method, params = {}) => this.handle(method, { ...params, source: "user" }, null as unknown as Socket),
    }
  }

  /** The daemon's state changed: MPRIS says so (and fetches the new track's cover once). */
  private mediaChanged(): void {
    if (!this.mpris) return
    const track = this.current >= 0 ? this.queue[this.current] : undefined
    if (track && track.thumb && this.coverFor !== track.id) {
      const id = track.id
      this.coverFor = id
      this.coverFile = null
      this.art
        .file(track.thumb)
        .then((file) => {
          if (this.coverFor !== id) return
          this.coverFile = file
          this.mpris?.changed()
        })
        .catch(() => undefined)
    }
    this.mpris.changed()
  }

  /** mpv's media key bindings (macOS, Windows): the key does what the player's button does. */
  private mediaKey(args: string[]): void {
    if (args[0] !== KEY_MESSAGE || !this.mediaKeys) return
    const host = this.mediaHost()
    if (args[1] === "stop") {
      if (this.current < 0) return
      void host
        .call("pause")
        .then(() => host.call("seek", { seconds: 0 }))
        .catch((error) => log(`media key stop: ${error}`))
      return
    }
    const call = callOf(args[1] ?? "")
    if (call) void host.call(call[0], call[1]).catch((error) => log(`media key ${args[1]}: ${error}`))
  }

  listen(path: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server.once("error", reject)
      this.server.listen(path, () => {
        // A named pipe has no mode: its default DACL lets only this user (and SYSTEM, admins) write.
        if (!isPipe(path)) chmodSync(path, 0o600)
        resolve()
      })
    })
  }

  private now(): number {
    return Date.now() + this.clockOffset
  }

  // ── Connections ───────────────────────────────────────────────────────────

  private connection(socket: Socket): void {
    this.clients.add(socket)
    socket.on("close", () => {
      this.clients.delete(socket)
      this.subscribers.delete(socket)
      this.idleSince = Date.now()
    })
    socket.on("error", () => undefined)
    readLines(socket, (message) => {
      const id = message.id as number | string | undefined
      const method = String(message.method ?? "")
      const params = (message.params ?? {}) as Params
      this.handle(method, params, socket).then(
        (result) => {
          if (id !== undefined) send(socket, { jsonrpc: "2.0", id, result: result ?? null })
        },
        (error: unknown) => {
          if (id === undefined) return
          const e = error instanceof RpcError ? error : new RpcError(-32000, shortError(error))
          send(socket, { jsonrpc: "2.0", id, error: { code: e.code, message: e.message, data: e.data } })
        },
      )
    })
  }

  private emit(event: string, data: unknown): void {
    for (const socket of this.subscribers) send(socket, { jsonrpc: "2.0", method: "event", params: { event, data } })
    if (event === "state-changed" || event === "queue-changed") this.mediaChanged()
  }

  // ── Methods ───────────────────────────────────────────────────────────────

  private async handle(method: string, params: Params, socket: Socket): Promise<unknown> {
    const source: Source = params.source === "agent" ? "agent" : "user"
    const userAsked = params.userAsked === true
    // src/policy.ts: what agents may do, for every method, here and nowhere else.
    const cls = classify(method, params, this.current)
    if (source === "agent") {
      const d = decide(method, params, { dj: this.dj, now: this.now(), lastUserAction: this.lastUserAction, lastAgentChange: this.lastAgentChange, current: this.current })
      if (!d.ok) {
        if (d.error !== "dj-off" || cls !== "read") this.emit("agent-refused", { error: d.error, method, cls, mood: params.mood ?? null })
        const data = { ...d.data, error: d.error } as Params
        if (typeof data.until === "string") data.until = new Date(Date.parse(data.until) - this.clockOffset).toISOString()
        throw new RpcError(POLICY_CODES[d.error] ?? -32005, d.message, data)
      }
      // An agent's "next" lands after the user's own picks, like any agent add.
      if (cls === "safe-queue" && !userAsked && params.when === "next") params = { ...params, when: "queue" }
      // QA r2 M1: only a change that happened uses up the agent's 10 minutes; a refused or failed
      // call (unknown mood, no results, a network error) changes nothing, so it doesn't count.
      if (cls !== "read" && !userAsked) {
        const result = await this.run(method, params, socket, source, userAsked)
        this.lastAgentChange = this.now()
        return result
      }
    } else if (locksAgents(method, cls)) this.lastUserAction = this.now()
    return this.run(method, params, socket, source, userAsked)
  }

  private async run(method: string, params: Params, socket: Socket, source: Source, userAsked: boolean): Promise<unknown> {
    const userEdit = () => undefined
    switch (method) {
      case "subscribe":
        this.subscribers.add(socket)
        return { ok: true }
      case "status":
        return this.statusPayload()
      case "search": {
        const query = String(params.query ?? "").trim()
        if (!query) throw new RpcError(-32602, "query is required")
        const limit = Number(params.limit ?? 10)
        if (params.groups === true) {
          const g = await this.music.searchGroups(query)
          return { ...g, songs: g.songs.slice(0, limit > 0 ? limit : 10) }
        }
        return (await this.music.search(query)).slice(0, limit > 0 ? limit : 10)
      }
      case "play": {
        userEdit()
        return this.play(params, source)
      }
      case "queue.list":
        return { current: this.current, source: this.source, mood: this.mood, tracks: this.queue }
      case "queue.add": {
        userEdit()
        const found = await this.tracksOf(params)
        const one = params.track || params.videoId || params.query || params.single
        const added = (one ? found.slice(0, 1) : found).map((t) => this.tag(t, source, params))
        if (!added.length) throw new RpcError(-32004, "nothing to queue")
        const when = params.when === "next" ? "next" : "queue"
        const index = this.insert(added, when)
        this.pushUndo({ kind: "add", ids: added.map((t) => t.id), index, by: source })
        if (source === "agent") this.agentAdded("queue.add", added, params)
        if (this.current < 0 && params.autoplay === true) this.playIndex(index)
        // position and last: the player's numbers (QA r3 H3: the playing song is 1, the next 2).
        return { queued: added.length, length: this.queue.length, index, position: this.position(index), last: this.position(index + added.length - 1), track: added[0], ids: added.map((t) => t.id) }
      }
      case "queue.remove": {
        userEdit()
        const index = Number(params.index)
        const track = this.queue[index]
        this.removeAt(index)
        if (track) this.pushUndo({ kind: "remove", track, index, by: source })
        return { length: this.queue.length, track }
      }
      case "queue.move": {
        userEdit()
        const from = Number(params.from)
        const to = params.to === "next" || params.to === undefined ? (this.current >= 0 ? this.current + (from < this.current ? 0 : 1) : 0) : Number(params.to)
        const at = this.move(from, to)
        this.pushUndo({ kind: "move", from: at, to: from, id: this.queue[at]!.id, by: source })
        return { from, to: at, index: at, position: this.position(at), track: this.queue[at], length: this.queue.length }
      }
      case "queue.undo":
        // QA r3 Now Playing H2: Settings › DJ › "undo the agent's last change" undoes only that.
        return { undone: this.undoLast(params.by === "agent" ? "agent" : undefined) }
      case "queue.clear": {
        userEdit()
        // QA r3 flows M2: a clear is undoable like any other edit (its songs come back).
        const cleared = this.current >= 0 ? this.queue.slice(this.current + 1) : this.queue.slice()
        this.queue = this.current >= 0 ? this.queue.slice(0, this.current + 1) : []
        if (cleared.length) this.pushUndo({ kind: "clear", tail: cleared, by: source })
        this.queueChanged()
        return { length: this.queue.length, cleared: cleared.length }
      }
      case "queue.jump": {
        userEdit()
        let index = Number(params.index)
        if (!this.queue[index]) throw new RpcError(-32602, "no such row")
        // QA r2 M2: your own picks above the row you jump to aren't dropped: they play after it.
        if (index > this.current + 1) {
          const before = this.queue.slice(0, this.current + 1)
          const between = this.queue.slice(this.current + 1, index)
          const picks = between.filter(isPick)
          if (picks.length) {
            const rest = between.filter((t) => !isPick(t))
            this.queue = [...before, ...rest, this.queue[index]!, ...picks, ...this.queue.slice(index + 1)]
            index = before.length + rest.length
          }
        }
        this.finishTrack(false)
        this.playIndex(index)
        this.queueChanged()
        return { index }
      }
      case "pause":
        await this.player.setPaused(true).catch(() => undefined)
        if (source === "user") this.userPaused = true
        return this.statusPayload()
      case "resume":
      case "toggle": {
        const resuming = method === "resume" || this.player.paused
        if (resuming && source === "agent" && this.userPaused && !userAsked) {
          throw new RpcError(-32003, "the user paused: resume only when the user asks (userAsked: true)", { error: "user-paused" })
        }
        if (this.current < 0 && this.queue.length && resuming) {
          this.playIndex(0)
          return this.statusPayload()
        }
        await this.player.setPaused(!resuming).catch(() => undefined)
        if (source === "user") this.userPaused = !resuming
        return this.statusPayload()
      }
      case "next":
        userEdit()
        this.finishTrack(false)
        this.advance()
        return this.statusPayload()
      case "prev":
        userEdit()
        this.prev()
        return this.statusPayload()
      case "seek": {
        const seconds = Number(params.seconds ?? 0)
        const mode = params.relative === true ? "relative" : "absolute"
        // M5 (flows): nothing to seek in while a track loads (mpv would answer with a raw error).
        if (this.current < 0 || this.player.loading || this.player.idle) return this.statusPayload()
        await this.player.seek(seconds, mode)
        this.emit("state-changed", this.statusPayload())
        return this.statusPayload()
      }
      case "volume": {
        const level = params.delta !== undefined ? this.volume + Number(params.delta) : Number(params.level)
        if (!Number.isFinite(level)) throw new RpcError(-32602, "level is required")
        this.volume = clampVolume(level)
        await this.player.setVolume(this.volume)
        saveState({ volume: this.volume })
        this.emit("state-changed", this.statusPayload())
        return { volume: this.volume }
      }
      case "mood.set":
        return this.setMood(params, source, userAsked)
      case "mood.warm":
        // Tests and `ytm mood --warm`: one mood's queue into the warm cache now.
        return { cached: await this.warmMood(String(params.mood ?? "")) }
      case "moods": {
        const fixed = MOODS.map((m) => ({ name: m.name, energy: m.energy, vocals: m.vocals, category: m.category, seeds: m.seeds }))
        const ytmusic = await this.music.moodsAndGenres().catch(() => [])
        return { moods: fixed, ytmusic: ytmusic.map((m) => ({ title: m.title, section: m.section })) }
      }
      case "taste": {
        const taste = params.refresh === true || tasteIsStale(this.taste) ? await this.refreshTaste() : this.taste
        if (!taste) return null
        // The summary: the library ids and liked songs stay in the daemon.
        return { updatedAt: taste.updatedAt, artists: taste.artists, disliked: taste.disliked, recent: taste.recent, playlists: taste.playlists ?? [] }
      }
      case "history": {
        const limit = Number(params.limit ?? 50)
        return readHistory().slice(-(limit > 0 ? limit : 50)).reverse()
      }
      case "eq.get":
        return { ...this.eq, presets: PRESETS.map((p) => p.name) }
      case "eq.set": {
        const eq = { ...this.eq, gains: this.eq.gains.slice() }
        if (typeof params.on === "boolean") eq.on = params.on
        if (typeof params.auto === "boolean") eq.auto = params.auto
        if (typeof params.preset === "string") {
          const preset = PRESETS.find((p) => p.name.toLowerCase() === String(params.preset).toLowerCase())
          if (!preset) throw new RpcError(-32602, `unknown preset; one of: ${PRESETS.map((p) => p.name).join(", ")}`)
          eq.preset = preset.name
          eq.gains = preset.gains.slice()
        }
        if (Array.isArray(params.gains) && params.gains.length === 11) {
          eq.gains = (params.gains as number[]).map((g) => Math.max(-12, Math.min(12, Math.round(Number(g) || 0))))
          eq.preset = "Custom"
        }
        if (typeof params.band === "number" && typeof params.delta === "number") {
          const b = Math.max(0, Math.min(10, params.band | 0))
          eq.gains[b] = Math.max(-12, Math.min(12, eq.gains[b]! + params.delta))
          eq.preset = "Custom"
        }
        if (typeof params.balance === "number") eq.balance = Math.max(-1, Math.min(1, Math.round(params.balance * 10) / 10))
        await this.applyEq(eq)
        return { ...this.eq, presets: PRESETS.map((p) => p.name) }
      }
      case "repeat":
        if (typeof params.on === "boolean") this.repeat = params.on
        this.emit("state-changed", this.statusPayload())
        return { repeat: this.repeat }
      case "shuffle": {
        if (typeof params.on === "boolean") this.shuffle = params.on
        if (this.shuffle && this.current >= 0) {
          const upcoming = this.queue.slice(this.current + 1)
          for (let i = upcoming.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1))
            ;[upcoming[i], upcoming[j]] = [upcoming[j]!, upcoming[i]!]
          }
          this.queue = [...this.queue.slice(0, this.current + 1), ...upcoming]
          this.queueChanged()
        }
        this.emit("state-changed", this.statusPayload())
        return { shuffle: this.shuffle }
      }
      case "playlist.create": {
        // "+ Nueva playlist" (the sidebar, the rail), `ytm playlist create`, MCP: a new private
        // playlist, with the playing song in it unless songs are named.
        // QA r3 flows H1: the default name in the UI's language (it was a Spanish literal).
        const title = String(params.title ?? "").trim() || t("nav.newPlaylist")
        const playing = this.current >= 0 ? this.queue[this.current] : undefined
        const ids = Array.isArray(params.videoIds) ? (params.videoIds as unknown[]).map(String) : playing ? [playing.id] : []
        const playlistId = await this.music.createPlaylist(title, ids)
        return { created: true, playlistId, title, count: ids.length }
      }
      case "playlist.delete": {
        // U right after "+ Nueva playlist" (QA r3 flows H1: an account-visible edit is undoable).
        const playlistId = typeof params.playlistId === "string" ? params.playlistId : ""
        if (!playlistId) throw new RpcError(-32602, "playlistId is required")
        await this.music.deletePlaylist(playlistId)
        return { deleted: true, playlistId }
      }
      case "playlist.add": {
        // + in Now Playing, `ytm playlist add`, MCP: a song (the playing one by default) into a playlist.
        const playlistId = typeof params.playlistId === "string" ? params.playlistId : ""
        if (!playlistId) throw new RpcError(-32602, "playlistId is required")
        const playing = this.current >= 0 ? this.queue[this.current] : undefined
        const videoId = typeof params.videoId === "string" && params.videoId ? params.videoId : (playing?.id ?? "")
        if (!videoId) throw new RpcError(-32602, "nothing playing", { error: "nothing-playing" })
        await this.music.addToPlaylist(playlistId, videoId)
        return { added: true, playlistId, videoId }
      }
      case "like": {
        const playing = this.current >= 0 ? this.queue[this.current] : undefined
        // A row's song (by id, with its track for the demo library), or what plays.
        const byId = typeof params.videoId === "string" && params.videoId ? params.videoId : typeof params.id === "string" && params.id ? params.id : ""
        const track: Track | undefined = byId ? (this.queue.find((q) => q.id === byId) ?? (params.track as Track | undefined) ?? { id: byId, title: byId, artists: "", album: "", duration: 0, thumb: "", year: "" }) : playing
        if (!track) throw new RpcError(-32602, "nothing playing", { error: "nothing-playing" })
        const id = track.id
        if (!this.music.signedIn) throw new RpcError(-32009, "sign in to like songs: run ytm login", { error: "signed-out" })
        const on = typeof params.on === "boolean" ? params.on : !this.liked.has(id)
        await this.music.rate(id, on, track)
        if (on) this.liked.add(id)
        else this.liked.delete(id)
        this.emit("liked-changed", { ids: [...this.liked] })
        this.emit("state-changed", this.statusPayload())
        return { liked: on, videoId: id, title: track.title }
      }
      case "radio":
        userEdit()
        return this.radio(params, source)
      case "artist": {
        const id = typeof params.id === "string" && params.id ? params.id : await this.music.artistId(String(params.name ?? ""))
        if (!id) throw new RpcError(-32004, "no such artist", { error: "no-results" })
        return this.music.artist(id, 50)
      }
      case "album": {
        const id = typeof params.id === "string" && params.id ? params.id : params.query ? await this.music.albumByQuery(String(params.query)) : null
        if (!id) throw new RpcError(-32004, "no such album", { error: "no-results" })
        return { id, ...(await this.music.playlist(id, "album")) }
      }
      case "retry": {
        // R: after a fault, the playing song again (refusals forgotten).
        this.refusals = 0
        this.setFault(null)
        if (this.current >= 0) this.playIndex(this.current)
        return this.statusPayload()
      }
      case "auth.reload": {
        // After a sign-in from the TUI (Ctrl+L): the new cookies, the account and the tier.
        if (source === "agent") throw new RpcError(-32010, "only the user signs in", { error: "user-only" })
        if (!DEMO) {
          this.cookies = hasCookies() ? cookiesPath() : null
          // yt-dlp and mpv take the new session (or none); runs holding the old one are stopped
          // first, and their copies go with them (red-team N2: a write-back revived a sign-out).
          await this.streams.setCookies(this.cookies)
          await this.player.setCookies(this.cookies)
          this.music = new YTMusic(cookieHeader(), undefined, uiLang())
          this.music.warmPlayer().catch(() => undefined)
          this.likedLoaded = false
          this.checkTier(true)
        }
        return { signedIn: this.music.signedIn }
      }
      case "ui.do":
        this.emit("ui", { action: String(params.action ?? ""), args: params.args ?? {}, source })
        return { delivered: this.subscribers.size }
      case "dj": {
        const on = params.on ?? params.state
        if (on !== undefined) {
          const was = this.dj
          this.dj = on === true || on === "on"
          // QA r2 M2: turning DJ on invites the agent: the user's earlier picks don't lock it out.
          if (this.dj && !was) this.lastUserAction = -Infinity
        }
        this.emit("state-changed", this.statusPayload())
        return { dj: this.dj }
      }
      case "stop":
        setImmediate(() => this.shutdown())
        return { stopped: true }
      case "mediakeys": {
        if (typeof params.on === "boolean") {
          this.mediaKeys = params.on
          saveState({ mediaKeys: params.on })
          await this.applyMediaKeys()
          this.emit("state-changed", this.statusPayload())
        }
        return { mediaKeys: this.mediaKeys, via: this.mpris ? this.mpris.name : this.mediaKeys && process.platform !== "linux" ? "mpv" : null }
      }
      // For the TUI: browsing, prefetch and the visualizer's analysis.
      case "account":
        return { name: this.music.signedIn ? await this.music.accountName().catch(() => "") : "", signedIn: this.music.signedIn, tier: this.tier, demo: DEMO }
      case "home":
        if (typeof params.lang === "string" && /^[a-z]{2}$/.test(params.lang)) this.music.setLang(params.lang)
        return this.music.home()
      case "library":
        return this.music.library()
      case "playlist":
        return this.music.playlist(String(params.id), params.kind === "album" ? "album" : "playlist", Number(params.limit) > 0 ? Number(params.limit) : undefined)
      case "artist": {
        const id = typeof params.id === "string" && params.id ? params.id : await this.music.artistId(String(params.name ?? ""))
        if (!id) throw new RpcError(-32004, "no such artist")
        const page = await this.music.artist(id, 50)
        return { name: page.name, count: String(page.songs.length), owner: "", kind: "artist", thumb: "", tracks: page.songs }
      }
      case "liked":
        // C1 (round 2): the TUI draws every heart from these ids.
        await this.loadLiked()
        return { ids: [...this.liked] }
      case "suggestions":
        return this.music.suggestions(String(params.query ?? ""))
      case "prefetch": {
        for (const id of (params.ids as string[] | undefined) ?? []) this.streams.prefetch(String(id))
        return { ok: true }
      }
      case "vis.frame":
        return this.visFrame(params)
      case "vis.loudness":
        return this.loudness(params)
      case "arcade.chart":
        return this.arcadeChart(params)
      case "arcade.keys":
        // The client writes arcade.json once this answers: the policy (a setting) judged it above.
        return { ok: true }
      case "debug.mpv":
        if (process.env.YTM_TEST_CLOCK !== "1") throw new RpcError(-32601, "unknown method")
        return this.player.get(String(params.property))
      case "debug.memory": {
        if (process.env.YTM_TEST_CLOCK !== "1") throw new RpcError(-32601, "unknown method")
        if (params.gc === true) (globalThis as { gc?: () => void }).gc?.()
        return process.memoryUsage()
      }
      case "debug.advance":
        if (process.env.YTM_TEST_CLOCK !== "1") throw new RpcError(-32601, "unknown method")
        this.clockOffset += Number(params.ms ?? 0)
        return { offset: this.clockOffset }
      default:
        throw new RpcError(-32601, `unknown method: ${method}`)
    }
  }

  private async applyEq(eq: EqState): Promise<void> {
    this.eq = eq
    saveState({ eq })
    await this.player.setAf(afOf(eq)).catch((error) => log(`af: ${error}`))
    this.emit("state-changed", this.statusPayload())
  }

  /** Signed out, Free or Premium: the badge, the status and the stream quality. */
  private checkTier(refresh = false): void {
    detectTier(this.music, { demo: DEMO, refresh })
      .then((info) => {
        if (info.tier === this.tier) return
        log(`tier: ${info.tier} (${info.via})`)
        this.tier = info.tier
        this.emit("state-changed", this.statusPayload())
      })
      .catch((error) => log(`tier: ${error}`))
  }

  /** The liked songs' ids (the first 500), once: for every heart and the LIKE button. */
  private likedLoading: Promise<void> | null = null
  private loadLiked(): Promise<void> {
    if (this.likedLoaded || !this.music.signedIn) return Promise.resolve()
    this.likedLoading ??= this.music
      .playlist("VLLM", "playlist", 500)
      .then((view) => {
        for (const t of view.tracks) this.liked.add(t.id)
        this.likedLoaded = true
        this.emit("liked-changed", { ids: [...this.liked] })
        this.emit("state-changed", this.statusPayload())
      })
      .catch(() => undefined)
      .finally(() => {
        this.likedLoading = null
      })
    return this.likedLoading
  }


  private statusPayload(): Record<string, unknown> {
    const track = this.current >= 0 ? (this.queue[this.current] ?? null) : null
    const p = this.player
    return {
      track,
      index: this.current,
      position: p.position(),
      // A30: one duration source, the metadata (mpv's only when it has none).
      duration: track?.duration || p.duration || 0,
      paused: p.paused,
      playing: track !== null && !p.paused && !p.loading && !p.idle,
      loading: track !== null && (p.loading || p.idle),
      volume: this.volume,
      tier: this.tier,
      mood: this.mood,
      moodReason: this.moodReason,
      source: this.current >= 0 ? this.playSource : this.source,
      dj: this.dj,
      agentUndo: this.agentUndoable(),
      queueLength: this.queue.length,
      upcoming: Math.max(0, this.queue.length - this.current - 1),
      mpv: p.available,
      kbps: Math.round(p.bitrate / 1000),
      khz: Math.round(p.samplerate / 1000),
      channels: p.channels,
      eq: this.eq,
      repeat: this.repeat,
      shuffle: this.shuffle,
      mediaKeys: this.mediaKeys,
      liked: track ? this.liked.has(track.id) : false,
      fault: !p.available ? "mpv" : this.fault,
      signedIn: this.music.signedIn,
      demo: DEMO,
      startupMs: Math.round(p.lastStartup),
      at: Date.now(),
    }
  }

  /** The tracks a call names: `tracks` (+`index`), `track`, `videoId`, `playlistId` or `query`. */
  private async tracksOf(params: Params): Promise<Track[]> {
    if (Array.isArray(params.tracks)) return (params.tracks as Track[]).slice(Number(params.index ?? 0))
    if (params.track && typeof params.track === "object") return [params.track as Track]
    if (typeof params.videoId === "string" && params.videoId) {
      const { self, rest } = await this.music.radio(params.videoId)
      return [self ?? { id: params.videoId, title: params.videoId, artists: "", album: "", duration: 0, thumb: "", year: "" }, ...rest]
    }
    if (typeof params.playlistId === "string" && params.playlistId) {
      const id = params.playlistId
      const view = await this.music.playlist(id, id.startsWith("MPRE") ? "album" : "playlist")
      return view.tracks
    }
    if (typeof params.query === "string" && params.query.trim()) {
      const top = bestMatch(params.query, await this.music.search(params.query))
      if (!top) throw new RpcError(-32004, `No results for "${params.query}"`, { error: "no-results" })
      return [top]
    }
    throw new RpcError(-32602, "name a query, videoId, playlistId or track")
  }

  /** Who queued a song, and (agents) why: C5 shows the reason on the row and in Now Playing. */
  private tag(t: Track, source: Source, params: Params): Track {
    if (source === "user") return { ...t, by: "user" }
    const reason = String(params.reason ?? "").trim()
    return { ...t, by: "agent", ...(params.userAsked === true ? { asked: true } : {}), ...(reason ? { reason } : {}) }
  }

  /** C5: every agent add shows (toast with undo, the DJ row) and is logged. */
  private agentAdded(method: string, tracks: Track[], params: Params): void {
    const action = { at: new Date().toISOString(), method, title: tracks[0]?.title ?? "", added: tracks.length, reason: String(params.reason ?? "") }
    try {
      appendFileSync(join(stateDir(), "agent.jsonl"), JSON.stringify(action) + "\n", { mode: 0o600 })
    } catch {
      // Logged in memory only.
    }
    this.emit("agent-action", action)
  }

  /** Upcoming rows the user queued by hand (or asked an agent to): Enter, moods and radios keep them (A3). */
  private userPicks(): Track[] {
    return this.current >= 0 ? this.queue.slice(this.current + 1).filter(isPick) : []
  }

  private async play(params: Params, source: Source): Promise<unknown> {
    const when = params.when === "next" ? "next" : params.when === "queue" ? "queue" : "now"
    const serial = ++this.querySerial
    const single = !Array.isArray(params.tracks) && !params.playlistId
    let tracks = await this.tracksOf(params)
    if (when !== "now") tracks = (single ? tracks.slice(0, 1) : tracks).map((t) => this.tag(t, source, params))
    if (!tracks.length) throw new RpcError(-32004, "nothing to play")
    if (when === "now") {
      const picks = this.userPicks()
      this.finishTrack(false)
      let list = single ? tracks.slice(0, 1) : tracks.slice()
      // H (shuffle play) starts anywhere; shuffle on (A8) shuffles what follows the first song.
      if (params.shuffle === true && list.length > 1) {
        const start = Math.floor(Math.random() * list.length)
        list = [list[start]!, ...list.slice(0, start), ...list.slice(start + 1)]
      }
      if ((this.shuffle || params.shuffle === true) && list.length > 2) list = [list[0]!, ...shuffled(list.slice(1))]
      const first = { ...list[0]!, by: source === "agent" ? ("agent" as const) : ("user" as const) }
      // QA r2 M1: a pick that starts playing (a radio from your queued song) leaves the queue.
      const kept = picks.filter((p) => p.id !== first.id)
      this.queue = [first, ...kept, ...list.slice(1).filter((t) => !kept.some((p) => p.id === t.id))]
      this.source = source
      this.mood = null
      this.playIndex(0)
      // A2: the TUI sees the new queue at once, not the old one.
      this.queueChanged()
      if (single) {
        const seed = first
        const rest = tracks.length > 1 ? Promise.resolve(tracks.slice(1)) : this.music.upNext(seed.id)
        rest
          .then((more) => {
            if (serial !== this.querySerial || this.queue[0]?.id !== seed.id) return
            let add = more.filter((t) => t.id !== seed.id && !this.queue.some((q) => q.id === t.id))
            if (this.shuffle) add = shuffled(add)
            this.queue.push(...add)
            this.queueChanged()
          })
          .catch(() => undefined)
      }
      return { track: first, when, queued: this.queue.length, kept: kept.length }
    }
    const index = this.insert(tracks, when)
    this.pushUndo({ kind: "add", ids: tracks.map((t) => t.id), index, by: source })
    if (source === "agent") this.agentAdded("play", tracks, params)
    if (this.current < 0) this.playIndex(index)
    return { track: tracks[0], when, queued: tracks.length, index, position: this.position(index) }
  }

  /**
   * QA r3 H3: a row's number as every UI shows it (the queue tab, toasts, Q markers, Mini, `ytm
   * queue`, MCP): the playing song is 1, the next 2; with nothing playing, the first row is 1.
   */
  private position(index: number): number {
    return index - Math.max(this.current, 0) + 1
  }

  /** A3: `next` goes right after the current song; `queue` after the last of your picks, before autoplay. Returns the first new row. */
  private insert(tracks: Track[], when: "next" | "queue"): number {
    let at = this.queue.length
    if (this.current >= 0) {
      if (when === "next") at = this.current + 1
      else {
        let last = this.current
        for (let i = this.current + 1; i < this.queue.length; i++) if (isPick(this.queue[i]!)) last = i
        at = last + 1
      }
    }
    this.queue.splice(at, 0, ...tracks)
    this.queueChanged()
    return at
  }

  /**
   * A18: moves row `from` so it ends at index `to` (in the queue after the move), never above the
   * playing song; the playing index follows. Returns where it landed.
   */
  private move(from: number, to: number): number {
    const n = this.queue.length
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= n || to >= n) throw new RpcError(-32602, "no such row")
    if (from === this.current) throw new RpcError(-32602, "the playing song stays where it is", { error: "playing-row" })
    const [row] = this.queue.splice(from, 1)
    let current = this.current
    if (from < current) current--
    if (current >= 0 && to <= current) throw (this.queue.splice(from, 0, row!), new RpcError(-32602, "the playing song stays where it is", { error: "playing-row" }))
    this.queue.splice(to, 0, row!)
    this.current = current
    this.queueChanged()
    return to
  }

  /**
   * YouTube refused a stream (bot check, sign-in): once is a skip; twice in a row stops on this song
   * with the `blocked` fault instead of burning through the queue. True when it stopped.
   */
  private refused(id: string): boolean {
    if (id !== "err.auth") {
      this.refusals = 0
      return false
    }
    this.refusals++
    if (this.refusals < 2) return false
    log(`blocked: ${this.refusals} refusals in a row, stopping on ${this.queue[this.current]?.id}`)
    this.playSerial++
    this.player.stop().catch(() => undefined)
    this.setFault("blocked")
    return true
  }

  private setFault(fault: "audio" | "offline" | "blocked" | null): void {
    if (this.fault === fault) return
    this.fault = fault
    this.emit("state-changed", this.statusPayload())
  }

  private pushUndo(u: Undo): void {
    this.undo.push({ ...u, at: Date.now() } as Undo)
    if (this.undo.length > 20) this.undo.shift()
  }

  /**
   * QA r3 flows M2: an edit the queue no longer shows can't be undone: an add whose songs have all
   * played or gone, a move whose song left the row it was moved to. Undoing it would change
   * something else (the stale "add 6" removed songs queued since).
   */
  private stale(u: Undo): boolean {
    if (u.kind === "add") return !u.ids.some((id) => this.queue.some((t, k) => t.id === id && k > this.current && k >= Math.min(u.index, this.current + 1)))
    if (u.kind === "move") return this.queue[u.from]?.id !== u.id || u.from <= this.current
    return false
  }

  /** Whether an agent's change can be undone (Settings › DJ › undo the agent's last change). */
  private agentUndoable(): boolean {
    return this.undo.some((u) => u.by === "agent" && !this.stale(u))
  }

  /**
   * Undoes the newest edit (`by`: the newest of that source's, e.g. the agent's); what it undid, or
   * "". A stale entry is never undone: it and every older one (whose places are gone too) are dropped.
   */
  private undoLast(by?: Source): string {
    let at = -1
    for (let i = this.undo.length - 1; i >= 0; i--) {
      if (by && this.undo[i]!.by !== by) continue
      at = i
      break
    }
    if (at < 0) return ""
    const u = this.undo[at]!
    if (this.stale(u)) {
      this.undo = this.undo.filter((e, i) => i > at && (!by || e.by !== by))
      this.emit("state-changed", this.statusPayload())
      return ""
    }
    this.undo.splice(at, 1)
    const undone = this.revert(u)
    this.emit("state-changed", this.statusPayload())
    return undone
  }

  private revert(u: Undo): string {
    if (u.kind === "add") {
      for (const id of u.ids) {
        const i = this.queue.findIndex((t, k) => t.id === id && k > this.current && k >= Math.min(u.index, this.current + 1))
        if (i >= 0) this.queue.splice(i, 1)
      }
      this.queueChanged()
      return `add ${u.ids.length}`
    }
    if (u.kind === "remove") {
      const at = Math.min(u.index, this.queue.length)
      this.queue.splice(at, 0, u.track)
      if (at <= this.current) this.current++
      this.queueChanged()
      return `remove ${u.track.title}`
    }
    if (u.kind === "move") {
      try {
        this.move(u.from, u.to)
      } catch {
        return ""
      }
      return "move"
    }
    if (u.kind === "clear") {
      // The cleared songs come back after the playing one (and before anything queued since).
      const playing = this.current >= 0 ? this.queue[this.current]!.id : ""
      const back = u.tail.filter((t) => t.id !== playing)
      this.queue.splice(this.current + 1, 0, ...back)
      this.queueChanged()
      return `clear ${back.length}`
    }
    // An agent's (or the user's) mood: its songs out, the replaced ones back (A12).
    const keep = this.current >= 0 ? this.queue.slice(0, this.current + 1) : []
    this.querySerial++
    this.queue = [...keep, ...u.tail]
    this.mood = u.mood
    this.moodReason = u.reason
    this.queueChanged()
    this.emit("mood-changed", { mood: this.mood, reason: this.moodReason, source: "user", undone: true })
    return `mood`
  }

  /** A17: a radio from a song (its automix) or a playlist (from one of its songs); your picks stay. */
  private async radio(params: Params, source: Source): Promise<unknown> {
    let seed = typeof params.videoId === "string" ? params.videoId : ""
    if (!seed && typeof params.playlistId === "string") {
      const id = params.playlistId
      const view = await this.music.playlist(id, id.startsWith("MPRE") ? "album" : "playlist", 50)
      seed = view.tracks[Math.floor(Math.random() * view.tracks.length)]?.id ?? ""
    }
    if (!seed) throw new RpcError(-32602, "name a videoId or playlistId")
    if (source === "agent" && params.userAsked !== true) {
      const { self, rest } = await this.music.radio(seed)
      // Songs like it after the user's picks: never the playing one again, nor a version of it.
      const playing = this.current >= 0 ? [this.queue[this.current]!] : []
      const list = this.without([self, ...rest].filter((t): t is Track => !!t), playing).map((t) => this.tag(t, source, params))
      if (!list.length) throw new RpcError(-32004, "nothing new to queue", { error: "no-results" })
      const index = this.insert(list, "queue")
      this.pushUndo({ kind: "add", ids: list.map((t) => t.id), index, by: source })
      this.agentAdded("radio", list, params)
      return { track: list[0], queued: list.length, index, position: this.position(index) }
    }
    const { self, rest } = await this.music.radio(seed)
    const tracks = [self ?? { id: seed, title: seed, artists: "", album: "", duration: 0, thumb: "", year: "" }, ...rest]
    const result = (await this.play({ tracks, when: "now" }, source)) as Record<string, unknown>
    return { ...result, queued: tracks.length, radio: true }
  }

  /**
   * The playing song and the last ones heard: a mood or an agent's radio leaves them out, any
   * version of them (QA r3 Now Playing M1, M2: the radio queued the playing Get Lucky again, a mood
   * its Radio Edit).
   */
  private avoidNow(): Track[] {
    const playing = this.current >= 0 ? this.queue[this.current] : undefined
    const heard = readHistory()
      .slice(-10)
      .map((h) => ({ id: h.id, title: h.title, artists: h.artists, album: h.album, duration: h.duration, thumb: "", year: "" }))
    return [...(playing ? [playing] : []), ...heard]
  }

  /** `tracks` without the ones `avoid` names, by id or as another version (dedupeKey). */
  private without(tracks: Track[], avoid: Track[]): Track[] {
    const ids = new Set(avoid.map((t) => t.id))
    const keys = new Set(avoid.map(dedupeKey))
    return tracks.filter((t) => !ids.has(t.id) && !keys.has(dedupeKey(t)))
  }

  private removeAt(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.queue.length) throw new RpcError(-32602, "no such row")
    this.queue.splice(index, 1)
    if (index < this.current) this.current--
    else if (index === this.current) {
      this.finishTrack(false)
      if (index < this.queue.length) this.playIndex(index)
      else this.idle()
    }
    this.queueChanged()
  }

  // ── Instant moods (§18) ──────────────────────────────────────────────────
  /** Warm queues per mood (disk, 6 h), and how many of their songs have played since. */
  private moodCache: Record<string, { at: number; tracks: Track[]; plays: number }> = loadMoodCache()
  private warming = false
  private refineSerial = 0

  /** Builds the sidebar moods' queues one by one, spaced, without measuring new audio. */
  private async warmMoods(force = false): Promise<void> {
    if (this.warming) return
    this.warming = true
    try {
      for (const name of SIDEBAR_MOODS) {
        const c = this.moodCache[name]
        if (!force && c && Date.now() - c.at < MOOD_CACHE_MS && c.plays < 5) continue
        await this.warmMood(name).catch((error) => log(`warm ${name}: ${error}`))
        // Spaced: one mood every 20 s, never a burst of requests.
        await new Promise((r) => setTimeout(r, 20_000).unref())
      }
    } finally {
      this.warming = false
    }
  }

  /** One mood's queue, from cached features only (no stream URLs, no audio decodes). */
  private async warmMood(name: string): Promise<number> {
    const mood = findMood(name)
    if (!mood) throw new RpcError(-32602, "unknown mood")
    const taste = this.taste ?? (await this.refreshTaste().catch(() => null))
    const known = this.features
    const cachedOnly = { audio: async (id: string) => known.known(id) ?? null, vocals: async (id: string) => known.known(id)?.vocals ?? null, known: (id: string) => known.known(id), save: () => known.save() } as unknown as FeatureStore
    const tracks = await resolveMood(mood, { music: this.music, taste, exclude: new Set(), previous: null, features: cachedOnly, log: (line) => log(`warm ${name}: ${line}`) })
    if (tracks.length) {
      this.moodCache[name] = { at: Date.now(), tracks, plays: 0 }
      saveMoodCache(this.moodCache)
      // Its first song's stream URL too (one request, cached for hours): a click plays at once.
      this.streams.url(tracks[0]!.id).catch(() => undefined)
    }
    return tracks.length
  }

  /**
   * Cold, nothing measured fits yet: the mood's seed search, its first songs measured at once (four
   * at a time); the first one measured within the energy cap plays. Signed out a measurement needs
   * yt-dlp's URL (~3 s), so it waits up to 8 s for one (it waited 2.5 s for all four: a fresh
   * signed-out `ytm mood` found nothing). Mixes over 15 min aren't songs.
   */
  private async coldPick(mood: Mood, exclude: Set<string>): Promise<Track[]> {
    // Mixes out before the first four: a search can rank four of them first (workout's did).
    const hits = (await this.music.search(mood.seeds.join(" ")).catch(() => [] as Track[])).filter((t) => !exclude.has(t.id) && !isMix(t)).slice(0, 4)
    const fit = await firstWithinCap(mood, hits, (id) => this.features.audio(id), 8000)
    this.features.save()
    return fit ? [fit] : []
  }

  /** The best song of his taste whose measured features already fit the mood, or null. */
  private tastePick(mood: Mood, taste: Taste | null, exclude: Set<string>): Track | null {
    let best: { t: Track; d: number } | null = null
    for (const s of [...(taste?.liked ?? []), ...(taste?.recent ?? [])]) {
      if (exclude.has(s.id)) continue
      const f = this.features.known(s.id)
      if (!f || !Number.isFinite(f.energy)) continue
      if (mood.vocals === "no" && f.vocals === true) continue
      const d = Math.abs(f.energy - mood.energy)
      if (d <= 0.15 && (!best || d < best.d)) best = { t: { id: s.id, title: s.title, artists: s.artists, album: "", duration: "duration" in s ? (s as { duration: number }).duration : 0, thumb: "", year: "" }, d }
    }
    return best?.t ?? null
  }

  /**
   * A user's mood (a click, or `ytm mood` in a terminal): a fitting song plays within ~1.5 s (the
   * warm queue, else a measured song of his, else a search on the mood's seeds); the upcoming
   * queue is refined in the background and replaces only what comes next.
   */
  private async startMood(mood: Mood, reason: string, exclude: Set<string>): Promise<unknown> {
    const taste = this.taste
    const cached = this.moodCache[mood.name]
    const warm = !!cached && Date.now() - cached.at < MOOD_CACHE_MS
    // The warm queue as measured (a cache saved by an older version may hold unmeasured songs).
    const avoid = this.avoidNow()
    let first: Track[] = warm ? this.without(cached.tracks, avoid).filter((t) => !exclude.has(t.id) && withinCap(mood, this.features.known(t.id)?.energy)) : []
    if (!first.length) first = this.without([this.tastePick(mood, taste, exclude)].filter((t): t is Track => !!t), avoid)
    if (!first.length) first = this.without(await this.coldPick(mood, exclude), avoid)
    if (!first.length) throw new RpcError(-32008, "found nothing for that mood", { error: "no-tracks" })
    const keep = this.current >= 0 ? this.queue.slice(0, this.current + 1) : []
    const picks = this.userPicks()
    this.pushUndo({ kind: "mood", tail: this.current >= 0 ? this.queue.slice(this.current + 1) : this.queue.slice(), mood: this.mood, reason: this.moodReason, by: "user" })
    this.querySerial++
    this.queue = [...keep, first[0]!, ...picks, ...first.slice(1).filter((t) => !picks.some((p) => p.id === t.id))]
    if (this.mood && this.mood !== mood.name) this.moodHistory.push(this.mood)
    this.mood = mood.name
    this.moodReason = reason
    this.source = "user"
    this.finishTrack(false)
    this.playIndex(keep.length)
    this.queueChanged()
    this.emit("mood-changed", { mood: mood.name, reason, source: "user" })
    const serial = ++this.refineSerial
    if (warm) {
      this.emit("mood-refined", { mood: mood.name, added: first.length })
      // Played from: counted, and rebuilt in the background after 5 songs.
      cached.plays++
    } else {
      this.emit("mood-refining", { mood: mood.name })
      this.refineMood(mood, exclude, serial).catch(() => undefined)
    }
    return { mood: mood.name, reason, when: "now", added: first.length, refining: !warm, current: this.queue[this.current] ?? null }
  }

  /** The full resolution, then the upcoming songs only (the playing one isn't touched again). */
  private async refineMood(mood: Mood, exclude: Set<string>, serial: number): Promise<void> {
    try {
      const taste = this.taste ?? (await this.refreshTaste().catch(() => null))
      const playing = this.current >= 0 ? this.queue[this.current] : undefined
      if (playing) exclude.add(playing.id)
      const tracks = await resolveMood(mood, { music: this.music, taste, exclude, avoid: this.avoidNow(), previous: null, features: this.features, log: (line) => log(`mood ${mood.name}: ${line}`) })
      if (serial !== this.refineSerial || this.mood !== mood.name) return
      if (!tracks.length) throw new Error("no tracks")
      const now = this.current >= 0 ? this.queue[this.current] : undefined
      const picks = this.userPicks()
      this.queue = [...this.queue.slice(0, this.current + 1), ...picks, ...tracks.filter((t) => t.id !== now?.id && !picks.some((p) => p.id === t.id))]
      this.queueChanged()
      this.moodCache[mood.name] = { at: Date.now(), tracks, plays: 0 }
      saveMoodCache(this.moodCache)
      this.emit("mood-refined", { mood: mood.name, added: tracks.length })
    } catch (error) {
      if (serial !== this.refineSerial) return
      log(`mood ${mood.name}: refine failed: ${error}`)
      this.emit("mood-failed", { mood: mood.name })
    }
  }

  private async setMood(params: Params, source: Source, userAsked: boolean): Promise<unknown> {
    const mood = findMood(String(params.mood ?? ""))
    if (!mood) throw new RpcError(-32602, `unknown mood; one of: ${MOODS.map((m) => m.name).join(", ")}`)
    const when = params.when === "now" ? "now" : "next"
    const reason = String(params.reason ?? "")
    const history = readHistory()
    const exclude = playedSince(history, 7)
    for (const id of this.taste?.disliked ?? dislikedIds(history)) exclude.add(id)
    const playing = this.current >= 0 ? this.queue[this.current] : undefined
    if (playing) exclude.add(playing.id)
    // §18: the user's mood starts at once; an agent's stays "after the current song".
    if (source === "user" && when === "now") return this.startMood(mood, reason, exclude)
    if (source !== "agent") return this.buildMood(mood, params, source, userAsked, exclude)
    // QA r2 Now Playing M10: the open player says at once that the agent builds a mood (it can
    // take up to the budget), and says so when it fails.
    this.emit("mood-building", { mood: mood.name, source })
    return this.buildMood(mood, params, source, userAsked, exclude).catch((error: unknown) => {
      this.emit("mood-failed", { mood: mood.name, source })
      throw error
    })
  }

  /** A mood resolved in full, then queued after the current song (an agent's, or `when: next`). */
  private async buildMood(mood: Mood, params: Params, source: Source, userAsked: boolean, exclude: Set<string>): Promise<unknown> {
    const when = params.when === "now" ? "now" : "next"
    const reason = String(params.reason ?? "")
    // The caller waits for the whole answer (an MCP client gives it 60 s): the taste, when it has
    // to be built first, comes out of the resolution's budget.
    const started = performance.now()
    const taste = this.taste ?? (await this.refreshTaste().catch(() => null))
    const budgetMs = Math.max(0, MOOD_BUDGET_MS - (performance.now() - started))
    const tracks = (await resolveMood(mood, { music: this.music, taste, exclude, avoid: this.avoidNow(), previous: this.mood, features: this.features, budgetMs, log: (line) => log(`mood ${mood.name}: ${line}`) })).map((t) =>
      source === "agent" ? { ...t, by: "agent" as const } : t,
    )
    if (this.eq.auto && MOOD_PRESETS[mood.name]) {
      const preset = PRESETS.find((p) => p.name === MOOD_PRESETS[mood.name])
      if (preset) await this.applyEq({ ...this.eq, preset: preset.name, gains: preset.gains.slice() })
    }
    if (!tracks.length) throw new RpcError(-32008, "found nothing for that mood", { error: "no-tracks" })
    const keep = this.current >= 0 ? this.queue.slice(0, this.current + 1) : []
    const picks = this.userPicks()
    const tail = this.current >= 0 ? this.queue.slice(this.current + 1) : this.queue.slice()
    this.pushUndo({ kind: "mood", tail, mood: this.mood, reason: this.moodReason, by: source })
    this.querySerial++
    this.queue = [...keep, ...picks, ...tracks.filter((t) => !picks.some((p) => p.id === t.id))]
    if (this.mood && this.mood !== mood.name) this.moodHistory.push(this.mood)
    this.mood = mood.name
    this.moodReason = reason
    this.source = source
    this.queueChanged()
    this.emit("mood-changed", { mood: mood.name, reason, source })
    if (source === "agent") {
      const action = { at: new Date().toISOString(), method: "mood.set", mood: mood.name, reason, when, added: tracks.length }
      try {
        appendFileSync(join(stateDir(), "agent.jsonl"), JSON.stringify(action) + "\n", { mode: 0o600 })
      } catch {
        // Logged in memory only.
      }
      this.emit("agent-action", action)
    }
    const startNow = when === "now" || (this.current < 0 && (source === "user" || userAsked))
    if (startNow) {
      this.finishTrack(false)
      this.playIndex(keep.length + picks.length)
    }
    return {
      mood: mood.name,
      reason,
      when,
      added: tracks.length,
      current: this.current >= 0 ? this.queue[this.current] : null,
      tracks: tracks.map((t) => ({ id: t.id, title: t.title, artists: t.artists, reason: t.reason ?? "" })),
    }
  }

  private refreshTaste(): Promise<Taste> {
    this.tasteBuilding ??= buildTaste(this.music)
      .then((taste) => {
        this.taste = taste
        // New taste: the warm mood queues are rebuilt from it.
        if (process.env.YTM_TEST_CLOCK !== "1" || process.env.YTM_WARM === "1") setTimeout(() => void this.warmMoods(true), 5_000).unref()
        return taste
      })
      .finally(() => {
        this.tasteBuilding = null
      })
    return this.tasteBuilding
  }

  // ── Playback ──────────────────────────────────────────────────────────────

  private playIndex(index: number): void {
    const track = this.queue[index]
    if (!track) return this.idle()
    // A warm mood's songs played: after 5, its queue is rebuilt in the background.
    for (const [name, c] of Object.entries(this.moodCache)) {
      if (!c.tracks.some((t) => t.id === track.id)) continue
      if (++c.plays >= 5 && (process.env.YTM_TEST_CLOCK !== "1" || process.env.YTM_WARM === "1")) void this.warmMood(name).catch(() => undefined)
    }
    this.current = index
    this.playStarted = Date.now()
    // QA r2 M8: who picked it follows the song (an agent's pick, or the user's: autoplay too).
    this.playSource = track.by === "agent" ? "agent" : "user"
    this.prefetchedNext = ""
    this.analyzer.reset()
    this.vis = null
    const serial = ++this.playSerial
    // The playing track's PCM and the next one's first seconds (a ring each, ~350 kB).
    this.pcm.keep(new Set([track.id, this.queue[index + 1]?.id].filter(Boolean) as string[]))
    void this.loadLiked()
    if (this.player.available) this.player.pending()
    this.emit("track-changed", this.statusPayload())
    if (!this.player.available) return
    this.streams.url(track.id).then(
      (url) => {
        if (serial !== this.playSerial) return
        this.player.load(url, track.artists ? `${track.title} — ${track.artists}` : track.title).catch((error) => {
          log(`load ${track.id}: ${error}`)
          this.emit("error", { id: errorId(error), message: shortError(error) })
        })
        this.pcm.ensure(track.id, url)
        // M5: the next song's URL as soon as this one has its own (signed out, yt-dlp takes
        // ~3 s; cached for hours), so `n` starts at once.
        const next = this.queue[index + 1]
        if (next) this.streams.url(next.id).catch(() => undefined)
      },
      (error) => {
        if (serial !== this.playSerial) return
        // Unplayable: say so and skip it; offline is a state (nothing else would play either).
        log(`url ${track.id}: ${error}`)
        const id = errorId(error)
        if (id === "err.offline") {
          this.emit("error", { id, message: shortError(error) })
          this.setFault("offline")
          return
        }
        if (this.refused(id)) return
        this.emit("error", { id, message: shortError(error) })
        this.advance()
      },
    )
  }

  private idle(): void {
    this.current = -1
    this.playSerial++
    this.idleSince = Date.now()
    this.player.stop().catch(() => undefined)
    this.emit("track-changed", this.statusPayload())
  }

  private advance(): void {
    if (this.current >= 0 && this.current + 1 < this.queue.length) this.playIndex(this.current + 1)
    else if (this.repeat && this.queue.length) this.playIndex(0)
    else this.idle()
  }

  private prev(): void {
    if (this.current < 0) return
    if (this.player.position() > 3 || this.current === 0) {
      this.player.seek(0, "absolute").catch(() => undefined)
      return
    }
    this.finishTrack(false)
    this.playIndex(this.current - 1)
  }

  /** Writes the playing track to the history, as heard to its end or skipped. */
  private finishTrack(ended: boolean): void {
    const track = this.current >= 0 ? this.queue[this.current] : undefined
    if (!track || !this.playStarted) return
    const played = this.player.position()
    const duration = this.player.duration || track.duration
    const skipped = !ended && (duration === 0 || played < duration - 5)
    if (played > 0.5 || skipped) appendHistory(toEntry(track, this.playStarted, Date.now(), played, skipped, this.playSource))
    this.playStarted = 0
  }

  private queueChanged(): void {
    this.emit("queue-changed", { current: this.current, source: this.source, mood: this.mood, tracks: this.queue })
  }

  private everySecond(): void {
    const p = this.player
    const playing = this.current >= 0 && !p.paused && !p.idle && !p.loading
    if (playing) {
      if (p.position() > 0.5) {
        this.refusals = 0
        if (this.fault) this.setFault(null)
      }
      this.idleSince = Date.now()
      this.emit("state-changed", this.statusPayload())
      // 10 s in (or half way through a short one): the next track's URL, art and first seconds of
      // PCM, so `n` starts at once with its spectrum (signed out a URL costs ~3 s).
      const next = this.queue[this.current + 1]
      const duration = p.duration || this.queue[this.current]?.duration || 0
      if (next && duration > 0 && p.position() > Math.min(10, duration / 2) && this.prefetchedNext !== next.id) {
        this.prefetchedNext = next.id
        if (next.thumb) this.art.rgba(next.thumb, 64)
        this.streams
          .url(next.id)
          .then((url) => {
            if (this.queue[this.current + 1]?.id === next.id) this.pcm.ensure(next.id, url, true)
          })
          .catch(() => undefined)
      }
    }
    // Nothing drew the music for 5 s: its decoder stops until something does.
    if (performance.now() - this.lastVisAt > 5000) this.pcm.sleep()
    if (!playing && this.clients.size === 0 && Date.now() - this.idleSince > IDLE_EXIT_MS) this.shutdown()
  }

  /** Arcade: the current track's chart, built from the PCM decoded ahead of the playhead. */
  private arcade: { id: string; builder: ChartBuilder } | null = null
  private arcadeChart(params: Params): Record<string, unknown> {
    const p = this.player
    const track = this.current >= 0 ? this.queue[this.current] : undefined
    const position = p.position(performance.now())
    if (!track) return { id: null, onsets: [], position, decodedTo: 0, playing: false }
    const pcm = this.pcm.get(track.id)
    // The game keeps the decoder going like a visualizer does (≈13 s ahead), its next burst
    // starting 6 s ahead instead of 3 (the chart never runs dry while ffmpeg starts).
    this.lastVisAt = performance.now()
    pcm?.follow(position, 6)
    if (!this.arcade || this.arcade.id !== track.id) this.arcade = { id: track.id, builder: new ChartBuilder() }
    const b = this.arcade.builder
    if (pcm) {
      const oldest = Math.max(0, pcm.end - RING_SECONDS * RATE)
      // A seek outside what was read (or a ring that moved past it): start again where the PCM is.
      if (b.processed < oldest || b.processed > pcm.end + RATE) b.restart(Math.max(oldest, Math.floor(position * RATE) - RATE))
      b.feed((i) => pcm.at(i), pcm.end)
      if (pcm.done) b.flush()
    }
    const since = Number(params.since ?? -1)
    return {
      id: track.id,
      onsets: b.onsets.filter((o) => o.t > since),
      position,
      decodedTo: pcm ? pcm.end / RATE : 0,
      done: !!pcm?.done,
      duration: p.duration || track.duration || 0,
      playing: !p.paused && !p.idle && !p.loading,
    }
  }

  /**
   * QA r3 Now Playing M7: the song's loudness up to the playhead, from the decoded samples it still
   * holds (the last RING_SECONDS), a value every `step` seconds, oldest first: the waveform's hills
   * for a player opened while the music is paused (its own history only grows while it plays).
   * Each value is the window's RMS level on a 60 dB scale (0…1).
   */
  private loudness(params: Params): { id: string | null; levels: number[] } {
    const track = this.current >= 0 ? this.queue[this.current] : undefined
    const pcm = track ? this.pcm.get(track.id) : undefined
    if (!track || !pcm) return { id: track?.id ?? null, levels: [] }
    const step = Math.max(0.05, Math.min(1, Number(params.step ?? 0.25)))
    const win = Math.round(step * RATE)
    const position = this.player.position(performance.now())
    const end = Math.floor(position * RATE)
    const from = Math.max(0, end - (RING_SECONDS - 1) * RATE)
    // Not decoded (no UI followed the playhead while it played): decode those seconds again; the
    // player asks once more in a moment.
    if (!pcm.holds(Math.max(0, end - 2 * RATE), end)) {
      pcm.backfill(from / RATE, position)
      return { id: track.id, levels: [] }
    }
    const levels: number[] = []
    for (let a = end - Math.floor((end - from) / win) * win; a + win <= end; a += win) {
      let sum = 0
      // Every 4th sample: plenty for a level, a quarter of the work.
      for (let i = a; i < a + win; i += 4) sum += pcm.at(i) ** 2
      const rms = Math.sqrt(sum / (win / 4))
      levels.push(rms > 0 ? Math.round(Math.max(0, Math.min(1, (20 * Math.log10(rms) + 60) / 60)) * 1000) / 1000 : 0)
    }
    // Leading silence of samples it no longer holds (`at` answers 0) isn't the song's.
    while (levels.length && levels[0] === 0) levels.shift()
    return { id: track.id, levels }
  }

  private visFrame(params: Params): Record<string, unknown> {
    const count = Math.max(0, Math.min(64, Number(params.count ?? 0) | 0))
    const points = Math.max(0, Math.min(1024, Number(params.points ?? 0) | 0))
    const p = this.player
    const track = this.current >= 0 ? this.queue[this.current] : undefined
    const playing = track !== undefined && !p.paused && !p.idle && !p.loading
    const now = performance.now()
    // A29: one analysis per 16 ms, however many UIs ask.
    if (this.vis && playing && now - this.lastVisAt < 16) return { ...this.vis, playing }
    if (playing || !this.vis) {
      const dt = this.lastVisAt ? Math.min(0.05, (now - this.lastVisAt) / 1000) : 1 / 60
      this.analyzer.main.resize(count || 64)
      this.analyzer.update(track ? (this.pcm.get(track.id) ?? null) : null, p.position(now), now, dt, count > 0)
      const a = this.analyzer
      const round = (v: number) => Math.round(v * 1000) / 1000
      const wave = a.triggered(points).map(round)
      this.vis = {
        bands: Array.from(a.main.values.subarray(0, count), round),
        peaks: Array.from(a.main.peaks.subarray(0, count), round),
        mini: Array.from(a.mini.values.subarray(0, 16), round),
        beat: round(a.beat),
        beats: a.beats,
        energy: round(a.energy),
        wave,
        fftMs: round(a.fftMs),
        kbps: Math.round(p.bitrate / 1000),
        khz: Math.round(p.samplerate / 1000),
        channels: p.channels,
        playing,
        // C1: "No signal" when 3 s into a track there's still no PCM.
        signal: !!track && (this.pcm.get(track.id)?.length ?? 0) > 0,
      }
    }
    this.lastVisAt = now
    return { ...this.vis, playing }
  }

  shutdown(): void {
    this.finishTrack(false)
    clearInterval(this.heartbeat)
    this.mpris?.close()
    this.mpris = null
    this.player.quit()
    this.pcm.keep(new Set())
    for (const socket of this.clients) socket.destroy()
    this.server.close()
    removeSocket(socketPath())
    try {
      if (readFileSync(pidPath(), "utf8").trim() === String(process.pid)) rmSync(pidPath(), { force: true })
    } catch {
      // No pidfile.
    }
    setTimeout(() => process.exit(0), 100).unref()
  }
}

/** A queue edit `u` can undo, and who made it (Settings › DJ › undo takes the agent's newest). */
type Undo = { by: Source; at?: number } & (
  | { kind: "add"; ids: string[]; index: number }
  | { kind: "remove"; track: Track; index: number }
  | { kind: "move"; from: number; to: number; id: string }
  | { kind: "clear"; tail: Track[] }
  | { kind: "mood"; tail: Track[]; mood: string | null; reason: string }
)

/** The UI's language (YTM_LANG or state.json's ui.lang), for YouTube's own texts. */
function uiLang(): string {
  const env = process.env.YTM_LANG
  if (env === "es" || env === "en") return env
  try {
    const raw = JSON.parse(readFileSync(join(configDir(), "state.json"), "utf8")) as { ui?: { lang?: string } }
    return raw.ui?.lang === "en" ? "en" : "es"
  } catch {
    return "es"
  }
}

/** A Fisher–Yates shuffled copy. */
export function shuffled<T>(list: T[]): T[] {
  const out = list.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

/** Appends a line to the daemon's log, beside its history. */
/** §18: the sidebar's moods, warmed in the background so a click plays at once. */
const SIDEBAR_MOODS = ["focus", "coding", "gaming", "workout", "travel"]
const MOOD_CACHE_MS = 6 * 3600_000

function moodCachePath(): string {
  return join(stateDir(), "mood-cache.json")
}

function loadMoodCache(): Record<string, { at: number; tracks: Track[]; plays: number }> {
  try {
    return JSON.parse(readFileSync(moodCachePath(), "utf8")) as Record<string, { at: number; tracks: Track[]; plays: number }>
  } catch {
    return {}
  }
}

function saveMoodCache(cache: Record<string, { at: number; tracks: Track[]; plays: number }>): void {
  try {
    writeFileSync(moodCachePath(), JSON.stringify(cache), { mode: 0o600 })
  } catch {
    // Kept in memory.
  }
}

export function log(message: string): void {
  try {
    appendFileSync(join(stateDir(), "daemon.log"), `${new Date().toISOString()} ${message}\n`, { mode: 0o600 })
  } catch {
    // Nowhere to log.
  }
}

/** A7: an error's string id (C8), so every UI says it the same way. */
export function errorId(error: unknown): string {
  const m = error instanceof Error ? error.message : String(error)
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|network|getaddrinfo/i.test(m)) return "err.offline"
  if (/audio output|ao init|audio device/i.test(m)) return "err.audio"
  if (/sign in|login|401|403|cookies|confirm you|not a bot/i.test(m)) return "err.auth"
  if (/unavailable|not available|private video|removed/i.test(m)) return "err.unavailable"
  return "err.loading"
}

export function shortError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  const line = message.split("\n")[0] ?? message
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network/i.test(line)) return "network unavailable"
  return line.length > 60 ? line.slice(0, 59) + "…" : line
}
