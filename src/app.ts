import { type AppOptions, createTextEditing, type Frame, type Key, matchesShortcut, runApp, widthOf } from "tui"
import { Art } from "./art.ts"
import { Client } from "./client.ts"
import { EQ_DEFAULT, type EqState, loadState, saveState } from "./config.ts"
import { Canvas, fit, type Region } from "./ui/canvas.ts"
import { getLang, isLang, setLang, type StringId, t as msg } from "./i18n/index.ts"
import { coverInfo, type CoverInfo, SkinFade, SKINS, skinTokens, type Tokens } from "./ui/skin.ts"
import { copyToSystem, parseLink, readClipboard } from "./clipboard.ts"
import { loadUi, saveUi } from "./ui/settings.ts"
import { PRESETS } from "./eq.ts"
import { LAYOUTS, type LayoutName, type LayoutRow, pickRow, type SizeClass } from "./ui/layout.ts"
import { type Tile, tile, type Tiling, type WinId, WINDOWS, WIN_IDS, type WmConfig } from "./ui/wm.ts"
import {
  type Actions,
  artDecodeSize,
  artSide,
  CLOCK3_W,
  drawArt,
  drawCompactNP,
  drawEQ,
  drawMain,
  drawMenu,
  drawMicro,
  drawMini,
  drawML,
  drawNano,
  drawNP,
  drawPL,
  drawSearchRow,
  drawShade,
  drawSmallList,
  drawTabs,
  drawTooSmall,
  drawUpNextWin,
  drawViz,
  drawWinTabs,
  drawEqShade,
  drawPLShade,
  type LibModel,
  type ListModel,
  type MenuItem,
  type MenuModel,
  microPlan,
  mmss,
  MQ_SEP,
  shadeMarquee,
  SHADE_TITLE_ONLY,
  type TreeItem,
  type Ui,
} from "./ui/windows.ts"
import { ALBUM_FALLBACK, albumStops, MODES, Palette, PALETTES, ramp, type VisFrame } from "./vis.ts"
import type { HomeSection, ListEntry, PlaylistSummary, PlaylistView, Track } from "./ytmusic.ts"

/** The views: the four Media Library views, Now Playing, and the DJ's taste and moods. */
export type Tab = "home" | "search" | "library" | "queue" | "now" | "taste" | "moods"

const VIEW_KEYS: Record<string, Tab> = { "1": "home", "2": "search", "3": "library", "4": "queue", "5": "now" }
/**
 * The windows per size class, as settings.ts keeps panels (state.json `ui.panels`): class → window →
 * shown, and `<window>.shade` → collapsed.
 */
function windowsFromPanels(panels: Record<string, Record<string, boolean>>): State["windows"] {
  const out: State["windows"] = {}
  for (const cls of ["large", "medium", "small"] as const) {
    const p = panels[cls]
    if (!p) continue
    out[cls] = { visible: WIN_IDS.filter((id) => p[id]), shaded: WIN_IDS.filter((id) => p[`${id}.shade`]) }
  }
  return out
}
function panelsFromWindows(windows: State["windows"]): Record<string, Record<string, boolean>> {
  const out: Record<string, Record<string, boolean>> = {}
  for (const [cls, w] of Object.entries(windows)) {
    if (!w) continue
    const p: Record<string, boolean> = {}
    for (const id of WIN_IDS) {
      p[id] = w.visible.includes(id)
      if (w.shaded.includes(id)) p[`${id}.shade`] = true
    }
    out[cls] = p
  }
  return out
}

/** The wm row of each size class: its defaults also apply to the fixed tiny layouts. */
const LAYOUTS_FOR_CLASS: Partial<Record<SizeClass, LayoutRow>> = Object.fromEntries(LAYOUTS.filter((l) => l.wm).map((l) => [l.sizeClass, l]))
const TOAST_MS = 1500
const QUEUED_MS = 2500
const ERROR_MS = 3000
const FLASH_MS = 600
const UNDO_MS = 5000
const DOUBLE_MS = 400

interface ListState {
  cursor: number
  /** The first row shown, after the wheel moved it; undefined: the cursor decides. */
  top?: number
  /** The first row shown and the rows that fit, at the last frame. */
  shown?: number
  vis?: number
}

/** What the screen shows: the layout row, its tiling, and the windows Tab cycles through. */
interface Scene {
  row: LayoutRow
  layout: LayoutName
  tiling: Tiling | null
  focus: string[]
}

interface PlaylistState {
  id: string
  kind: "playlist" | "album" | "artist"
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
  mode: number
  palette: number
  palettePicked: boolean
  auto: boolean
  vis: VisFrame | null
  toast: { text: string; short?: string; color: "lit" | "amber" | "error"; until: number } | null
  /** `b` flips the tree's default (shown from 90 cols) in the medium layout. */
  treeFlip: boolean
  /** Tree sections collapsed with their ▾. */
  collapsed: Set<string>
  /** The context menu, while open. */
  menu: MenuModel | null
  /** Rows flashing after a queue add: track id or `q:<index>` → when. */
  flashes: Map<string, number>
  /** The last add, for `u`. */
  lastAdd: { ids: string[]; at: number; title: string } | null
  /** A seek bar under the mouse: the position it shows. */
  seekDrag: number | null
  /** The windows the user picked, per size class (saved). */
  windows: Partial<Record<SizeClass, { visible: WinId[]; shaded: WinId[] }>>
  /** When each window was last toggled on. */
  recency: Partial<Record<WinId, number>>
  /** The maximized window (F; f for the Visualization). */
  wmFull: WinId | null
  /** The selected tab when the windows don't fit. */
  wmTab: WinId | null
}

