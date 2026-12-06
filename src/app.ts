import {
  type AppOptions,
  createSpring,
  createTextEditing,
  drawImage,
  type Frame,
  type Key,
  matchesShortcut,
  paint,
  type Rect,
  runApp,
  text,
  widthOf,
  wrap,
} from "tui"
import { Art } from "./art.ts"
import { Client } from "./client.ts"
import { loadState, saveState } from "./config.ts"
import { ACCENT, BG, BORDER, clock, ERROR, fit, INDICATOR, mix, pad, SPINNER, SUCCESS, SURFACE, SURFACE2, TEXT, TEXT2, TEXT3, toHex, toInt } from "./theme.ts"
import {
  ALBUM_FALLBACK,
  albumStops,
  barLayout,
  drawBars,
  drawMini,
  drawPlasma,
  drawScope,
  MODES,
  Palette,
  PALETTES,
  PlasmaState,
  ramp,
  ScopeTrail,
  type VisFrame,
} from "./vis.ts"
import type { HomeSection, ListEntry, PlaylistSummary, PlaylistView, Track } from "./ytmusic.ts"

export type Tab = "home" | "search" | "library" | "queue" | "now"

export const TABS: { id: Tab; label: string }[] = [
  { id: "home", label: "Home" },
  { id: "search", label: "Search" },
  { id: "library", label: "Library" },
  { id: "queue", label: "Queue" },
  { id: "now", label: "Now Playing" },
]

const HINTS = "space play  n/p next/prev  ←/→ seek  +/- vol  / search  f vis  q close  Q stop"
const CARD_W = 18
const CARD_ART_H = 9
const CARD_GAP = 2
const CARD_H = CARD_ART_H + 3
const SKELETON = [0.6, 0.45, 0.7, 0.5, 0.65, 0.4, 0.55, 0.48]
const VIS_ROWS = 10
const OVERLAY_MS = 4000

interface ListState {
  cursor: number
  offset: number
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
  home: { loading: boolean; error: string; sections: HomeSection[]; shelf: number; cards: number[]; scroll: number; hscroll: number[] }
  search: {
    value: string
    cursor: number
    scrollX: number
    focused: boolean
    submitted: string
    loading: boolean
    error: string
    results: Track[]
    list: ListState
    suggestions: string[]
    sugOpen: boolean
    sugIndex: number
    /** Enter to results on screen, ms. */
    lastMs: number
  }
  library: { loading: boolean; loaded: boolean; error: string; playlists: PlaylistSummary[]; cursor: number; scroll: number }
  playlist: PlaylistState | null
  queueList: ListState
  toast: { text: string; color: string; until: number; spring: ReturnType<typeof createSpring> } | null
  full: boolean
  mode: number
  palette: number
  /** Whether the user picked the palette with `c`: tracks then keep it. */
  palettePicked: boolean
  auto: boolean
  vis: VisFrame | null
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
}

