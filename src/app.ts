import { type AppOptions, createTextEditing, type Frame, type Key, matchesShortcut, runApp, widthOf } from "tui"
import { Art } from "./art.ts"
import { Client } from "./client.ts"
import { EQ_DEFAULT, type EqState, loadState, saveState } from "./config.ts"
import { Canvas, fit } from "./ui/canvas.ts"
import { coverInfo, type CoverInfo, SkinFade, SKINS, skinTokens, type Tokens } from "./ui/skin.ts"
import {
  type Actions,
  drawArt,
  drawCompactNP,
  drawEQ,
  drawMain,
  drawML,
  drawNP,
  drawPL,
  drawShade,
  drawTooSmall,
  drawViz,
  type LibModel,
  type ListModel,
  mmss,
  MQ_SEP,
  type TreeItem,
  type Ui,
} from "./ui/windows.ts"
import { ALBUM_FALLBACK, albumStops, MODES, Palette, PALETTES, ramp, type VisFrame } from "./vis.ts"
import type { HomeSection, ListEntry, PlaylistSummary, PlaylistView, Track } from "./ytmusic.ts"

/** The views: the four Media Library views, Now Playing, and the DJ's taste and moods. */
export type Tab = "home" | "search" | "library" | "queue" | "now" | "taste" | "moods"

const VIEW_KEYS: Record<string, Tab> = { "1": "home", "2": "search", "3": "library", "4": "queue", "5": "now" }
/** Tab cycles window focus, per layout. */
const FOCUS: Record<string, string[]> = {
  lib: ["main", "eq", "viz", "tree", "ml"],
  np: ["art", "np", "viz", "pl"],
  shade: ["shade", "tree", "ml"],
  shadeNp: ["shade", "np"],
}
const TOAST_MS = 1500
const ERROR_MS = 3000

interface ListState {
  cursor: number
}

interface PlaylistState {
  id: string
  kind: "playlist" | "album"
  title: string
  thumb: string
  back: Tab
  loading: boolean
  error: string
  data: PlaylistView | null
  list: ListState
}

/** What the daemon says about playback, mirrored from its events. */
export interface Remote {
  track: Track | null
  index: number
  position: number
  duration: number
  paused: boolean
  playing: boolean
  loading: boolean
  volume: number
  mood: string | null
  moodReason: string
  source: "user" | "agent"
  dj: boolean
  mpv: boolean
  startupMs: number
  kbps: number
  khz: number
  channels: number
  eq: EqState
  repeat: boolean
  shuffle: boolean
  liked: boolean
  /** The account tier, from the daemon. */
  tier?: "premium" | "free" | "signed-out" | "unknown"
}

export interface State {
  tab: Tab
  connected: boolean
  signedIn: boolean
  /** Whether the daemon has said whether we're signed in. */
  accountKnown: boolean
  account: string
  remote: Remote
  /** When `remote.position` was heard (performance.now). */
  remoteAt: number
  queue: Track[]
  home: { loading: boolean; error: string; sections: HomeSection[]; shelf: number; list: ListState }
  search: {
    value: string
    cursor: number
    focused: boolean
    submitted: string
    loading: boolean
    error: string
    results: Track[]
    list: ListState
    suggestions: string[]
    sugOpen: boolean
    sugIndex: number
    /** The queries of this session, newest first, with their results. */
    history: { query: string; results: Track[] }[]
    /** Enter to results on screen, ms. */
    lastMs: number
  }
  library: { loading: boolean; loaded: boolean; error: string; playlists: PlaylistSummary[]; list: ListState }
  playlist: PlaylistState | null
  queueList: ListState
  taste: { artists: { name: string; weight: number }[]; list: ListState }
  moods: { list: ListState; names: string[] }
  focus: string
  /** Windowshade at full size (`w`); below 160×48 it's always on. */
  shade: boolean
  skin: number
  showRemain: boolean
  eqBand: number
  full: boolean
  mode: number
  palette: number
  palettePicked: boolean
  auto: boolean
  vis: VisFrame | null
  toast: { text: string; color: "lit" | "amber" | "error"; until: number } | null
}

export interface Ytm {
  options: AppOptions
  state: State
  /** How long each view took, in ms, newest last (up to 4000). */
  frameTimes: number[]
  /** How many views were drawn in all. */
  frames: () => number
  /** performance.now() of each view, newest last (up to 4000). */
  frameStamps: number[]
  client: () => Promise<Client>
  dispose: () => void
}

export interface YtmOptions {
  /** Called on q (close the UI) or Q (after the daemon is told to stop). */
  onQuit?: () => void
}

const EMPTY_REMOTE: Remote = {
  track: null,
  index: -1,
  position: 0,
  duration: 0,
  paused: false,
  playing: false,
  loading: false,
  volume: 0,
  mood: null,
  moodReason: "",
  source: "user",
  dj: true,
  mpv: true,
  startupMs: 0,
  kbps: 0,
  khz: 0,
  channels: 0,
  eq: EQ_DEFAULT,
  repeat: false,
  shuffle: false,
  liked: false,
}

