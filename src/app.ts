import {
  type AppOptions,
  createSpring,
  createTextEditing,
  createTransition,
  drawImage,
  easeOut,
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
import { cookieHeader } from "./auth.ts"
import { clampVolume, cookiesPath, hasCookies, loadState, saveState } from "./config.ts"
import { Player } from "./player.ts"
import {
  ACCENT,
  accentFrom,
  BG,
  BORDER,
  clock,
  ERROR,
  fit,
  INDICATOR,
  mix,
  pad,
  SPINNER,
  SUCCESS,
  SURFACE,
  SURFACE2,
  TEXT,
  TEXT2,
  TEXT3,
  toHex,
  toInt,
} from "./theme.ts"
import type { HomeSection, ListEntry, PlaylistSummary, PlaylistView, Track, YTMusic } from "./ytmusic.ts"

export type Tab = "home" | "search" | "library" | "queue" | "now"

export const TABS: { id: Tab; label: string }[] = [
  { id: "home", label: "Home" },
  { id: "search", label: "Search" },
  { id: "library", label: "Library" },
  { id: "queue", label: "Queue" },
  { id: "now", label: "Now Playing" },
]

const HINTS = "space play/pause  n next  p prev  ←/→ seek  +/- vol  / search  q quit"
const CARD_W = 18
const CARD_ART_H = 9
const CARD_GAP = 2
/** A card: art, title, subtitle, the focus line. */
const CARD_H = CARD_ART_H + 3
const SKELETON = [0.6, 0.45, 0.7, 0.5, 0.65, 0.4, 0.55, 0.48]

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

export interface State {
  tab: Tab
  signedIn: boolean
  account: string
  home: {
    loading: boolean
    error: string
    sections: HomeSection[]
    shelf: number
    cards: number[]
    scroll: number
    hscroll: number[]
  }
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
  }
  library: {
    loading: boolean
    loaded: boolean
    error: string
    playlists: PlaylistSummary[]
    cursor: number
    scroll: number
  }
  playlist: PlaylistState | null
  queue: Track[]
  current: number
  queueList: ListState
  volume: number
  toast: { text: string; color: string; until: number; spring: ReturnType<typeof createSpring> } | null
}

export interface Ytm {
  options: AppOptions
  state: State
  player: Player
  /** How long each view took, in ms, newest last (up to 2000). */
  frameTimes: number[]
  music: () => Promise<YTMusic>
  dispose: () => void
}

export interface YtmOptions {
  /** Called on q or Ctrl+C, after mpv is stopped. */
  onQuit?: () => void
}