export function createYtm(options: YtmOptions = {}): Ytm {
  const saved = loadState()
  const state: State = {
    tab: "home",
    connected: false,
    signedIn: false,
    accountKnown: false,
    account: "",
    remote: { ...EMPTY_REMOTE, volume: saved.volume },
    remoteAt: performance.now(),
    queue: [],
    home: { loading: true, error: "", sections: [], shelf: 0, cards: [], scroll: 0, hscroll: [] },
    search: {
      value: "",
      cursor: 0,
      scrollX: 0,
      focused: false,
      submitted: "",
      loading: false,
      error: "",
      results: [],
      list: { cursor: 0, offset: 0 },
      suggestions: [],
      sugOpen: false,
      sugIndex: -1,
      lastMs: 0,
    },
    library: { loading: false, loaded: false, error: "", playlists: [], cursor: 0, scroll: 0 },
    playlist: null,
    queueList: { cursor: 0, offset: 0 },
    toast: null,
    full: false,
    mode: saved.mode,
    palette: 0,
    palettePicked: false,
    auto: true,
    vis: null,
  }

  let lastFrame: Frame | null = null
  const redraw = () => lastFrame?.redraw()
  const editing = createTextEditing()
  const art = new Art(redraw)
  const frameTimes: number[] = []
  const frameStamps: number[] = []
  let frameCount = 0
  const palette = new Palette()
  const trail = new ScopeTrail()
  const plasma = new PlasmaState()
  let lastInput = performance.now()
  let overlayTimer: NodeJS.Timeout | undefined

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
        toast("Error: lost the player daemon", "error")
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
  const call = <T = any>(method: string, params: Record<string, unknown> = {}): Promise<T> =>
    client().then((c) => c.call<T>(method, params))
  const act = (method: string, params: Record<string, unknown> = {}) =>
    call(method, params).catch((error) => toast(`Error: ${shortError(error)}`, "error"))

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
        break
      case "mood-changed":
        state.remote.mood = data.mood
        state.remote.moodReason = data.reason
        break
      case "agent-action":
        toast(`Agent · ${data.mood} · ${data.reason}`, "agent")
        break
      case "error":
        toast(String(data.message), "error")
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
        redraw()
        call<{ name: string; signedIn: boolean }>("account")
          .then((a) => {
            state.account = a.name
            state.signedIn = a.signedIn
            state.accountKnown = true
            if (state.tab === "library") loadLibrary()
            redraw()
          })
          .catch(() => undefined)
        loadHome()
      })
      .catch((error) => {
        state.home.loading = false
        state.home.error = shortError(error)
        toast(`Error: ${shortError(error)}`, "error")
      })
  })

  // ── Data ──────────────────────────────────────────────────────────────────

  function loadHome(): void {
    state.home.loading = true
    state.home.error = ""
    call<HomeSection[]>("home")
      .then((sections) => {
        state.home.sections = sections
        state.home.cards = sections.map(() => 0)
        state.home.hscroll = sections.map(() => 0)
      })
      .catch((error) => {
        state.home.error = shortError(error)
        toast(`Error: ${state.home.error}`, "error")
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
        toast(`Error: ${state.library.error}`, "error")
      })
      .finally(() => {
        state.library.loading = false
        redraw()
      })
  }

  let searchSerial = 0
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
    s.list = { cursor: 0, offset: 0 }
    clearTimeout(suggestTimer)
    call<Track[]>("search", { query: q, limit: 20 })
      .then((results) => {
        if (serial !== searchSerial) return
        s.results = results
        s.lastMs = performance.now() - started
        // Enter now plays a result: the results take the keys.
        if (results.length) s.focused = false
        // The first result is the likeliest Enter: its stream URL starts resolving now.
        if (results[0]) prefetch([results[0].id])
      })
      .catch((error) => {
        if (serial !== searchSerial) return
        s.error = shortError(error)
        toast(`Error: ${s.error}`, "error")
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
    call("prefetch", { ids }).catch(() => undefined)
  }
  /** The row under the cursor is the next likely Enter: resolve its stream after a short pause. */
  function prefetchSoon(track: Track | undefined): void {
    clearTimeout(prefetchTimer)
    if (!track) return
    prefetchTimer = setTimeout(() => prefetch([track.id]), 150)
  }

  function openPlaylist(id: string, kind: "playlist" | "album", title: string, thumb: string): void {
    const view: PlaylistState = { id, kind, title, thumb, back: state.tab, loading: true, error: "", data: null, list: { cursor: 0, offset: 0 } }
    state.playlist = view
    call<PlaylistView>("playlist", { id, kind })
      .then((data) => {
        view.data = data
        prefetchSoon(data.tracks[0])
      })
      .catch((error) => {
        view.error = shortError(error)
        toast(`Error: ${view.error}`, "error")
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
      .then(() => toast("Added to queue", "success"))
      .catch((error) => toast(`Error: ${shortError(error)}`, "error"))
  }

  function toast(message: string, kind: "success" | "error" | "agent"): void {
    const ms = kind === "success" ? 1500 : 4000
    const spring = createSpring(widthOf(message) + 4, { stiffness: 700, damping: 52 })
    spring.to(0)
    const color = kind === "success" ? SUCCESS : kind === "error" ? ERROR : TEXT
    state.toast = { text: message, color, until: Date.now() + ms, spring }
    setTimeout(redraw, ms + 20).unref()
    redraw()
  }

  function position(now = performance.now()): number {
    const r = state.remote
    if (!r.playing) return r.position
    const moved = r.position + (now - state.remoteAt) / 1000
    return r.duration > 0 ? Math.min(moved, r.duration) : moved
  }

  function status(): "idle" | "loading" | "playing" | "paused" {
    const r = state.remote
    if (!r.track || !r.mpv) return "idle"
    if (r.loading) return "loading"
    return r.paused ? "paused" : "playing"
  }

  // ── Palette and accent ────────────────────────────────────────────────────

  const albumRamps = new Map<string, Int32Array>()
  let albumPending = ""

  /** A track started: Album palette, unless the user picked one. */
  function onTrackStart(): void {
    trail.clear()
    state.vis = null
    if (!state.palettePicked) setPalette(0)
  }

  function setPalette(index: number): void {
    state.palette = index
    const stops = PALETTES[index]!.stops
    if (stops) palette.set(ramp(stops.map(toInt)), performance.now())
    else {
      const thumb = state.remote.track?.thumb ?? ""
      const known = albumRamps.get(thumb)
      palette.set(known ?? ramp(ALBUM_FALLBACK), performance.now())
      albumPending = known ? "" : thumb
    }
    redraw()
  }

  /** Album's ramp once the art's pixels are in. */
  function albumCheck(): void {
    if (!albumPending || state.palette !== 0) return
    const pixels = art.rgba(albumPending, 64)
    if (!pixels) return
    const built = ramp(albumStops(pixels))
    albumRamps.set(albumPending, built)
    albumPending = ""
    palette.set(built, performance.now())
  }

  let beatsSeen = -1

  // ── Visualizer loop: one analysis frame from the daemon per drawn frame ───

  let visRunning = false
  let visTimer: NodeJS.Timeout | null = null
  let visLastAsk = 0
  let visWanted: { count: number; points: number } | null = null
  /** Asks for the next analysis frame at most every 16 ms (60 fps), one request at a time. */
  function visLoop(): void {
    if (visRunning || visTimer || !visWanted) return
    const wait = visLastAsk + 16 - performance.now()
    if (wait > 0) {
      visTimer = setTimeout(() => {
        visTimer = null
        visLoop()
      }, wait)
      return
    }
    visRunning = true
    visLastAsk = performance.now()
    call<VisFrame>("vis.frame", visWanted)
      .then((vis) => {
        if (state.auto && beatsSeen >= 0 && Math.floor(vis.beats / 32) > Math.floor(beatsSeen / 32)) {
          setPalette((state.palette + 1) % PALETTES.length)
        }
        beatsSeen = vis.beats
        state.vis = vis
        redraw()
      })
      .catch(() => undefined)
      .finally(() => {
        visRunning = false
        visLoop()
      })
  }

  // Redraws on a timer only while something moves without the visualizer: the knob at 30 fps
  // while playing, the spinner at 80 ms while loading. Otherwise nothing runs.
  let ticker: NodeJS.Timeout | null = null
  let tickerMs = 0
  function tick(ms: number): void {
    if (ms === tickerMs) return
    if (ticker) clearInterval(ticker)
    ticker = ms ? setInterval(redraw, ms) : null
    tickerMs = ms
  }

  // ── View ──────────────────────────────────────────────────────────────────

  let lastViewAt = performance.now()
  function view(frame: Frame): void {
    const started = performance.now()
    lastFrame = frame
    const now = started
    const dt = Math.min(0.05, (now - lastViewAt) / 1000)
    lastViewAt = now
    const W = frame.rect.columns
    const H = frame.rect.rows
    albumCheck()
    if (palette.update(now)) frame.animate()
    const track = state.remote.track
    const accentInt = track ? palette.current[200]! : toInt(ACCENT)
    const accent = toHex(accentInt)
    const style = (fg: string, bg: string, bold = false) => frame.styles.style({ fg: fg as `#${string}`, bg: bg as `#${string}`, bold })
    const put = (x: number, y: number, value: string, fg: string, bg: string, bold = false, clip?: Rect) => text(frame, x, y, value, style(fg, bg, bold), clip)
    const fill = (rect: Rect, bg: string) => paint(frame, rect, { bg: bg as `#${string}` })
    const spinner = SPINNER[Math.floor(now / 80) % SPINNER.length]!
    const st = status()
    let loadingAnything = false
    let want: { count: number; points: number } | null = null

    fill(frame.rect, BG)

    if (W < 80 || H < 24) {
      const line1 = "Terminal too small"
      const line2 = `need 80×24 · have ${W}×${H}`
      const y = Math.max(0, Math.floor(H / 2) - 1)
      put(Math.max(0, Math.floor((W - widthOf(line1)) / 2)), y, fit(line1, W), TEXT, BG, true)
      put(Math.max(0, Math.floor((W - widthOf(line2)) / 2)), y + 1, fit(line2, W), TEXT3, BG)
      finish(null, false)
      return
    }

    // The visualizer in a rect, in the current mode.
    const drawVis = (rect: Rect, bgAt: (y: number) => number) => {
      const mode = MODES[state.mode]!
      const { count } = barLayout(rect.columns)
      want = { count, points: mode === "Scope" ? rect.columns * 2 : 0 }
      const vis = state.vis
      if (!vis) return
      if (mode === "Bars") drawBars(frame, rect, vis, palette.current, bgAt)
      else if (mode === "Scope") {
        trail.push(vis, rect)
        drawScope(frame, rect, trail, palette.current, bgAt)
      } else drawPlasma(frame, rect, vis, palette.current, plasma, dt)
    }

    const progressLine = (x: number, y: number, width: number, bg: string) => {
      if (!track) return
      if (st === "loading") {
        loadingAnything = true
        put(x, y, spinner, accent, bg)
        put(x + 1, y, " Loading…", TEXT3, bg)
        return
      }
      const duration = state.remote.duration || track.duration
      const pos = position(now)
      const left = clock(pos)
      const right = clock(duration)
      put(x, y, left, TEXT3, bg)
      const barX = x + widthOf(left) + 1
      const barW = width - widthOf(left) - widthOf(right) - 2
      if (barW > 2) {
        const ratio = duration > 0 ? Math.min(1, Math.max(0, pos / duration)) : 0
        const knob = Math.min(barW - 1, Math.floor(ratio * barW))
        put(barX, y, "━".repeat(knob), accent, bg)
        put(barX + knob, y, "●", accent, bg)
        put(barX + knob + 1, y, "─".repeat(barW - knob - 1), TEXT3, bg)
      }
      put(x + width - widthOf(right), y, right, TEXT3, bg)
    }

    // ── Fullscreen visualizer
    if (state.full) {
      const showOverlay = now - lastInput < OVERLAY_MS
      drawVis({ x: 0, y: 0, columns: W, rows: H }, () => toInt(BG))
      if (showOverlay && track) {
        fill({ x: 0, y: 0, columns: W, rows: 1 }, BG)
        const title = fit(track.title, Math.floor(W * 0.6))
        put(1, 0, title, TEXT, BG, true)
        put(1 + widthOf(title) + 2, 0, fit(track.artists, W - widthOf(title) - 4), TEXT2, BG)
        fill({ x: 0, y: H - 1, columns: W, rows: 1 }, BG)
        progressLine(1, H - 1, W - 2, BG)
      }
      if (showOverlay) {
        clearTimeout(overlayTimer)
        overlayTimer = setTimeout(redraw, OVERLAY_MS - (now - lastInput) + 10)
      }
      drawToast(frame, W, 0, put, fill)
      finish(want, loadingAnything)
      return
    }

    const wide = W >= 100 && H >= 30
    const playerRows = wide ? 5 : 3
    const main: Rect = wide ? { x: 25, y: 0, columns: W - 25, rows: H - playerRows } : { x: 0, y: 2, columns: W, rows: H - 2 - playerRows }
    const content: Rect = { x: main.x + 2, y: main.y + 1, columns: main.columns - 4, rows: main.rows - 1 }
    const pixels = (columns: number, rows: number): [number, number] => (frame.graphics ? [columns * 10, rows * 20] : [columns, rows * 2])

    const drawArt = (rect: Rect, url: string, bg: string) => {
      const [pw, ph] = pixels(rect.columns, rect.rows)
      const image = url ? art.image(url, pw, ph) : null
      if (image) {
        fill(rect, bg)
        drawImage(frame, rect, image)
        return
      }
      fill(rect, SURFACE2)
      put(rect.x + Math.floor((rect.columns - 1) / 2), rect.y + Math.floor((rect.rows - 1) / 2), "♪", TEXT3, SURFACE2)
    }

    const centered = (rect: Rect, message: string, fg = TEXT3, bg = BG) => {
      const value = fit(message, rect.columns)
      put(rect.x + Math.max(0, Math.floor((rect.columns - widthOf(value)) / 2)), rect.y + Math.floor(rect.rows / 2), value, fg, bg)
    }

    const loadingBlock = (rect: Rect, skeleton: boolean) => {
      loadingAnything = true
      put(rect.x, rect.y, spinner, accent, BG)
      put(rect.x + 1, rect.y, " Loading…", TEXT3, BG)
      if (!skeleton) return
      const titleX = rect.x + 7
      const titleW = Math.max(10, Math.floor((rect.columns - 9) * 0.5))
      for (let i = 0; i < SKELETON.length && 2 + i < rect.rows; i++) {
        put(titleX, rect.y + 2 + i, "▀".repeat(Math.max(1, Math.round(titleW * SKELETON[i]!))), SURFACE2, BG)
      }
    }

    const controls = (x: number, y: number, width: number, bg: string) => {
      const play = st === "playing" ? "❚❚" : "▶"
      const line = `◀◀   ${play}   ▶▶`
      const start = x + Math.max(0, Math.floor((width - widthOf(line)) / 2))
      put(start, y, "◀◀", TEXT2, bg)
      put(start + 5, y, play, accent, bg)
      put(start + 5 + widthOf(play) + 3, y, "▶▶", TEXT2, bg)
    }

    const volume = state.remote.volume
    const volumeLine = (x: number, y: number, bg: string) => {
      const filled = Math.round(volume / 10)
      put(x, y, "vol ", TEXT3, bg)
      put(x + 4, y, "━".repeat(filled), TEXT2, bg)
      put(x + 4 + filled, y, "─".repeat(10 - filled), TEXT3, bg)
      put(x + 14, y, ` ${volume}%`, TEXT2, bg)
    }
    const volumeWidth = 14 + widthOf(` ${volume}%`)

    // ── Navigation
    if (wide) {
      fill({ x: 0, y: 0, columns: 24, rows: H - playerRows }, SURFACE)
      for (let y = 0; y < H - playerRows; y++) put(24, y, "│", BORDER, BG)
      put(2, 1, "♪", accent, SURFACE)
      put(4, 1, "ytm", TEXT, SURFACE, true)
      TABS.forEach((tab, i) => {
        const y = 3 + i
        if (state.tab === tab.id) {
          fill({ x: 0, y, columns: 24, rows: 1 }, SURFACE2)
          put(0, y, "▌", accent, SURFACE2)
          put(2, y, tab.label, TEXT, SURFACE2, true)
        } else put(2, y, tab.label, TEXT2, SURFACE)
      })
      const accountY = H - playerRows - 2
      if (state.account) put(2, accountY, fit(state.account, 20), TEXT2, SURFACE)
      else if (state.accountKnown && !state.signedIn) put(2, accountY, "Signed out", TEXT3, SURFACE)
    } else {
      fill({ x: 0, y: 0, columns: W, rows: 1 }, SURFACE)
      put(1, 0, "♪", accent, SURFACE)
      put(3, 0, "ytm", TEXT, SURFACE, true)
      let x = 8
      for (const tab of TABS) {
        const active = state.tab === tab.id
        put(x, 0, tab.label, active ? TEXT : TEXT2, SURFACE, active)
        if (active) put(x, 1, "━".repeat(widthOf(tab.label)), accent, BG)
        x += widthOf(tab.label) + 2
      }
    }

    // ── Track tables
    const drawTracks = (rect: Rect, tracks: readonly Track[], list: ListState, focused: boolean, isPlaying: (t: Track, i: number) => boolean) => {
      const inner = rect.columns - 3
      const artistW = Math.floor(inner * 0.28)
      const albumW = wide ? Math.floor(inner * 0.22) : 0
      const gaps = 2 * (wide ? 4 : 3)
      const titleW = Math.max(4, inner - 4 - artistW - albumW - 6 - gaps)
      const numX = rect.x + 1
      const titleX = numX + 6
      const artistX = titleX + titleW + 2
      const albumX = artistX + artistW + 2
      const timeX = (wide ? albumX + albumW : artistX + artistW) + 2
      put(numX, rect.y, pad("#", 4, "right"), TEXT3, BG)
      put(titleX, rect.y, "Title", TEXT3, BG)
      put(artistX, rect.y, "Artist", TEXT3, BG)
      if (wide) put(albumX, rect.y, "Album", TEXT3, BG)
      put(timeX, rect.y, pad("Time", 6, "right"), TEXT3, BG)
      put(rect.x, rect.y + 1, "─".repeat(rect.columns - 1), BORDER, BG)
      const visible = Math.max(0, rect.rows - 2)
      scrollInto(list, tracks.length, visible)
      for (let row = 0; row < visible; row++) {
        const index = list.offset + row
        const t = tracks[index]
        if (!t) break
        const y = rect.y + 2 + row
        const hovered = focused && index === list.cursor
        const bg = hovered ? SURFACE2 : BG
        if (hovered) {
          fill({ x: rect.x, y, columns: rect.columns - 1, rows: 1 }, SURFACE2)
          put(rect.x, y, "▌", accent, SURFACE2)
        }
        const playing = isPlaying(t, index)
        if (playing && st === "playing") put(numX, y, pad(INDICATOR[Math.floor(now / 300) % 3]!, 4, "right"), accent, bg)
        else if (playing) put(numX, y, pad("▃▃▃", 4, "right"), TEXT3, bg)
        else put(numX, y, pad(String(index + 1), 4, "right"), TEXT3, bg)
        put(titleX, y, pad(t.title, titleW), playing ? accent : TEXT, bg)
        put(artistX, y, pad(t.artists, artistW), TEXT2, bg)
        if (wide) put(albumX, y, pad(t.album, albumW), TEXT2, bg)
        put(timeX, y, pad(t.duration ? clock(t.duration) : "", 6, "right"), TEXT3, bg)
      }
      if (tracks.length > visible && visible > 0) {
        const barX = rect.x + rect.columns - 1
        const thumb = Math.max(1, Math.round((visible * visible) / tracks.length))
        const top = Math.round((list.offset / Math.max(1, tracks.length - visible)) * (visible - thumb))
        for (let row = 0; row < visible; row++) {
          const on = row >= top && row < top + thumb
          put(barX, rect.y + 2 + row, on ? "┃" : "│", on ? TEXT3 : BORDER, BG)
        }
      }
    }

    const card = (x: number, y: number, title: string, subtitle: string, thumb: string, focused: boolean) => {
      drawArt({ x, y, columns: CARD_W, rows: CARD_ART_H }, thumb, BG)
      put(x, y + CARD_ART_H, fit(title, CARD_W), focused ? accent : TEXT, BG)
      put(x, y + CARD_ART_H + 1, fit(subtitle, CARD_W), TEXT2, BG)
      if (focused) put(x, y + CARD_ART_H + 2, "▔".repeat(CARD_W), accent, BG)
    }

    const playingId = track?.id ?? ""
    const byId = (t: Track) => t.id === playingId

    // ── Main pane
    const p = state.playlist && state.playlist.back === state.tab ? state.playlist : null
    if (p) {
      drawArt({ x: content.x, y: content.y, columns: 14, rows: 7 }, p.data?.thumb || p.thumb, BG)
      const tx = content.x + 16
      const tw = content.columns - 16
      put(tx, content.y + 1, p.kind === "album" ? "ALBUM" : "PLAYLIST", TEXT3, BG)
      put(tx, content.y + 2, fit(p.data?.name || p.title, tw), TEXT, BG, true)
      if (p.data) {
        const total = p.data.tracks.reduce((sum, t) => sum + t.duration, 0)
        const meta = [p.data.owner, `${p.data.count || p.data.tracks.length} songs`, clock(total)].filter(Boolean).join(" · ")
        put(tx, content.y + 3, fit(meta, tw), TEXT2, BG)
      }
      const table: Rect = { x: content.x, y: content.y + 8, columns: content.columns, rows: content.rows - 8 }
      if (p.loading) loadingBlock(table, true)
      else if (p.error) centered(table, `Error: ${p.error}`, ERROR)
      else if (p.data && !p.data.tracks.length) centered(table, "No songs")
      else if (p.data) drawTracks(table, p.data.tracks, p.list, true, byId)
    } else if (state.tab === "home") {
      const h = state.home
      if (h.loading) loadingBlock(content, false)
      else if (h.error && !h.sections.length) centered(content, `Error: ${h.error}`, ERROR)
      else if (!h.sections.length) centered(content, "Nothing here yet")
      else {
        const shelfH = 2 + CARD_H
        const fits = Math.max(1, Math.floor(content.rows / shelfH))
        if (h.shelf < h.scroll) h.scroll = h.shelf
        if (h.shelf >= h.scroll + fits) h.scroll = h.shelf - fits + 1
        const perView = Math.max(1, Math.floor((content.columns + CARD_GAP) / (CARD_W + CARD_GAP)))
        for (let i = 0; i < fits; i++) {
          const index = h.scroll + i
          const section = h.sections[index]
          if (!section) break
          const y = content.y + i * shelfH
          put(content.x, y + 1, fit(section.title, content.columns), TEXT, BG, true)
          const focusedCard = h.cards[index] ?? 0
          let start = h.hscroll[index] ?? 0
          if (focusedCard < start) start = focusedCard
          if (focusedCard >= start + perView) start = focusedCard - perView + 1
          h.hscroll[index] = start
          for (let c = 0; c < perView; c++) {
            const entry = section.items[start + c]
            if (!entry) break
            card(content.x + c * (CARD_W + CARD_GAP), y + 2, entry.title, entry.subtitle, entry.thumb, index === h.shelf && start + c === focusedCard)
          }
        }
      }
    } else if (state.tab === "search") {
      const s = state.search
      const boxW = content.columns
      const border = s.focused ? accent : BORDER
      const bx = content.x
      const by = content.y
      put(bx, by, "╭" + "─".repeat(boxW - 2) + "╮", border, BG)
      put(bx, by + 1, "│", border, BG)
      fill({ x: bx + 1, y: by + 1, columns: boxW - 2, rows: 1 }, SURFACE)
      put(bx + boxW - 1, by + 1, "│", border, BG)
      put(bx, by + 2, "╰" + "─".repeat(boxW - 2) + "╯", border, BG)
      put(bx + 2, by + 1, "/ ", TEXT3, SURFACE)
      const fieldX = bx + 4
      const fieldW = boxW - 6
      if (!s.value) {
        put(fieldX, by + 1, fit("Search songs, albums, artists", fieldW), TEXT3, SURFACE)
        if (s.focused) frame.cursor = { x: fieldX, y: by + 1 }
      } else {
        const before = widthOf(s.value.slice(0, s.cursor))
        if (before < s.scrollX) s.scrollX = before
        if (before > s.scrollX + fieldW - 1) s.scrollX = before - fieldW + 1
        put(fieldX, by + 1, sliceColumns(s.value, s.scrollX, fieldW), TEXT, SURFACE, false, { x: fieldX, y: by + 1, columns: fieldW, rows: 1 })
        if (s.focused) frame.cursor = { x: fieldX + before - s.scrollX, y: by + 1 }
      }
      const below: Rect = { x: content.x, y: by + 4, columns: content.columns, rows: content.rows - 4 }
      if (s.loading) loadingBlock(below, true)
      else if (s.submitted && !s.results.length && !s.error) centered(below, `No results for "${s.submitted}"`)
      else if (!s.submitted) centered(below, "Search songs, albums, artists")
      else if (s.results.length) drawTracks(below, s.results, s.list, !s.focused, byId)
      if (s.focused && s.sugOpen && s.suggestions.length) {
        const sy = by + 3
        put(bx, sy, "╭" + "─".repeat(boxW - 2) + "╮", BORDER, BG)
        s.suggestions.forEach((item, i) => {
          const y = sy + 1 + i
          const on = i === s.sugIndex
          const bg = on ? SURFACE2 : SURFACE
          put(bx, y, "│", BORDER, BG)
          fill({ x: bx + 1, y, columns: boxW - 2, rows: 1 }, bg)
          put(bx + 2, y, fit(item, boxW - 4), on ? TEXT : TEXT2, bg)
          put(bx + boxW - 1, y, "│", BORDER, BG)
        })
        put(bx, sy + 1 + s.suggestions.length, "╰" + "─".repeat(boxW - 2) + "╯", BORDER, BG)
      }
    } else if (state.tab === "library") {
      const l = state.library
      if (state.accountKnown && !state.signedIn) centered(content, "Sign in to see your library: run ytm login")
      else if (l.error) centered(content, `Error: ${l.error}`, ERROR)
      else if (!l.loaded) loadingBlock(content, false)
      else if (!l.playlists.length) centered(content, "No playlists")
      else {
        const perRow = Math.max(1, Math.floor((content.columns + CARD_GAP) / (CARD_W + CARD_GAP)))
        const blockH = CARD_H + 1
        const fits = Math.max(1, Math.floor((content.rows + 1) / blockH))
        const row = Math.floor(l.cursor / perRow)
        if (row < l.scroll) l.scroll = row
        if (row >= l.scroll + fits) l.scroll = row - fits + 1
        for (let r = 0; r < fits; r++) {
          for (let c = 0; c < perRow; c++) {
            const index = (l.scroll + r) * perRow + c
            const item = l.playlists[index]
            if (!item) break
            card(content.x + c * (CARD_W + CARD_GAP), content.y + r * blockH, item.name, item.count ? `${item.count} songs` : "Playlist", item.thumb, index === l.cursor)
          }
        }
      }
    } else if (state.tab === "queue") {
      if (!state.queue.length) centered(content, "Queue is empty · press a on a song to add it")
      else drawTracks(content, state.queue, state.queueList, true, (_t, i) => i === state.remote.index)
    } else if (state.tab === "now") {
      const top = mix(accentInt, toInt(BG), 1 - 0.18)
      const bgInt = (y: number) => mix(top, toInt(BG), Math.min(1, Math.max(0, main.rows <= 1 ? 1 : (y - main.y) / (main.rows - 1))))
      const bgAt = (y: number) => toHex(bgInt(y))
      for (let y = main.y; y < main.y + main.rows; y++) fill({ x: main.x, y, columns: main.columns, rows: 1 }, bgAt(y))
      if (!track) centered(main, "Nothing playing", TEXT3, bgAt(main.y + Math.floor(main.rows / 2)))
      else {
        const visRect: Rect = { x: main.x, y: main.y + main.rows - VIS_ROWS, columns: main.columns, rows: VIS_ROWS }
        const upper = main.rows - VIS_ROWS - 1
        const rows = Math.max(3, Math.min(22, upper - 1, Math.floor((main.columns - 4 - 4 - 30) / 2)))
        const cols = rows * 2
        const ax = main.x + 4
        const ay = main.y + Math.max(0, Math.floor((upper - rows) / 2))
        drawArt({ x: ax, y: ay, columns: cols, rows }, track.thumb, bgAt(ay))
        const tx = ax + cols + 4
        const tw = main.columns - (tx - main.x) - 2
        const lastY = main.y + upper
        let y = Math.max(main.y + 1, ay)
        const line = (fn: () => void) => {
          if (y < lastY) fn()
          y++
        }
        for (const l of wrap(track.title, tw).slice(0, 2)) line(() => put(tx, y, fit(l, tw), TEXT, bgAt(y), true))
        line(() => put(tx, y, fit(track.artists, tw), TEXT2, bgAt(y)))
        line(() => put(tx, y, fit([track.album, track.year].filter(Boolean).join(" · "), tw), TEXT3, bgAt(y)))
        y++
        line(() => progressLine(tx, y, tw, bgAt(y)))
        line(() => controls(tx, y, 13, bgAt(y)))
        y++
        line(() => put(tx, y, "UP NEXT", TEXT3, bgAt(y)))
        for (let i = 1; i <= 5; i++) {
          const next = state.queue[state.remote.index + i]
          if (!next) break
          line(() => {
            const title = fit(next.title, Math.floor(tw * 0.6))
            put(tx, y, title, TEXT, bgAt(y))
            const x2 = tx + widthOf(title) + 2
            put(x2, y, fit(next.artists, Math.max(0, tw - (x2 - tx))), TEXT2, bgAt(y))
          })
        }
        drawVis(visRect, bgInt)
      }
    }

    // ── Player bar
    const py = H - playerRows
    fill({ x: 0, y: py, columns: W, rows: playerRows }, SURFACE)
    const agentTag = state.remote.source === "agent" && track ? "AGENT" : ""
    if (wide) {
      drawArt({ x: 2, y: py, columns: 10, rows: 5 }, track?.thumb ?? "", SURFACE)
      const tx = 14
      const right = W - 22
      const tw = right - tx - 2
      if (!state.remote.mpv) put(tx, py, fit("mpv not found: sudo apt install mpv", tw), ERROR, SURFACE)
      else if (!track) {
        put(tx, py, "Nothing playing", TEXT3, SURFACE)
        put(tx, py + 1, "Press / to search", TEXT3, SURFACE)
      } else {
        const tagW = agentTag ? agentTag.length + 2 : 0
        put(tx, py, fit(track.title, tw - tagW), TEXT, SURFACE, true)
        if (agentTag) put(tx + tw - agentTag.length, py, agentTag, accent, SURFACE, true)
        put(tx, py + 1, fit([track.artists, track.album].filter(Boolean).join(" · "), tw), TEXT2, SURFACE)
        progressLine(tx, py + 3, tw, SURFACE)
        if (state.vis) drawMini(frame, right + 3, py, state.vis.mini, accentInt, toInt(SURFACE))
        if (!want) want = { count: 0, points: 0 }
      }
      controls(right, py + 1, 22, SURFACE)
      volumeLine(right + Math.floor((22 - volumeWidth) / 2), py + 3, SURFACE)
    } else {
      const tw = W - volumeWidth - 4
      if (!state.remote.mpv) put(1, py, fit("mpv not found: sudo apt install mpv", tw), ERROR, SURFACE)
      else if (!track) put(1, py, "Nothing playing", TEXT3, SURFACE)
      else {
        const glyph = st === "paused" ? "❚❚" : "▶"
        put(1, py, glyph, accent, SURFACE)
        const x = 1 + widthOf(glyph) + 1
        const tagW = agentTag ? agentTag.length + 1 : 0
        const titleLine = fit(`${track.title} · ${track.artists}`, tw - (x - 1) - tagW)
        put(x, py, titleLine, TEXT, SURFACE)
        if (agentTag) put(x + widthOf(titleLine) + 1, py, agentTag, accent, SURFACE, true)
        progressLine(1, py + 1, W - 2, SURFACE)
      }
      volumeLine(W - volumeWidth - 1, py, SURFACE)
      put(1, py + 2, fit(HINTS, W - 2), TEXT3, SURFACE)
    }
    drawToast(frame, W, py, put, fill)
    finish(want, loadingAnything)
  }

  function drawToast(
    frame: Frame,
    W: number,
    y: number,
    put: (x: number, y: number, value: string, fg: string, bg: string, bold?: boolean, clip?: Rect) => number,
    fill: (rect: Rect, bg: string) => void,
  ): void {
    if (!state.toast) return
    if (Date.now() >= state.toast.until) {
      state.toast = null
      return
    }
    const offset = Math.max(0, Math.round(state.toast.spring.update(frame)))
    const value = ` ${state.toast.text} `
    const x = W - 1 - widthOf(value) + offset
    fill({ x: Math.max(0, x), y, columns: Math.max(0, W - 1 - Math.max(0, x)), rows: 1 }, SURFACE)
    put(x, y, value, state.toast.color, SURFACE, false, { x: 0, y, columns: W - 1, rows: 1 })
  }

  /** After a frame: start or stop the visualizer loop and the timers, and time the frame. */
  function finish(want: { count: number; points: number } | null, loading: boolean): void {
    const st = status()
    const playing = st === "playing"
    visWanted = want && playing ? want : null
    if (visWanted) visLoop()
    tick(visWanted ? 0 : playing ? 33 : loading || st === "loading" ? 80 : 0)
    const end = performance.now()
    frameCount++
    frameTimes.push(end - lastViewAt)
    frameStamps.push(end)
    if (frameTimes.length > 4000) {
      frameTimes.splice(0, frameTimes.length - 4000)
      frameStamps.splice(0, frameStamps.length - 4000)
    }
  }

  // ── Keys ──────────────────────────────────────────────────────────────────

  function setTab(tab: Tab): void {
    state.tab = tab
    if (tab !== "search") state.search.focused = false
    if (tab === "library") loadLibrary()
  }

  function close(): void {
    dispose()
    options.onQuit?.()
  }

  function keys(key: Key, frame: Frame): boolean {
    if (key.event === "release") return false
    lastInput = performance.now()
    if (matchesShortcut(key, "ctrl+c")) {
      close()
      return true
    }
    if (state.full) {
      if (key.name === "escape" || (key.name === "char" && key.text === "f")) {
        state.full = false
        return true
      }
    }
    if (key.name === "tab" && !key.ctrl && !key.alt) {
      const at = TABS.findIndex((t) => t.id === state.tab)
      setTab(TABS[(at + (key.shift ? TABS.length - 1 : 1)) % TABS.length]!.id)
      return true
    }
    if (state.tab === "search" && state.search.focused && !state.full) return inputKeys(key)
    const ch = key.name === "char" && !key.ctrl && !key.alt ? key.text : ""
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
      case "v":
        state.mode = (state.mode + 1) % MODES.length
        trail.clear()
        saveState({ mode: state.mode })
        return true
      case "c":
        state.palettePicked = true
        setPalette((state.palette + 1) % PALETTES.length)
        toast(PALETTES[state.palette]!.name, "success")
        return true
      case "A":
        state.auto = !state.auto
        toast(`Auto palette ${state.auto ? "on" : "off"}`, "success")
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
        state.remote.volume = Math.min(100, state.remote.volume + 5)
        act("volume", { delta: 5 })
        return true
      case "-":
        state.remote.volume = Math.max(0, state.remote.volume - 5)
        act("volume", { delta: -5 })
        return true
    }
    if (state.full) return seekKeys(key) || true
    if (ch >= "1" && ch <= "5") {
      setTab(TABS[Number(ch) - 1]!.id)
      return true
    }
    if (ch === "/") {
      setTab("search")
      state.search.focused = true
      state.search.sugOpen = false
      return true
    }
    return paneKeys(key, ch, frame)
  }

  function inputKeys(key: Key): boolean {
    const s = state.search
    if (key.name === "enter") {
      runSearch(s.sugOpen && s.sugIndex >= 0 ? (s.suggestions[s.sugIndex] ?? s.value) : s.value)
      return true
    }
    if (key.name === "escape") {
      if (s.sugOpen) s.sugOpen = false
      else if (s.results.length) s.focused = false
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

  function listKeys(key: Key, list: ListState, tracks: readonly Track[], page: number): boolean {
    const total = tracks.length
    if (!total) return false
    let next = list.cursor
    if (key.name === "down") next++
    else if (key.name === "up") next--
    else if (key.name === "pagedown") next += page
    else if (key.name === "pageup") next -= page
    else if (key.name === "home") next = 0
    else if (key.name === "end") next = total - 1
    else return false
    list.cursor = Math.max(0, Math.min(total - 1, next))
    prefetchSoon(tracks[list.cursor])
    return true
  }

  function seekKeys(key: Key): boolean {
    if (key.name === "left" || key.name === "right") {
      act("seek", { seconds: key.name === "left" ? -5 : 5, relative: true })
      return true
    }
    return false
  }

  function paneKeys(key: Key, ch: string, frame: Frame): boolean {
    const page = Math.max(1, frame.rect.rows - 12)
    const p = state.playlist && state.playlist.back === state.tab ? state.playlist : null
    if (p) {
      if (key.name === "escape" || key.name === "backspace") {
        state.playlist = null
        return true
      }
      const tracks = p.data?.tracks ?? []
      if (listKeys(key, p.list, tracks, page)) return true
      const t = tracks[p.list.cursor]
      if (key.name === "enter" && t) {
        playFrom(tracks, p.list.cursor)
        return true
      }
      if (ch === "a" && t) {
        append(t)
        return true
      }
      return seekKeys(key)
    }
    switch (state.tab) {
      case "home": {
        const h = state.home
        const section = h.sections[h.shelf]
        if (!section) return false
        const at = h.cards[h.shelf] ?? 0
        if (key.name === "left" || key.name === "right") {
          h.cards[h.shelf] = Math.max(0, Math.min(section.items.length - 1, at + (key.name === "left" ? -1 : 1)))
          prefetchSoon(section.items[h.cards[h.shelf]!]?.track)
          return true
        }
        if (key.name === "up" || key.name === "down") {
          h.shelf = Math.max(0, Math.min(h.sections.length - 1, h.shelf + (key.name === "up" ? -1 : 1)))
          return true
        }
        const entry = section.items[at]
        if (!entry) return false
        if (key.name === "enter") {
          openEntry(entry)
          return true
        }
        if (ch === "a" && entry.track) {
          append(entry.track)
          return true
        }
        return false
      }
      case "search": {
        const s = state.search
        if (listKeys(key, s.list, s.results, page)) return true
        const t = s.results[s.list.cursor]
        if (key.name === "enter" && t) {
          playNow(t)
          return true
        }
        if (ch === "a" && t) {
          append(t)
          return true
        }
        return seekKeys(key)
      }
      case "library": {
        const l = state.library
        const total = l.playlists.length
        if (!total) return false
        const contentW = frame.rect.columns - (frame.rect.columns >= 100 && frame.rect.rows >= 30 ? 29 : 4)
        const perRow = Math.max(1, Math.floor((contentW + CARD_GAP) / (CARD_W + CARD_GAP)))
        const move: Record<string, number> = { left: -1, right: 1, up: -perRow, down: perRow }
        if (key.name in move) {
          l.cursor = Math.max(0, Math.min(total - 1, l.cursor + move[key.name]!))
          return true
        }
        const item = l.playlists[l.cursor]
        if (key.name === "enter" && item) {
          openPlaylist(item.id, "playlist", item.name, item.thumb)
          return true
        }
        return false
      }
      case "queue": {
        if (listKeys(key, state.queueList, state.queue, page)) return true
        if (key.name === "enter" && state.queue[state.queueList.cursor]) {
          act("queue.jump", { index: state.queueList.cursor })
          return true
        }
        if (ch === "d" && state.queue.length) {
          act("queue.remove", { index: state.queueList.cursor })
          state.queueList.cursor = Math.max(0, Math.min(state.queueList.cursor, state.queue.length - 2))
          return true
        }
        return seekKeys(key)
      }
      case "now":
        return seekKeys(key)
    }
  }

  function openEntry(entry: ListEntry): void {
    if (entry.kind === "song" && entry.track) playNow(entry.track)
    else if (entry.kind === "playlist" || entry.kind === "album") openPlaylist(entry.id, entry.kind, entry.title, entry.thumb)
  }

  let disposed = false
  function dispose(): void {
    if (disposed) return
    disposed = true
    clearImmediate(boot)
    clearTimeout(suggestTimer)
    clearTimeout(prefetchTimer)
    clearTimeout(overlayTimer)
    visWanted = null
    if (visTimer) clearTimeout(visTimer)
    tick(0)
    clientPromise?.then((c) => {
      c.onClose = null
      c.close()
    }).catch(() => undefined)
  }

  const theme = {
    primary: { fg: ACCENT as `#${string}`, bold: true },
    success: { fg: SUCCESS as `#${string}` },
    destructive: { fg: ERROR as `#${string}` },
    muted: { fg: TEXT3 as `#${string}` },
    highlight: { fg: TEXT as `#${string}`, bg: SURFACE2 as `#${string}` },
    selected: { bold: true },
    code: { fg: TEXT2 as `#${string}` },
    link: { fg: ACCENT as `#${string}`, underline: true },
    heading: { fg: TEXT as `#${string}`, bold: true },
    border: { fg: BORDER as `#${string}` },
    match: { fg: BG as `#${string}`, bg: ACCENT as `#${string}` },
  }

  return { options: { view, keys, theme }, state, frameTimes, frames: () => frameCount, frameStamps, client, dispose }
}

/** Keeps the cursor in view with 3 rows of context above and below. */
function scrollInto(list: ListState, total: number, visible: number): void {
  if (visible <= 0) return
  list.cursor = Math.max(0, Math.min(total - 1, list.cursor))
  const context = Math.min(3, Math.floor((visible - 1) / 2))
  if (list.cursor < list.offset + context) list.offset = list.cursor - context
  if (list.cursor > list.offset + visible - 1 - context) list.offset = list.cursor - visible + 1 + context
  list.offset = Math.max(0, Math.min(Math.max(0, total - visible), list.offset))
}

/** The part of `value` from column `from`, `width` columns wide. */
function sliceColumns(value: string, from: number, width: number): string {
  let column = 0
  let out = ""
  for (const ch of value) {
    const w = widthOf(ch)
    if (column >= from && column + w <= from + width) out += ch
    column += w
    if (column >= from + width) break
  }
  return out
}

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