export function createYtm(options: YtmOptions = {}): Ytm {
  const saved = loadState()
  const state: State = {
    tab: "search",
    connected: false,
    signedIn: false,
    accountKnown: false,
    account: "",
    remote: { ...EMPTY_REMOTE, volume: saved.volume, eq: saved.eq },
    remoteAt: performance.now(),
    queue: [],
    home: { loading: true, error: "", sections: [], shelf: 0, list: { cursor: 0 } },
    search: {
      value: "",
      cursor: 0,
      focused: false,
      submitted: "",
      loading: false,
      error: "",
      results: [],
      list: { cursor: 0 },
      suggestions: [],
      sugOpen: false,
      sugIndex: -1,
      history: [],
      lastMs: 0,
    },
    library: { loading: false, loaded: false, error: "", playlists: [], list: { cursor: 0 } },
    playlist: null,
    queueList: { cursor: 0 },
    taste: { artists: [], list: { cursor: 0 } },
    moods: { list: { cursor: 0 }, names: [] },
    focus: "ml",
    shade: false,
    skin: saved.skin,
    showRemain: false,
    eqBand: 0,
    full: false,
    mode: saved.mode,
    palette: 0,
    palettePicked: false,
    auto: true,
    vis: null,
    toast: null,
  }

  let lastFrame: Frame | null = null
  const redraw = () => lastFrame?.redraw()
  const editing = createTextEditing()
  const art = new Art(redraw)
  const frameTimes: number[] = []
  const frameStamps: number[] = []
  let frameCount = 0
  const canvas = new Canvas()
  const palette = new Palette()
  const pressed = new Map<string, number>()
  const miniPeaks = new Float32Array(24)
  const miniSpeed = new Float32Array(24)
  let phase = 0
  let t0 = -1
  let disposed = false
  const covers = new Map<string, CoverInfo | null>()
  const skin = new SkinFade(skinTokens(SKINS[state.skin]!, null))
  let skinCover: CoverInfo | null = null

  // ── Daemon ────────────────────────────────────────────────────────────────

  let clientPromise: Promise<Client> | null = null
  let everConnected = false
  const client = (): Promise<Client> => {
    // Closed: nothing reconnects (a late call would start the daemon again after Q).
    if (disposed) return Promise.reject(new Error("closed"))
    // Only the first connection starts the daemon; after it stops, actions just fail.
    clientPromise ??= Client.connect(!everConnected).then(async (c) => {
      everConnected = true
      c.onClose = () => {
        state.connected = false
        clientPromise = null
        toast("✕ LOST THE PLAYER DAEMON", "error")
      }
      await c.subscribe(onEvent)
      state.connected = true
      return c
    })
    clientPromise.catch(() => {
      clientPromise = null
    })
    return clientPromise
  }
  const call = <T = any>(method: string, params: Record<string, unknown> = {}): Promise<T> => client().then((c) => c.call<T>(method, params))
  const act = (method: string, params: Record<string, unknown> = {}) => call(method, params).catch((error) => toast(`✕ ${shortError(error).toUpperCase()}`, "error"))

  function setRemote(data: Remote): void {
    const trackChanged = data.track?.id !== state.remote.track?.id
    state.remote = { ...EMPTY_REMOTE, ...data }
    state.remoteAt = performance.now()
    if (trackChanged) onTrackStart()
  }

  function onEvent(event: string, data: any): void {
    switch (event) {
      case "track-changed":
      case "state-changed":
        setRemote(data as Remote)
        break
      case "queue-changed":
        state.queue = data.tracks as Track[]
        state.remote.index = data.current
        state.remote.source = data.source
        break
      case "mood-changed":
        state.remote.mood = data.mood
        state.remote.moodReason = data.reason
        break
      case "agent-action":
        toast(`AGENT ▸ ${data.mood}`, "amber")
        break
      case "error":
        toast(`✕ ${String(data.message).replace(/^Error:\s*/, "").toUpperCase()}`, "error")
        break
    }
    redraw()
  }

  const boot = setImmediate(() => {
    client()
      .then(async () => {
        const [status, queue] = await Promise.all([call<Remote>("status"), call<{ tracks: Track[] }>("queue.list")])
        setRemote(status)
        state.queue = queue.tracks
        if (status.track) state.queueList.cursor = Math.max(0, status.index)
        redraw()
        call<{ name: string; signedIn: boolean }>("account")
          .then((a) => {
            state.account = a.name
            state.signedIn = a.signedIn
            state.accountKnown = true
            loadLibrary()
            redraw()
          })
          .catch(() => undefined)
        call<{ artists: { name: string; weight: number }[] } | null>("taste")
          .then((t) => {
            state.taste.artists = t?.artists ?? []
            redraw()
          })
          .catch(() => undefined)
        loadHome()
      })
      .catch((error) => {
        state.home.loading = false
        state.home.error = shortError(error)
        toast(`✕ ${shortError(error).toUpperCase()}`, "error")
      })
  })

  // ── Data ──────────────────────────────────────────────────────────────────

  function loadHome(): void {
    state.home.loading = true
    state.home.error = ""
    call<HomeSection[]>("home")
      .then((sections) => {
        state.home.sections = sections
      })
      .catch((error) => {
        state.home.error = shortError(error)
      })
      .finally(() => {
        state.home.loading = false
        redraw()
      })
  }

  function loadLibrary(): void {
    if (!state.signedIn || state.library.loading || state.library.loaded) return
    state.library.loading = true
    state.library.error = ""
    call<PlaylistSummary[]>("library")
      .then((playlists) => {
        state.library.playlists = playlists
        state.library.loaded = true
      })
      .catch((error) => {
        state.library.error = shortError(error)
      })
      .finally(() => {
        state.library.loading = false
        redraw()
      })
  }

  let searchSerial = 0
  let topPrefetch: NodeJS.Timeout | undefined
  function runSearch(query: string): void {
    const q = query.trim()
    if (!q) return
    const serial = ++searchSerial
    const s = state.search
    const started = performance.now()
    s.value = q
    s.cursor = q.length
    s.submitted = q
    s.loading = true
    s.error = ""
    s.results = []
    s.sugOpen = false
    s.sugIndex = -1
    s.list = { cursor: 0 }
    state.tab = "search"
    state.playlist = null
    clearTimeout(suggestTimer)
    call<Track[]>("search", { query: q, limit: 20 })
      .then((results) => {
        if (serial !== searchSerial) return
        s.results = results
        s.lastMs = performance.now() - started
        s.history = [{ query: q, results }, ...s.history.filter((h) => h.query !== q)].slice(0, 5)
        // Enter now plays a result: the results take the keys.
        if (results.length) {
          s.focused = false
          state.focus = "ml"
        }
        // The likeliest Enter: the first result now, the top 3 after 300 ms on the list.
        if (results[0]) prefetch([results[0].id])
        clearTimeout(topPrefetch)
        topPrefetch = setTimeout(() => {
          if (serial === searchSerial) prefetch(results.slice(0, 3).map((t) => t.id))
        }, 300)
      })
      .catch((error) => {
        if (serial !== searchSerial) return
        s.error = shortError(error)
        toast(`✕ ${s.error.toUpperCase()}`, "error")
      })
      .finally(() => {
        if (serial !== searchSerial) return
        s.loading = false
        redraw()
      })
  }

  let suggestTimer: NodeJS.Timeout | undefined
  let suggestSerial = 0
  function scheduleSuggestions(): void {
    clearTimeout(suggestTimer)
    const s = state.search
    const query = s.value.trim()
    if (!query) {
      s.sugOpen = false
      s.suggestions = []
      return
    }
    suggestTimer = setTimeout(() => {
      const serial = ++suggestSerial
      call<string[]>("suggestions", { query })
        .then((list) => {
          if (serial !== suggestSerial || !s.focused || s.value.trim() !== query) return
          s.suggestions = list.slice(0, 6)
          s.sugIndex = -1
          s.sugOpen = list.length > 0
          redraw()
        })
        .catch(() => undefined)
    }, 250)
  }

  let prefetchTimer: NodeJS.Timeout | undefined
  function prefetch(ids: string[]): void {
    if (ids.length) call("prefetch", { ids }).catch(() => undefined)
  }
  /** The row under the cursor is the next likely Enter: resolve its stream after a short pause. */
  function prefetchSoon(track: Track | undefined): void {
    clearTimeout(prefetchTimer)
    if (!track) return
    prefetchTimer = setTimeout(() => prefetch([track.id]), 150)
  }

  function openPlaylist(id: string, kind: "playlist" | "album", title: string, thumb: string, back: Tab): void {
    const view: PlaylistState = { id, kind, title, thumb, back, loading: true, error: "", data: null, list: { cursor: 0 } }
    state.playlist = view
    state.tab = back
    call<PlaylistView>("playlist", { id, kind })
      .then((data) => {
        view.data = data
        prefetchSoon(data.tracks[0])
      })
      .catch((error) => {
        view.error = shortError(error)
        toast(`✕ ${view.error.toUpperCase()}`, "error")
      })
      .finally(() => {
        view.loading = false
        redraw()
      })
  }

  // ── Playback (all in the daemon) ──────────────────────────────────────────

  const playNow = (track: Track) => act("play", { track, when: "now" })
  const playFrom = (tracks: Track[], index: number) => act("play", { tracks, index, when: "now" })
  function append(track: Track): void {
    call("queue.add", { track })
      .then(() => toast("✓ ADDED TO QUEUE", "lit"))
      .catch((error) => toast(`✕ ${shortError(error).toUpperCase()}`, "error"))
  }

  let toastTimer: NodeJS.Timeout | undefined
  function toast(message: string, color: "lit" | "amber" | "error"): void {
    const ms = color === "error" ? ERROR_MS : TOAST_MS
    state.toast = { text: message, color, until: performance.now() + ms }
    clearTimeout(toastTimer)
    toastTimer = setTimeout(redraw, ms + 10)
    toastTimer.unref()
    redraw()
  }

  function position(now = performance.now()): number {
    const r = state.remote
    if (!r.playing) return r.position
    const moved = r.position + (now - state.remoteAt) / 1000
    return r.duration > 0 ? Math.min(moved, r.duration) : moved
  }

  function playState(): "stop" | "pause" | "play" {
    const r = state.remote
    if (!r.track || !r.mpv) return "stop"
    if (r.paused) return "pause"
    return "play"
  }

  function setVolume(level: number): void {
    const v = Math.max(0, Math.min(100, Math.round(level)))
    state.remote.volume = v
    act("volume", { level: v })
    toast(`VOL ${v}%`, "lit")
  }

  function setBalance(value: number): void {
    const b = Math.max(-1, Math.min(1, Math.round(value * 10) / 10))
    state.remote.eq = { ...state.remote.eq, balance: b }
    act("eq.set", { balance: b })
    toast(b === 0 ? "BAL CENTER" : `BAL ${b < 0 ? "L" : "R"}${Math.round(Math.abs(b) * 100)}`, "lit")
  }

  function seekBy(seconds: number): void {
    if (!state.remote.track) return
    const to = Math.max(0, Math.min(state.remote.duration || 0, position() + seconds))
    act("seek", { seconds, relative: true })
    toast(`SEEK TO ${mmss(to)} / ${mmss(state.remote.duration)}`, "lit")
  }

  function eqSet(params: Record<string, unknown>, label?: string): void {
    call<EqState>("eq.set", params)
      .then((eq) => {
        state.remote.eq = eq
        if (label) toast(label, "lit")
        redraw()
      })
      .catch((error) => toast(`✕ ${shortError(error).toUpperCase()}`, "error"))
  }

  // ── Palette, skin, cover ──────────────────────────────────────────────────

  const albumRamps = new Map<string, Int32Array>()
  let albumPending = ""

  /** A track started: Album palette unless the user picked one; the Album skin follows the cover. */
  function onTrackStart(): void {
    state.vis = null
    mq.off = 0
    mq.hold = 1.2
    mq.acc = 0
    if (!state.palettePicked) setPalette(0)
    skinCover = null
    if (SKINS[state.skin] === "Album") applySkin(true)
  }

  function setPalette(index: number): void {
    state.palette = index
    const stops = PALETTES[index]!.stops
    if (stops) palette.set(ramp(stops.map((s) => parseInt(s.slice(1), 16))), performance.now())
    else {
      const thumb = state.remote.track?.thumb ?? ""
      const known = albumRamps.get(thumb)
      palette.set(known ?? ramp(ALBUM_FALLBACK), performance.now())
      albumPending = known ? "" : thumb
    }
    redraw()
  }

  function coverOf(thumb: string): CoverInfo | null | undefined {
    if (!thumb) return null
    if (covers.has(thumb)) return covers.get(thumb)!
    const pixels = art.rgba(thumb, 46)
    if (!pixels) return undefined
    const info = coverInfo(pixels)
    covers.set(thumb, info)
    return info
  }

  function applySkin(crossfade: boolean): void {
    const name = SKINS[state.skin]!
    const cover = name === "Album" ? (coverOf(state.remote.track?.thumb ?? "") ?? null) : null
    skinCover = cover
    const target = skinTokens(name, cover)
    if (crossfade) skin.set(target, performance.now())
    else skin.set(target, -1e9)
    redraw()
  }

  /** Album's palette and skin once the cover's pixels are in. */
  function coverCheck(): void {
    if (albumPending && state.palette === 0) {
      const pixels = art.rgba(albumPending, 64)
      if (pixels) {
        const built = ramp(albumStops(pixels))
        albumRamps.set(albumPending, built)
        albumPending = ""
        palette.set(built, performance.now())
      }
    }
    if (SKINS[state.skin] === "Album" && !skinCover && state.remote.track?.thumb) {
      const info = coverOf(state.remote.track.thumb)
      if (info) applySkin(true)
    }
  }

  // ── Marquee: 7 chars/s, a 1.2 s hold whenever its start reaches the left edge ──

  const mq = { off: 0, acc: 0, hold: 1.2, text: "" }
  function marqueeText(): string {
    const t = state.remote.track
    if (!t) return state.connected ? "YTM  ·  CLASSIC 2026" : "CONNECTING…"
    const artist = (t.artists.split(",")[0] ?? "").trim()
    return `${artist ? `${artist} - ` : ""}${t.title}${t.duration ? ` (${mmss(t.duration)})` : ""}`
  }
  function updateMarquee(dt: number, width: number): void {
    const text = marqueeText()
    if (text !== mq.text) {
      mq.text = text
      mq.off = 0
      mq.hold = 1.2
      mq.acc = 0
    }
    if (playState() !== "play" || widthOf(text) <= width) return
    const L = Array.from(text + MQ_SEP).length
    if (mq.hold > 0) {
      mq.hold -= dt
      return
    }
    mq.acc += dt * 7
    while (mq.acc >= 1) {
      mq.acc -= 1
      mq.off++
      if (mq.off >= L) {
        mq.off = 0
        mq.hold = 1.2
        mq.acc = 0
        break
      }
    }
  }

  let beatsSeen = -1

  // ── Visualizer loop: one analysis frame from the daemon per drawn frame, ≤ 60 fps ──

  let visRunning = false
  let visTimer: NodeJS.Timeout | null = null
  let visLastAsk = 0
  let visWanted: { count: number; points: number } | null = null
  function visLoop(): void {
    if (disposed || visRunning || visTimer || !visWanted) return
    const wait = visLastAsk + 16 - performance.now()
    if (wait > 0) {
      visTimer = setTimeout(() => {
        visTimer = null
        visLoop()
      }, wait)
      visTimer.unref()
      return
    }
    visRunning = true
    visLastAsk = performance.now()
    call<VisFrame & { kbps: number; khz: number; channels: number }>("vis.frame", visWanted)
      .then((vis) => {
        if (state.auto && beatsSeen >= 0 && Math.floor(vis.beats / 32) > Math.floor(beatsSeen / 32)) {
          setPalette((state.palette + 1) % PALETTES.length)
        }
        beatsSeen = vis.beats
        state.vis = vis
        if (vis.kbps !== undefined) {
          state.remote.kbps = vis.kbps
          state.remote.khz = vis.khz
          state.remote.channels = vis.channels
        }
        redraw()
      })
      .catch(() => undefined)
      .finally(() => {
        visRunning = false
        visLoop()
      })
  }

  // One timer for what moves without the visualizer: blinks (2 Hz), the power-on, a press.
  let wake: NodeJS.Timeout | null = null
  let wakeAt = 0
  function wakeIn(ms: number): void {
    if (disposed) return
    const at = performance.now() + ms
    if (wake && wakeAt <= at) return
    if (wake) clearTimeout(wake)
    wakeAt = at
    wake = setTimeout(() => {
      wake = null
      redraw()
    }, ms)
    wake.unref()
  }

  // ── Lists and tree ────────────────────────────────────────────────────────

  const TRACK_COLS = { wide: [{ l: "#", w: 5, r: true }, { l: "Title", f: 2.7 }, { l: "Artist", f: 1.5 }, { l: "Album", f: 1.9 }, { l: "Time", w: 7, r: true }], compact: [{ l: "#", w: 5, r: true }, { l: "Title", f: 2.6 }, { l: "Artist", f: 1.4 }, { l: "Time", w: 7, r: true }] }
  const trackRows = (tracks: readonly Track[], compact: boolean) =>
    tracks.map((t) => (compact ? [t.title, t.artists, t.duration ? mmss(t.duration) : ""] : [t.title, t.artists, t.album, t.duration ? mmss(t.duration) : ""]))
  const totalOf = (tracks: readonly Track[]) => tracks.reduce((a, t) => a + t.duration, 0)

  /** The list the Media Library shows, its cursor, and what Enter on a row does. */
  function listFor(compact: boolean): { model: ListModel; state: ListState | null; status: string } {
    const playingId = state.remote.track?.id ?? ""
    const cols = compact ? TRACK_COLS.compact : TRACK_COLS.wide
    const p = state.playlist && state.playlist.back === state.tab ? state.playlist : null
    if (p) {
      const tracks = p.data?.tracks ?? []
      return {
        model: { cols, rows: trackRows(tracks, compact), sel: p.list.cursor, play: tracks.findIndex((t) => t.id === playingId), loading: p.loading, empty: p.error ? `Error: ${p.error}` : "No songs", onRow: (i) => (p.list.cursor = i) },
        state: p.list,
        status: p.data ? `${p.data.count || tracks.length} songs · ${mmss(totalOf(tracks))}` : p.title,
      }
    }
    switch (state.tab) {
      case "search": {
        const s = state.search
        return {
          model: {
            cols,
            rows: trackRows(s.results, compact),
            sel: s.list.cursor,
            play: s.results.findIndex((t) => t.id === playingId),
            sort: 0,
            dir: 1,
            loading: s.loading,
            empty: s.submitted ? (s.error ? `Error: ${s.error}` : `No results for "${s.submitted}"`) : "Search songs, albums, artists",
            onRow: (i) => (s.list.cursor = i),
          },
          state: s.list,
          status: s.results.length ? `${s.results.length} songs · ${mmss(totalOf(s.results))}` : "",
        }
      }
      case "home": {
        const h = state.home
        const section = h.sections[h.shelf]
        const items = section?.items ?? []
        const kind = (e: ListEntry) => (e.kind === "song" ? "Song" : e.kind === "album" ? "Album" : "Playlist")
        return {
          model: {
            cols: compact ? [{ l: "#", w: 5, r: true }, { l: "Title", f: 2.4 }, { l: "Artist", f: 1.6 }, { l: "Type", w: 9 }] : [{ l: "#", w: 5, r: true }, { l: "Title", f: 2.4 }, { l: "Artist", f: 1.6 }, { l: "Type", w: 9 }, { l: "Time", w: 7, r: true }],
            rows: items.map((e) => {
              const sub = e.subtitle.split("•")[0]!.trim()
              const time = e.track?.duration ? mmss(e.track.duration) : ""
              return compact ? [e.title, sub, kind(e)] : [e.title, sub, kind(e), time]
            }),
            sel: h.list.cursor,
            play: items.findIndex((e) => e.id === playingId),
            loading: h.loading,
            empty: h.error ? `Error: ${h.error}` : "Nothing here yet",
            onRow: (i) => (h.list.cursor = i),
          },
          state: h.list,
          status: section ? `${items.length} items · ${section.title}` : "",
        }
      }
      case "library": {
        const l = state.library
        return {
          model: {
            cols: [{ l: "#", w: 5, r: true }, { l: "Playlist", f: 3 }, { l: "Songs", w: 7, r: true }],
            rows: l.playlists.map((pl) => [pl.name, pl.count]),
            sel: l.list.cursor,
            play: -1,
            loading: l.loading,
            empty: state.accountKnown && !state.signedIn ? "Sign in to see your library: run ytm login" : l.error ? `Error: ${l.error}` : "No playlists",
            onRow: (i) => (l.list.cursor = i),
          },
          state: l.list,
          status: `${l.playlists.length} playlists`,
        }
      }
      case "taste":
        return {
          model: { cols: [{ l: "#", w: 5, r: true }, { l: "Artist", f: 3 }, { l: "Weight", w: 8, r: true }], rows: state.taste.artists.map((a) => [a.name, String(a.weight)]), sel: state.taste.list.cursor, play: -1, empty: "No taste yet", onRow: (i) => (state.taste.list.cursor = i) },
          state: state.taste.list,
          status: `top ${state.taste.artists.length} artists`,
        }
      case "moods":
        return {
          model: {
            cols: [{ l: "#", w: 5, r: true }, { l: "Mood", f: 2 }, { l: "Energy", w: 8, r: true }, { l: "Vocals", w: 8 }],
            rows: MOOD_TABLE.map((m) => [m[0], m[1], m[2]]),
            sel: state.moods.list.cursor,
            play: MOOD_TABLE.findIndex((m) => m[0] === state.remote.mood),
            agentRow: (i) => MOOD_TABLE[i]![0] === state.remote.mood && state.remote.source === "agent",
            onRow: (i) => (state.moods.list.cursor = i),
          },
          state: state.moods.list,
          status: state.remote.mood ? `mood ${state.remote.mood}` : "10 moods",
        }
      default: {
        const q = state.queue
        return {
          model: { cols, rows: trackRows(q, compact), sel: state.queueList.cursor, play: state.remote.index, agentRow: (i) => q[i]?.by === "agent", empty: "Queue is empty · press a on a song to add it", onRow: (i) => (state.queueList.cursor = i) },
          state: state.queueList,
          // The DJ's reason for the selected row, when it has one.
          status: q[state.queueList.cursor]?.reason ? `▸ ${q[state.queueList.cursor]!.reason}` : `${q.length} tracks · ${mmss(totalOf(q))}`,
        }
      }
    }
  }

  function treeItems(): TreeItem[] {
    const items: TreeItem[] = []
    const plOpen = state.playlist && state.playlist.back === state.tab ? state.playlist : null
    const home = state.tab === "home"
    items.push({ t: "Home", sec: true, open: true, sel: home && !state.home.sections.length, go: () => setTab("home") })
    state.home.sections.forEach((s, i) => items.push({ t: s.title, n: s.items.length, sel: home && state.home.shelf === i, go: () => openSection(i) }))
    items.push({})
    const search = state.tab === "search"
    items.push({ t: "Search", sec: true, open: true, sel: search && !state.search.history.some((h) => h.query === state.search.submitted), go: () => setTab("search") })
    state.search.history.forEach((h) => items.push({ t: h.query, n: h.results.length, sel: search && state.search.submitted === h.query, go: () => showQuery(h.query) }))
    items.push({})
    const library = state.tab === "library"
    items.push({ t: "Library", sec: true, open: true, sel: library && !plOpen, go: () => setTab("library") })
    state.library.playlists.forEach((pl) => items.push({ t: pl.name, n: pl.count, sel: library && plOpen?.id === pl.id, go: () => openPlaylist(pl.id, "playlist", pl.name, pl.thumb, "library") }))
    items.push({})
    items.push({ t: "Queue", sec: true, open: false, n: state.queue.length, sel: state.tab === "queue", go: () => setTab("queue") })
    items.push({})
    items.push({ t: "DJ", sec: true, open: true, agent: state.remote.source === "agent" && !!state.remote.mood })
    items.push({ t: "Mood", mood: state.remote.mood ?? "", sel: state.tab === "moods", go: () => setTab("moods") })
    items.push({ t: "Taste profile", n: state.taste.artists.length || "", sel: state.tab === "taste", go: () => setTab("taste") })
    return items
  }

  function openSection(i: number): void {
    state.tab = "home"
    state.playlist = null
    state.home.shelf = i
    state.home.list.cursor = 0
  }

  function showQuery(query: string): void {
    const h = state.search.history.find((x) => x.query === query)
    state.tab = "search"
    state.playlist = null
    if (!h) return
    state.search.submitted = query
    state.search.value = query
    state.search.cursor = query.length
    state.search.results = h.results
    state.search.list.cursor = 0
  }

  // ── View ──────────────────────────────────────────────────────────────────

  let lastViewAt = performance.now()
  function view(frame: Frame): void {
    const started = performance.now()
    lastFrame = frame
    if (t0 < 0) {
      t0 = started
      wakeIn(160)
    }
    const now = started
    const dt = Math.min(0.05, (now - lastViewAt) / 1000)
    lastViewAt = now
    const W = frame.rect.columns
    const H = frame.rect.rows
    coverCheck()
    if (palette.update(now)) frame.animate()
    if (skin.update(now)) frame.animate()
    const T: Tokens = skin.current
    const st = playState()
    const playing = st === "play"
    // Mini spectrum peaks fall with gravity: their speed grows 2.5 rows/s², reset on a new peak.
    const bands = state.vis?.bands
    for (let i = 0; i < 24; i++) {
      let m = 0
      if (bands) {
        const a = 2 + Math.floor((i * 58) / 24)
        const b = Math.max(a + 1, 2 + Math.floor(((i + 1) * 58) / 24))
        for (let k = a; k < b; k++) m = Math.max(m, bands[k] ?? 0)
      }
      const h = Math.min(1, m * 0.92) * 4
      if (h >= miniPeaks[i]!) {
        miniPeaks[i] = h
        miniSpeed[i] = 0
      } else if (playing) {
        miniSpeed[i]! += 2.5 * dt
        miniPeaks[i] = Math.max(0, miniPeaks[i]! - miniSpeed[i]! * dt)
      }
    }
    if (playing && state.mode === 2) phase += dt * (0.6 + 3.2 * (state.vis?.energy ?? 0))

    const big = W >= 160 && H >= 48
    const shade = !big || state.shade
    const layout = state.full ? "full" : shade ? (state.tab === "now" ? "shadeNp" : "shade") : state.tab === "now" ? "np" : "lib"
    const group = layout === "full" ? "lib" : layout
    if (FOCUS[group] && !FOCUS[group]!.includes(state.focus)) state.focus = layout === "np" || layout === "shadeNp" ? "np" : "ml"
    updateMarquee(dt, layout === "shade" || layout === "shadeNp" ? W - 48 : layout === "np" ? 22 : 23)

    const compact = W - (layout === "lib" ? 57 : 0) < 100
    const lm = listFor(compact)
    const q = state.search
    const lib: LibModel = {
      query: q.focused ? q.value : state.tab === "search" && !(state.playlist && state.playlist.back === "search") ? q.submitted : "",
      typing: q.focused,
      cursor: q.focused ? widthOf(q.value.slice(0, q.cursor)) : 0,
      tree: treeItems(),
      list: lm.model,
      status: lm.status,
      title: "MEDIA LIBRARY",
    }
    const toastNow = state.toast && now < state.toast.until ? state.toast : null
    if (state.toast && !toastNow) state.toast = null
    const u: Ui = {
      c: canvas,
      T,
      now,
      t0,
      st,
      track: state.remote.track,
      position: position(now),
      duration: state.remote.duration || state.remote.track?.duration || 0,
      showRemain: state.showRemain,
      kbps: state.remote.kbps,
      khz: state.remote.khz,
      channels: state.remote.channels,
      volume: state.remote.volume,
      balance: state.remote.eq.balance,
      eq: state.remote.eq,
      eqBand: state.eqBand,
      repeat: state.remote.repeat,
      shuffle: state.remote.shuffle,
      liked: state.remote.liked,
      focus: state.focus,
      marquee: toastNow
        ? { text: toastNow.text, color: toastNow.color === "amber" ? T.amber : toastNow.color === "error" ? T.volHigh : T.lit, off: 0, toast: true }
        : { text: mq.text, color: T.lit, off: mq.off, toast: false },
      agent: { active: state.remote.source === "agent" && !!state.remote.track, mood: state.remote.mood ?? "queue" },
      dj: { on: state.remote.dj, taste: state.taste.artists[0]?.name.toLowerCase() ?? "" },
      vis: state.vis,
      miniPeaks,
      vizMode: state.mode,
      palette: palette.current,
      paletteName: PALETTES[state.palette]!.name,
      phase,
      queue: state.queue,
      index: state.remote.index,
      account: state.account,
      tier: state.remote.tier ?? "unknown",
      lib,
      pressed,
      act: actions,
    }

    canvas.begin(W, H)
    if (W < 80 || H < 24) drawTooSmall(u, W, H)
    else {
      canvas.fill(0, 0, W, H, 0x20, T.ink, T.desk)
      if (layout === "full") drawViz(u, 0, 0, W, H)
      else if (layout === "np") {
        const coverPx = state.remote.track?.thumb ? art.rgba(state.remote.track.thumb, 46) : null
        drawArt(u, 0, 0, coverPx)
        drawNP(u, 50, 0, W - 50)
        drawViz(u, 0, 28, W - 56, H - 28)
        drawPL(u, W - 56, 28, 56, H - 28, queueModel())
      } else if (layout === "lib") {
        drawMain(u, 0, 0)
        drawEQ(u, 0, 16)
        drawViz(u, 0, 29, 56, H - 29)
        drawML(u, 57, 0, W - 57, H)
        suggestions(u, 60, 4)
      } else {
        drawShade(u, 0, 0, W)
        if (layout === "shadeNp") drawCompactNP(u, 0, 1, W, H - 1)
        else {
          drawML(u, 0, 1, W, H - 1)
          suggestions(u, 3, 5)
        }
      }
      canvas.noClip()
      canvas.grain(T.metal, T.grain)
    }
    canvas.flush(frame)

    // What moves next: the visualizer loop at ≤ 60 fps while playing; else a 2 Hz blink while
    // paused or typing; a press or the toast's end; nothing at all when idle.
    const vizShown = layout === "lib" || layout === "np" || layout === "full"
    visWanted = playing ? { count: 64, points: state.mode === 1 && vizShown ? 2 * 104 : 0 } : null
    if (visWanted) visLoop()
    else if (st === "pause" || state.search.focused) wakeIn(500 - (now % 500) + 2)
    for (const at of pressed.values()) if (now - at < 120) wakeIn(121 - (now - at))
    if (toastNow) wakeIn(toastNow.until - now + 5)

    frameCount++
    const end = performance.now()
    frameTimes.push(end - started)
    frameStamps.push(end)
    if (frameTimes.length > 4000) {
      frameTimes.splice(0, frameTimes.length - 4000)
      frameStamps.splice(0, frameStamps.length - 4000)
    }
  }

  function queueModel(): ListModel {
    const q = state.queue
    return {
      cols: [{ l: "#", w: 5, r: true }, { l: "Artist - Title", f: 1 }, { l: "Time", w: 6, r: true }],
      rows: q.map((t) => [`${(t.artists.split(",")[0] ?? "").trim()} - ${t.title}`, t.duration ? mmss(t.duration) : ""]),
      play: state.remote.index,
      sel: state.focus === "pl" ? state.queueList.cursor : -1,
      agentRow: (i) => q[i]?.by === "agent",
      empty: "Queue is empty",
      onRow: (i) => (state.queueList.cursor = i),
    }
  }

  /** The suggestions under the search field while typing. */
  function suggestions(u: Ui, x: number, y: number): void {
    const s = state.search
    if (!s.focused || !s.sugOpen || !s.suggestions.length) return
    const { c, T } = u
    c.noClip()
    const w = 44
    s.suggestions.forEach((item, i) => {
      const on = i === s.sugIndex
      const bg = on ? T.select : i % 2 ? T.zebra : T.lcd
      c.fill(x, y + i, w, 1, 0x20, T.lit2, bg)
      c.put(x + 2, y + i, fit(item, w - 3), on ? T.white : T.lit2, bg)
      c.cell(x - 1, y + i, 0x2595, T.shadow, T.metal)
      c.cell(x + w, y + i, 0x258f, T.hi, T.metal)
    })
    for (let i = x; i < x + w; i++) c.cell(i, y + s.suggestions.length, 0x2594, T.hi, T.metal)
  }

  // ── Actions (keys and clicks) ─────────────────────────────────────────────

  const actions: Actions = {
    toggleRemain: () => {
      state.showRemain = !state.showRemain
      redraw()
    },
    play: () => {
      if (playState() !== "play") act("resume")
    },
    pause: () => act("toggle"),
    stop: () => act("pause").then(() => act("seek", { seconds: 0 })),
    next: () => act("next"),
    prev: () => act("prev"),
    seek: (seconds) => act("seek", { seconds }),
    volume: (level) => setVolume(level),
    balance: (value) => setBalance(value),
    shuffle: () => act("shuffle", { on: !state.remote.shuffle }).then(() => toast(state.remote.shuffle ? "SHUFFLE OFF" : "SHUFFLE ON", "lit")),
    repeat: () => act("repeat", { on: !state.remote.repeat }).then(() => toast(state.remote.repeat ? "REPEAT OFF" : "REPEAT ON", "lit")),
    like: () =>
      call<{ liked: boolean }>("like", {})
        .then((r) => toast(r.liked ? "★ IN LIKED SONGS" : "REMOVED FROM LIKED SONGS", "lit"))
        .catch((error) => toast(`✕ ${shortError(error).toUpperCase()}`, "error")),
    eqOn: () => eqSet({ on: !state.remote.eq.on }, state.remote.eq.on ? "EQ OFF" : "EQ ON"),
    eqAuto: () => eqSet({ auto: !state.remote.eq.auto }, state.remote.eq.auto ? "EQ AUTO OFF" : "EQ AUTO ON"),
    eqPreset: () => {
      const names = PRESET_NAMES
      const at = names.indexOf(state.remote.eq.preset)
      const next = names[(at + 1) % names.length]!
      eqSet({ preset: next }, `PRESET: ${next.toUpperCase()}`)
    },
    eqBand: (band, db) => {
      const gains = state.remote.eq.gains.slice()
      gains[band] = db
      state.eqBand = band
      eqSet({ gains })
    },
    vizMode: (m) => {
      state.mode = m
      saveState({ mode: m })
      redraw()
    },
    palette: () => {
      state.palettePicked = true
      setPalette((state.palette + 1) % PALETTES.length)
      toast(`PALETTE: ${PALETTES[state.palette]!.name.toUpperCase()}`, "lit")
    },
    search: () => {
      focusSearch()
      redraw()
    },
    libPlay: () => enter(),
    libQueue: () => queueSelected(),
    libRadio: () => {
      const t = selectedTrack()
      if (t) playNow(t)
    },
  }

  // ── Keys ──────────────────────────────────────────────────────────────────

  function setTab(tab: Tab): void {
    state.tab = tab
    state.playlist = state.playlist && state.playlist.back === tab ? state.playlist : null
    if (tab !== "search") state.search.focused = false
    if (tab === "library") loadLibrary()
    if (tab === "now") state.focus = "np"
    else if (state.focus === "np" || state.focus === "art" || state.focus === "pl") state.focus = "ml"
    if (tab === "queue") state.queueList.cursor = Math.max(0, Math.min(state.queue.length - 1, state.remote.index))
  }

  function focusSearch(): void {
    if (state.tab === "now") setTab("search")
    state.tab = state.tab === "queue" || state.tab === "taste" || state.tab === "moods" ? "search" : state.tab
    state.search.focused = true
    state.search.sugOpen = false
    state.search.value = state.search.submitted
    state.search.cursor = state.search.value.length
    state.focus = "ml"
  }

  function close(): void {
    dispose()
    options.onQuit?.()
  }

  let drag: { fn: (x: number, y: number, phase: "down" | "move" | "up") => void } | null = null
  function mouse(key: Key): boolean {
    const m = key.mouse
    if (!m) return false
    if (m.action === "press" && m.button === "left") {
      const hit = canvas.hits.slice().reverse().find((h) => m.x >= h.x && m.x < h.x + h.w && m.y >= h.y && m.y < h.y + h.h)
      if (hit) {
        hit.fn(m.x, m.y, "down")
        if (hit.drag) drag = hit
      }
      return true
    }
    if (m.action === "drag" && drag) {
      drag.fn(m.x, m.y, "move")
      return true
    }
    if (m.action === "release" && drag) {
      drag.fn(m.x, m.y, "up")
      drag = null
      return true
    }
    return m.action === "scroll-up" || m.action === "scroll-down" ? listKeys({ ...key, name: m.action === "scroll-up" ? "up" : "down" }) : false
  }

  function keys(key: Key, frame: Frame): boolean {
    if (key.event === "release") return false
    if (key.name === "mouse") return mouse(key)
    if (matchesShortcut(key, "ctrl+c")) {
      close()
      return true
    }
    const W = frame.rect.columns
    const H = frame.rect.rows
    const big = W >= 160 && H >= 48
    if (key.name === "tab" && !key.ctrl && !key.alt) {
      const shade = !big || state.shade
      const group = state.full ? "lib" : shade ? (state.tab === "now" ? "shadeNp" : "shade") : state.tab === "now" ? "np" : "lib"
      const order = FOCUS[group]!
      const at = Math.max(0, order.indexOf(state.focus))
      state.focus = order[(at + (key.shift ? order.length - 1 : 1)) % order.length]!
      state.search.focused = false
      return true
    }
    if (state.search.focused && !state.full) return inputKeys(key)
    const ch = key.name === "char" && !key.ctrl && !key.alt ? key.text : ""
    if (state.full && (key.name === "escape" || ch === "f")) {
      state.full = false
      return true
    }
    switch (ch) {
      case "q":
        close()
        return true
      case "Q":
        call("stop").finally(close)
        return true
      case "f":
        state.full = !state.full
        return true
      case "s": {
        state.skin = (state.skin + 1) % SKINS.length
        saveState({ skin: state.skin })
        applySkin(true)
        toast(`SKIN: ${SKINS[state.skin]!.toUpperCase()}`, "lit")
        return true
      }
      case "t":
        state.showRemain = !state.showRemain
        return true
      case "w":
        if (big) state.shade = !state.shade
        return true
      case "v":
        actions.vizMode((state.mode + 1) % MODES.length)
        return true
      case "c":
        actions.palette()
        return true
      case "A":
        state.auto = !state.auto
        toast(`AUTO PALETTE ${state.auto ? "ON" : "OFF"}`, "lit")
        return true
      case "e":
        actions.eqOn()
        return true
      case "l":
        actions.like()
        return true
      case "r":
        actions.repeat()
        return true
      case "h":
        actions.shuffle()
        return true
      case "[":
        setBalance(state.remote.eq.balance - 0.1)
        return true
      case "]":
        setBalance(state.remote.eq.balance + 0.1)
        return true
      case " ":
        act("toggle")
        return true
      case "n":
        act("next")
        return true
      case "p":
        act("prev")
        return true
      case "+":
      case "=":
        setVolume(state.remote.volume + 5)
        return true
      case "-":
        setVolume(state.remote.volume - 5)
        return true
      case "/":
        focusSearch()
        return true
    }
    if (VIEW_KEYS[ch]) {
      const tab = VIEW_KEYS[ch]!
      setTab(state.tab === "now" && tab === "now" ? "search" : tab)
      return true
    }
    return focusKeys(key, ch)
  }

  function inputKeys(key: Key): boolean {
    const s = state.search
    if (key.name === "enter") {
      runSearch(s.sugOpen && s.sugIndex >= 0 ? (s.suggestions[s.sugIndex] ?? s.value) : s.value)
      return true
    }
    if (key.name === "escape") {
      if (s.sugOpen) s.sugOpen = false
      else s.focused = false
      return true
    }
    if (key.name === "down" || key.name === "up") {
      if (s.sugOpen && s.suggestions.length) {
        const n = s.suggestions.length
        s.sugIndex = key.name === "down" ? Math.min(n - 1, s.sugIndex + 1) : Math.max(-1, s.sugIndex - 1)
      } else if (key.name === "down" && s.results.length) s.focused = false
      return true
    }
    const edited = editing.edit({ value: s.value, cursor: s.cursor }, key)
    if (!edited) return false
    const changed = edited.value !== s.value
    s.value = edited.value
    s.cursor = edited.cursor
    if (changed) scheduleSuggestions()
    return true
  }

  /** The list the keys move in now, and its rows. */
  function currentList(): { list: ListState; count: number; track: (i: number) => Track | undefined } | null {
    if (state.focus === "pl") return { list: state.queueList, count: state.queue.length, track: (i) => state.queue[i] }
    const p = state.playlist && state.playlist.back === state.tab ? state.playlist : null
    if (p) return { list: p.list, count: p.data?.tracks.length ?? 0, track: (i) => p.data?.tracks[i] }
    switch (state.tab) {
      case "search":
        return { list: state.search.list, count: state.search.results.length, track: (i) => state.search.results[i] }
      case "home": {
        const items = state.home.sections[state.home.shelf]?.items ?? []
        return { list: state.home.list, count: items.length, track: (i) => items[i]?.track }
      }
      case "library":
        return { list: state.library.list, count: state.library.playlists.length, track: () => undefined }
      case "queue":
        return { list: state.queueList, count: state.queue.length, track: (i) => state.queue[i] }
      case "taste":
        return { list: state.taste.list, count: state.taste.artists.length, track: () => undefined }
      case "moods":
        return { list: state.moods.list, count: MOOD_TABLE.length, track: () => undefined }
      default:
        return null
    }
  }

  function listKeys(key: Key): boolean {
    const cur = currentList()
    if (!cur || !cur.count) return false
    const page = 10
    let next = cur.list.cursor
    if (key.name === "down") next++
    else if (key.name === "up") next--
    else if (key.name === "pagedown") next += page
    else if (key.name === "pageup") next -= page
    else if (key.name === "home") next = 0
    else if (key.name === "end") next = cur.count - 1
    else return false
    cur.list.cursor = Math.max(0, Math.min(cur.count - 1, next))
    prefetchSoon(cur.track(cur.list.cursor))
    return true
  }

  function selectedTrack(): Track | undefined {
    const cur = currentList()
    return cur?.track(cur.list.cursor)
  }

  function queueSelected(): void {
    const t = selectedTrack()
    if (t) append(t)
  }

  function enter(): void {
    if (state.focus === "pl" || state.tab === "queue") {
      if (state.queue[state.queueList.cursor]) act("queue.jump", { index: state.queueList.cursor })
      return
    }
    const p = state.playlist && state.playlist.back === state.tab ? state.playlist : null
    if (p) {
      const tracks = p.data?.tracks ?? []
      if (tracks[p.list.cursor]) playFrom(tracks, p.list.cursor)
      return
    }
    switch (state.tab) {
      case "search": {
        const t = state.search.results[state.search.list.cursor]
        if (t) playNow(t)
        return
      }
      case "home": {
        const e = state.home.sections[state.home.shelf]?.items[state.home.list.cursor]
        if (!e) return
        if (e.kind === "song" && e.track) playNow(e.track)
        else openPlaylist(e.id, e.kind === "album" ? "album" : "playlist", e.title, e.thumb, "home")
        return
      }
      case "library": {
        const pl = state.library.playlists[state.library.list.cursor]
        if (pl) openPlaylist(pl.id, "playlist", pl.name, pl.thumb, "library")
        return
      }
      case "taste": {
        const a = state.taste.artists[state.taste.list.cursor]
        if (a) runSearch(a.name)
        return
      }
      case "moods": {
        const m = MOOD_TABLE[state.moods.list.cursor]
        if (m)
          call("mood.set", { mood: m[0], reason: "picked in the player", when: "next" })
            .then(() => toast(`MOOD ▸ ${m[0].toUpperCase()}`, "lit"))
            .catch((error) => toast(`✕ ${shortError(error).toUpperCase()}`, "error"))
        return
      }
    }
  }

  function treeKeys(key: Key): boolean {
    const items = treeItems().filter((it) => it.go)
    if (!items.length) return false
    const at = Math.max(0, items.findIndex((it) => it.sel))
    if (key.name === "down" || key.name === "up") {
      items[Math.max(0, Math.min(items.length - 1, at + (key.name === "down" ? 1 : -1)))]!.go!()
      return true
    }
    if (key.name === "enter" || key.name === "right") {
      state.focus = "ml"
      return true
    }
    return false
  }

  function focusKeys(key: Key, ch: string): boolean {
    switch (state.focus) {
      case "eq": {
        if (key.name === "left" || key.name === "right") {
          state.eqBand = Math.max(0, Math.min(10, state.eqBand + (key.name === "left" ? -1 : 1)))
          return true
        }
        if (key.name === "up" || key.name === "down") {
          eqSet({ band: state.eqBand, delta: key.name === "up" ? 1 : -1 })
          return true
        }
        if (key.name === "enter") {
          actions.eqPreset()
          return true
        }
        if (ch === "o") {
          actions.eqOn()
          return true
        }
        if (ch === "u") {
          actions.eqAuto()
          return true
        }
        return false
      }
      case "viz":
        if (key.name === "left" || key.name === "right" || key.name === "enter") {
          actions.vizMode((state.mode + (key.name === "left" ? MODES.length - 1 : 1)) % MODES.length)
          return true
        }
        return false
      case "tree":
        return treeKeys(key)
      case "ml":
      case "pl": {
        if (listKeys(key)) return true
        if (key.name === "enter") {
          enter()
          return true
        }
        if (ch === "a") {
          queueSelected()
          return true
        }
        if (ch === "d" && (state.tab === "queue" || state.focus === "pl") && state.queue.length) {
          act("queue.remove", { index: state.queueList.cursor })
          state.queueList.cursor = Math.max(0, Math.min(state.queueList.cursor, state.queue.length - 2))
          return true
        }
        if ((key.name === "escape" || key.name === "backspace") && state.playlist && state.playlist.back === state.tab) {
          state.playlist = null
          return true
        }
        if (key.name === "escape" && state.tab === "search" && state.search.submitted) {
          state.search.submitted = ""
          state.search.results = []
          state.search.value = ""
          return true
        }
        break
      }
    }
    // Main, shade, Now Playing: ←/→ seek, ↑/↓ volume.
    if (key.name === "left" || key.name === "right") {
      seekBy(key.name === "left" ? -5 : 5)
      return true
    }
    if ((key.name === "up" || key.name === "down") && ["main", "shade", "np", "art"].includes(state.focus)) {
      setVolume(state.remote.volume + (key.name === "up" ? 5 : -5))
      return true
    }
    return false
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    clearImmediate(boot)
    clearTimeout(suggestTimer)
    clearTimeout(prefetchTimer)
    clearTimeout(topPrefetch)
    clearTimeout(toastTimer)
    visWanted = null
    if (visTimer) clearTimeout(visTimer)
    if (wake) clearTimeout(wake)
    clientPromise
      ?.then((c) => {
        c.onClose = null
        c.close()
      })
      .catch(() => undefined)
  }

  applySkin(false)
  return { options: { view, keys, mouse: true }, state, frameTimes, frames: () => frameCount, frameStamps, client, dispose }
}