export function createYtm(options: YtmOptions = {}): Ytm {
  const cookie = cookieHeader()
  const saved = loadState()
  const persistVolume = process.env.YTM_VOLUME === undefined || process.env.YTM_VOLUME === ""
  const state: State = {
    tab: "home",
    signedIn: cookie !== "",
    account: "",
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
    },
    library: { loading: false, loaded: false, error: "", playlists: [], cursor: 0, scroll: 0 },
    playlist: null,
    queue: [],
    current: -1,
    queueList: { cursor: 0, offset: 0 },
    volume: saved.volume,
    toast: null,
  }

  let lastFrame: Frame | null = null
  const redraw = () => lastFrame?.redraw()
  const editing = createTextEditing()
  const art = new Art(redraw)
  const frameTimes: number[] = []

  const player = new Player(state.volume, hasCookies() ? cookiesPath() : null, {
    onChange: redraw,
    onEnd: (reason, message) => {
      if (reason === "error") toast(`Error: ${shortError(message)}`, "error")
      next()
    },
  })

  // youtubei.js is heavy: it loads after the first frame is on screen.
  let musicPromise: Promise<YTMusic> | null = null
  const music = (): Promise<YTMusic> => {
    musicPromise ??= import("./ytmusic.ts").then((m) => new m.YTMusic(cookie))
    return musicPromise
  }

  const boot = setImmediate(() => {
    if (state.signedIn) {
      music()
        .then((m) => m.accountName())
        .then((name) => {
          state.account = name
          redraw()
        })
        .catch(() => undefined)
    }
    loadHome()
  })

  // ── Data ──────────────────────────────────────────────────────────────────

  function loadHome(): void {
    state.home.loading = true
    state.home.error = ""
    music()
      .then((m) => m.home())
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
    music()
      .then((m) => m.library())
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
    s.value = q
    s.cursor = q.length
    s.submitted = q
    s.loading = true
    s.error = ""
    s.results = []
    s.list = { cursor: 0, offset: 0 }
    s.sugOpen = false
    s.sugIndex = -1
    clearTimeout(suggestTimer)
    music()
      .then((m) => m.search(q))
      .then((results) => {
        if (serial !== searchSerial) return
        s.results = results
        // Enter now plays a result: the results take the keys.
        if (results.length) s.focused = false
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
      music()
        .then((m) => m.suggestions(query))
        .then((list) => {
          if (serial !== suggestSerial || !s.focused || s.value.trim() !== query) return
          s.suggestions = list
          s.sugIndex = -1
          s.sugOpen = list.length > 0
          redraw()
        })
        .catch(() => undefined)
    }, 250)
  }

  function openPlaylist(id: string, kind: "playlist" | "album", title: string, thumb: string): void {
    const view: PlaylistState = {
      id,
      kind,
      title,
      thumb,
      back: state.tab,
      loading: true,
      error: "",
      data: null,
      list: { cursor: 0, offset: 0 },
    }
    state.playlist = view
    music()
      .then((m) => m.playlist(id, kind))
      .then((data) => {
        view.data = data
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

  // ── Playback ──────────────────────────────────────────────────────────────

  let playSerial = 0
  function playIndex(index: number): void {
    const track = state.queue[index]
    if (!track) return idle()
    state.current = index
    state.queueList.cursor = index
    if (!player.available) {
      redraw()
      return
    }
    player.load(track.id).catch((error) => {
      toast(`Error: ${shortError(error)}`, "error")
    })
    redraw()
  }

  function idle(): void {
    state.current = -1
    player.stop().catch(() => undefined)
    redraw()
  }

  /** Plays a song now: the queue is the song, then its automix. */
  function playNow(track: Track): void {
    const serial = ++playSerial
    state.queue = [track]
    state.queueList = { cursor: 0, offset: 0 }
    playIndex(0)
    music()
      .then((m) => m.upNext(track.id))
      .then((list) => {
        if (serial !== playSerial) return
        state.queue.push(...list)
        redraw()
      })
      .catch(() => undefined)
  }

  /** Plays a list from a row: the queue is the list from there. */
  function playFrom(tracks: Track[], index: number): void {
    playSerial++
    state.queue = tracks.slice(index)
    state.queueList = { cursor: 0, offset: 0 }
    playIndex(0)
  }

  function append(track: Track): void {
    state.queue.push(track)
    toast("Added to queue", "success")
  }

  function next(): void {
    if (state.current >= 0 && state.current + 1 < state.queue.length) playIndex(state.current + 1)
    else idle()
  }

  function prev(): void {
    if (state.current < 0) return
    if (player.position() > 3 || state.current === 0) {
      player.seek(0, "absolute").catch(() => undefined)
      return
    }
    playIndex(state.current - 1)
  }

  function removeFromQueue(index: number): void {
    if (index < 0 || index >= state.queue.length) return
    state.queue.splice(index, 1)
    if (index < state.current) state.current--
    else if (index === state.current) {
      if (index < state.queue.length) playIndex(index)
      else idle()
    }
    state.queueList.cursor = Math.min(state.queueList.cursor, Math.max(0, state.queue.length - 1))
  }

  function setVolume(volume: number): void {
    state.volume = clampVolume(volume)
    player.setVolume(state.volume).catch(() => undefined)
    if (persistVolume) saveState({ volume: state.volume })
  }

  function toast(message: string, kind: "success" | "error"): void {
    const ms = kind === "success" ? 1500 : 4000
    const spring = createSpring(widthOf(message) + 4, { stiffness: 700, damping: 52 })
    spring.to(0)
    state.toast = { text: message, color: kind === "success" ? SUCCESS : ERROR, until: Date.now() + ms, spring }
    setTimeout(redraw, ms + 20).unref()
    redraw()
  }

  function currentTrack(): Track | null {
    return state.current >= 0 ? (state.queue[state.current] ?? null) : null
  }

  function status(): "idle" | "loading" | "playing" | "paused" {
    if (state.current < 0 || !player.available) return "idle"
    if (player.loading) return "loading"
    if (player.idle) return "loading"
    return player.paused ? "paused" : "playing"
  }

  function quit(): void {
    dispose()
    options.onQuit?.()
  }

  // ── Motion ────────────────────────────────────────────────────────────────

  let accentShown = toInt(ACCENT)
  let accentStart = accentShown
  let accentTarget = accentShown
  const accentMove = createTransition(1, { duration: 400, easing: easeOut })
  const accents = new Map<string, number>()

  function accentNow(frame: Frame): string {
    const track = currentTrack()
    let target = toInt(ACCENT)
    if (track?.thumb) {
      let known = accents.get(track.thumb)
      if (known === undefined) {
        const pixels = art.rgba(track.thumb, 64)
        if (pixels) {
          known = accentFrom(pixels) ?? toInt(ACCENT)
          accents.set(track.thumb, known)
        }
      }
      if (known !== undefined) target = known
    }
    if (target !== accentTarget) {
      accentStart = accentShown
      accentTarget = target
      accentMove.set(0)
      accentMove.to(1)
    }
    accentShown = mix(accentStart, accentTarget, accentMove.update(frame))
    return toHex(accentShown)
  }

  // Redraws on a timer only while something moves: the knob at 30 fps while playing, the
  // spinner at 80 ms while loading. Otherwise nothing runs.
  let ticker: NodeJS.Timeout | null = null
  let tickerMs = 0
  function tick(ms: number): void {
    if (ms === tickerMs) return
    if (ticker) clearInterval(ticker)
    ticker = ms ? setInterval(redraw, ms) : null
    tickerMs = ms
  }

  // ── View ──────────────────────────────────────────────────────────────────

  function view(frame: Frame): void {
    const started = performance.now()
    lastFrame = frame
    const now = performance.now()
    const W = frame.rect.columns
    const H = frame.rect.rows
    const accent = accentNow(frame)
    const style = (fg: string, bg: string, bold = false) =>
      frame.styles.style({ fg: fg as `#${string}`, bg: bg as `#${string}`, bold })
    const put = (x: number, y: number, value: string, fg: string, bg: string, bold = false, clip?: Rect) =>
      text(frame, x, y, value, style(fg, bg, bold), clip)
    const fill = (rect: Rect, bg: string) => paint(frame, rect, { bg: bg as `#${string}` })
    const spinner = SPINNER[Math.floor(now / 80) % SPINNER.length]!
    let loadingAnything = false

    fill(frame.rect, BG)

    if (W < 80 || H < 24) {
      const line1 = "Terminal too small"
      const line2 = `need 80×24 · have ${W}×${H}`
      const y = Math.max(0, Math.floor(H / 2) - 1)
      put(Math.max(0, Math.floor((W - widthOf(line1)) / 2)), y, fit(line1, W), TEXT, BG, true)
      put(Math.max(0, Math.floor((W - widthOf(line2)) / 2)), y + 1, fit(line2, W), TEXT3, BG)
      tick(0)
      record(started)
      return
    }

    const wide = W >= 100 && H >= 30
    const playerRows = wide ? 5 : 3
    const main: Rect = wide
      ? { x: 25, y: 0, columns: W - 25, rows: H - playerRows }
      : { x: 0, y: 2, columns: W, rows: H - 2 - playerRows }
    const content: Rect = { x: main.x + 2, y: main.y + 1, columns: main.columns - 4, rows: main.rows - 1 }
    const pixels = (columns: number, rows: number): [number, number] =>
      frame.graphics ? [columns * 10, rows * 20] : [columns, rows * 2]

    // Art, or the placeholder while it loads.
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

    const loadingBlock = (rect: Rect, skeleton: boolean, bgAt: (y: number) => string = () => BG) => {
      loadingAnything = true
      put(rect.x, rect.y, spinner, accent, bgAt(rect.y))
      put(rect.x + 1, rect.y, " Loading…", TEXT3, bgAt(rect.y))
      if (!skeleton) return
      const titleX = rect.x + 7
      const titleW = Math.max(10, Math.floor((rect.columns - 9) * 0.5))
      for (let i = 0; i < SKELETON.length && 2 + i < rect.rows; i++) {
        const y = rect.y + 2 + i
        put(titleX, y, "▀".repeat(Math.max(1, Math.round(titleW * SKELETON[i]!))), SURFACE2, bgAt(y))
      }
    }

    const progressLine = (x: number, y: number, width: number, bg: string) => {
      const track = currentTrack()
      if (!track) return
      const st = status()
      if (st === "loading") {
        loadingAnything = true
        put(x, y, spinner, accent, bg)
        put(x + 1, y, " Loading…", TEXT3, bg)
        return
      }
      const duration = player.duration || track.duration
      const position = player.position(now)
      const left = clock(position)
      const right = clock(duration)
      put(x, y, left, TEXT3, bg)
      const barX = x + widthOf(left) + 1
      const barW = width - widthOf(left) - widthOf(right) - 2
      if (barW > 2) {
        const ratio = duration > 0 ? Math.min(1, Math.max(0, position / duration)) : 0
        const knob = Math.min(barW - 1, Math.floor(ratio * barW))
        put(barX, y, "━".repeat(knob), accent, bg)
        put(barX + knob, y, "●", accent, bg)
        put(barX + knob + 1, y, "─".repeat(barW - knob - 1), TEXT3, bg)
      }
      put(x + width - widthOf(right), y, right, TEXT3, bg)
    }

    const controls = (x: number, y: number, width: number, bg: string) => {
      const playing = status() === "playing"
      const play = playing ? "❚❚" : "▶"
      const line = `◀◀   ${play}   ▶▶`
      const start = x + Math.max(0, Math.floor((width - widthOf(line)) / 2))
      put(start, y, "◀◀", TEXT2, bg)
      put(start + 5, y, play, accent, bg)
      put(start + 5 + widthOf(play) + 3, y, "▶▶", TEXT2, bg)
    }

    const volumeLine = (x: number, y: number, bg: string) => {
      const filled = Math.round(state.volume / 10)
      put(x, y, "vol ", TEXT3, bg)
      put(x + 4, y, "━".repeat(filled), TEXT2, bg)
      put(x + 4 + filled, y, "─".repeat(10 - filled), TEXT3, bg)
      put(x + 14, y, ` ${state.volume}%`, TEXT2, bg)
    }
    const volumeWidth = () => 14 + widthOf(` ${state.volume}%`)

    // ── Navigation chrome
    if (wide) {
      fill({ x: 0, y: 0, columns: 24, rows: H - playerRows }, SURFACE)
      for (let y = 0; y < H - playerRows; y++) put(24, y, "│", BORDER, BG)
      put(2, 1, "♪", accent, SURFACE)
      put(4, 1, "ytm", TEXT, SURFACE, true)
      TABS.forEach((tab, i) => {
        const y = 3 + i
        const active = state.tab === tab.id
        if (active) {
          fill({ x: 0, y, columns: 24, rows: 1 }, SURFACE2)
          put(0, y, "▌", accent, SURFACE2)
          put(2, y, tab.label, TEXT, SURFACE2, true)
        } else put(2, y, tab.label, TEXT2, SURFACE)
      })
      const accountY = H - playerRows - 2
      if (state.account) put(2, accountY, fit(state.account, 20), TEXT2, SURFACE)
      else if (!state.signedIn) put(2, accountY, "Signed out", TEXT3, SURFACE)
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
    const drawTracks = (
      rect: Rect,
      tracks: readonly Track[],
      list: ListState,
      focused: boolean,
      isPlaying: (track: Track, index: number) => boolean,
    ) => {
      const inner = rect.columns - 3
      const artistW = Math.floor(inner * 0.28)
      const albumW = wide ? Math.floor(inner * 0.22) : 0
      const gaps = 2 * (wide ? 4 : 3)
      const titleW = Math.max(4, inner - 4 - artistW - albumW - 6 - gaps)
      const numX = rect.x + 1
      const titleX = numX + 4 + 2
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
      const st = status()
      for (let row = 0; row < visible; row++) {
        const index = list.offset + row
        const track = tracks[index]
        if (!track) break
        const y = rect.y + 2 + row
        const hovered = focused && index === list.cursor
        const bg = hovered ? SURFACE2 : BG
        if (hovered) {
          fill({ x: rect.x, y, columns: rect.columns - 1, rows: 1 }, SURFACE2)
          put(rect.x, y, "▌", accent, SURFACE2)
        }
        const playing = isPlaying(track, index)
        if (playing && st === "playing") put(numX, y, pad(INDICATOR[Math.floor(now / 300) % 3]!, 4, "right"), accent, bg)
        else if (playing) put(numX, y, pad("▃▃▃", 4, "right"), TEXT3, bg)
        else put(numX, y, pad(String(index + 1), 4, "right"), TEXT3, bg)
        put(titleX, y, pad(track.title, titleW), playing ? accent : TEXT, bg)
        put(artistX, y, pad(track.artists, artistW), TEXT2, bg)
        if (wide) put(albumX, y, pad(track.album, albumW), TEXT2, bg)
        put(timeX, y, pad(track.duration ? clock(track.duration) : "", 6, "right"), TEXT3, bg)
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

    const playingId = currentTrack()?.id ?? ""
    const byId = (track: Track) => track.id === playingId

    // ── Main pane
    const playlistOpen = state.playlist && state.playlist.back === state.tab ? state.playlist : null
    if (playlistOpen) {
      const p = playlistOpen
      const thumb = p.data?.thumb || p.thumb
      drawArt({ x: content.x, y: content.y, columns: 14, rows: 7 }, thumb, BG)
      const tx = content.x + 16
      const tw = content.columns - 16
      put(tx, content.y + 1, p.kind === "album" ? "ALBUM" : "PLAYLIST", TEXT3, BG)
      put(tx, content.y + 2, fit(p.data?.name || p.title, tw), TEXT, BG, true)
      if (p.data) {
        const total = p.data.tracks.reduce((sum, t) => sum + t.duration, 0)
        const count = p.data.count || String(p.data.tracks.length)
        const meta = [p.data.owner, `${count} songs`, clock(total)].filter(Boolean).join(" · ")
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
          if (y + shelfH > content.y + content.rows + 1) break
          put(content.x, y + 1, fit(section.title, content.columns), TEXT, BG, true)
          const focusedCard = h.cards[index] ?? 0
          let start = h.hscroll[index] ?? 0
          if (focusedCard < start) start = focusedCard
          if (focusedCard >= start + perView) start = focusedCard - perView + 1
          h.hscroll[index] = start
          for (let c = 0; c < perView; c++) {
            const entry = section.items[start + c]
            if (!entry) break
            const x = content.x + c * (CARD_W + CARD_GAP)
            card(x, y + 2, entry.title, entry.subtitle, entry.thumb, index === h.shelf && start + c === focusedCard)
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
      if (!s.value) put(fieldX, by + 1, fit("Search songs, albums, artists", fieldW), TEXT3, SURFACE)
      else {
        const before = widthOf(s.value.slice(0, s.cursor))
        if (before < s.scrollX) s.scrollX = before
        if (before > s.scrollX + fieldW - 1) s.scrollX = before - fieldW + 1
        const visible = sliceColumns(s.value, s.scrollX, fieldW)
        put(fieldX, by + 1, visible, TEXT, SURFACE, false, { x: fieldX, y: by + 1, columns: fieldW, rows: 1 })
        if (s.focused) frame.cursor = { x: fieldX + before - s.scrollX, y: by + 1 }
      }
      if (s.focused && !s.value) frame.cursor = { x: fieldX, y: by + 1 }
      const below: Rect = { x: content.x, y: by + 4, columns: content.columns, rows: content.rows - 4 }
      if (s.loading) loadingBlock(below, true)
      else if (s.submitted && !s.results.length && !s.error) centered(below, `No results for "${s.submitted}"`)
      else if (!s.submitted) centered(below, "Search songs, albums, artists")
      else if (s.results.length) drawTracks(below, s.results, s.list, !s.focused, byId)
      if (s.focused && s.sugOpen && s.suggestions.length) {
        const rows = s.suggestions.length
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
        put(bx, sy + 1 + rows, "╰" + "─".repeat(boxW - 2) + "╯", BORDER, BG)
      }
    } else if (state.tab === "library") {
      const l = state.library
      if (!state.signedIn) centered(content, "Sign in to see your library: run ytm login")
      else if (l.loading || !l.loaded) {
        if (!l.error) loadingBlock(content, false)
        else centered(content, `Error: ${l.error}`, ERROR)
      } else if (!l.playlists.length) centered(content, "No playlists")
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
            const subtitle = item.count ? `${item.count} songs` : "Playlist"
            card(content.x + c * (CARD_W + CARD_GAP), content.y + r * blockH, item.name, subtitle, item.thumb, index === l.cursor)
          }
        }
      }
    } else if (state.tab === "queue") {
      if (!state.queue.length) centered(content, "Queue is empty · press a on a song to add it")
      else drawTracks(content, state.queue, state.queueList, true, (_t, i) => i === state.current)
    } else if (state.tab === "now") {
      const top = mix(toInt(accent), toInt(BG), 1 - 0.18)
      const bgAt = (y: number) => {
        const t = main.rows <= 1 ? 1 : (y - main.y) / (main.rows - 1)
        return toHex(mix(top, toInt(BG), Math.min(1, Math.max(0, t))))
      }
      for (let y = main.y; y < main.y + main.rows; y++) fill({ x: main.x, y, columns: main.columns, rows: 1 }, bgAt(y))
      const track = currentTrack()
      if (!track) centered(main, "Nothing playing", TEXT3, bgAt(main.y + Math.floor(main.rows / 2)))
      else {
        const rows = Math.max(4, Math.min(22, main.rows - 2, Math.floor((main.columns - 4 - 4 - 30) / 2)))
        const cols = rows * 2
        const ax = main.x + 4
        const ay = main.y + Math.floor((main.rows - rows) / 2)
        drawArt({ x: ax, y: ay, columns: cols, rows }, track.thumb, bgAt(ay))
        const tx = ax + cols + 4
        const tw = main.columns - (tx - main.x) - 2
        let y = ay
        const titleLines = wrap(track.title, tw).slice(0, 2)
        for (const line of titleLines) {
          put(tx, y, fit(line, tw), TEXT, bgAt(y), true)
          y++
        }
        put(tx, y, fit(track.artists, tw), TEXT2, bgAt(y))
        y++
        const albumLine = [track.album, track.year].filter(Boolean).join(" · ")
        put(tx, y, fit(albumLine, tw), TEXT3, bgAt(y))
        y += 2
        progressLine(tx, y, tw, bgAt(y))
        y += 2
        controls(tx, y, 13, bgAt(y))
        y += 2
        put(tx, y, "UP NEXT", TEXT3, bgAt(y))
        y++
        for (let i = 1; i <= 5; i++) {
          const nextTrack = state.queue[state.current + i]
          if (!nextTrack || y >= main.y + main.rows) break
          const title = fit(nextTrack.title, Math.floor(tw * 0.6))
          put(tx, y, title, TEXT, bgAt(y))
          const ax2 = tx + widthOf(title) + 2
          put(ax2, y, fit(nextTrack.artists, Math.max(0, tw - (ax2 - tx))), TEXT2, bgAt(y))
          y++
        }
      }
    }

    // ── Player bar
    const py = H - playerRows
    fill({ x: 0, y: py, columns: W, rows: playerRows }, SURFACE)
    const track = currentTrack()
    const st = status()
    if (wide) {
      drawArt({ x: 2, y: py, columns: 10, rows: 5 }, track?.thumb ?? "", SURFACE)
      const tx = 14
      const right = W - 22
      const tw = right - tx - 2
      if (!player.available) {
        put(tx, py, fit("mpv not found: sudo apt install mpv", tw), ERROR, SURFACE)
      } else if (!track) {
        put(tx, py, "Nothing playing", TEXT3, SURFACE)
        put(tx, py + 1, "Press / to search", TEXT3, SURFACE)
      } else {
        put(tx, py, fit(track.title, tw), TEXT, SURFACE, true)
        put(tx, py + 1, fit([track.artists, track.album].filter(Boolean).join(" · "), tw), TEXT2, SURFACE)
        progressLine(tx, py + 3, tw, SURFACE)
      }
      controls(right, py + 1, 22, SURFACE)
      volumeLine(right + Math.floor((22 - volumeWidth()) / 2), py + 3, SURFACE)
    } else {
      const vw = volumeWidth()
      const tw = W - vw - 4
      if (!player.available) put(1, py, fit("mpv not found: sudo apt install mpv", tw), ERROR, SURFACE)
      else if (!track) put(1, py, "Nothing playing", TEXT3, SURFACE)
      else {
        const glyph = st === "playing" ? "▶" : st === "paused" ? "❚❚" : "▶"
        put(1, py, glyph, accent, SURFACE)
        const x = 1 + widthOf(glyph) + 1
        const titleLine = fit(`${track.title} · ${track.artists}`, tw - (x - 1))
        put(x, py, titleLine, TEXT, SURFACE)
        progressLine(1, py + 1, W - 2, SURFACE)
      }
      volumeLine(W - vw - 1, py, SURFACE)
      put(1, py + 2, fit(HINTS, W - 2), TEXT3, SURFACE)
    }
    if (state.toast) {
      if (Date.now() < state.toast.until) {
        const offset = Math.max(0, Math.round(state.toast.spring.update(frame)))
        const value = ` ${state.toast.text} `
        const x = W - 1 - widthOf(value) + offset
        const clip: Rect = { x: 0, y: py, columns: W - 1, rows: 1 }
        // Over what the row shows there.
        fill({ x: Math.max(0, x), y: py, columns: Math.max(0, W - 1 - Math.max(0, x)), rows: 1 }, SURFACE)
        put(x, py, value, state.toast.color, SURFACE, false, clip)
      } else state.toast = null
    }

    tick(st === "playing" ? 33 : loadingAnything || st === "loading" ? 80 : 0)
    record(started)
  }

  function record(started: number): void {
    frameTimes.push(performance.now() - started)
    if (frameTimes.length > 2000) frameTimes.splice(0, frameTimes.length - 2000)
  }

  // ── Keys ──────────────────────────────────────────────────────────────────

  function setTab(tab: Tab): void {
    state.tab = tab
    if (tab !== "search") state.search.focused = false
    if (tab === "library") loadLibrary()
  }

  function keys(key: Key, frame: Frame): boolean {
    if (key.event === "release") return false
    if (matchesShortcut(key, "ctrl+c")) {
      quit()
      return true
    }
    if (key.name === "tab" && !key.ctrl && !key.alt) {
      const at = TABS.findIndex((t) => t.id === state.tab)
      const step = key.shift ? TABS.length - 1 : 1
      setTab(TABS[(at + step) % TABS.length]!.id)
      return true
    }
    if (state.tab === "search" && state.search.focused) return inputKeys(key)
    const ch = key.name === "char" && !key.ctrl && !key.alt ? key.text : ""
    if (ch === "q") {
      quit()
      return true
    }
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
    if (ch === " ") {
      player.togglePause().catch(() => undefined)
      return true
    }
    if (ch === "n") {
      next()
      return true
    }
    if (ch === "p") {
      prev()
      return true
    }
    if (ch === "+" || ch === "=") {
      setVolume(state.volume + 5)
      return true
    }
    if (ch === "-") {
      setVolume(state.volume - 5)
      return true
    }
    return paneKeys(key, ch, frame)
  }

  function inputKeys(key: Key): boolean {
    const s = state.search
    if (key.name === "enter") {
      if (s.sugOpen && s.sugIndex >= 0) runSearch(s.suggestions[s.sugIndex] ?? s.value)
      else runSearch(s.value)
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

  function listKeys(key: Key, list: ListState, total: number, page: number): boolean {
    if (!total) return false
    const last = total - 1
    let next = list.cursor
    if (key.name === "down") next++
    else if (key.name === "up") next--
    else if (key.name === "pagedown") next += page
    else if (key.name === "pageup") next -= page
    else if (key.name === "home") next = 0
    else if (key.name === "end") next = last
    else return false
    list.cursor = Math.max(0, Math.min(last, next))
    return true
  }

  function seekKeys(key: Key): boolean {
    if (key.name === "left") {
      player.seek(-5).catch(() => undefined)
      return true
    }
    if (key.name === "right") {
      player.seek(5).catch(() => undefined)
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
      if (listKeys(key, p.list, tracks.length, page)) return true
      const track = tracks[p.list.cursor]
      if (key.name === "enter" && track) {
        playFrom(tracks, p.list.cursor)
        return true
      }
      if (ch === "a" && track) {
        append(track)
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
          const delta = key.name === "left" ? -1 : 1
          h.cards[h.shelf] = Math.max(0, Math.min(section.items.length - 1, at + delta))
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
        if (listKeys(key, s.list, s.results.length, page)) return true
        const track = s.results[s.list.cursor]
        if (key.name === "enter" && track) {
          playNow(track)
          return true
        }
        if (ch === "a" && track) {
          append(track)
          return true
        }
        return seekKeys(key)
      }
      case "library": {
        const l = state.library
        const total = l.playlists.length
        if (!total) return false
        const content = frame.rect.columns - (frame.rect.columns >= 100 && frame.rect.rows >= 30 ? 29 : 4)
        const perRow = Math.max(1, Math.floor((content + CARD_GAP) / (CARD_W + CARD_GAP)))
        const move = { left: -1, right: 1, up: -perRow, down: perRow } as Record<string, number>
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
        if (listKeys(key, state.queueList, state.queue.length, page)) return true
        if (key.name === "enter" && state.queue[state.queueList.cursor]) {
          playIndex(state.queueList.cursor)
          return true
        }
        if (ch === "d") {
          removeFromQueue(state.queueList.cursor)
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
    tick(0)
    player.quit()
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

  return { options: { view, keys, theme }, state, player, frameTimes, music, dispose }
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

/** Runs the app in the terminal until q or Ctrl+C. */
export async function start(): Promise<number> {
  let app: ReturnType<typeof runApp> | null = null
  const ytm = createYtm({
    onQuit: () => app?.exit(0),
  })
  app = runApp(ytm.options)
  const end = () => {
    ytm.dispose()
    app?.exit(0)
  }
  process.once("SIGTERM", end)
  process.once("SIGHUP", end)
  return app.done()
}