export interface Ytm {
  options: AppOptions
  state: State
  /** How long each view took, in ms, newest last (up to 4000). */
  frameTimes: number[]
  /** The CPU time each view took on the UI thread, in ms (what the frame cost, without the OS's preemption). */
  frameCpu: number[]
  /** How many views were drawn in all. */
  frames: () => number
  /** performance.now() of each view, newest last (up to 4000). */
  frameStamps: number[]
  client: () => Promise<Client>
  dispose: () => void
  /** For tests: what the last frame drew. */
  debug: { layout: () => string; tiling: () => Tiling | null; regions: () => Region[]; menu: () => MenuModel | null; menuBox: () => { x: number; y: number; w: number; h: number } | null }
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
  setLang(loadUi().lang)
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
    mode: saved.mode,
    palette: 0,
    palettePicked: false,
    auto: true,
    vis: null,
    toast: null,
    treeFlip: false,
    collapsed: new Set(),
    menu: null,
    flashes: new Map(),
    lastAdd: null,
    seekDrag: null,
    windows: windowsFromPanels(loadUi().panels),
    recency: {},
    wmFull: null,
    wmTab: null,
  }

  let lastFrame: Frame | null = null
  const redraw = () => lastFrame?.redraw()
  const editing = createTextEditing()
  const art = new Art(redraw)
  const frameTimes: number[] = []
  const frameCpu: number[] = []
  const threadCpu = () => {
    const u = process.threadCpuUsage()
    return (u.user + u.system) / 1000
  }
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
        toast(msg("c.toast.lost"), "error")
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
  const act = (method: string, params: Record<string, unknown> = {}) => call(method, params).catch((error) => toast(msg("c.toast.error", { a: shortError(error).toUpperCase() }), "error"))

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
        toast(msg("c.toast.agent", { a: data.mood }), "amber")
        break
      case "error":
        toast(msg("c.toast.error", { a: String(data.message).replace(/^Error:\s*/, "").toUpperCase() }), "error")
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
        toast(msg("c.toast.error", { a: shortError(error).toUpperCase() }), "error")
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
        toast(msg("c.toast.error", { a: s.error.toUpperCase() }), "error")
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
        toast(msg("c.toast.error", { a: view.error.toUpperCase() }), "error")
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
    call<QueueAdd>("queue.add", { track })
      .then((r) => queued(r, [track.id], track.title))
      .catch((error) => toast(msg("c.toast.error", { a: shortError(error).toUpperCase() }), "error"))
  }

  let toastTimer: NodeJS.Timeout | undefined
  function toast(message: string, color: "lit" | "amber" | "error", duration?: number, short?: string): void {
    const ms = duration ?? (color === "error" ? ERROR_MS : TOAST_MS)
    state.toast = { text: message, short, color, until: performance.now() + ms }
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
    toast(msg("c.toast.vol", { a: v }), "lit")
  }

  function setBalance(value: number): void {
    const b = Math.max(-1, Math.min(1, Math.round(value * 10) / 10))
    state.remote.eq = { ...state.remote.eq, balance: b }
    act("eq.set", { balance: b })
    toast(b === 0 ? msg("c.toast.balCenter") : msg("c.toast.bal", { a: (b < 0 ? "L" : "R") + Math.round(Math.abs(b) * 100) }), "lit")
  }

  function seekBy(seconds: number): void {
    if (!state.remote.track) return
    const to = Math.max(0, Math.min(state.remote.duration || 0, position() + seconds))
    act("seek", { seconds, relative: true })
    toast(msg("c.toast.seek", { a: mmss(to), b: mmss(state.remote.duration) }), "lit")
  }

  function eqSet(params: Record<string, unknown>, label?: string): void {
    call<EqState>("eq.set", params)
      .then((eq) => {
        state.remote.eq = eq
        if (label) toast(label, "lit")
        redraw()
      })
      .catch((error) => toast(msg("c.toast.error", { a: shortError(error).toUpperCase() }), "error"))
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
    if (state.skin === ALBUM_SKIN) applySkin(true)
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

  /** The cover's colors for the Album skin: computed off the frame (a few ms), undefined until then. */
  function coverOf(thumb: string): CoverInfo | null | undefined {
    if (!thumb) return null
    if (covers.has(thumb)) return covers.get(thumb)!
    const pixels = art.rgba(thumb, 46)
    if (!pixels) return undefined
    offFrame(`cover:${thumb}`, () => {
      covers.set(thumb, coverInfo(pixels))
      redraw()
    })
    return undefined
  }
  /** Runs `job` once, after the current frame (work that would make a frame miss its budget). */
  const offFrameJobs = new Set<string>()
  function offFrame(key: string, job: () => void): void {
    if (offFrameJobs.has(key)) return
    offFrameJobs.add(key)
    setImmediate(() => {
      offFrameJobs.delete(key)
      if (!disposed) job()
    })
  }

  function applySkin(crossfade: boolean): void {
    const name = SKINS[state.skin]!
    const cover = name === SKINS[ALBUM_SKIN] ? (coverOf(state.remote.track?.thumb ?? "") ?? null) : null
    skinCover = cover
    const target = skinTokens(name, cover)
    if (crossfade) skin.set(target, performance.now())
    else skin.set(target, -1e9)
    redraw()
  }

  /** Album's palette and skin once the cover's pixels are in. */
  function coverCheck(): void {
    if (albumPending && state.palette === 0) {
      const thumb = albumPending
      const pixels = art.rgba(thumb, 64)
      // The album palette (~10 ms) is built after the frame, never inside it.
      if (pixels)
        offFrame(`ramp:${thumb}`, () => {
          const built = ramp(albumStops(pixels))
          albumRamps.set(thumb, built)
          if (albumPending === thumb) {
            albumPending = ""
            palette.set(built, performance.now())
          }
          redraw()
        })
    }
    if (state.skin === ALBUM_SKIN && !skinCover && state.remote.track?.thumb) {
      const info = coverOf(state.remote.track.thumb)
      if (info) applySkin(true)
    }
  }

  // ── Marquee: 7 chars/s, a 1.2 s hold whenever its start reaches the left edge ──

  interface Mq {
    off: number
    acc: number
    hold: number
    text: string
  }
  const mq: Mq = { off: 0, acc: 0, hold: 1.2, text: "" }
  const mqTitle: Mq = { off: 0, acc: 0, hold: 1.2, text: "" }
  function marqueeText(): string {
    const t = state.remote.track
    if (!t) return state.connected ? msg("c.mq.idle") : msg("c.mq.connecting")
    const artist = (t.artists.split(",")[0] ?? "").trim()
    return (artist ? artist + " - " : "") + t.title + (t.duration ? " (" + mmss(t.duration) + ")" : "")
  }
  const titleText = () => state.remote.track?.title ?? (state.connected ? msg("c.mq.nothing") : msg("c.mq.connecting"))
  /** Scrolls `m` at 7 chars/s while playing and the text doesn't fit; a 1.2 s hold at its start. */
  function updateMarquee(m: Mq, text: string, dt: number, width: number): void {
    if (text !== m.text) {
      m.text = text
      m.off = 0
      m.hold = 1.2
      m.acc = 0
    }
    if (playState() !== "play" || widthOf(text) <= width) return
    const L = Array.from(text + MQ_SEP).length
    if (m.hold > 0) {
      m.hold -= dt
      return
    }
    m.acc += dt * 7
    while (m.acc >= 1) {
      m.acc -= 1
      m.off++
      if (m.off >= L) {
        m.off = 0
        m.hold = 1.2
        m.acc = 0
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

  const TRACK_COLS = { wide: [{ l: "#", w: 5, r: true }, { l: "c.col.title", f: 2.7 }, { l: "c.col.artist", f: 1.5 }, { l: "c.col.album", f: 1.9 }, { l: "c.col.time", w: 7, r: true }], compact: [{ l: "#", w: 5, r: true }, { l: "c.col.title", f: 2.6 }, { l: "c.col.artist", f: 1.4 }, { l: "c.col.time", w: 7, r: true }] }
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
        model: { cols, rows: trackRows(tracks, compact), sel: p.list.cursor, play: tracks.findIndex((t) => t.id === playingId), loading: p.loading, empty: p.error ? msg("c.error", { a: p.error }) : msg("c.empty.songs"), onRow: (i) => (p.list.cursor = i) },
        state: p.list,
        status: p.data ? msg("c.status.songs", { a: p.data.count || tracks.length, b: mmss(totalOf(tracks)) }) : p.title,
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
            empty: s.submitted ? (s.error ? msg("c.error", { a: s.error }) : msg("c.empty.noResults", { a: s.submitted })) : msg("c.search.placeholder"),
            onRow: (i) => (s.list.cursor = i),
          },
          state: s.list,
          status: s.results.length ? msg("c.status.songs", { a: s.results.length, b: mmss(totalOf(s.results)) }) : "",
        }
      }
      case "home": {
        const h = state.home
        const section = h.sections[h.shelf]
        const items = section?.items ?? []
        const kind = (e: ListEntry) => msg(e.kind === "song" ? "c.kind.song" : e.kind === "album" ? "c.kind.album" : "c.kind.playlist")
        return {
          model: {
            cols: compact ? [{ l: "#", w: 5, r: true }, { l: "c.col.title", f: 2.4 }, { l: "c.col.artist", f: 1.6 }, { l: "c.col.type", w: 10 }] : [{ l: "#", w: 5, r: true }, { l: "c.col.title", f: 2.4 }, { l: "c.col.artist", f: 1.6 }, { l: "c.col.type", w: 10 }, { l: "c.col.time", w: 9, r: true }],
            rows: items.map((e) => {
              const sub = e.subtitle.split("•")[0]!.trim()
              const time = e.track?.duration ? mmss(e.track.duration) : ""
              return compact ? [e.title, sub, kind(e)] : [e.title, sub, kind(e), time]
            }),
            sel: h.list.cursor,
            play: items.findIndex((e) => e.id === playingId),
            loading: h.loading,
            empty: h.error ? msg("c.error", { a: h.error }) : msg("c.empty.home"),
            onRow: (i) => (h.list.cursor = i),
          },
          state: h.list,
          status: section ? msg("c.status.items", { a: items.length, b: section.title }) : "",
        }
      }
      case "library": {
        const l = state.library
        return {
          model: {
            cols: [{ l: "#", w: 5, r: true }, { l: "c.col.playlist", f: 3 }, { l: "c.col.songs", w: 11, r: true }],
            rows: l.playlists.map((pl) => [pl.name, pl.count]),
            sel: l.list.cursor,
            play: -1,
            loading: l.loading,
            empty: state.accountKnown && !state.signedIn ? msg("c.empty.signin") : l.error ? msg("c.error", { a: l.error }) : msg("c.empty.playlists"),
            onRow: (i) => (l.list.cursor = i),
          },
          state: l.list,
          status: msg("c.status.playlists", { a: l.playlists.length }),
        }
      }
      case "taste":
        return {
          model: { cols: [{ l: "#", w: 5, r: true }, { l: "c.col.artist", f: 3 }, { l: "c.col.weight", w: 8, r: true }], rows: state.taste.artists.map((a) => [a.name, String(a.weight)]), sel: state.taste.list.cursor, play: -1, empty: msg("c.empty.taste") },
          state: state.taste.list,
          status: msg("c.status.taste", { a: state.taste.artists.length }),
        }
      case "moods":
        return {
          model: {
            cols: [{ l: "#", w: 5, r: true }, { l: "c.col.mood", f: 2 }, { l: "c.col.energy", w: 9, r: true }, { l: "c.col.vocals", w: 8 }],
            rows: MOOD_TABLE.map((m) => [m[0], m[1], m[2]]),
            sel: state.moods.list.cursor,
            play: MOOD_TABLE.findIndex((m) => m[0] === state.remote.mood),
            agentRow: (i) => MOOD_TABLE[i]![0] === state.remote.mood && state.remote.source === "agent",
            onRow: (i) => (state.moods.list.cursor = i),
          },
          state: state.moods.list,
          status: state.remote.mood ? msg("c.status.mood", { a: state.remote.mood }) : msg("c.status.moods"),
        }
      default: {
        const q = state.queue
        return {
          model: { cols, rows: trackRows(q, compact), sel: state.queueList.cursor, play: state.remote.index, agentRow: (i) => q[i]?.by === "agent", empty: msg("c.empty.queue") },
          state: state.queueList,
          // The DJ's reason for the selected row, when it has one.
          status: q[state.queueList.cursor]?.reason ? "▸ " + q[state.queueList.cursor]!.reason : msg("c.status.tracks", { a: q.length, b: mmss(totalOf(q)) }),
        }
      }
    }
  }

  function treeItems(): TreeItem[] {
    const items: TreeItem[] = []
    const plOpen = state.playlist && state.playlist.back === state.tab ? state.playlist : null
    const c = state.collapsed
    // A section's ▾ / ▸ collapses or expands its children.
    const section = (key: string, label: string, sel: boolean, go: () => void, extra: Partial<TreeItem> = {}): void => {
      items.push({ t: label, sec: true, open: !c.has(key), sel, go, toggle: () => (c.has(key) ? c.delete(key) : c.add(key)), ...extra })
    }
    const home = state.tab === "home"
    section("home", msg("c.tree.home"), home && !state.home.sections.length, () => setTab("home"))
    if (!c.has("home")) state.home.sections.forEach((s, i) => items.push({ t: s.title, n: s.items.length, sel: home && state.home.shelf === i, go: () => openSection(i) }))
    items.push({})
    const search = state.tab === "search"
    section("search", msg("c.tree.search"), search && !state.search.history.some((h) => h.query === state.search.submitted), () => setTab("search"))
    if (!c.has("search")) state.search.history.forEach((h) => items.push({ t: h.query, n: h.results.length, sel: search && state.search.submitted === h.query, go: () => showQuery(h.query) }))
    items.push({})
    const library = state.tab === "library"
    section("library", msg("c.tree.library"), library && !plOpen, () => setTab("library"))
    if (!c.has("library"))
      state.library.playlists.forEach((pl) =>
        items.push({ t: pl.name, n: pl.count, sel: library && plOpen?.id === pl.id, go: () => openPlaylist(pl.id, "playlist", pl.name, pl.thumb, "library"), menu: (x, y) => openMenu(playlistMenu(pl.id, "playlist", pl.name), pointer?.x ?? x, pointer?.y ?? y) }),
      )
    items.push({})
    items.push({ t: msg("c.tree.queue"), sec: true, open: false, n: state.queue.length, sel: state.tab === "queue", go: () => setTab("queue") })
    items.push({})
    section("dj", msg("c.tree.dj"), false, () => undefined, { agent: state.remote.source === "agent" && !!state.remote.mood })
    if (!c.has("dj")) {
      items.push({ t: msg("c.tree.mood"), mood: state.remote.mood ?? "", sel: state.tab === "moods", go: () => setTab("moods") })
      items.push({ t: msg("c.tree.taste"), n: state.taste.artists.length || "", sel: state.tab === "taste", go: () => setTab("taste") })
    }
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
    const cpu0 = threadCpu()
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
    lastH = H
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

    const sc = scene(W, H)
    const L = sc.layout
    if (!sc.focus.includes(state.focus)) state.focus = sc.focus.includes("ml") ? "ml" : sc.focus.includes("np") ? "np" : sc.focus[0]!
    const npView = state.tab === "now"
    const tiles = sc.tiling?.tiles ?? []
    const tileOf = (id: WinId) => tiles.find((t) => t.id === id)
    const mainTile = tileOf("main")
    const browserTile = tileOf("browser")
    // The marquees: the full text where a window has one, the title alone in the mini card and micro.
    const mqW = mainTile ? (mainTile.mode === "shade" ? shadeMarquee(mainTile.w) : mainTile.mode === "full" ? mainTile.w - 33 : 1) : browserTile && npView ? (browserTile.w >= 110 && browserTile.h >= 28 ? 22 : 28) : 1
    updateMarquee(mq, marqueeText(), dt, mqW)
    const glyphW = playState() === "pause" ? 2 : 1
    const card = mainTile?.mode === "mini" ? mainTile.w : browserTile && npView && (browserTile.w < 78 || browserTile.h < 22) ? browserTile.w : L === "mini" ? W : 0
    const shadeW = mainTile?.mode === "shade" ? shadeMarquee(mainTile.w) : 0
    const titleW =
      shadeW && shadeW < SHADE_TITLE_ONLY
        ? shadeW
        : L === "micro" && !sc.tiling
        ? microPlan(W, glyphW, mmss(position(now)), titleText(), state.remote.track?.artists.split(",")[0]?.trim() ?? "", state.remote.track ? mmss(state.remote.duration || state.remote.track.duration) : "").title
        : card
          ? card - 5 - CLOCK3_W - 4
          : 1
    updateMarquee(mqTitle, titleText(), dt, titleW)

    const compact = !browserTile || browserTile.w < 100
    const lm = listFor(compact)
    const cur = currentList()
    const q = state.search
    const lib: LibModel = {
      query: q.focused ? q.value : state.tab === "search" && !(state.playlist && state.playlist.back === "search") ? q.submitted : "",
      typing: q.focused,
      cursor: q.focused ? widthOf(q.value.slice(0, q.cursor)) : 0,
      tree: treeItems(),
      list: decorate(lm.model, lm.state, cur, now),
      status: lm.status,
      title: msg("c.ml.title"),
      treeW: browserTile ? treeWidth(browserTile.w) : 0,
      hints: WIN_IDS.filter((id) => !tiles.some((x) => x.id === id)).map((id) => [msg("c.key.alt", { a: WINDOWS[id].key.toUpperCase() }), msg(WINDOWS[id].name as StringId).toLowerCase()] as [string, string]),
      onEmptyMenu: (x, y) => openMenu(emptyMenu(), x, y),
    }
    const toastNow = state.toast && now < state.toast.until ? state.toast : null
    if (state.toast && !toastNow) state.toast = null
    const toastColor = toastNow ? (toastNow.color === "amber" ? T.amber : toastNow.color === "error" ? T.volHigh : T.lit) : T.lit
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
      marquee: toastNow ? { text: toastNow.text, color: toastColor, off: 0, toast: true } : { text: mq.text, color: T.lit, off: mq.off, toast: false },
      titleMarquee: toastNow ? { text: toastNow.short ?? toastNow.text, color: toastColor, off: 0, toast: true } : { text: mqTitle.text, color: T.lit, off: mqTitle.off, toast: false },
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
      tile: null,
    }

    canvas.begin(W, H)
    canvas.fill(0, 0, W, H, 0x20, T.ink, T.desk)
    if (sc.tiling) {
      for (const tl of sc.tiling.tiles) drawTile(u, tl, npView, !!mainTile)
      if (sc.tiling.strip) {
        const sp = sc.tiling.strip
        drawWinTabs(u, sp.y, W, sp.tabs.map((id) => [msg(WINDOWS[id].name as StringId), id] as [string, string]), sp.sel, (id) => {
          state.wmTab = id as WinId
          redraw()
        })
      }
    } else if (L === "tooSmall") drawTooSmall(u, W, H)
    else if (L === "nano") drawNano(u, W, H)
    else if (L === "micro") drawMicro(u, W, H)
    else {
      drawMini(u, 0, 0, W, H)
      if (H - 7 >= 3) drawUpNextWin(u, 0, 7, W, H - 7)
    }
    u.tile = null
    if (state.menu && L !== "tooSmall") {
      const m = state.menu
      m.strip = !sc.tiling && (L === "micro" || L === "nano")
      menuBox = drawMenu(u, m, W, H, (i) => chooseMenu(i))
    } else menuBox = null
    canvas.noClip()
    canvas.grain(T.metal, T.grain)
    lastScene = sc
    canvas.flush(frame)

    // What moves next: the visualizer loop at ≤ 60 fps while playing; else a 2 Hz blink while
    // paused or typing; a press, a flash or the toast's end; nothing at all when idle.
    const vizShown = !!tileOf("viz")
    visWanted = playing ? { count: 64, points: state.mode === 1 && vizShown ? 2 * 104 : 0 } : null
    if (visWanted) visLoop()
    else if (st === "pause" || state.search.focused) wakeIn(500 - (now % 500) + 2)
    for (const at of pressed.values()) if (now - at < 120) wakeIn(121 - (now - at))
    for (const [k, at] of state.flashes) {
      if (now - at >= FLASH_MS) state.flashes.delete(k)
      else wakeIn(16)
    }
    if (toastNow) wakeIn(toastNow.until - now + 5)

    frameCount++
    const end = performance.now()
    frameTimes.push(end - started)
    frameCpu.push(threadCpu() - cpu0)
    frameStamps.push(end)
    if (frameTimes.length > 4000) {
      frameTimes.splice(0, frameTimes.length - 4000)
      frameCpu.splice(0, frameCpu.length - 4000)
      frameStamps.splice(0, frameStamps.length - 4000)
    }
  }

  function queueModel(): ListModel {
    const q = state.queue
    return {
      cols: [{ l: "#", w: 5, r: true }, { l: "c.col.artistTitle", f: 1 }, { l: "c.col.time", w: 9, r: true }],
      rows: q.map((t) => [`${(t.artists.split(",")[0] ?? "").trim()} - ${t.title}`, t.duration ? mmss(t.duration) : ""]),
      play: state.remote.index,
      sel: state.focus === "pl" ? state.queueList.cursor : -1,
      agentRow: (i) => q[i]?.by === "agent",
      empty: msg("c.empty.queueShort"),
    }
  }

  // ── Layout, lists, mouse and menu helpers ─────────────────────────────────

  let lastScene: Scene | null = null
  let lastH = 24
  let menuBox: { x: number; y: number; w: number; h: number } | null = null
  let pointer: { x: number; y: number } | null = null
  let lastClick: { list: ListState; i: number; at: number } | null = null
  /** Sort state and original order, per list array. */
  const sorts = new WeakMap<unknown[], { label: string; dir: number }>()
  const originals = new WeakMap<unknown[], unknown[]>()
  const likedIds = new Set<string>()

  /** The user's picks for this layout row's size class (its defaults until a toggle). */
  function wmConfig(row: LayoutRow, H: number): WmConfig {
    const saved = state.windows[row.sizeClass]
    const d = row.wm ? row.defaults(H) : LAYOUTS_FOR_CLASS[row.sizeClass]!.defaults(H)
    return { visible: saved ? saved.visible.slice() : d.visible, shaded: saved ? saved.shaded.slice() : d.shaded, recency: state.recency, full: state.wmFull, tab: state.wmTab }
  }

  /** A maximized window shows at this size: the Visualization at any size, the others from their minimum. */
  const fullFits = (id: WinId, W: number, H: number) => id === "viz" || (W >= WINDOWS[id].min[0] && H >= WINDOWS[id].min[1])

  /** The layout row for this size, its tiling, and the windows Tab cycles through. */
  function scene(W: number, H: number): Scene {
    const row = pickRow(W, H)
    const cfg = wmConfig(row, H)
    if (state.wmFull && !fullFits(state.wmFull, W, H)) cfg.full = null
    const tiling = row.wm || cfg.full ? tile(row, W, H, cfg) : null
    const focus: string[] = []
    if (tiling) {
      for (const tl of tiling.tiles) {
        if (tl.id === "main") focus.push(tl.mode === "shade" ? "shade" : tl.mode === "mini" ? "mini" : "main")
        else if (tl.id === "browser") {
          if (state.tab === "now") focus.push("np")
          else {
            if (treeWidth(tl.w) > 0 && tl.w >= 70 && tl.h >= 14) focus.push("tree")
            focus.push("ml")
          }
        } else focus.push(tl.id === "playlist" ? "pl" : tl.id)
      }
    } else focus.push(row.name === "tooSmall" ? "none" : row.name)
    return { row, layout: row.name, tiling, focus }
  }

  /** The tree's width in a Browser `w` cols wide (0: hidden); `b` flips it. */
  function treeWidth(w: number): number {
    const shown = w >= 90 !== state.treeFlip
    return !shown || w < 70 ? 0 : w >= 157 ? 25 : w >= 100 ? 20 : 18
  }

  /** Draws one tiled window in its mode. */
  function drawTile(u: Ui, tl: Tile, npView: boolean, mainShown: boolean): void {
    u.tile = tl.id
    const { x, y, w, h } = tl
    switch (tl.id) {
      case "main":
        if (tl.mode === "shade") drawShade(u, x, y, w)
        else if (tl.mode === "mini") {
          drawMini(u, x, y, w, Math.min(h, 7))
          if (h - 7 >= 3) drawUpNextWin(u, x, y + 7, w, h - 7)
        } else drawMain(u, x, y, w)
        return
      case "eq":
        if (tl.mode === "shade") drawEqShade(u, x, y, w)
        else drawEQ(u, x, y, w, h)
        return
      case "viz":
        drawViz(u, x, y, w, h)
        return
      case "art": {
        const size = artDecodeSize(artSide(w, h))
        drawArt(u, x, y, w, h, state.remote.track?.thumb ? art.rgba(state.remote.track.thumb, size) : null)
        return
      }
      case "playlist":
        if (tl.mode === "shade") drawPLShade(u, x, y, w)
        else drawPL(u, x, y, w, h, decorate(queueModel(), state.queueList, queueCur(), u.now))
        return
      case "browser":
        if (npView) {
          if (w >= 110 && h >= 28) drawNP(u, x, y, w, h, !mainShown)
          else if (w >= 78 && h >= 22) drawCompactNP(u, x, y, w, h, !mainShown)
          else {
            drawMini(u, x, y, w, Math.min(h, 7), !mainShown)
            if (h - 7 >= 3) drawUpNextWin(u, x, y + 7, w, h - 7)
          }
        } else if (w >= 70 && h >= 14) {
          drawML(u, x, y, w, h)
          suggestions(u, x + 3, y + 4)
        } else {
          // The compact browser: tab strip, the search row on Search, one LCD list.
          drawTabs(u, y, w, state.tab === "taste" || state.tab === "moods" ? "" : state.tab, (tab) => {
            setTab(tab as Tab)
            redraw()
          }, x)
          let ly = y + 1
          if (state.tab === "search") drawSearchRow(u, ly++, w, x)
          if (h - (ly - y) >= 2) drawSmallList(u, ly, w, h - (ly - y), smallList(u.lib.list, w), x)
          if (state.tab === "search") suggestions(u, x + 3, y + 2)
        }
        return
    }
  }

  /** The queue as a list the keys move in (Playlist window, Queue view). */
  const queueCur = () => ({ list: state.queueList, count: state.queue.length, track: (i: number) => state.queue[i] })

  /** The array the current Media Library list shows, for sorting (null: the queue keeps its order). */
  function backing(): unknown[] | null {
    const p = state.playlist && state.playlist.back === state.tab ? state.playlist : null
    if (p) return p.data?.tracks ?? null
    switch (state.tab) {
      case "search":
        return state.search.results
      case "home":
        return state.home.sections[state.home.shelf]?.items ?? null
      case "library":
        return state.library.playlists
      case "taste":
        return state.taste.artists
      case "moods":
        return MOOD_TABLE
      default:
        return null
    }
  }

  const seconds = (v: string) => v.split(":").reduce((a, p) => a * 60 + (Number(p) || 0), 0)
  /** Sorts the list by a header: again reverses; `#` puts the original order back. */
  function sortBy(model: ListModel, k: number): void {
    const data = backing()
    const col = model.cols[k]
    if (!data || !col || data.length !== model.rows.length) return
    const cur = currentList()
    const selected = cur ? data[cur.list.cursor] : undefined
    if (!originals.has(data)) originals.set(data, data.slice())
    if (col.l === "#") {
      data.splice(0, data.length, ...originals.get(data)!)
      sorts.delete(data)
    } else {
      const prev = sorts.get(data)
      const dir = prev?.label === col.l ? -prev.dir : 1
      const keyed = data.map((d, i) => ({ d, v: model.rows[i]![k - 1] ?? "" }))
      const num = col.l === "c.col.time" || keyed.every((x) => x.v === "" || /^[\d.:]+$/.test(x.v))
      keyed.sort((a, b) => dir * (num ? seconds(a.v) - seconds(b.v) : a.v.localeCompare(b.v, undefined, { numeric: true, sensitivity: "base" })))
      data.splice(0, data.length, ...keyed.map((x) => x.d))
      sorts.set(data, { label: col.l, dir })
    }
    if (cur && selected !== undefined) cur.list.cursor = Math.max(0, data.indexOf(selected))
    if (cur) cur.list.top = undefined
  }

  /** The queue position (1 = next) of each upcoming track id. */
  function queuePositions(): Map<string, number> {
    const m = new Map<string, number>()
    for (let i = state.remote.index + 1; i < state.queue.length; i++) {
      const id = state.queue[i]!.id
      if (!m.has(id)) m.set(id, i - state.remote.index)
    }
    return m
  }

  /** Wires a list model to its state: clicks, wheel, header sort, Q-markers, flashes, menus. */
  function decorate(model: ListModel, ls: ListState | null, cur: ReturnType<typeof currentList>, now: number): ListModel {
    if (!ls || !cur) return model
    const isQueue = ls === state.queueList
    const data = isQueue ? null : backing()
    const sorted = data ? sorts.get(data) : undefined
    const qpos = isQueue ? null : queuePositions()
    const flashOf = (key: string | undefined) => {
      const at = key ? state.flashes.get(key) : undefined
      return at === undefined ? -1 : Math.max(0, 1 - (now - at) / FLASH_MS)
    }
    return {
      ...model,
      sort: sorted ? Math.max(0, model.cols.findIndex((c) => c.l === sorted.label)) : model.sort,
      dir: sorted ? sorted.dir : model.dir,
      top: ls.top,
      onScroll: (top, vis, x, y) => {
        ls.shown = top
        ls.vis = vis
        listPlace.set(ls, { x, y })
      },
      onWheel: (dir) => {
        ls.top = Math.max(0, Math.min(Math.max(0, cur.count - (ls.vis ?? 1)), (ls.shown ?? 0) + dir * 3))
        redraw()
      },
      onRow: (i) => rowClick(ls, i, cur),
      onMenu: (i) => {
        ls.cursor = i
        ls.top = ls.shown
        state.focus = isQueue && state.tab === "now" ? "pl" : "ml"
        openMenu(rowMenu(i, isQueue), pointer?.x ?? 0, pointer?.y ?? 0)
      },
      onHeader: data ? (k) => sortBy(model, k) : undefined,
      qmark: qpos ? (i) => qpos.get(cur.track(i)?.id ?? "") ?? 0 : undefined,
      flash: (i) => flashOf(isQueue ? `q:${i}` : cur.track(i)?.id),
      userRow: isQueue ? (i) => state.queue[i]?.by === "user" : undefined,
    }
  }
  const listPlace = new WeakMap<ListState, { x: number; y: number }>()

  /** The small layout's list: no # column; no Artist under 60 cols. */
  function smallList(model: ListModel, W: number): ListModel {
    const keep = model.cols.map((_c, k) => k).filter((k) => k !== 0 && !(W < 60 && model.cols[k]!.l === "c.col.artist"))
    const header = model.onHeader
    return {
      ...model,
      cols: keep.map((k) => model.cols[k]!),
      rows: model.rows.map((r) => keep.map((k) => r[k - 1] ?? "")),
      noIndex: true,
      sort: model.sort !== undefined && keep.includes(model.sort) ? keep.indexOf(model.sort) : undefined,
      onHeader: header ? (k) => header(keep[k]!) : undefined,
    }
  }

  /** A left click on a row: selects it; a second one within 400 ms on the same row is Enter. */
  function rowClick(ls: ListState, i: number, cur: NonNullable<ReturnType<typeof currentList>>): void {
    const at = performance.now()
    const double = lastClick && lastClick.list === ls && lastClick.i === i && at - lastClick.at <= DOUBLE_MS
    ls.cursor = i
    ls.top = ls.shown
    state.focus = ls === state.queueList && state.tab === "now" ? "pl" : "ml"
    state.search.focused = false
    lastClick = double ? null : { list: ls, i, at }
    prefetchSoon(cur.track(i))
    if (double) enter()
    redraw()
  }

  // ── Context menu ──

  function openMenu(items: MenuItem[] | null, x: number, y: number): void {
    if (!items || !items.length) return
    state.menu = { x, y, items, sel: items.findIndex((it) => !it.sep && !it.disabled), strip: false }
    redraw()
  }

  function chooseMenu(i: number): void {
    const it = state.menu?.items[i]
    state.menu = null
    if (it && !it.sep && !it.disabled) it.run?.()
    redraw()
  }

  /** The row's menu: a song, a queue row, or a playlist / album. */
  function rowMenu(i: number, isQueue: boolean): MenuItem[] | null {
    if (isQueue) {
      const t = state.queue[i]
      if (!t) return null
      return [
        { label: msg("c.menu.playNow"), key: msg("c.key.enter"), run: () => act("queue.jump", { index: i }) },
        { label: msg("c.menu.moveNext"), disabled: i === state.remote.index, run: () => act("queue.move", { from: i }).then(() => toast(msg("c.toast.moved", { a: t.title }), "lit")) },
        { label: msg("c.menu.remove"), key: "d", run: () => removeQueueRow(i) },
        { label: "", sep: true },
        ...songTail(t),
      ]
    }
    const cur = currentList()
    const t = cur?.track(i)
    if (t) return songMenu(t)
    const pl = playlistAt(i)
    return pl ? playlistMenu(pl.id, pl.kind, pl.title) : null
  }

  function songMenu(t: Track): MenuItem[] {
    return [
      { label: msg("c.menu.playNow"), key: msg("c.key.enter"), run: () => enter() },
      { label: msg("c.menu.playNext"), key: msg("c.key.shiftEnter"), run: () => playNext(t) },
      { label: msg("c.menu.addQueue"), key: "a", run: () => append(t) },
      { label: "", sep: true },
      ...songTail(t),
    ]
  }

  function songTail(t: Track): MenuItem[] {
    return [
      { label: msg("c.menu.radio"), key: "r", run: () => act("play", { videoId: t.id, when: "now" }).then(() => toast(msg("c.toast.radio", { a: t.title }), "lit")) },
      { label: msg("c.menu.album"), disabled: !t.albumId, run: () => openPlaylist(t.albumId!, "album", t.album, t.thumb, browseTab()) },
      { label: msg("c.menu.artist"), disabled: !t.artistId && !t.artists, run: () => openArtist(t.artistId, (t.artists.split(",")[0] ?? "").trim()) },
      { label: "", sep: true },
      { label: likedIds.has(t.id) || (t.id === state.remote.track?.id && state.remote.liked) ? msg("c.menu.unlike") : msg("c.menu.like"), key: "l", run: () => likeTrack(t) },
      { label: msg("c.menu.copy"), key: "y", run: () => copyLink(`https://music.youtube.com/watch?v=${t.id}`) },
    ]
  }

  function playlistMenu(id: string, kind: "playlist" | "album", title: string): MenuItem[] {
    const link = kind === "album" ? `https://music.youtube.com/browse/${id}` : `https://music.youtube.com/playlist?list=${id.replace(/^VL/, "")}`
    return [
      { label: msg("c.menu.play"), key: msg("c.key.enter"), run: () => act("play", { playlistId: id, when: "now" }) },
      { label: msg("c.menu.shuffle"), run: () => act("play", { playlistId: id, when: "now" }).then(() => act("shuffle", { on: true })) },
      { label: msg("c.menu.addAll"), key: "a", run: () => appendList(id, title) },
      { label: "", sep: true },
      { label: msg("c.menu.copy"), key: "y", run: () => copyLink(link) },
    ]
  }

  /** The playlist or album on a row of the current list (Library, Home), if any. */
  function playlistAt(i: number): { id: string; kind: "playlist" | "album"; title: string } | null {
    if (state.playlist && state.playlist.back === state.tab) return null
    if (state.tab === "library") {
      const pl = state.library.playlists[i]
      return pl ? { id: pl.id, kind: "playlist", title: pl.name } : null
    }
    if (state.tab === "home") {
      const e = state.home.sections[state.home.shelf]?.items[i]
      if (e && e.kind !== "song") return { id: e.id, kind: e.kind === "album" ? "album" : "playlist", title: e.title }
    }
    return null
  }

  /** The empty area's menu: paste a YouTube link to play. */
  function emptyMenu(): MenuItem[] {
    const link = parseLink(readClipboard())
    return [{ label: msg("c.menu.paste"), disabled: !link, run: () => link && act("play", { ...link, when: "now" }) }]
  }

  /** The 1-row strip in micro and nano: the four most common actions. */
  function stripMenu(): MenuItem[] {
    const t = selectedTrack()
    return [
      { label: msg("c.menu.playNow"), disabled: !t, run: () => enter() },
      { label: msg("c.menu.playNext"), disabled: !t, run: () => t && playNext(t) },
      { label: msg("c.menu.addQueue"), disabled: !t, run: () => t && append(t) },
      { label: state.remote.liked ? msg("c.menu.unlike") : msg("c.menu.like"), disabled: !state.remote.track, run: () => actions.like() },
    ]
  }

  /** `m`: the menu of the selected row, at that row. */
  function menuForSelection(): void {
    const L = lastScene?.layout
    if (L === "micro" || L === "nano") return openMenu(stripMenu(), 0, 0)
    const isQueue = state.focus === "pl" || state.tab === "queue"
    const cur = isQueue ? queueCur() : currentList()
    if (!cur || !cur.count) return openMenu(emptyMenu(), 2, 2)
    const place = listPlace.get(cur.list)
    const y = place ? place.y + cur.list.cursor - (cur.list.shown ?? 0) : 2
    openMenu(rowMenu(cur.list.cursor, isQueue), (place?.x ?? 0) + 6, y + 1)
  }

  function menuKeys(key: Key, ch: string): boolean {
    const m = state.menu!
    const n = m.items.length
    const step = (d: number) => {
      for (let k = 1; k <= n; k++) {
        const j = (m.sel + d * k + n * 4) % n
        if (!m.items[j]!.sep && !m.items[j]!.disabled) {
          m.sel = j
          return
        }
      }
    }
    if (key.name === "escape") {
      state.menu = null
      return true
    }
    if (key.name === "down" || (m.strip && key.name === "right")) {
      step(1)
      return true
    }
    if (key.name === "up" || (m.strip && key.name === "left")) {
      step(-1)
      return true
    }
    if (key.name === "enter") {
      chooseMenu(key.shift ? m.items.findIndex((it) => it.key === msg("c.key.shiftEnter")) : m.sel)
      return true
    }
    const hit = ch ? m.items.findIndex((it) => it.key === ch && !it.disabled) : -1
    if (hit >= 0) {
      chooseMenu(hit)
      return true
    }
    state.menu = null
    return false
  }

  // ── Queue feedback ──

  interface QueueAdd {
    queued: number
    index: number
    position: number
    last: number
    track?: Track
    ids?: string[]
  }

  /** After an add: the toast, the flashes, the Queue list scrolled to it, and `u`. */
  function queued(r: QueueAdd, ids: string[], label: string): void {
    const now = performance.now()
    for (const id of ids) state.flashes.set(id, now)
    for (let i = r.index; i < r.index + r.queued; i++) state.flashes.set(`q:${i}`, now)
    // The ids the daemon added (the queue event may come after this reply).
    state.lastAdd = { ids: r.ids?.length ? r.ids : ids, at: now, title: r.queued === 1 ? (r.track?.title ?? label) : msg("c.toast.songs", { a: r.queued }) }
    const ql = state.queueList
    if (ql.vis !== undefined && ql.shown !== undefined && (r.index < ql.shown || r.index >= ql.shown + ql.vis)) ql.top = Math.max(0, r.index - ql.vis + 2)
    const t = r.track
    const text =
      r.queued === 1 && t
        ? msg("c.toast.queued", { a: r.position, b: t.title + (t.artists ? " · " + (t.artists.split(",")[0] ?? "").trim() : "") })
        : msg("c.toast.queuedMany", { a: r.queued, b: label, c: r.position, d: r.last })
    toast(text, "lit", QUEUED_MS, `✓ #${r.position}`)
  }

  function playNext(t: Track): void {
    call<QueueAdd>("queue.add", { track: t, when: "next" })
      .then((r) => queued(r, [t.id], t.title))
      .catch((error) => toast(msg("c.toast.error", { a: shortError(error).toUpperCase() }), "error"))
  }

  function appendList(id: string, title: string): void {
    call<QueueAdd>("queue.add", { playlistId: id })
      .then((r) => queued(r, [], title))
      .catch((error) => toast(msg("c.toast.error", { a: shortError(error).toUpperCase() }), "error"))
  }

  /** `u` within 5 s of an add: removes what it added. */
  function undo(): boolean {
    const a = state.lastAdd
    if (!a || performance.now() - a.at > UNDO_MS) return false
    state.lastAdd = null
    ;(async () => {
      const q = await call<{ current: number; tracks: Track[] }>("queue.list")
      const at: number[] = []
      const ids = a.ids.slice()
      for (let i = q.tracks.length - 1; i > q.current && ids.length; i--) {
        const k = ids.lastIndexOf(q.tracks[i]!.id)
        if (k >= 0 && q.tracks[i]!.by === "user") {
          at.push(i)
          ids.splice(k, 1)
        }
      }
      for (const i of at) await call("queue.remove", { index: i })
      toast(msg("c.toast.removed", { a: a.title }), "lit")
    })().catch((error) => toast(msg("c.toast.error", { a: shortError(error).toUpperCase() }), "error"))
    return true
  }

  function removeQueueRow(i: number): void {
    if (!state.queue[i]) return
    act("queue.remove", { index: i })
    state.queueList.cursor = Math.max(0, Math.min(i, state.queue.length - 2))
  }

  function likeTrack(t: Track): void {
    const on = !(likedIds.has(t.id) || (t.id === state.remote.track?.id && state.remote.liked))
    call<{ liked: boolean }>("like", { id: t.id, on, track: t })
      .then((r) => {
        if (r.liked) likedIds.add(t.id)
        else likedIds.delete(t.id)
        toast(r.liked ? msg("c.toast.liked") : msg("c.toast.unliked"), "lit")
      })
      .catch((error) => toast(msg("c.toast.error", { a: shortError(error).toUpperCase() }), "error"))
  }

  /** Copies through the terminal (OSC 52) and the system clipboard when a tool for it is there. */
  function copyLink(link: string): void {
    lastFrame?.copy(link)
    copyToSystem(link)
    toast(msg("c.toast.copied"), "lit")
  }

  const browseTab = (): Tab => (state.tab === "home" || state.tab === "search" || state.tab === "library" ? state.tab : "search")

  function openArtist(id: string | undefined, name: string): void {
    const view: PlaylistState = { id: id ?? name, kind: "artist", title: name, thumb: "", back: browseTab(), loading: true, error: "", data: null, list: { cursor: 0 } }
    state.playlist = view
    state.tab = view.back
    if (state.focus !== "ml" && lastScene?.focus.includes("ml")) state.focus = "ml"
    call<PlaylistView>("artist", id ? { id } : { name })
      .then((data) => {
        view.data = data
        view.title = data.name || name
      })
      .catch((error) => {
        view.error = shortError(error)
        toast(msg("c.toast.error", { a: view.error.toUpperCase() }), "error")
      })
      .finally(() => {
        view.loading = false
        redraw()
      })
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
    shuffle: () => act("shuffle", { on: !state.remote.shuffle }).then(() => toast(state.remote.shuffle ? msg("c.toast.shuffleOff") : msg("c.toast.shuffleOn"), "lit")),
    repeat: () => act("repeat", { on: !state.remote.repeat }).then(() => toast(state.remote.repeat ? msg("c.toast.repeatOff") : msg("c.toast.repeatOn"), "lit")),
    like: () =>
      call<{ liked: boolean }>("like", {})
        .then((r) => toast(r.liked ? msg("c.toast.liked") : msg("c.toast.unliked"), "lit"))
        .catch((error) => toast(msg("c.toast.error", { a: shortError(error).toUpperCase() }), "error")),
    eqOn: () => eqSet({ on: !state.remote.eq.on }, state.remote.eq.on ? msg("c.toast.eqOff") : msg("c.toast.eqOn")),
    eqAuto: () => eqSet({ auto: !state.remote.eq.auto }, state.remote.eq.auto ? msg("c.toast.eqAutoOff") : msg("c.toast.eqAutoOn")),
    eqPreset: () => {
      const names = PRESET_NAMES
      const at = names.indexOf(state.remote.eq.preset)
      const next = names[(at + 1) % names.length]!
      eqSet({ preset: next }, msg("c.toast.preset", { a: next.toUpperCase() }))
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
      toast(msg("c.toast.palette", { a: PALETTES[state.palette]!.name.toUpperCase() }), "lit")
    },
    search: () => {
      focusSearch()
      redraw()
    },
    seekDrag: (seconds, phase) => {
      if (phase === "up") {
        state.seekDrag = null
        act("seek", { seconds })
      } else {
        state.seekDrag = seconds
        toast(msg("c.toast.seek", { a: mmss(seconds), b: mmss(state.remote.duration) }), "lit")
      }
      redraw()
    },
    title: (id) => {
      const w = id as WinId
      const at = performance.now()
      const double = lastTitle && lastTitle.id === w && at - lastTitle.at <= DOUBLE_MS
      lastTitle = double ? null : { id: w, at }
      state.focus = focusOfWin(w)
      if (double) {
        if (WINDOWS[w].shadeable && state.wmFull !== w) toggleShade(w)
        else toggleFull(w)
      }
      redraw()
    },
    windowsMenu: () => openMenu(windowsMenu(), pointer?.x ?? 2, pointer?.y ?? 1),
  }

  let lastTitle: { id: WinId; at: number } | null = null

  // ── Window manager ──

  /** The size class's picks, written back (state.json) after a toggle. */
  function currentClass(): { row: LayoutRow; cfg: WmConfig } {
    const row = lastScene?.row ?? pickRow(80, 24)
    return { row, cfg: wmConfig(row, lastH) }
  }
  function saveWindows(row: LayoutRow, cfg: WmConfig): void {
    state.windows[row.sizeClass] = { visible: cfg.visible, shaded: cfg.shaded }
    saveUi({ panels: panelsFromWindows(state.windows) })
  }

  /** Alt+W/G/V/L/E/A: shows or hides a window; one just shown wins space over older ones. */
  function toggleWin(id: WinId): void {
    const { row, cfg } = currentClass()
    const on = !cfg.visible.includes(id)
    cfg.visible = on ? [...cfg.visible, id] : cfg.visible.filter((x) => x !== id)
    if (on) {
      state.recency[id] = performance.now()
      cfg.shaded = cfg.shaded.filter((x) => x !== id)
      state.focus = focusOfWin(id)
    } else if (state.wmFull === id) state.wmFull = null
    saveWindows(row, cfg)
    toast(msg(on ? "c.toast.winOn" : "c.toast.winOff", { a: msg(WINDOWS[id].name as StringId).toUpperCase() }), "lit")
  }

  /** Ctrl+W, w (Main), a title-bar double click: windowshade for Main, EQ and Playlist. */
  function toggleShade(id: WinId): void {
    if (!WINDOWS[id].shadeable) return
    const { row, cfg } = currentClass()
    if (!cfg.visible.includes(id)) cfg.visible = [...cfg.visible, id]
    cfg.shaded = cfg.shaded.includes(id) ? cfg.shaded.filter((x) => x !== id) : [...cfg.shaded, id]
    saveWindows(row, cfg)
  }

  /** F (the focused window), f (the Visualization), a title-bar double click: maximize / restore. */
  function toggleFull(id: WinId): void {
    state.wmFull = state.wmFull === id ? null : id
    state.focus = focusOfWin(id)
  }

  const focusOfWin = (id: WinId): string => (id === "browser" ? (state.tab === "now" ? "np" : "ml") : id === "playlist" ? "pl" : id === "main" ? (lastScene?.tiling?.tiles.find((x) => x.id === "main")?.mode === "shade" ? "shade" : "main") : id)
  const winOfFocus = (f: string): WinId | null =>
    f === "main" || f === "shade" || f === "mini" ? "main" : f === "tree" || f === "ml" || f === "np" ? "browser" : f === "pl" ? "playlist" : f === "eq" || f === "viz" || f === "art" ? f : null

  /** The Windows menu: every window with a ● when it shows, and its Alt key. */
  function windowsMenu(): MenuItem[] {
    const { cfg } = currentClass()
    return WIN_IDS.map((id) => ({
      label: msg("c.menu.win", { a: cfg.visible.includes(id) ? "●" : "○", b: msg(WINDOWS[id].name as StringId) }),
      key: msg("c.key.alt", { a: WINDOWS[id].key.toUpperCase() }),
      run: () => toggleWin(id),
    }))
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
    pointer = { x: m.x, y: m.y }
    const inside = (h: { x: number; y: number; w: number; h: number }) => m.x >= h.x && m.x < h.x + h.w && m.y >= h.y && m.y < h.y + h.h
    if (m.action === "press" && (m.button === "left" || m.button === "right")) {
      // An open menu takes the click: an item chooses, outside closes it.
      if (state.menu) {
        const box = menuBox
        if (m.button === "left" && box && inside(box)) {
          const hit = canvas.hits.slice().reverse().find((h) => !h.wheel && inside(h))
          hit?.fn(m.x, m.y, "down")
          return true
        }
        state.menu = null
        if (m.button === "left") return true
      }
      if (m.button === "right") {
        const hit = canvas.hits.slice().reverse().find((h) => h.menu && inside(h))
        if (hit) hit.menu!()
        // Micro and nano have no rows: the 1-row strip of the common actions.
        else if (!lastScene?.tiling && (lastScene?.layout === "micro" || lastScene?.layout === "nano")) openMenu(stripMenu(), 0, m.y)
        return true
      }
      const hit = canvas.hits.slice().reverse().find((h) => !h.wheel && inside(h))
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
    if (m.action === "scroll-up" || m.action === "scroll-down") {
      const dir = m.action === "scroll-up" ? -1 : 1
      const hit = canvas.hits.slice().reverse().find((h) => h.wheel && inside(h))
      if (hit) hit.wheel!(dir)
      else {
        const cur = currentList()
        if (!cur) return false
        cur.list.top = Math.max(0, Math.min(Math.max(0, cur.count - (cur.list.vis ?? 1)), (cur.list.shown ?? 0) + dir * 3))
      }
      return true
    }
    return false
  }

  const ALT_KEYS: Record<string, WinId> = Object.fromEntries(WIN_IDS.map((id) => [WINDOWS[id].key, id]))

  function keys(key: Key, frame: Frame): boolean {
    if (key.event === "release") return false
    if (key.name === "mouse") return mouse(key)
    if (matchesShortcut(key, "ctrl+c")) {
      close()
      return true
    }
    lastH = frame.rect.rows
    const ch = key.name === "char" && !key.ctrl && !key.alt ? key.text : ""
    if (state.menu && menuKeys(key, ch)) return true
    if (key.alt && !key.ctrl && key.name === "char" && ALT_KEYS[key.text.toLowerCase()]) {
      toggleWin(ALT_KEYS[key.text.toLowerCase()]!)
      return true
    }
    if (matchesShortcut(key, "ctrl+w")) {
      const w = winOfFocus(state.focus)
      if (w) toggleShade(w)
      return true
    }
    const sc = lastScene
    if (key.name === "tab" && !key.ctrl && !key.alt) {
      // Tab mode: Tab picks the next tab; else it moves the focus between the windows.
      if (sc?.tiling?.strip) {
        const tabs = sc.tiling.strip.tabs
        const at = tabs.indexOf(sc.tiling.strip.sel)
        state.wmTab = tabs[(at + (key.shift ? tabs.length - 1 : 1)) % tabs.length]!
        return true
      }
      const order = sc?.focus ?? ["ml"]
      const at = Math.max(0, order.indexOf(state.focus))
      state.focus = order[(at + (key.shift ? order.length - 1 : 1)) % order.length]!
      state.search.focused = false
      return true
    }
    if (state.search.focused && state.wmFull !== "viz") return inputKeys(key)
    if (state.wmFull && key.name === "escape") {
      state.wmFull = null
      return true
    }
    if (key.name === "enter" && key.shift) {
      const t = selectedTrack()
      if (t) playNext(t)
      return true
    }
    switch (ch) {
      case "q":
        close()
        return true
      case "Q":
        // The daemon may close the socket before it answers: that's the stop, not an error.
        call("stop")
          .catch(() => undefined)
          .finally(close)
        return true
      case "f":
        toggleFull("viz")
        return true
      case "F": {
        const w = winOfFocus(state.focus)
        if (w) toggleFull(state.wmFull ?? w)
        return true
      }
      case "W":
        openMenu(windowsMenu(), 2, 1)
        return true
      case "s": {
        state.skin = (state.skin + 1) % SKINS.length
        saveState({ skin: state.skin })
        applySkin(true)
        toast(msg("c.toast.skin", { a: msg(`c.skin.${SKINS[state.skin]!}`) }), "lit")
        return true
      }
      case "L": {
        setLang(getLang() === "es" ? "en" : "es")
        saveUi({ lang: getLang() })
        toast(msg("c.toast.lang"), "lit")
        return true
      }
      case "t":
        state.showRemain = !state.showRemain
        return true
      case "w":
        toggleShade("main")
        return true
      case "b":
        state.treeFlip = !state.treeFlip
        return true
      case "m":
        menuForSelection()
        return true
      case "u":
        if (undo()) return true
        break
      case "v":
        actions.vizMode((state.mode + 1) % MODES.length)
        return true
      case "c":
        actions.palette()
        return true
      case "A":
        state.auto = !state.auto
        toast(state.auto ? msg("c.toast.autoPaletteOn") : msg("c.toast.autoPaletteOff"), "lit")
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
      case "y": {
        const t = selectedTrack()
        if (t) copyLink(`https://music.youtube.com/watch?v=${t.id}`)
        return true
      }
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
          call("mood.set", { mood: m[0], reason: msg("c.mood.reason"), when: "next" })
            .then(() => toast(msg("c.toast.mood", { a: m[0].toUpperCase() }), "lit"))
            .catch((error) => toast(msg("c.toast.error", { a: shortError(error).toUpperCase() }), "error"))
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
    if ((key.name === "up" || key.name === "down") && ["main", "shade", "np", "art", "mini", "micro", "nano"].includes(state.focus)) {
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
  const debug = { layout: () => lastScene?.layout ?? "", tiling: () => lastScene?.tiling ?? null, regions: () => canvas.regions.slice(), menu: () => state.menu, menuBox: () => menuBox }
  return { options: { view, keys, mouse: true }, state, frameTimes, frameCpu, frames: () => frameCount, frameStamps, client, dispose, debug }
}

const PRESET_NAMES = PRESETS.map((p) => p.name)
/** The Album skin's index in SKINS. */
const ALBUM_SKIN = 3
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
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network/i.test(line)) return msg("c.err.network")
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