const PRESET_NAMES = ["Flat", "Electronic", "Rock", "Pop", "Dance", "Club", "Classical", "Full Bass", "Full Treble", "Vocal", "Soft"]
const MOOD_TABLE: [string, string, string][] = [
  ["focus", "0.50", "low"],
  ["deep-work", "0.55", "no"],
  ["debugging", "0.30", "no"],
  ["refactor", "0.40", "no"],
  ["writing", "0.35", "low"],
  ["shipping", "0.75", "yes"],
  ["celebrate", "0.90", "yes"],
  ["late-night", "0.35", "low"],
  ["incident", "0.15", "no"],
  ["break", "0.70", "yes"],
]

export function shortError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  const line = message.split("\n")[0] ?? message
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network/i.test(line)) return "network unavailable"
  return line.length > 60 ? line.slice(0, 59) + "…" : line
}

/** Runs the player UI until q (closes the UI; music keeps playing) or Q (stops it). */
export async function start(): Promise<number> {
  let app: ReturnType<typeof runApp> | null = null
  const ytm = createYtm({ onQuit: () => app?.exit(0) })
  app = runApp(ytm.options)
  const end = () => {
    ytm.dispose()
    app?.exit(0)
  }
  process.once("SIGTERM", end)
  process.once("SIGHUP", end)
  return app.done()
}
