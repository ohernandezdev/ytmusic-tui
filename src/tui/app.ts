/**
 * The TUI's controller: the daemon connection and its events, what's loaded, the keys (from the
 * action registry, src/actions), the mouse, the visualizer loop and the frame clock. It draws
 * nothing itself: each frame builds a view model and hands it to src/tui/screens.
 */
import { EventEmitter } from "node:events"
import { readFileSync, writeFileSync, writeSync } from "node:fs"
import { noteBrokenImage } from "../ui/image-log.ts"
import { join } from "node:path"
import { type AppOptions, createImage, type Frame, type Image, type Key, runApp } from "tui"
import { capOf, KeyMap, panelCap } from "../actions/keys.ts"
import { ACTIONS } from "../actions/registry.ts"
import type { ActionCtx, UiHost } from "../actions/types.ts"
import { Art } from "../art.ts"
import { artistAt, artistsOf } from "../artists.ts"
import { Client } from "../client.ts"
import { hasCookies } from "../config.ts"
import { PRESETS } from "../eq.ts"
import { getLang, hasString, isLang, longDate, setLang, shortTime, type StringId, t } from "../i18n/index.ts"
import { RpcError } from "../rpc.ts"
import { Canvas, type Hit } from "../ui/canvas.ts"
import { type Ctx, SpectrogramMotion, SunMotion, WavesMotion, type IconName, type IconSet, ScopeMotion, TerrainMotion, toastTtl } from "../ui/components/index.ts"
import { CellCache, type CellEngine, type CellImage, renderCells, squareCrop } from "../ui/image.ts"
import { colorOf, IMAGE_SETTINGS, loadUi, saveUi, type UiSettings, VIZ_NAMES } from "../ui/settings.ts"
import { imageEngine } from "../ui/engine.ts"
import { IconImages } from "../ui/icons/raster.ts"
import { ByteLru } from "../art.ts"
import { nerdFontInstalled, nerdMonoAvailable } from "../fonts.ts"
import { glyphMapper } from "../ui/glyphs.ts"
import { accountFrom, loginView, type LoginState } from "../login/view.ts"
import { doneToast, LoginPicker } from "../login/tui.ts"
import { loginPanelRect } from "../ui/components/login.ts"
import { loginSource as loginSourceNow } from "../login/source.ts"
import { encodeIterm } from "../ui/iterm.ts"
import { colorDepth, detectTerminal, withDa1, exactCell as exactCellOf, fontTipOf, FRAME_SETTINGS, type FrameSetting, frameStyle, itermImagesOk, parseXtversion, type TerminalReport, terminalLines } from "../ui/terminal.ts"
import { encodeSixel, fitPixels } from "../ui/sixel.ts"
import { KittyStore } from "../ui/kitty-store.ts"
import type { Onset } from "../arcade/chart.ts"
import { ArcadeGame, DIFFICULTIES, type Difficulty, type Grade } from "../arcade/game.ts"
import { loadArcade, recordResult, saveArcadeSettings } from "../arcade/store.ts"
import type { ArcadeView } from "../ui/components/arcade.ts"
import { Surfaces } from "../ui/surface.ts"
import { ratios, ACCENT_PRESETS, BG_PRESETS } from "../ui/tokens.ts"
import type { SettingsItem } from "../ui/components/overlay.ts"
import { albumAccent, BASIC_16, DEFAULT_ACCENT, derive, nearest256, quantize, ThemeFade, type Tokens } from "../ui/tokens.ts"
import type { AlbumSummary, ArtistPage, ArtistSummary, HomeSection, PlaylistSummary, PlaylistView, Track } from "../ytmusic.ts"
import { type LayoutName, type Panel, PANELS, panelOn, pickLayout } from "./layout.ts"
import { drawScreen } from "./screens/layouts.ts"
import { localReason, SIDEBAR_MOODS } from "./screens/parts.ts"
import type { Fault, Handlers, VisData, VM } from "./screens/vm.ts"
import { EMPTY_REMOTE, type FaultId, type Focus, type HomeTab, list, type MenuEntry, type Page, type Remote, type Row, type State, type View } from "./state.ts"

// Read here, not from demo.ts: that module loads youtubei.js, which the UI doesn't need (memory).
const DEMO = /^(1|true|yes)$/i.test(process.env.YTM_DEMO ?? "")
const DOUBLE_MS = 400
const UNDO_MS = 5000
const QUIT_MS = 1500
const MARKS = process.env.YTM_MARKS ?? ""
/** Tests: the action buttons' images lose their pixels (an image no path can encode). */
const BROKEN_IMAGE = process.env.YTM_TEST_BROKEN_IMAGE === "1"

/** An image whose pixels are all there (width × height RGBA): any other can't be drawn or dimmed. */
function drawable(image: Image | null | undefined): image is Image {
  return !!image && image.width > 0 && image.height > 0 && !!image.pixels && image.pixels.length >= image.width * image.height * 4
}
let marksWritten = ""
/** C15: how long the fullscreen info row stays. */
const INFO_MS = 4000
const RELEASE_MS = 400
const VIEWS: View[] = ["home", "search", "library", "playlists", "liked"]
const VIZ_MODES: readonly string[] = VIZ_NAMES
const VERSION = (() => {
  try {
    return `v${JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "package.json"), "utf8")).version}`
  } catch {
    return ""
  }
})()

export interface Ytm {
  options: AppOptions
  state: State
  frameTimes: number[]
  /** Each frame's CPU time on the main thread, ms: what a busy machine can't inflate, unlike frameTimes. */
  frameCpu: number[]
  frameStamps: number[]
  frames: () => number
  client: () => Promise<Client>
  dispose: () => void
  /** Runs an action as its key would (tests, the daemon's ui.do relay). */
  run: (id: string, args?: Record<string, unknown>) => Promise<unknown>
  debug: {
    layout: () => LayoutName
    hits: () => Hit[]
    tokens: () => Tokens
    canvas: Canvas
    /** Images dropped or skipped because they couldn't be drawn (no pixels, a failed encode). */
    brokenImages: () => number
    /** The waveform's loudness history (samples). */
    loudness: () => number
    /** Ondas' three ribbon amplitudes. */
    waves: () => number[]
    /** Arcade's round (tests): the game, the song's position now, the results once over. */
    arcade: () => { game: ArcadeGame; now: number; results: ReturnType<ArcadeGame["results"]> | null; record: boolean } | null
  }
  /** What to print after the UI closes (A15). */
  exitMessage: () => string
  /** The terminal window gained or lost the focus (focus reporting, ?1004h): C11's throttle. */
  focusChanged: (focused: boolean) => void
  /** The terminal's cell size in pixels (its answer to CSI 16t). */
  cellPixels: (w: number, h: number) => void
  /** The terminal answered DA1 with sixel (attribute 4). */
  sixelSupported: () => void
  /** The terminal's XTVERSION reply (CSI > q): its name and version. */
  terminalVersion: (name: string) => void
  /** XTSMGRAPHICS' sixel geometry answer (CSI ? 2 ; 0 ; w ; h S): xterm.js' canvas in px. */
  graphicsGeometry: (w: number, h: number) => void
  /** What ytm detected about its terminal (`ytm doctor --terminal`, the keycaps screen). */
  terminalReport: () => TerminalReport
  /** The sixel bytes to write after the frame tui just wrote. */
  takeSixel: () => string
}

export interface YtmOptions {
  onQuit?: () => void
  /** Open with Arcade on (`ytm arcade`). */
  arcade?: boolean
  /** `ytm dev keycaps`: the keycaps, buttons and transport sheet instead of the player. */
  devKeycaps?: boolean
  /** `ytm dev arcade-digits`: Arcade's big digits in each look instead of the player. */
  devDigits?: boolean
  /** `YTM_DEV_LOGIN=<state>`: the sign-in picker in that state over the player (the spec's sheet). */
  devLogin?: LoginState | null
  /** Tests: the picker's profiles (made-up ones: never the real profiles from a test). */
  loginDetect?: () => Promise<import("../login/model.ts").Candidate[]>
}

export function createYtm(options: YtmOptions = {}): Ytm {
  let ui: UiSettings = loadUi()
  // Nerd glyphs only with a Nerd symbols font installed: else the setting resolves to the plain
  // Unicode set (no tofu), and says so once.
  // auto (the default): Nerd only where its glyphs keep to one cell (built in, or the Mono font).
  let nerdOk = ui.icons === "nerd" ? nerdFontInstalled() : ui.icons === "auto" ? nerdMonoAvailable() : false
  // The terminal's profile (odd/tasks/terminal-profiles.md); XTVERSION refines it when it answers.
  let terminal = detectTerminal(process.env)
  /** The terminal's XTVERSION reply ("" until it answers). */
  let xtversionName = ""
  const depth = () => colorDepth(process.env, terminal)
  const iconSet = (): IconSet => ((ui.icons === "nerd" || ui.icons === "auto") && nerdOk ? "nerd" : "unicode")
  const s: State = {
    view: "home",
    homeTab: "queue",
    libTab: "playlists",
    tabletTab: "now",
    focus: "player",
    navCursor: 0,
    connected: false,
    everConnected: false,
    daemonDown: false,
    offline: false,
    signedIn: false,
    account: "",
    remote: { ...EMPTY_REMOTE },
    remoteAt: performance.now(),
    queue: [],
    home: { loading: true, error: "", sections: [] },
    moods: { names: [], genres: [] },
    search: { value: "", focused: false, selected: false, lastKey: -Infinity, submitted: "", loading: false, error: "", songs: [], albums: [], artists: [], suggestions: [], sugIndex: -1 },
    library: { loading: false, loaded: false, error: "", playlists: [], liked: [], likedLoaded: false },
    taste: [],
    page: null,
    pages: [],
    back: "home",
    lists: {},
    overlay: null,
    fullscreen: false,
    vizOverlay: false,
    viz: ui.viz,
    toast: null,
    flashes: new Map(),
    quitArmed: -Infinity,
    stopArmed: -Infinity,
    stopped: false,
    agentUndo: false,
    moodPending: null,
    likedIds: new Set(),
    moodRefining: null,
    infoAt: -Infinity,
    helpTop: 0,
    // -Infinity: in a player's first 2.5 s, 0 read as "armed a moment ago" and removed at once.
    removeArmed: -Infinity,
    undoAt: 0,
    createdPlaylist: null,
    panels: ui.panels,
    firstRun: false,
    booted: false,
    scrub: null,
    volumeDrag: false,
    eqBand: 0,
    agentActed: false,
    moodBuilding: null,
  }

  let frame: Frame | null = null
  let disposed = false
  let frameCount = 0
  const frameTimes: number[] = []
  const frameCpu: number[] = []
  const frameStamps: number[] = []
  const redraw = () => frame?.redraw()
  const canvas = new Canvas()
  // H3: the album accent follows the art when its pixels arrive (they load after the track starts).
  const art = new Art(() => {
    if (ui.accent === "album" && accentOf() !== accentNow) retheme()
    redraw()
  }, createImage)
  const cells = new CellCache()
  const iconImages = new IconImages(redraw, createImage)
  // In-process images (the progress bar…): drawn on demand, cached by look and cell size.
  // Room for every image on screen at once (judging #6: a 250×80 cover alone is ~2.6 MB; an evicted
  // visible one was made again every frame).
  const pixImages = new ByteLru<Image>(12 << 20)
  // YTM_KITTY_BUDGET (MB): a smaller budget for the long-session check (scripts/resize-ghostty.ts).
  // Animated images (terrain, waveforms): one id each, redrawn in place, sent compressed.
  const surfaces = new Surfaces()
  const kittyStore = new KittyStore(Number(process.env.YTM_KITTY_BUDGET) > 0 ? Number(process.env.YTM_KITTY_BUDGET) * 1048576 : undefined)
  const pixImage = (key: string, cols: number, rows: number, draw: (w: number, h: number) => Uint8Array | null): Image | null => {
    // Whole px a cell (the drawers crop by cell: a fractional cell, xterm.js' 8.66 px, would shear
    // them); the sixel path then fits the image to the cells' exact px.
    const w = Math.max(4, cols * Math.round(cellPx.w * 2))
    const h = Math.max(4, rows * Math.round(cellPx.h * 2))
    const k = `${key}|${w}x${h}`
    const found = pixImages.get(k)
    if (found) return found
    const rgba = draw(w, h)
    if (!rgba) return null
    const image = createImage(rgba, w, h)
    // Tests (test/modal-images.test.ts): an image whose pixels are gone, the owner's Mac crash.
    if (BROKEN_IMAGE && key.startsWith("button2")) (image as { pixels?: Uint8Array }).pixels = undefined
    pixImages.set(k, image, rgba.length)
    return image
  }
  const keymap = new KeyMap()
  const terrainMotion = new TerrainMotion()
  const scopeMotion = new ScopeMotion()
  const wavesMotion = new WavesMotion()
  const spectrogramMotion = new SpectrogramMotion()
  const sunMotion = new SunMotion()
  let pointer: { x: number; y: number } | null = null
  let layout: LayoutName = "desktop"
  let W = 0
  let H = 0

  // ── Theme ────────────────────────────────────────────────────────────────
  const accentOf = (): number => {
    if (ui.accent !== "album") return ui.accent
    const thumb = s.remote.track?.thumb
    const px = thumb ? art.rgba(thumb, 32) : null
    return (px && albumAccent(px, ui.bg)) ?? DEFAULT_ACCENT
  }
  let accentNow = accentOf()
  const fade = new ThemeFade(derive(ui.bg, accentNow, { album: ui.accent === "album" }))
  function retheme(now = performance.now()): void {
    // The old theme's images leave the terminal once the frames stop placing them.
    kittyStore.refresh()
    const a = accentOf()
    const next = derive(ui.bg, a, { album: ui.accent === "album" })
    accentNow = a
    fade.set(next, now)
    redraw()
  }

  // ── Daemon ───────────────────────────────────────────────────────────────
  let clientPromise: Promise<Client> | null = null
  const client = (): Promise<Client> => {
    if (disposed) return Promise.reject(new Error("closed"))
    clientPromise ??= Client.connect(!s.everConnected).then(async (c) => {
      s.everConnected = true
      c.onClose = () => {
        // A5: the daemon died: playback stops, the fault shows, R starts it again.
        s.connected = false
        s.daemonDown = true
        s.remote = { ...EMPTY_REMOTE, volume: s.remote.volume, eq: s.remote.eq }
        clientPromise = null
        redraw()
      }
      await c.subscribe(onEvent)
      s.connected = true
      s.daemonDown = false
      return c
    })
    clientPromise.catch(() => {
      clientPromise = null
      if (s.everConnected) s.daemonDown = true
    })
    return clientPromise
  }
  const call = <T = any>(method: string, params: Record<string, unknown> = {}): Promise<T> => client().then((c) => c.call<T>(method, params))

  function errorText(error: unknown): string {
    if (error instanceof RpcError) {
      const code = (error.data as { error?: string } | undefined)?.error
      if (code === "signed-out") return t("err.signedOut")
      if (code === "nothing-playing") return t("err.likeNothing")
      if (code === "playing-row") return error.message
    }
    const m = error instanceof Error ? error.message : String(error)
    if (/ENOENT|ECONNREFUSED|not connected|closed the connection/i.test(m)) return t("err.socket")
    if (/fetch failed|ENOTFOUND|ETIMEDOUT|network|EAI_AGAIN/i.test(m)) return t("err.offline")
    if (/sign in|401|403/i.test(m)) return t("err.auth")
    // C8: never the raw (English, technical) message on screen; the log keeps it.
    return t("err.generic")
  }
  function toast(text: string, kind: "info" | "error" | "agent" = "info", ttl?: number): void {
    s.toast = { text, kind, at: performance.now(), ttl: ttl ?? toastTtl(kind === "agent" ? "info" : kind) }
    // C15: in fullscreen a toast shows on the info row, which stays 4 s.
    s.infoAt = s.toast.at
    redraw()
  }
  const fail = (error: unknown) => toast(errorText(error), "error")

  function setRemote(data: Partial<Remote>): void {
    const before = s.remote.track?.id
    const wasPaused = s.remote.paused
    s.remote = { ...EMPTY_REMOTE, ...s.remote, ...data }
    s.remoteAt = performance.now()
    if (s.remote.track?.id !== before) onTrackStart()
    if (s.remote.paused && !wasPaused) pausedAt = performance.now()
  }

  /** What a state-changed event can change on screen, besides the position the UI interpolates. */
  const visible = (r: Remote) => JSON.stringify([r.track?.id, r.paused, r.loading, r.playing, r.liked, r.volume, r.shuffle, r.repeat, r.dj, r.mood, r.tier, r.fault, r.mpv, r.eq, layout === "desktop" || layout === "laptop" ? r.kbps : 0])

  function onEvent(event: string, data: any): void {
    switch (event) {
      case "track-changed":
        setRemote(data as Remote)
        break
      case "state-changed": {
        // The daemon's 1 Hz heartbeat: a redraw only when something shown changed or the clock drifted.
        const before = visible(s.remote)
        const predicted = position(performance.now())
        setRemote(data as Remote)
        if (visible(s.remote) === before && Math.abs(position(performance.now()) - predicted) < 0.5) return
        break
      }
      case "queue-changed":
        s.queue = data.tracks as Track[]
        s.remote.index = data.current
        break
      case "mood-refining":
        s.moodRefining = String(data.mood)
        break
      case "mood-building":
        // QA r2 Now Playing M10: an agent's mood takes a while: say so at once (the spinner on
        // its sidebar row, a warn toast) until it lands (agent-action) or fails.
        s.moodRefining = String(data.mood)
        toast(t("toast.agentMoodBuilding", { mood: moodLabel(String(data.mood)) }), "agent", 60_000)
        break
      case "mood-refined":
        if (s.moodRefining === data.mood) {
          s.moodRefining = null
          toast(t("mood.started", { mood: moodLabel(String(data.mood)), n: Number(data.added) }))
        }
        s.moodPending = null
        break
      case "mood-failed":
        s.moodRefining = null
        s.moodPending = null
        toast(t("mood.failed", { mood: moodLabel(String(data.mood)) }), "error")
        break
      case "mood-changed":
        s.remote.mood = data.mood
        s.remote.moodReason = data.reason
        if (s.moodBuilding) {
          toast(t("mood.ready", { mood: moodLabel(data.mood), n: Math.max(0, s.queue.length - s.remote.index - 1) }))
          s.moodBuilding = null
        }
        break
      case "agent-action":
        // C5: what the agent did and why, undoable with U for 10 s.
        s.agentActed = true
        if (data.mood && s.moodRefining === data.mood) s.moodRefining = null
        s.undoAt = performance.now()
        s.agentUndo = true
        if (data.mood) toast(data.reason ? t("toast.agentMoodWhy", { mood: moodLabel(data.mood), reason: localReason(String(data.reason)) }) : t("toast.agentMood", { mood: moodLabel(data.mood), n: data.added }), "agent", 5000)
        else toast(t("toast.agentAdded", { title: String(data.title ?? ""), reason: data.reason ? localReason(String(data.reason)) : "—" }), "agent", 5000)
        break
      case "liked-changed":
        s.likedIds = new Set(data.ids as string[])
        break
      case "agent-refused":
        // A refusal isn't the agent acting: only the toast.
        // QA r2 Now Playing M4: each refusal in its own words ("you picked" only when you did).
        toast(refusalText(String(data.error), String(data.cls ?? "")), "info")
        break
      case "error":
        toast(hasString(String(data.id)) ? t(data.id as StringId) : errorText(data.message), "error")
        break
      case "ui":
        // An agent may open the sign-in picker (nothing is read until the user picks and says yes
        // with a keystroke of its own), never more: no reimport, no arguments (red-team).
        if (data.source === "agent" && String(data.action) === "login") {
          if (s.overlay?.kind !== "login") login()
          break
        }
        void local(String(data.action), (data.args ?? {}) as Record<string, unknown>)
        break
    }
    redraw()
  }

  /** §6.13 an agent refusal's toast, per error and (asked-for changes) per what it wanted. */
  function refusalText(error: string, cls: string): string {
    if (error === "dj-off") return t("toast.agentRefusedDj")
    if (error === "rate-limited") return t("toast.agentRefusedRate")
    if (error === "reason-required") return t("toast.agentRefusedWhy")
    if (error === "user-asked-required") {
      const want: Record<string, StringId> = { "now-playing": "dj.want.nowPlaying", "user-queue": "dj.want.queue", account: "dj.want.account", settings: "dj.want.settings" }
      return t("toast.agentRefusedAsk", { action: t(want[cls] ?? "dj.want.settings") })
    }
    return t("toast.agentRefused")
  }

  const moodLabel = (m: string) => (hasString(`mood.${m}`) ? t(`mood.${m}` as StringId) : m)

  const boot = setImmediate(() => {
    if (ui.icons === "nerd" && !nerdOk) toast(t("toast.nerdMissing"), "info", 6000)
    client()
      .then(async () => {
        const [status, queue] = await Promise.all([call<Remote>("status"), call<{ tracks: Track[]; current: number }>("queue.list")])
        setRemote(status)
        s.queue = queue.tracks
        list(s, "queue").cursor = 1
        // §15.8: first run (no history) opens on Buscar with the field focused.
        const history = await call<unknown[]>("history", { limit: 1 }).catch(() => [1])
        s.firstRun = history.length === 0 && !status.track
        if (s.firstRun) {
          s.view = "search"
          focusSearch(false)
        }
        s.booted = true
        redraw()
        call<{ name: string; signedIn: boolean }>("account")
          .then((a) => {
            s.account = a.name
            s.signedIn = a.signedIn
            loadLibrary()
            return call<{ ids: string[] }>("liked")
          })
          .then((l) => {
            if (l) s.likedIds = new Set(l.ids)
            redraw()
          })
          .catch(() => undefined)
        call<{ artists: { name: string; weight: number }[] } | null>("taste")
          .then((tt) => {
            s.taste = tt?.artists ?? []
          })
          .catch(() => undefined)
        call<{ moods: { name: string }[] }>("moods")
          .then((m) => {
            s.moods.names = m.moods.map((x) => x.name)
            redraw()
          })
          .catch(() => undefined)
        loadHome()
        // An agent acted before: the DJ row shows (C5).
        s.agentActed = (await call<{ source: string }[]>("history", { limit: 200 }).catch(() => [])).some((e) => e.source === "agent")
      })
      .catch(() => {
        s.home.loading = false
        s.daemonDown = true
        redraw()
      })
  })

  // ── Data ─────────────────────────────────────────────────────────────────
  function loadHome(): void {
    s.home.loading = true
    // F12: YouTube's shelf names in the UI's language.
    call<HomeSection[]>("home", { lang: getLang() })
      .then((sections) => {
        s.home.sections = sections
        s.home.error = ""
        s.offline = false
      })
      .catch((error) => {
        s.home.error = errorText(error)
        // A13: a network error at boot is the offline fault, not a silent empty Home.
        if (/offline|conexión/i.test(s.home.error) || /fetch failed|ENOTFOUND|network/i.test(String(error))) s.offline = true
      })
      .finally(() => {
        s.home.loading = false
        redraw()
      })
  }

  function loadLibrary(force = false): void {
    if (!s.signedIn || s.library.loading || (s.library.loaded && !force)) return
    s.library.loading = true
    call<PlaylistSummary[]>("library")
      .then((p) => {
        s.library.playlists = p
        s.library.loaded = true
        s.library.error = ""
      })
      .catch((error) => {
        s.library.error = errorText(error)
      })
      .finally(() => {
        s.library.loading = false
        redraw()
      })
    call<PlaylistView>("playlist", { id: "VLLM", kind: "playlist" })
      .then((v) => {
        s.library.liked = v.tracks
        s.library.likedLoaded = true
        redraw()
      })
      .catch(() => undefined)
  }

  let searchSerial = 0
  function runSearch(query: string): void {
    const q = query.trim()
    if (!q) return
    const serial = ++searchSerial
    const qs = s.search
    qs.value = q
    qs.submitted = q
    qs.loading = true
    qs.error = ""
    qs.suggestions = []
    qs.sugIndex = -1
    s.view = "search"
    list(s, "search").cursor = 0
    list(s, "search").top = 0
    call<{ songs: Track[]; albums: AlbumSummary[]; artists: ArtistSummary[] }>("search", { query: q, limit: 20, groups: true })
      .then((r) => {
        if (serial !== searchSerial) return
        qs.songs = r.songs
        qs.albums = r.albums
        qs.artists = r.artists
        const rows = rowsOf("search")
        if (!rows.length) {
          // F1: no results: the field keeps the keys, its text selected (the next key replaces it).
          qs.focused = true
          qs.selected = true
          s.focus = "search"
        } else {
          // The results take the keys: Enter plays.
          qs.focused = false
          s.focus = "list"
          list(s, "search").cursor = Math.max(0, rows.findIndex((x) => x.kind === "song"))
          fixCursor("search")
        }
        if (r.songs[0]) call("prefetch", { ids: [r.songs[0].id] }).catch(() => undefined)
      })
      .catch((error) => {
        if (serial !== searchSerial) return
        qs.error = /offline|conexión/i.test(errorText(error)) ? "err.offline" : "err.loading"
        toast(errorText(error), "error")
      })
      .finally(() => {
        if (serial !== searchSerial) return
        qs.loading = false
        redraw()
      })
  }

  let suggestTimer: NodeJS.Timeout | undefined
  function scheduleSuggestions(): void {
    clearTimeout(suggestTimer)
    const query = s.search.value.trim()
    if (!query) {
      s.search.suggestions = []
      return
    }
    suggestTimer = setTimeout(() => {
      call<string[]>("suggestions", { query })
        .then((l) => {
          if (!s.search.focused || s.search.value.trim() !== query) return
          s.search.suggestions = l.slice(0, 6)
          s.search.sugIndex = -1
          redraw()
        })
        .catch(() => undefined)
    }, 250)
  }

  function openPage(kind: Page["kind"], id: string, title: string, thumb = "", name = ""): void {
    const page: Page = { kind, id, title, loading: true, error: "", meta: "", tracks: [], albums: [], tab: "songs", thumb }
    if (s.view === "page" && s.page) s.pages.push(s.page)
    else s.back = s.view === "page" ? s.back : s.view
    s.page = page
    s.view = "page"
    s.focus = "list"
    list(s, "page").cursor = 0
    list(s, "page").top = 0
    const done = () => {
      page.loading = false
      redraw()
    }
    if (kind === "artist") {
      call<ArtistPage>("artist", id ? { id } : { name })
        .then((a) => {
          page.title = a.name
          page.id = a.id
          page.tracks = a.songs
          page.albums = a.albums ?? []
          page.meta = t("page.artist")
        })
        .catch((error) => {
          page.error = errorText(error)
          toast(page.error, "error")
        })
        .finally(done)
    } else {
      call<PlaylistView & { id?: string }>(kind === "album" ? "album" : "playlist", kind === "album" ? (id ? { id } : { query: title }) : { id, kind: "playlist" })
        .then((v) => {
          page.title = v.name || title
          if (v.id) page.id = v.id
          page.tracks = v.tracks
          page.meta = [kind === "album" ? t("page.album") : "", v.owner, songsOf(v.count.match(/[\d.,]+/)?.[0] ?? v.tracks.length)].filter(Boolean).join(" · ")
        })
        .catch((error) => {
          page.error = errorText(error)
          toast(page.error, "error")
        })
        .finally(done)
    }
    redraw()
  }

  function goBack(): boolean {
    if (s.view === "page") {
      const prev = s.pages.pop()
      if (prev) s.page = prev
      else {
        s.page = null
        s.view = s.back
      }
      return true
    }
    return false
  }

  /** "1 canción", "12 canciones" (QA r3 flows L1: "1 canciones"). */
  const songsOf = (n: string | number) => (String(n) === "1" ? t("page.song") : t("page.songs", { n }))

  // ── Rows ─────────────────────────────────────────────────────────────────
  const songRows = (tracks: Track[]): Row[] => tracks.map((track) => ({ kind: "song", track }))
  const queueBase = () => Math.max(0, s.remote.index)

  function rowsOf(id: string): Row[] {
    switch (id) {
      case "queue":
        return songRows(s.queue.slice(queueBase()))
      case "radio":
        return songRows(s.queue.slice(s.remote.index + 1).filter((q) => !q.by))
      case "recommended": {
        const out: Row[] = []
        // F13: shelves of songs first (they play on Enter), then the rest.
        const sections = s.home.sections.slice(0, 6).sort((a, b) => Number(b.items.some((e) => e.kind === "song")) - Number(a.items.some((e) => e.kind === "song")))
        for (const sec of sections) {
          const items: Row[] = sec.items.map((e) =>
            e.kind === "song" && e.track ? { kind: "song", track: e.track } : { kind: e.kind === "album" ? "album" : "playlist", id: e.id, title: e.title, meta: e.artist, thumb: e.thumb },
          )
          if (!items.length) continue
          out.push({ kind: "heading", title: sec.title }, ...items)
        }
        return out
      }
      case "explore": {
        const names = [...SIDEBAR_MOODS, ...s.moods.names.filter((m) => !(SIDEBAR_MOODS as readonly string[]).includes(m))]
        return names.map((m) => ({ kind: "mood", id: m, title: moodLabel(m), meta: s.remote.mood === m ? t("tab.now") : "" }))
      }
      case "search": {
        const q = s.search
        const out: Row[] = []
        if (q.artists.length) out.push({ kind: "heading", title: t("search.artists") }, ...q.artists.map((a) => ({ kind: "artist" as const, id: a.id, title: a.name, meta: t("page.artist"), thumb: a.thumb })))
        if (q.songs.length) out.push({ kind: "heading", title: t("search.songs") }, ...songRows(q.songs))
        if (q.albums.length) out.push({ kind: "heading", title: t("search.albums") }, ...q.albums.map((a) => ({ kind: "album" as const, id: a.id, title: a.title, meta: [a.artist, a.year].filter(Boolean).join(" · "), thumb: a.thumb })))
        return out
      }
      case "suggestions":
        return s.search.suggestions.map((x) => ({ kind: "heading", title: x }))
      case "lib.playlists":
      case "playlists":
        return s.library.playlists.map((p) => ({ kind: "playlist", id: p.id, title: p.name, meta: p.count.match(/[\d.,]+/) ? songsOf(p.count.match(/[\d.,]+/)![0]) : "", thumb: p.thumb }))
      case "lib.songs":
      case "liked":
        return songRows(s.library.liked)
      case "lib.albums": {
        const seen = new Map<string, Row>()
        for (const tr of s.library.liked) if (tr.albumId && !seen.has(tr.albumId)) seen.set(tr.albumId, { kind: "album", id: tr.albumId, title: tr.album, meta: tr.artists, thumb: tr.thumb })
        return [...seen.values()]
      }
      case "lib.artists":
        return s.taste.map((a) => ({ kind: "artist", id: "", title: a.name, meta: "", thumb: "" }))
      case "page": {
        const p = s.page
        if (!p) return []
        if (p.kind === "artist" && p.tab === "albums") return p.albums.map((a) => ({ kind: "album", id: a.id, title: a.title, meta: a.year, thumb: a.thumb }))
        return songRows(p.tracks)
      }
    }
    return []
  }

  /** The list the content panel shows now. */
  /** §11.5: nothing playing and nothing queued: Home's shelves stand in for the empty queue (M11). */
  const queueEmpty = () => !s.remote.track && s.queue.length === 0

  function currentId(): string {
    // F2: before the first search, the list on screen is Home's shelf.
    if (s.view === "search") return s.search.submitted ? "search" : "recommended"
    if (s.view === "page") return "page"
    if (s.view === "library") return `lib.${s.libTab}`
    if (s.view === "playlists") return "playlists"
    if (s.view === "liked") return "liked"
    if (layout === "tablet" || layout === "mobile") return s.tabletTab === "explore" ? "explore" : queueEmpty() ? "recommended" : "queue"
    return s.homeTab === "queue" && queueEmpty() ? "recommended" : s.homeTab
  }
  const focusedList = () => (s.focus === "list" ? currentId() : null)
  const selectedRow = (): Row | undefined => {
    const id = focusedList()
    if (!id) return undefined
    return rowsOf(id)[list(s, id).cursor]
  }

  // ── Actions ──────────────────────────────────────────────────────────────
  const host: UiHost = {
    target: () => {
      const row = selectedRow()
      return row?.kind === "song" ? row.track : s.remote.track
    },
    local: (id, args) => local(id, args),
    notify: () => undefined,
  }
  const actx: ActionCtx = { call: (m, p = {}) => call(m, { source: "user", ...p }), source: "user", via: "tui", ui: host }

  /** Runs a registered action; toasts its result (A9: from the reply, not the old state). */
  /** Whether a song is liked, as every heart shows it. */
  const isLiked = (id: string | undefined) => !!id && (s.likedIds.has(id) || (s.remote.track?.id === id && s.remote.liked))

  async function run(id: string, args: Record<string, unknown> = {}): Promise<unknown> {
    if (id === "like" && typeof args.on !== "boolean") {
      // C1 (round 2): L, ♡ and the menu do what the heart shows: like an empty one, unlike a full
      // one (never a blind toggle of the daemon's own state); the song travels with the call.
      const tr = (args.track as Track | undefined) ?? (args.videoId ? undefined : host.target() ?? undefined)
      const vid = String(args.videoId ?? tr?.id ?? "")
      if (vid) args = { ...args, videoId: vid, ...(tr ? { track: tr } : {}), on: !isLiked(vid) }
    }
    const def = ACTIONS.find((a) => a.id === id)
    if (!def) return pageAction(id)
    try {
      const r = (await def.run(actx, args)) as any
      after(id, r, args)
      return r
    } catch (error) {
      fail(error)
      return null
    } finally {
      redraw()
    }
  }

  function after(id: string, r: any, args: Record<string, unknown>): void {
    if (!r) return
    switch (id) {
      case "like":
        setRemote({ liked: r.videoId === s.remote.track?.id ? r.liked : s.remote.liked })
        // M10: the toast names the song (L on a row likes that row's song, not the playing one).
        toast(r.liked ? t("toast.liked", { title: r.title ?? "" }) : t("toast.unliked", { title: r.title ?? "" }))
        if (r.liked) s.likedIds.add(r.videoId)
        else {
          s.likedIds.delete(r.videoId)
          // Unliked in Me gusta: the row goes.
          s.library.liked = s.library.liked.filter((x) => x.id !== r.videoId)
        }
        break
      case "playlist.create":
        // QA r3 flows H1: U deletes it within the undo window (an account-visible edit).
        s.createdPlaylist = { id: String(r.playlistId), title: String(r.title), at: performance.now() }
        toast(t("toast.playlistCreatedUndo", { title: r.title }), "info", UNDO_MS)
        // Your playlists know it now (the Playlists view loads again).
        s.library.loaded = false
        break
      case "shuffle":
        s.remote.shuffle = r.shuffle
        toast(r.shuffle ? t("toast.shuffleOn") : t("toast.shuffleOff"))
        break
      case "repeat":
        s.remote.repeat = r.repeat
        toast(r.repeat ? t("toast.repeatOn") : t("toast.repeatOff"))
        break
      case "queue.add":
      case "queue.next": {
        s.undoAt = performance.now()
        for (const tid of r.ids ?? [r.track?.id]) if (tid) s.flashes.set(tid, performance.now())
        if (id === "queue.next") toast(t("toast.playNext", { title: r.track?.title ?? "" }))
        else if (r.queued > 1) toast(t("toast.queuedMany", { n: r.queued, name: String(args.name ?? "") }))
        else toast(`✓ ${t("toast.queued", { n: r.position, title: r.track?.title ?? "", artist: r.track?.artists ?? "" })}`)
        break
      }
      case "queue.remove":
        s.undoAt = performance.now()
        toast(t("toast.removed", { title: r.track?.title ?? "" }))
        break
      case "queue.move":
        s.undoAt = performance.now()
        break
      case "queue.undo":
        // §6.13: one glyph (QA r3 flows L15: "↶ ✓ Cola restaurada").
        toast(r.undone ? t("toast.restored") : t("toast.nothingToUndo"))
        break
      case "dj":
        s.remote.dj = r.dj
        toast(r.dj ? t("toast.djOn") : t("toast.djOff"))
        break
      case "radio":
        toast(t("toast.radio", { title: r.track?.title ?? "" }))
        break
      case "volume":
        if (typeof r.volume === "number") {
          s.remote.volume = r.volume
          toast(t("toast.volume", { n: Math.round(r.volume) }))
        }
        break
      case "shuffle-play":
        toast(t("toast.shufflePlay", { name: String(r.name ?? args.name ?? r.track?.title ?? "") }))
        break
      case "mood.set":
        break
    }
  }

  /** The page's pills: play, shuffle, radio. */
  async function pageAction(id: string): Promise<unknown> {
    if (id === "playlist.menu") return playlistMenu()
    if (id === "playlist.new") return newPlaylistPrompt()
    const p = s.page
    if (!p) return null
    const tracks = p.tracks
    try {
      if (id === "page.play" && tracks.length) await call("play", { tracks, index: 0, when: "now" })
      else if (id === "page.shuffle" && tracks.length) await call("play", { tracks, when: "now", shuffle: true })
      else if (id === "page.radio" && tracks[0]) after("radio", await call("radio", { videoId: tracks[0].id }), {})
    } catch (error) {
      fail(error)
    }
    redraw()
    return null
  }

  /** UI-only actions (the registry's `ui` ones), also relayed from the CLI and MCP. */
  async function local(id: string, args: Record<string, unknown>): Promise<boolean> {
    switch (id) {
      case "view": {
        const v = String(args.name)
        if (v === "queue" || v === "explore" || v === "now") {
          s.view = "home"
          s.homeTab = v === "now" ? "queue" : (v as HomeTab)
          s.tabletTab = v === "now" ? "now" : (v as "queue" | "explore")
        } else if ((VIEWS as string[]).includes(v)) setView(v as View)
        break
      }
      case "panel": {
        const name = String(args.name) as Panel
        if (!PANELS.includes(name)) return true
        const cls = layout
        const title = t(`panel.${name === "visualizer" ? "visualizer" : name}` as StringId)
        // QA r2 H2: Tablet and Mobile have no queue frame: the queue shows in place of the player
        // (Tablet's Cola tab), and hides back to it.
        if (name === "queue" && (cls === "tablet" || cls === "mobile")) {
          const on = typeof args.on === "boolean" ? args.on : !(s.view === "home" && s.tabletTab === "queue")
          showQueueTab(on)
          toast(t(`toast.${on ? "shown" : "hidden"}.${name}` as StringId))
          break
        }
        // A panel this size can't draw: never "shown" for something that isn't.
        if (!panelAllowed(name)) {
          toast(t("toast.panelNoRoom", { name: title }))
          break
        }
        const on = typeof args.on === "boolean" ? args.on : !panelOn(cls, name, s.panels[cls])
        s.panels = { ...s.panels, [cls]: { ...(s.panels[cls] ?? {}), [name]: on } }
        saveUi({ panels: s.panels })
        // QA r2 H1: a hidden panel never keeps the focus (its keys would act on what nobody sees).
        fixFocus()
        toast(t(`toast.${on ? "shown" : "hidden"}.${name}` as StringId))
        break
      }
      case "playlist.new":
        newPlaylistPrompt()
        break
      case "arcade":
        if (arcade) closeArcade()
        else openArcade()
        break
      case "windows":
        openMenu(windowsMenu(), Math.floor(W / 2) - 16, Math.floor(H / 2) - 6, t("menu.windows"))
        break
      case "fullscreen":
        s.fullscreen = !s.fullscreen
        // C15: the info row for 4 s on entering.
        if (s.fullscreen) s.infoAt = performance.now()
        break
      case "viz": {
        const mode = typeof args.mode === "string" ? VIZ_MODES.indexOf(args.mode) : -1
        s.viz = mode >= 0 ? mode : (s.viz + 1) % VIZ_NAMES.length
        saveUi({ viz: s.viz })
        break
      }
      case "viz.overlay":
        s.vizOverlay = !s.vizOverlay
        break
      case "help":
        s.overlay = s.overlay?.kind === "help" ? null : { kind: "help" }
        break
      case "retry":
        retry()
        break
      case "login":
        login()
        break
      case "quit":
        // `ytm quit`, MCP and the quit menu: minimize (the UI closes, the music keeps playing).
        close()
        break
      case "search":
        // F5 / M7: Mini, Micro and Nano draw no search field: no invisible field takes the keys.
        if (!searchLayout()) {
          toast(t("toast.searchSmall"))
          break
        }
        setView("search")
        focusSearch(true)
        if (typeof args.query === "string" && args.query.trim()) runSearch(args.query)
        break
      case "open.artist": {
        const tr = host.target()
        const row = selectedRow()
        // Named (the CLI's or an agent's --show): that artist, whatever row is selected.
        if (typeof args.name === "string" || typeof args.artistId === "string") openPage("artist", String(args.artistId ?? ""), "", "", String(args.name ?? ""))
        else if (row?.kind === "artist") openPage("artist", row.id, row.title, row.thumb, row.title)
        else if (tr) openPage("artist", tr.artistId ?? "", "", "", tr.artists.split(",")[0]!.trim())
        else toast(t("err.noArtist"), "error")
        break
      }
      case "open.album": {
        const tr = host.target()
        const row = selectedRow()
        if (typeof args.query === "string" && args.query) openPage("album", /^MPRE/.test(args.query) ? args.query : "", args.query)
        else if (row?.kind === "album") openPage("album", row.id, row.title, row.thumb)
        else if (tr && (tr.albumId || tr.album)) openPage("album", tr.albumId ?? "", `${tr.album} ${tr.artists.split(",")[0]}`)
        else toast(t("err.noAlbum"), "error")
        break
      }
      case "moods":
        s.view = "home"
        s.homeTab = "explore"
        s.tabletTab = "explore"
        s.focus = "list"
        break
      case "settings":
        s.overlay = s.overlay?.kind === "settings" ? null : { kind: "settings", section: 0, item: firstItem(0), focus: "sections", hex: null }
        break
      case "config.set": {
        // §18: a setting changed (here, from the CLI or MCP): it applies at once.
        const key = String(args.key)
        const value = String(args.value)
        if (key === "icons" && (value === "nerd" || value === "unicode" || value === "auto")) {
          ui = { ...ui, icons: value }
          if (value === "auto") nerdOk = nerdMonoAvailable()
        }
        else if (key === "images" && (IMAGE_SETTINGS as string[]).includes(value)) ui = { ...ui, images: value as UiSettings["images"] }
        else if (key === "viz" && (VIZ_NAMES as readonly string[]).includes(value)) s.viz = VIZ_NAMES.indexOf(value as (typeof VIZ_NAMES)[number])
        else if (key === "frames" && (FRAME_SETTINGS as string[]).includes(value)) ui = { ...ui, frames: value as FrameSetting }
        else if (key === "lang" || key === "bg" || key === "accent") return local(key === "lang" ? "lang" : "theme", key === "lang" ? { lang: value } : { [key]: value })
        break
      }
      case "theme":
      case "lang": {
        // Saved by the action when state.json is writable; applied here either way.
        const saved = loadUi()
        const bg = colorOf(args.bg, "bg")
        const accent = colorOf(args.accent, "accent")
        ui = { ...ui, ...saved, ...(typeof bg === "number" ? { bg } : {}), ...(accent !== null ? { accent } : {}), ...(isLang(args.lang) ? { lang: args.lang } : {}) }
        if (isLang(args.lang)) setLang(args.lang)
        if (id === "lang") {
          toast(t("toast.lang"))
          loadHome()
        }
        retheme()
        break
      }
      default:
        return false
    }
    redraw()
    return true
  }

  function setView(v: View, focusInput = true): void {
    if (v === "search" && s.view !== "search") s.back = s.view === "page" ? s.back : s.view
    s.view = v
    s.page = null
    s.pages = []
    s.navCursor = Math.max(0, VIEWS.indexOf(v))
    // Never focus an empty list: the player keeps the keys.
    s.focus = rowsOf(currentId()).some((r) => r.kind !== "heading") ? "list" : "player"
    if (s.focus === "list") fixCursor(currentId())
    if (v === "home" && (layout === "tablet" || layout === "mobile")) {
      s.tabletTab = "now"
      s.focus = "player"
    }
    if (v === "search" && focusInput) focusSearch(true)
    if (v !== "search") s.search.focused = false
    if (v === "library" || v === "playlists" || v === "liked") loadLibrary()
  }

  function focusSearch(select: boolean): void {
    s.view = "search"
    s.search.focused = true
    // A20: reopening selects the old query; the first printable key replaces it.
    s.search.selected = select && s.search.value.length > 0
    s.search.lastKey = -Infinity
    s.focus = "search"
  }

  function retry(): void {
    if (s.daemonDown) {
      // A5: start the daemon again.
      s.everConnected = false
      clientPromise = null
      client()
        .then(async () => {
          setRemote(await call<Remote>("status"))
          s.queue = (await call<{ tracks: Track[] }>("queue.list")).tracks
          loadHome()
          redraw()
        })
        .catch(fail)
      return
    }
    // A13: reload what failed.
    s.offline = false
    loadHome()
    loadLibrary(true)
    if (s.search.submitted) runSearch(s.search.submitted)
    call<Remote>("status").then(setRemote).catch(fail)
  }

  // ── Sign in with your browser (docs/qa-round/login-picker.md) ───────────────────────────────
  let picker: LoginPicker | null = null
  /** Settings, when the picker opened from it: it comes back (Account shows the result). */
  let loginReturn: State["overlay"] = null

  /** Ctrl+L, the signed-out badge, Settings › Account: the picker. `reimport`: the last source again. */
  function login(reimport?: { browser: string; profile: string }): void {
    picker?.dispose()
    loginReturn = s.overlay?.kind === "settings" ? s.overlay : null
    const p = new LoginPicker({
      detect: options.loginDetect,
      redraw,
      close: closeLogin,
      done: (r) => {
        closeLogin()
        void call("auth.reload")
          .catch(() => undefined)
          .then(() => {
            s.signedIn = true
            s.account = r.name
            toast(doneToast(r))
            loadLibrary(true)
            call<Remote>("status").then(setRemote).catch(() => undefined)
          })
      },
    })
    picker = p
    s.overlay = { kind: "login" }
    s.search.focused = false
    redraw()
    p.open(reimport).catch((error) => {
      closeLogin()
      fail(error)
    })
  }
  function closeLogin(): void {
    picker?.dispose()
    picker = null
    s.overlay = loginReturn
    loginReturn = null
    redraw()
  }

  /** Micro and Nano have no room for the quit menu: q q minimizes, Q Q stops (one-line hint). */
  const tinyLayout = () => layout === "micro" || layout === "nano" || layout === "none"

  /** q / Ctrl+C: the quit menu (Minimize · music keeps playing, Stop and quit, Cancel). */
  function openQuitMenu(): void {
    s.quitArmed = -Infinity
    s.overlay = {
      kind: "menu",
      center: true,
      quit: true,
      x: 0,
      y: 0,
      selected: 0,
      title: t("quit.title"),
      items: [
        { label: t("quit.minimize"), short: t("quit.minimizeShort"), key: "m", run: () => close() },
        { label: t("quit.stop"), key: "d", run: () => stopAndQuit() },
        sep,
        { label: t("quit.cancel"), key: capOf("escape"), run: () => undefined },
      ],
    }
    redraw()
  }

  /** Stop and quit: the music and the daemon stop, the UI closes. */
  function stopAndQuit(): void {
    s.stopped = true
    void call("stop")
      .catch(() => undefined)
      .finally(() => close())
  }

  /**
   * + in Now Playing (the owner's button spec): your playlists, to add the playing song to; signed
   * out (no playlists), add it to the queue instead.
   */
  function playlistMenu(track?: Track): null {
    const tr = track ?? s.remote.track
    if (!tr) return null
    if (!s.library.loaded && !s.library.loading) loadLibrary(true)
    const own = s.library.playlists.filter((p) => p.id !== "VLLM")
    const p = pointer ?? { x: Math.floor(W / 2) - 16, y: Math.floor(H / 2) - 6 }
    const items: MenuEntry[] = own.length
      ? own.slice(0, 12).map((pl) => ({
          label: pl.name,
          icon: "playlists" as IconName,
          run: () =>
            void run("playlist.add", { playlistId: pl.id, videoId: tr.id, userAsked: true }).then((r) => {
              if (r) toast(t("toast.addedToPlaylist", { name: pl.name }))
            }),
        }))
      : [item("menu.addQueue", "A", () => void run("queue.add", { videoId: tr.id, userAsked: true }), false, "queue")]
    openMenu(items, p.x, p.y + 1, t("menu.addToPlaylist"))
    return null
  }

  /**
   * QA r3 flows H1: + Nueva playlist asks for the name first (Enter creates it, Esc cancels; an
   * empty name is the placeholder, in the UI's language). It's created empty: nothing goes in it
   * unasked. U deletes it within the undo window.
   */
  function newPlaylistPrompt(): null {
    s.overlay = { kind: "prompt", title: t("nav.newPlaylist"), value: "", placeholder: t("nav.newPlaylist") }
    s.search.focused = false
    redraw()
    return null
  }
  function promptKeys(key: Key): boolean {
    const o = s.overlay
    if (o?.kind !== "prompt") return false
    if (key.name === "escape" || (key.ctrl && key.name === "char" && key.text.toLowerCase() === "c")) s.overlay = null
    else if (key.name === "backspace") o.value = o.value.slice(0, -1)
    else if (key.name === "enter") {
      const title = o.value.trim() || o.placeholder
      s.overlay = null
      void actx
        .call("playlist.create", { title, videoIds: [], userAsked: true })
        .then((r) => after("playlist.create", r, {}))
        .catch(fail)
        .finally(redraw)
    } else if (key.name === "paste") o.value += key.text.replace(/\s+/g, " ")
    else if (key.name === "char" && !key.ctrl && !key.alt) o.value += key.text
    return true
  }
  /** U within the undo window after creating a playlist: it's deleted. */
  function undoPlaylist(): boolean {
    const c = s.createdPlaylist
    if (!c || performance.now() - c.at > UNDO_MS) return false
    s.createdPlaylist = null
    void actx
      .call("playlist.delete", { playlistId: c.id, userAsked: true })
      .then(() => {
        s.library.loaded = false
        toast(t("toast.playlistDeleted", { title: c.title }))
      })
      .catch(fail)
    return true
  }

  function close(): void {
    // A sign-in window still open closes with ytm (its profile goes too).
    picker?.dispose()
    // QA r3 M1 (first run): what keeps playing is read before dispose() closes the connection (its
    // onClose marks the daemon down and empties the state, so the message came out empty).
    closingMessage = exitMessage()
    dispose()
    options.onQuit?.()
  }
  let closingMessage: string | null = null

  // ── Menus ────────────────────────────────────────────────────────────────
  function openMenu(items: MenuEntry[], x: number, y: number, title?: string): void {
    s.overlay = { kind: "menu", items, x, y, selected: items.findIndex((i) => !i.separator && !i.disabled), title }
    redraw()
  }

  const item = (label: StringId, keyId: string, fn: () => void, disabled = false, iconName?: IconName): MenuEntry => ({ label: t(label), key: keyId ? capOf(keyId) : undefined, run: fn, disabled, icon: iconName })
  const sep: MenuEntry = { label: "", separator: true }

  /** C12: the song menu (and the queue row's). */
  function songMenu(tr: Track, queueIndex: number | null): MenuEntry[] {
    const items: MenuEntry[] = [
      item("menu.play", "enter", () => void call("play", { track: tr, when: "now" }).catch(fail), false, "play"),
      item("menu.playNext", "N", () => void run("queue.next", { videoId: tr.id }), false, "next"),
      item("menu.addQueue", "A", () => void call("queue.add", { track: tr }).then((r) => after("queue.add", r, {})).catch(fail), false, "queue"),
    ]
    if (queueIndex !== null) items.push(item("menu.removeQueue", "delete", () => void call("queue.remove", { index: queueIndex }).then((r) => after("queue.remove", r, {})).catch(fail), false, "close"))
    items.push(
      sep,
      item("menu.radio", "o", () => void run("radio", { videoId: tr.id }), false, "radio"),
      item("menu.album", "B", () => openPage("album", tr.albumId ?? "", `${tr.album} ${tr.artists.split(",")[0]}`), !tr.album, "album"),
      item("menu.artist", "G", () => openPage("artist", tr.artistId ?? "", "", "", tr.artists.split(",")[0]!.trim()), !tr.artists, "explore"),
      sep,
      item(isLiked(tr.id) ? "menu.unlike" : "menu.like", "L", () => void run("like", { videoId: tr.id, track: tr }), false, isLiked(tr.id) ? "heartFull" : "heart"),
      // QA r3 flows H2: the same picker as the + button.
      item("menu.addPlaylist", "P", () => void playlistMenu(tr), false, "add"),
    )
    return items
  }

  function listMenu(id: string, kind: "playlist" | "album", title: string): MenuEntry[] {
    return [
      item("menu.open", "enter", () => openPage(kind, id, title), false, kind === "album" ? "album" : "playlists"),
      item("menu.play", "", () => void call("play", { playlistId: id, when: "now" }).catch(fail), false, "play"),
      item("menu.shuffle", "H", () => void run("shuffle-play", { playlistId: id }), false, "shuffle"),
      item("menu.addAll", "A", () => void call("queue.add", { playlistId: id }).then((r) => after("queue.add", r, { name: title })).catch(fail), false, "queue"),
      item("menu.radio", "o", () => void run("radio", { playlistId: id }), false, "radio"),
    ]
  }

  function windowsMenu(): MenuEntry[] {
    const queueTab = layout === "tablet" || layout === "mobile"
    const p = (name: Panel, key: string, label: StringId): MenuEntry => ({
      label: `${(name === "queue" && queueTab ? s.view === "home" && s.tabletTab === "queue" : panelOn(layout, name, s.panels[layout])) ? "●" : "○"} ${t(label)}`,
      key,
      run: () => void local("panel", { name }),
      disabled: !panelAllowed(name) && !(name === "queue" && queueTab),
    })
    return [
      p("visualizer", panelCap("v"), "panel.visualizer"),
      p("queue", panelCap("e"), "panel.queue"),
      p("sidebar", panelCap("b"), "panel.sidebar"),
      p("hints", panelCap("h"), "panel.hints"),
      p("eq", panelCap("g"), "panel.eq"),
      sep,
      // The rhythm mode on the song that plays.
      { label: t("action.arcade"), icon: "mood.gaming", key: "J", run: () => void local("arcade", {}) },
      sep,
      // §18: Settings (it replaces the Theme menu).
      { label: t("settings.title"), icon: "settings", key: ",", run: () => void local("settings", {}) },
      sep,
      { label: t("quit.minimize"), short: t("quit.minimizeShort"), key: "q", run: () => close() },
      { label: t("quit.stop"), key: "Q", run: () => stopAndQuit() },
    ]
  }



  const panelAllowed = (p: Panel) => panelOn(layout, p, { [p]: true })

  // ── Arcade ───────────────────────────────────────────────────────────────
  // The rhythm mode (src/arcade): the chart from the daemon (arcade.chart, onsets ahead of the
  // playhead), the rules in ArcadeGame, the screen in ui/components/arcade.ts. It animates only while
  // a song plays; paused, it waits without drawing.
  const ARCADE_ARROWS = ["left", "down", "up", "right"]
  /** Arcade opened mid-song: the first note it may score is this far past the playhead (s). */
  const ARCADE_LEAD = 0.25
  type ArcadeRun = {
    game: ArcadeGame
    difficulty: Difficulty
    trackId: string
    title: string
    artists: string
    since: number
    lastPoll: number
    polling: boolean
    flashes: { lane: number; grade: Grade; at: number }[]
    pressed: number[]
    results: ReturnType<ArcadeGame["results"]> | null
    record: boolean
    timer: NodeJS.Timeout | null
    /** The lanes' keys (arcade.json, `ytm arcade keys`). */
    keys: string
  }
  let arcade: ArcadeRun | null = null
  const arcadeLanes = () => (layout === "mobile" ? 3 : 4)
  function newArcade(difficulty?: Difficulty): ArcadeRun {
    const file = loadArcade()
    const d = difficulty ?? file.difficulty
    const tr = s.remote.track
    // The round scores from the next note on (a quarter second's lead at the playhead).
    const startAt = tr ? position(performance.now()) + ARCADE_LEAD : -Infinity
    return { game: new ArcadeGame({ lanes: arcadeLanes(), difficulty: d, offsetMs: file.offsetMs, startAt }), difficulty: d, trackId: tr?.id ?? "", title: tr?.title ?? "", artists: tr?.artists ?? "", since: -1, lastPoll: 0, polling: false, flashes: [], pressed: [], results: null, record: false, timer: null, keys: file.keys }
  }
  function openArcade(difficulty?: Difficulty): void {
    if (arcade?.timer) clearTimeout(arcade.timer)
    s.overlay = null
    s.search.focused = false
    arcade = newArcade(difficulty)
    arcadeTick()
    redraw()
  }
  function closeArcade(): void {
    if (arcade?.timer) clearTimeout(arcade.timer)
    arcade = null
    redraw()
  }
  function finishArcade(): void {
    if (!arcade || arcade.results) return
    const g = arcade.game
    arcade.results = g.results()
    if (g.perfect + g.good + g.miss > 0 && arcade.trackId) {
      const r = arcade.results
      arcade.record = recordResult(arcade.trackId, { title: arcade.title, artists: arcade.artists, score: r.score, maxCombo: r.maxCombo, accuracy: r.accuracy, grade: r.grade, difficulty: arcade.difficulty, at: new Date().toISOString() })
    }
    // The results card: its own frame (nothing else may draw once the song is over).
    redraw()
  }
  function arcadeTick(): void {
    const a = arcade
    if (!a || disposed) return
    a.timer = null
    const r = s.remote
    const playing = !!r.track && !r.paused && !r.loading
    if (a.game.lanes !== arcadeLanes() && !a.results) {
      // Mobile ↔ a wider layout: the lanes change, the round starts again.
      arcade = newArcade(a.difficulty)
      return arcadeTick()
    }
    if (!a.results && a.trackId && r.track && r.track.id !== a.trackId) finishArcade()
    if (!a.trackId && r.track && !a.results) {
      // Opened before the song arrived (`ytm arcade` mid-song): the round starts at its playhead.
      arcade = newArcade(a.difficulty)
      return arcadeTick()
    }
    if (playing && !a.results) {
      const now = position(performance.now())
      // Demo captures only (YTM_DEMO): a player that presses each note about when it's due (a few
      // ms early or late, every 23rd left alone), so the GIF shows judgements and a combo.
      if (DEMO && process.env.YTM_ARCADE_AUTOPLAY === "1") {
        a.game.notes.forEach((n, i) => {
          const skew = (((i * 37) % 9) - 4) * 0.011
          if (!n.grade && i % 23 !== 22 && now - a.game.offset >= n.t + skew) arcadePress(n.lane)
        })
      }
      for (const j of a.game.update(now)) a.flashes.push({ lane: j.lane, grade: j.grade, at: performance.now() })
      if (a.flashes.length > 24) a.flashes.splice(0, a.flashes.length - 24)
      if (!a.polling && performance.now() - a.lastPoll > 200) {
        a.polling = true
        a.lastPoll = performance.now()
        call<{ id: string | null; onsets: Onset[] }>("arcade.chart", { since: a.since })
          .then((res) => {
            if (arcade !== a || res.id !== a.trackId) return
            a.game.addOnsets(res.onsets)
            for (const o of res.onsets) a.since = Math.max(a.since, o.t)
          })
          .catch(() => undefined)
          .finally(() => {
            a.polling = false
          })
      }
      redraw()
      a.timer = setTimeout(arcadeTick, 16)
    } else a.timer = setTimeout(arcadeTick, 250)
  }
  function arcadePress(lane: number): void {
    const a = arcade
    const r = s.remote
    if (!a || a.results || !r.track || r.paused || r.loading || lane >= a.game.lanes) return
    a.pressed[lane] = performance.now()
    const j = a.game.press(lane, position(performance.now()))
    if (j) a.flashes.push({ lane, grade: j.grade, at: performance.now() })
    redraw()
  }
  function arcadeKeys(key: Key): boolean {
    const a = arcade!
    if (key.name === "escape") {
      closeArcade()
      return true
    }
    if (a.results && key.name === "enter") {
      openArcade(a.difficulty)
      return true
    }
    const ch = key.name === "char" ? key.text.toLowerCase() : ""
    const lane = ch ? a.keys.indexOf(ch) : ARCADE_ARROWS.indexOf(key.name)
    if (lane >= 0 && !key.ctrl && !key.alt) {
      arcadePress(lane < a.game.lanes ? lane : a.game.lanes - 1)
      return true
    }
    if (ch === "1" || ch === "2" || ch === "3") {
      const d = DIFFICULTIES[Number(ch) - 1]!
      saveArcadeSettings({ difficulty: d })
      openArcade(d)
      return true
    }
    if (ch === " ") {
      void run("toggle")
      return true
    }
    return true
  }
  function arcadeView(now: number): ArcadeView | null {
    const a = arcade
    if (!a) return null
    const r = s.remote
    const keys = [...a.keys.slice(0, a.game.lanes)].map((k) => k.toUpperCase())
    const state: ArcadeView["state"] = a.results ? "results" : !r.track ? "nosong" : r.paused ? "paused" : r.loading || !a.game.notes.length ? "waiting" : "play"
    return { game: a.game, now: position(now) - a.game.offset, difficulty: a.difficulty, keys, flashes: a.flashes, pressed: a.pressed, clock: performance.now(), title: a.title || r.track?.title || "", artists: a.artists || r.track?.artists || "", state, results: a.results, record: a.record }
  }

  // ── Keys ─────────────────────────────────────────────────────────────────
  function keys(key: Key): boolean {
    if (key.event === "release") return false
    // `ytm dev keycaps`: a sheet to look at; q, Esc or Ctrl+C close it.
    if ((options.devKeycaps || options.devDigits) && key.name !== "mouse" && key.name !== "focus" && key.name !== "blur") {
      if (key.name === "escape" || (key.name === "char" && (key.text === "q" || (key.ctrl && key.text.toLowerCase() === "c")))) close()
      return true
    }
    if (key.name === "mouse") return mouse(key)
    if (key.name === "focus" || key.name === "blur") {
      focusChanged(key.name === "focus")
      return true
    }
    // A name being typed (+ Nueva playlist) takes every key; so does the sign-in picker.
    if (s.overlay?.kind === "prompt") return promptKeys(key)
    if (s.overlay?.kind === "login") return picker ? picker.keys(key) : ((s.overlay = null), true)
    if (key.name === "paste") {
      if (s.search.focused) {
        s.search.value += key.text.replace(/\s+/g, " ")
        scheduleSuggestions()
      }
      return true
    }
    if (key.ctrl && key.name === "char" && key.text.toLowerCase() === "c") {
      // Ctrl+C = q: the quit menu; again (or where there's no room for it) it minimizes.
      if ((s.overlay?.kind === "menu" && s.overlay.quit) || tinyLayout()) close()
      else openQuitMenu()
      return true
    }
    if (arcade && !s.overlay) return arcadeKeys(key)
    if (s.overlay) return overlayKeys(key)
    // A field focused in a bigger window, then the window shrank to one without it: let go of it.
    if (s.search.focused && !searchLayout()) leaveSearch()
    // F6: with an empty search field, ? opens the keys and a fault's R retries; q opens the quit
    // menu (a fresh player opens on Search: its first q typed a "q"), and a letter after it was a
    // word: it goes back to the search ("queen").
    if (s.search.focused && !s.search.value && key.name === "char" && !key.ctrl && !key.alt) {
      if (key.text === "q" && quitKeys(key)) return true
      // QA r3 first run M2: Q Q stops and quits from the empty field too (it typed "QQ"); Q then
      // another letter goes back to the field.
      if (stopKeys(key)) return true
      if (key.text === "?") {
        leaveSearch()
        void local("help", {})
        return true
      }
      if (key.text === "R" && currentFault()?.key === "R") {
        leaveSearch()
        retry()
        return true
      }
    }
    if (s.search.focused && inputKeys(key)) return true
    if (quitKeys(key)) return true
    // P: add to a playlist (QA r3 flows H2: the + button's picker), the playing song or the
    // selected song row's.
    if (key.name === "char" && key.text === "P" && !key.ctrl && !key.alt) {
      const row = selectedRow()
      const tr = s.focus === "player" ? s.remote.track : row?.kind === "song" ? row.track : null
      if (tr) {
        playlistMenu(tr)
        return true
      }
    }
    if (navKeys(key)) return true
    if (typeToSearch(key)) return true
    const bound = keymap.resolve(key)
    if (!bound) return false
    if ("chord" in bound) return true
    const id = bound.action.id
    // Keys that depend on the focused row.
    const row = selectedRow()
    const lid = focusedList()
    if (id === "radio") {
      // o: only on a song row or the player (never a stray letter elsewhere), and undoable.
      if (!songContext()) return false
      if (row && (row.kind === "playlist" || row.kind === "album")) void run("radio", { playlistId: row.id })
      else void run("radio", row?.kind === "song" ? { videoId: row.track.id } : {})
      return true
    }
    if (id === "queue.add" && row && (row.kind === "playlist" || row.kind === "album")) {
      void call("queue.add", { playlistId: row.id }).then((r) => after("queue.add", r, { name: row.title })).catch(fail)
      return true
    }
    if (id === "queue.add" && row?.kind === "song") {
      void call("queue.add", { track: row.track }).then((r) => after("queue.add", r, {})).catch(fail)
      return true
    }
    if (id === "queue.next" && row?.kind === "song") {
      void call("queue.add", { track: row.track, when: "next" }).then((r) => after("queue.next", r, {})).catch(fail)
      return true
    }
    if (id === "queue.add" || id === "queue.next") {
      if (!s.remote.track && !row) return toast(t("err.nothingSelected"), "error"), true
    }
    if (id === "queue.remove") {
      if (lid !== "queue") return false
      removeQueueRow(list(s, "queue").cursor + queueBase())
      return true
    }
    if (id === "queue.move") {
      if (lid !== "queue") return false
      const from = list(s, "queue").cursor + queueBase()
      const to = from + Number(bound.args.by ?? 0)
      void call("queue.move", { from, to })
        .then((r) => {
          list(s, "queue").cursor += Number(bound.args.by ?? 0)
          after("queue.move", r, {})
        })
        .catch(fail)
      return true
    }
    if (id === "shuffle-play") {
      const pid = row && (row.kind === "playlist" || row.kind === "album") ? row.id : s.view === "page" && s.page && s.page.kind !== "artist" ? s.page.id : ""
      if (!pid) return false
      void run("shuffle-play", { playlistId: pid, name: row && "title" in row ? row.title : (s.page?.title ?? "") })
      return true
    }
    if (id === "like") {
      if (!s.remote.track && row?.kind !== "song") return toast(t("err.likeNothing"), "error"), true
      if (!s.signedIn && !DEMO) return toast(t("err.signedOut"), "error"), true
      const tr = row?.kind === "song" ? row.track : s.remote.track!
      void run("like", { videoId: tr.id, track: tr })
      return true
    }
    if (id === "queue.undo" && undoPlaylist()) return true
    if (id === "queue.undo") {
      // u's window: 5 s after your own edit; an agent's change stays undoable while its songs are upcoming (#16).
      if (performance.now() - s.undoAt > UNDO_MS && !s.agentUndo) {
        toast(t("toast.nothingToUndo"))
        return true
      }
      s.undoAt = 0
      s.agentUndo = false
    }
    if (id === "stop") return stopKeys(key)
    if (id === "toggle" && !s.remote.track && !s.remote.loading) {
      // Space with nothing playing: the selected song plays, else say how to find one.
      const cid = currentId()
      const i = list(s, cid).cursor
      if (rowsOf(cid)[i]?.kind === "song") enter(cid, i)
      else toast(t("toast.nothingToPlay"))
      return true
    }
    if (id === "retry" && !currentFault()) {
      // R is repeat-free: outside a fault it does nothing (no stray toggles).
      return true
    }
    if (id === "mood.set") return false
    if (id === "panel" && bound.args.name === "visualizer" && !panelAllowed("visualizer")) {
      // Layouts without a visualizer frame: Alt+V shows it over the screen (§8.2).
      void local("viz.overlay", {})
      return true
    }
    void run(id, bound.args)
    return true
  }

  /** A song row is selected in the focused list, or the player has the focus: where o, A, N act. */
  const songContext = () => s.focus === "player" || selectedRow()?.kind === "song"

  /** Layouts that draw a search field (Mini draws a 1-row one in its title). */
  const searchLayout = () => layout !== "mini" && layout !== "micro" && layout !== "nano" && layout !== "none"

  /** Keys that never change the account or the queue: they work anywhere, even typed by accident. */
  const SAFE = new Set(["n", "p", "q", "+", "-", ",", ".", "?", "/", "[", "]"])

  /**
   * Type-to-search: a letter (or any printable key no action takes) opens the search with it,
   * so a word typed by accident lands in the field instead of firing keys. Single keys that change
   * the account or the queue need Shift (L, A, X, U, S, M…) or a context (o on a song).
   */
  function typeToSearch(key: Key): boolean {
    if (key.name !== "char" || key.ctrl || key.alt || key.text.length !== 1 || key.text === " ") return false
    const ch = key.text
    if (SAFE.has(ch)) return false
    if (ch === "o" && songContext()) return false
    const lower = ch !== ch.toUpperCase()
    if (!lower && keymap.isBound(ch)) return false
    if (!searchLayout()) return true
    openSearchWith(ch)
    return true
  }

  function openSearchWith(text: string): void {
    if (s.view !== "search") s.back = s.view === "page" ? s.back : s.view
    s.view = "search"
    s.page = null
    s.search.focused = true
    s.search.selected = false
    s.search.value = text
    s.search.lastKey = performance.now()
    s.focus = "search"
    scheduleSuggestions()
  }

  function leaveSearch(): void {
    s.search.focused = false
    s.search.selected = false
    s.focus = "player"
  }

  /** q twice quits; q then another letter was a word: it goes to the search ("queen"). */
  function quitKeys(key: Key): boolean {
    if (key.name !== "char" || key.ctrl || key.alt) return false
    const now = performance.now()
    const armed = now - s.quitArmed < QUIT_MS
    if (key.text === "q") {
      if (!tinyLayout()) openQuitMenu()
      else if (armed) close()
      else {
        s.quitArmed = now
        toast(t("toast.quitSmall"), "info", QUIT_MS)
      }
      return true
    }
    if (armed && /^\p{L}$/u.test(key.text) && searchLayout()) {
      s.quitArmed = -Infinity
      s.toast = null
      openSearchWith(`q${key.text}`)
      return true
    }
    return false
  }

  /**
   * Q Q stops the music and quits (twice, like q q); Q then another letter, typed into the empty
   * search field, was a word: it goes back to the field ("Queen").
   */
  function stopKeys(key: Key): boolean {
    if (key.name !== "char" || key.ctrl || key.alt) return false
    const now = performance.now()
    const armed = now - s.stopArmed <= QUIT_MS
    if (key.text === "Q") {
      if (!armed) {
        s.stopArmed = now
        toast(t("toast.stopAgain"), "info", QUIT_MS)
        return true
      }
      s.stopArmed = -Infinity
      stopAndQuit()
      return true
    }
    if (armed && s.search.focused && !s.search.value && /^\p{L}$/u.test(key.text)) {
      s.stopArmed = -Infinity
      s.toast = null
      openSearchWith(`Q${key.text}`)
      return true
    }
    return false
  }

  /** A19: `d` on the playing row asks again before removing it. */
  function removeQueueRow(qi: number): void {
    if (qi === s.remote.index && performance.now() - s.removeArmed > 2500) {
      s.removeArmed = performance.now()
      toast(t("toast.removeAgain"))
      return
    }
    s.removeArmed = -Infinity
    void call("queue.remove", { index: qi })
      .then((r) => after("queue.remove", r, {}))
      .catch(fail)
  }

  function overlayKeys(key: Key): boolean {
    const o = s.overlay!
    if (o.kind === "settings") return settingsKeys(key)
    if (key.name === "escape" || (o.kind === "help" && key.name === "char" && key.text === "?")) {
      s.overlay = null
      s.helpTop = 0
      return true
    }
    if (o.kind === "help") {
      // It scrolls.
      if (key.name === "down") s.helpTop++
      else if (key.name === "up") s.helpTop = Math.max(0, s.helpTop - 1)
      else if (key.name === "pagedown") s.helpTop += 10
      else if (key.name === "pageup") s.helpTop = Math.max(0, s.helpTop - 10)
      else if (key.name === "home") s.helpTop = 0
      return true
    }
    if (o.kind !== "menu") return true
    if (o.quit && key.name === "char" && !key.ctrl && !key.alt) {
      // q q still minimizes; q then another letter was a word: it goes to the search ("queen").
      if (key.text === "q") {
        chooseMenu(0)
        return true
      }
      if (key.text === "Q") {
        chooseMenu(1)
        return true
      }
      if (!["m", "d", "j", "k"].includes(key.text.toLowerCase()) && /^\p{L}$/u.test(key.text) && searchLayout()) {
        s.overlay = null
        openSearchWith(`q${key.text}`)
        return true
      }
    }
    const live = (i: number) => !o.items[i]?.separator && !o.items[i]?.disabled
    const move = (d: number) => {
      let i = o.selected
      for (let k = 0; k < o.items.length; k++) {
        i = (i + d + o.items.length) % o.items.length
        if (live(i)) break
      }
      o.selected = i
    }
    if (key.name === "down" || (key.name === "char" && key.text === "j")) move(1)
    else if (key.name === "up" || (key.name === "char" && key.text === "k")) move(-1)
    else if (key.name === "enter") chooseMenu(o.selected)
    else if (key.name === "char") {
      // The exact key first (q and Q are different items), then case-insensitive.
      const exact = o.items.findIndex((it) => it.key === key.text && !it.disabled)
      const i = exact >= 0 ? exact : o.items.findIndex((it) => it.key && it.key.toLowerCase() === key.text.toLowerCase() && !it.disabled)
      if (i >= 0) chooseMenu(i)
    }
    return true
  }

  function chooseMenu(i: number): void {
    const o = s.overlay
    if (o?.kind !== "menu") return
    const it = o.items[i]
    if (!it || it.separator || it.disabled) return
    s.overlay = null
    it.run?.()
    redraw()
  }

  /** The search input (A1: printable keys go here while it's focused). */
  function inputKeys(key: Key): boolean {
    const q = s.search
    const now = performance.now()
    if (key.name === "escape") {
      // Esc leaves the field, keeping its text, and goes back to where you were (H4: no ping-pong).
      q.focused = false
      q.selected = false
      q.suggestions = []
      setView(s.back === "search" ? "home" : s.back, false)
      return true
    }
    if (key.name === "enter") {
      const pick = q.sugIndex >= 0 ? q.suggestions[q.sugIndex] : q.value
      if (pick?.trim()) runSearch(pick)
      q.selected = false
      return true
    }
    if (key.name === "down") {
      if (q.suggestions.length && q.value !== q.submitted) q.sugIndex = Math.min(q.suggestions.length - 1, q.sugIndex + 1)
      else if (rowsOf(currentId()).some((r) => r.kind !== "heading")) {
        // §11.5: ↓ from the input moves into the list (never an empty one), on its first row.
        q.focused = false
        s.focus = "list"
        fixCursor(currentId())
      }
      return true
    }
    if (key.name === "up") {
      q.sugIndex = Math.max(-1, q.sugIndex - 1)
      return true
    }
    if (key.name === "backspace") {
      // §6.15: Backspace keeps a selected query (it deletes one character, as on unselected text).
      q.value = q.value.slice(0, -1)
      q.selected = false
      q.lastKey = now
      scheduleSuggestions()
      return true
    }
    if (key.name === "right" || key.name === "end") {
      q.selected = false
      return true
    }
    if (key.ctrl && key.name === "char" && key.text.toLowerCase() === "u") {
      q.value = ""
      q.selected = false
      return true
    }
    if (key.name === "char" && !key.ctrl && !key.alt) {
      q.value = q.selected ? key.text : q.value + key.text
      q.selected = false
      q.lastKey = now
      scheduleSuggestions()
      return true
    }
    return key.name === "left" || key.name === "home"
  }

  /** Cursor, focus and Enter: the keys that aren't actions. */
  function navKeys(key: Key): boolean {
    const ch = key.name === "char" ? key.text : ""
    if (key.name === "tab") {
      cycleFocus(key.shift ? -1 : 1)
      return true
    }
    // H5: [ and ] switch the tabs of the frame you're in.
    if (ch === "[" || ch === "]") {
      cycleTab(ch === "]" ? 1 : -1)
      return true
    }
    // M12: the Menu key (or Shift+F10) opens the selected row's menu.
    if ((key.name === "f10" && key.shift) || key.name === ("menu" as Key["name"])) {
      openRowMenu()
      return true
    }
    if (key.name === "escape" || (key.name === "backspace" && s.focus !== "search")) {
      if (s.fullscreen) s.fullscreen = false
      else if (s.vizOverlay) s.vizOverlay = false
      // QA r2 M7: Esc leaves the EQ (its hint says so).
      else if (s.focus === "eq") s.focus = "player"
      else if (goBack()) return true
      // A21: Esc in the results goes back to the input, keeping the text.
      else if (s.view === "search" && s.focus === "list" && key.name === "escape") focusSearch(true)
      // Elsewhere Esc returns to Home (Tablet and Mobile have no other way back by keys).
      else if (s.view !== "home" && key.name === "escape") setView("home", false)
      // QA r2 H2: Mobile's queue (in place of the player): Esc goes back to the player.
      else if (layout === "mobile" && s.view === "home" && s.tabletTab !== "now" && key.name === "escape") showQueueTab(false)
      else return key.name === "escape"
      return true
    }
    if (s.focus === "nav") {
      // The views, the moods, then Settings (§18, pinned at the bottom).
      const n = VIEWS.length + SIDEBAR_MOODS.length + 1
      if (key.name === "down") s.navCursor = Math.min(n - 1, s.navCursor + 1)
      else if (key.name === "up") s.navCursor = Math.max(0, s.navCursor - 1)
      else if (key.name === "home") s.navCursor = 0
      // A22: ← and → don't seek or skip from the nav.
      else if (key.name === "left" || key.name === "right") return true
      else if (key.name === "end") s.navCursor = n - 1
      else if (key.name === "enter") {
        const i = s.navCursor
        if (i < VIEWS.length) setView(VIEWS[i]!)
        else if (i < VIEWS.length + SIDEBAR_MOODS.length) pickMood(SIDEBAR_MOODS[i - VIEWS.length]!)
        else void local("settings", {})
      } else return false
      return true
    }
    if (s.focus === "eq") {
      const eq = s.remote.eq
      if (key.name === "left") s.eqBand = Math.max(0, s.eqBand - 1)
      else if (key.name === "right") s.eqBand = Math.min(eq.gains.length - 1, s.eqBand + 1)
      else if (key.name === "up" || key.name === "down") {
        const delta = key.name === "up" ? 1 : -1
        void call<typeof eq>("eq.set", { band: s.eqBand, delta })
          .then((e) => {
            s.remote.eq = e
            const label = s.eqBand === 0 ? t("eq.preamp") : t("eq.hz", { f: ["31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"][s.eqBand - 1]! })
            const g = e.gains[s.eqBand]!
            toast(t("toast.eq", { band: label, db: g > 0 ? `+${g}` : g }))
          })
          .catch(fail)
      } else return false
      return true
    }
    if (s.focus !== "list") return false
    const id = currentId()
    const rows = rowsOf(id)
    const ls = list(s, id)
    const page = Math.max(1, (lastFit.get(id) ?? 10) - 1)
    // M2: the cursor never rests on a heading.
    const step = (d: number) => {
      let i = Math.max(0, Math.min(rows.length - 1, ls.cursor + d))
      const dir = d >= 0 ? 1 : -1
      while (rows[i]?.kind === "heading" && i + dir >= 0 && i + dir < rows.length) i += dir
      if (rows[i]?.kind === "heading") return
      ls.cursor = i
      const r = rows[i]
      if (r?.kind === "song") prefetchSoon(r.track)
    }
    if (key.shift && (key.name === "up" || key.name === "down")) return false
    if (key.name === "down") step(1)
    else if (key.name === "up") step(-1)
    else if (key.name === "pagedown") step(page)
    else if (key.name === "pageup") step(-page)
    else if (key.name === "home") {
      ls.cursor = 0
      fixCursor(id)
    } else if (key.name === "end") {
      ls.cursor = Math.max(0, rows.length - 1)
      step(-0)
      while (rows[ls.cursor]?.kind === "heading" && ls.cursor > 0) ls.cursor--
    } else if (key.name === "enter") enter(id, ls.cursor)
    else if (key.name === "left" && s.view === "page" && !key.shift) goBack()
    // H3: → inside a list never skips the song; on an album or artist row it opens it.
    else if (key.name === "right" && !key.shift) {
      const r = rows[ls.cursor]
      if (r && (r.kind === "album" || r.kind === "artist" || r.kind === "playlist")) enter(id, ls.cursor)
    } else if (key.name === "left" && !key.shift) {
      // ← in a list (not a page) does nothing: browsing never skips the song.
    } else return false
    return true
  }

  /**
   * QA r2 H1: the focus is always on something drawn: a panel hidden (Alt+E, Alt+B, Alt+V, Alt+G,
   * the Windows menu) or a size without it hands the focus to the player.
   */
  function fixFocus(): void {
    const on = (p: Panel) => panelOn(layout, p, s.panels[layout])
    const wide = layout === "desktop" || layout === "laptop"
    const hidden =
      (s.focus === "nav" && (!wide || !on("sidebar"))) ||
      (s.focus === "viz" && (!wide || !on("visualizer"))) ||
      (s.focus === "eq" && (!wide || !on("eq"))) ||
      (s.focus === "list" && wide && !on("queue")) ||
      (s.focus === "list" && (layout === "tablet" || layout === "mobile") && s.view === "home" && s.tabletTab === "now") ||
      (s.focus === "list" && !wide && layout !== "tablet" && layout !== "mobile")
    if (hidden) s.focus = "player"
  }

  /** QA r2 H2: Tablet and Mobile show the queue in place of the player (Esc, or Alt+E again, back). */
  function showQueueTab(on: boolean): void {
    s.view = "home"
    s.page = null
    s.tabletTab = on ? "queue" : "now"
    if (on) s.homeTab = "queue"
    s.focus = on ? "list" : "player"
    s.search.focused = false
    if (on) fixCursor(currentId())
  }

  function cycleFocus(d: number): void {
    const order: Focus[] = []
    if (layout === "desktop" || layout === "laptop") {
      if (panelOn(layout, "sidebar", s.panels[layout])) order.push("nav")
      order.push("player")
      if (panelOn(layout, "queue", s.panels[layout])) order.push("list")
      if (panelOn(layout, "visualizer", s.panels[layout])) order.push("viz")
      if (panelOn(layout, "eq", s.panels[layout])) order.push("eq")
    } else order.push("player", "list")
    // Never into an empty list.
    if (!rowsOf(currentId()).some((r) => r.kind !== "heading") && !(layout === "tablet" || layout === "mobile")) order.splice(order.indexOf("list"), 1)
    const at = order.indexOf(s.focus === "search" ? "list" : s.focus)
    s.focus = order[(at + d + order.length) % order.length]!
    s.search.focused = false
    if (layout === "tablet" || layout === "mobile") {
      // H4: Tab shows what it focuses: the player is Home › Ahora, the list the queue.
      if (s.focus === "player") {
        s.view = "home"
        s.page = null
        s.tabletTab = "now"
      } else if (s.view === "home" && s.tabletTab === "now") {
        s.tabletTab = "queue"
        s.homeTab = "queue"
      }
    }
    if (s.focus === "list") fixCursor(currentId())
  }

  /** M2: a cursor on a heading moves to the next row that isn't one. */
  function fixCursor(id: string): void {
    const rows = rowsOf(id)
    const ls = list(s, id)
    let i = Math.max(0, Math.min(rows.length - 1, ls.cursor))
    while (rows[i]?.kind === "heading" && i < rows.length - 1) i++
    ls.cursor = i
  }

  /** H5: the tabs of the frame in front: Home's, Library's, an artist page's, Tablet's. */
  function cycleTab(d: number): void {
    const step = <T,>(list: readonly T[], at: T) => list[(list.indexOf(at) + d + list.length) % list.length]!
    if (s.view === "page" && s.page?.kind === "artist") s.page.tab = step(["songs", "albums"] as const, s.page.tab)
    else if (s.view === "library") s.libTab = step(["playlists", "songs", "albums", "artists"] as const, s.libTab)
    else if (s.view === "home" && (layout === "tablet" || layout === "mobile")) {
      s.tabletTab = step(["now", "queue", "explore"] as const, s.tabletTab)
      if (s.tabletTab !== "now") s.homeTab = s.tabletTab
      s.focus = s.tabletTab === "now" ? "player" : "list"
      return
    } else if (s.view === "home") s.homeTab = step(layout === "laptop" ? (["queue", "explore"] as const) : (["queue", "recommended", "explore", "radio"] as const), s.homeTab)
    else return
    s.focus = "list"
    fixCursor(currentId())
  }

  /** The context menu of the selected row (or the playing song), under it. */
  function openRowMenu(): void {
    const id = focusedList()
    const p = { x: Math.floor(W / 2), y: Math.floor(H / 3) }
    if (id) {
      const i = list(s, id).cursor
      const row = rowsOf(id)[i]
      if (row?.kind === "song") return openMenu(songMenu(row.track, id === "queue" ? i + queueBase() : null), p.x, p.y)
      if (row?.kind === "playlist" || row?.kind === "album") return openMenu(listMenu(row.id, row.kind, row.title), p.x, p.y)
    }
    if (s.remote.track) openMenu(songMenu(s.remote.track, null), p.x, p.y)
  }

  let prefetchTimer: NodeJS.Timeout | undefined
  function prefetchSoon(tr: Track): void {
    clearTimeout(prefetchTimer)
    prefetchTimer = setTimeout(() => void call("prefetch", { ids: [tr.id] }).catch(() => undefined), 150)
  }

  /**
   * §18 instant moods: the item is active at once and a fitting song starts within ~1.5 s; a
   * spinner beside the mood while the daemon refines the upcoming songs, then `✓ Focus · 12`.
   */
  function pickMood(m: string): void {
    s.moodPending = m
    s.moodRefining = m
    redraw()
    void call<{ added: number; refining: boolean }>("mood.set", { mood: m, reason: "", when: "now" })
      .then((r) => {
        s.undoAt = performance.now()
        // Warm: done already (the mood-refined event may have said so first).
        if (!r.refining && s.moodRefining === m) {
          s.moodRefining = null
          toast(t("mood.started", { mood: moodLabel(m), n: r.added }))
        }
      })
      .catch(() => {
        s.moodPending = null
        s.moodRefining = null
        toast(t("mood.failed", { mood: moodLabel(m) }), "error")
      })
  }

  /** Enter on a row (or a double click). */
  function enter(id: string, i: number): void {
    const rows = rowsOf(id)
    const row = rows[i]
    if (!row) return
    if (id === "suggestions") return runSearch(s.search.suggestions[i] ?? "")
    switch (row.kind) {
      case "song": {
        if (id === "queue") {
          void call("queue.jump", { index: i + queueBase() }).catch(fail)
          return
        }
        // A playlist-like list plays from its row; a single result plays with its automix.
        if (id === "page" || id === "liked" || id === "lib.songs") {
          const songs = rows.filter((r) => r.kind === "song").map((r) => (r as { track: Track }).track)
          void call("play", { tracks: songs, index: songs.indexOf(row.track), when: "now" }).catch(fail)
        } else void call("play", { track: row.track, when: "now" }).catch(fail)
        return
      }
      case "playlist":
      case "album":
        return openPage(row.kind, row.id, row.title, row.thumb)
      case "artist":
        return openPage("artist", row.id, row.title, row.thumb, row.title)
      case "mood":
        return pickMood(row.id)
    }
  }

  // ── Mouse ────────────────────────────────────────────────────────────────
  let drag: Hit | null = null
  let lastClick: { id: string; i: number; at: number } | null = null
  function mouse(key: Key): boolean {
    const m = key.mouse
    if (!m) return false
    const moved = !pointer || pointer.x !== m.x || pointer.y !== m.y
    pointer = { x: m.x, y: m.y }
    const inside = (h: { x: number; y: number; w: number; h: number }) => m.x >= h.x && m.x < h.x + h.w && m.y >= h.y && m.y < h.y + h.h
    const top = (pred: (h: Hit) => boolean) => canvas.hits.slice().reverse().find((h) => pred(h) && inside(h))
    if (m.action === "press" && (m.button === "left" || m.button === "right")) {
      if (s.overlay?.kind === "menu") {
        const h = m.button === "left" ? top((x) => !x.wheel && x.fn !== noop) : undefined
        if (h && isMenuHit(h)) {
          h.fn(m.x, m.y, "down")
          return true
        }
        s.overlay = null
        return true
      }
      if (s.overlay?.kind === "help" || s.overlay?.kind === "prompt") {
        s.overlay = null
        return true
      }
      // The sign-in picker: its own rows and buttons only (a click outside does nothing: the read
      // happens only from its own button).
      if (s.overlay?.kind === "login") {
        const r = picker ? loginPanelRect(picker.view(0), W, H) : null
        const h = r && m.button === "left" ? top((x) => x.fn !== noop && inside(r) && x.x >= r.x && x.y >= r.y && x.x < r.x + r.w && x.y < r.y + r.h) : undefined
        h?.fn(m.x, m.y, "down")
        return true
      }
      if (m.button === "right") {
        const h = top((x) => !!x.menu)
        h?.menu?.()
        return true
      }
      const h = top((x) => x.fn !== noop || !!x.drag)
      if (h) {
        h.fn(m.x, m.y, "down")
        if (h.drag) drag = h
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
      top((x) => !!x.wheel)?.wheel?.(m.action === "scroll-up" ? -1 : 1)
      return true
    }
    // Hover: a redraw only when the pointer moved.
    return moved && m.action === "move"
  }
  const noop = () => undefined
  let menuFns = new WeakSet<Hit["fn"]>()
  const isMenuHit = (h: Hit) => menuFns.has(h.fn)

  // ── Settings (§18) ───────────────────────────────────────────────────────
  type Entry = SettingsItem & { run?: () => void }
  const SECTIONS = ["settings.appearance", "settings.language", "settings.icons", "settings.images", "settings.visualizer", "settings.dj", "settings.account", "settings.about"] as const
  const hexOf = (n: number) => `#${n.toString(16).padStart(6, "0").toUpperCase()}`
  let installing = false

  function settingsEntries(section: number): Entry[] {
    const o = s.overlay?.kind === "settings" ? s.overlay : null
    const set = (key: string, value: string) => () => void run("config.set", { key, value })
    switch (section) {
      case 0: {
        const hexing = o?.hex !== null && o?.hex !== undefined
        const tk = fade.target
        const rs = ratios(tk)
        const pair = (token: string) => rs.filter((x) => x.token === token).map((x) => x.ratio.toFixed(1)).join(" / ")
        return [
          { kind: "caption", label: t("settings.background") },
          ...BG_PRESETS.map((b): Entry => ({ kind: "choice", label: t(`theme.bg.${b.id}` as StringId), swatch: b.hex, on: ui.bg === b.hex, run: () => void run("theme", { bg: b.id }) })),
          { kind: hexing && o?.hex?.startsWith("bg") ? "input" : "action", label: t("settings.custom", { hex: hexing && o?.hex?.startsWith("bg") ? o.hex.slice(2) : hexOf(ui.bg) }), run: () => startHex("bg") },
          { kind: "caption", label: t("settings.accent") },
          ...ACCENT_PRESETS.map((a): Entry => ({ kind: "choice", label: t(`theme.accent.${a.id}` as StringId), swatch: a.hex, on: ui.accent === a.hex, run: () => void run("theme", { accent: a.id }) })),
          { kind: "choice", label: t("theme.accent.album"), swatch: accentNow, on: ui.accent === "album", run: () => void run("theme", { accent: "album" }) },
          { kind: hexing && o?.hex?.startsWith("ac") ? "input" : "action", label: t("settings.custom", { hex: hexing && o?.hex?.startsWith("ac") ? o.hex.slice(2) : typeof ui.accent === "number" ? hexOf(ui.accent) : "" }), run: () => startHex("ac") },
          // Bordes: the terminal profile's choice, or a forced style (pixel only where it draws).
          { kind: "caption", label: t("settings.frames") },
          ...FRAME_SETTINGS.map((f): Entry => ({ kind: "choice", label: t(`settings.frames.${f}` as StringId), on: ui.frames === f, disabled: f === "pixel" && !terminal.octants, run: set("frames", f) })),
          // The terminal's font size is the terminal's: how to make it bigger here.
          { kind: "info", label: t(`font.${fontTipOf(terminal.id)}` as StringId) },
          { kind: "caption", label: t("settings.contrast") },
          { kind: "info", label: t("settings.ratios1", { a: pair("text"), b: pair("text2"), c: pair("text3") }) },
          { kind: "info", label: t("settings.ratios2", { a: pair("accentDim"), b: pair("onAccent") }) },
        ]
      }
      case 1:
        return (["es", "en"] as const).map((l) => ({ kind: "choice", label: t(`lang.${l}`), on: getLang() === l, run: () => void run("lang", { lang: l }) }))
      case 2:
        return [
          // Auto (the default): images where the terminal shows them, else Nerd glyphs where they keep
          // to one cell, else bold Unicode glyphs.
          { kind: "choice", label: t("settings.iconsAuto"), on: ui.icons === "auto", run: set("icons", "auto") },
          { kind: "choice", label: t("settings.unicode"), on: ui.icons === "unicode", run: set("icons", "unicode") },
          // Nerd only once the font is there: choosing it installs it first. Not on Windows: a
          // per-user font isn't seen by Windows Terminal 1.18 and the console can't fall back to it
          // (odd/tasks/windows.md R1); Windows Terminal 1.22+ draws the icons as images instead.
          ...(process.platform === "win32"
            ? []
            : ([
                { kind: "choice", label: t("settings.nerd"), on: ui.icons === "nerd", run: () => (nerdOk || (nerdOk = nerdFontInstalled()) ? set("icons", "nerd")() : installFont()) },
                { kind: "action", label: installing ? t("settings.installing") : t("settings.installNerd"), disabled: installing, run: installFont },
              ] as const)),
        ]
      case 3: {
        const thumb = s.remote.track?.thumb ?? ""
        const opts: [UiSettings["images"], StringId, CellEngine | null][] = [
          ["auto", "settings.img.auto", "sextant"],
          ["kitty", "settings.img.kitty", "sextant"],
          ["sextant", "settings.img.sextant", "sextant"],
          ["half", "settings.img.half", "half"],
          ["octant", "settings.img.octant", "octant"],
          ["off", "settings.img.off", null],
        ]
        return opts.map(([value, label, eng]): Entry => ({ kind: "choice", label: t(label), on: ui.images === value, preview: eng && thumb ? coverCells(thumb, 6, 3, eng) : null, run: set("images", value) }))
      }
      case 4:
        return [
          ...VIZ_NAMES.map((m, i): Entry => ({ kind: "choice", label: t(`viz.${m}` as StringId), on: s.viz === i, run: set("viz", m) })),
          { kind: "toggle", label: t("settings.vizShow"), on: panelOn(layout, "visualizer", s.panels[layout]), disabled: !panelAllowed("visualizer"), run: () => void local("panel", { name: "visualizer" }) },
        ]
      case 5:
        return [
          { kind: "toggle", label: t("settings.djOn"), on: !!s.remote.dj, run: () => void run("dj", { on: !s.remote.dj }) },
          // QA r3 Now Playing H2: the agent's own last change, never the user's (off when there's none).
          { kind: "action", label: t("settings.djUndo"), disabled: !s.remote.agentUndo, run: () => void run("queue.undo", { by: "agent" }) },
          { kind: "toggle", label: t("settings.mediaKeys"), on: s.remote.mediaKeys !== false, run: () => void run("mediakeys", { on: s.remote.mediaKeys === false }) },
        ]
      case 6: {
        // docs/qa-round/login-picker.md §2.3: the quiet result, where it came from, Re-import, Sign out.
        const src = s.signedIn && !s.remote.demo ? loginSourceNow() : null
        const from = accountFrom(src)
        const demo = !!s.remote.demo
        return [
          { kind: "info", label: demo ? t("settings.demo") : s.signedIn ? t("settings.signedIn", { name: s.account || "—" }) : t("settings.signedOut") },
          { kind: "info", label: t(`tier.${s.remote.tier === "premium" ? "premium" : s.remote.tier === "free" ? "free" : "none"}` as StringId) },
          ...(from ? [{ kind: "info" as const, label: from }] : []),
          ...(s.signedIn
            ? [
                ...(src?.kind === "browser" ? [{ kind: "action" as const, label: t("settings.reimport"), run: () => login({ browser: src.browser, profile: src.profile }) }] : []),
                { kind: "action" as const, label: t("settings.another"), disabled: demo, run: () => login() },
                { kind: "action" as const, label: t("settings.logout"), disabled: demo, run: logout },
              ]
            : [{ kind: "action" as const, label: t("settings.login"), run: () => login() }]),
        ]
      }
      default: {
        const e = imageEngine(ui.images, process.env, sixelOk)
        return [
          { kind: "info", label: t("settings.version", { version: VERSION }) },
          { kind: "info", label: t("settings.engine", { engine: t(`engine.${e.engine}` as StringId), why: t(`why.${e.why}` as StringId) }) },
          { kind: "info", label: t("settings.repo") },
          { kind: "info", label: t("settings.license") },
          { kind: "info", label: t("settings.quitInfo") },
          { kind: "info", label: t("settings.terminal", { name: terminal.name, profile: terminal.id, frames: frameStyle(ui.frames, terminal), tested: t(terminal.tested ? "settings.tested" : "settings.untested") }) },
        ]
      }
    }
  }
  const selectable = (it: Entry) => it.kind !== "info" && it.kind !== "caption" && !it.disabled
  function firstItem(section: number): number {
    return Math.max(0, settingsEntries(section).findIndex(selectable))
  }
  function startHex(which: "bg" | "ac"): void {
    const o = s.overlay
    if (o?.kind === "settings") o.hex = `${which}#`
  }
  function installFont(): void {
    if (installing) return
    installing = true
    toast(t("settings.installing"))
    import("../fonts.ts")
      .then(({ installNerdSymbols }) => installNerdSymbols())
      .then(() => {
        nerdOk = true
        return run("config.set", { key: "icons", value: "nerd" })
      })
      .then(() => toast(t("settings.installed")))
      .catch((error) => toast(t("settings.installFailed", { reason: errorText(error) }), "error"))
      .finally(() => {
        installing = false
        redraw()
      })
  }
  function logout(): void {
    import("../auth.ts")
      .then(({ signOut }) => signOut())
      .then(() => call("auth.reload"))
      .then(() => {
        s.signedIn = false
        s.account = ""
        toast(t("settings.loggedOut"))
      })
      .catch(fail)
  }
  function settingsKeys(key: Key): boolean {
    const o = s.overlay
    if (o?.kind !== "settings") return false
    if (o.hex !== null) {
      // A custom hex: #RRGGBB, Enter applies, Esc cancels.
      if (key.name === "escape") o.hex = null
      else if (key.name === "backspace") o.hex = o.hex.length > 3 ? o.hex.slice(0, -1) : o.hex
      else if (key.name === "enter") {
        const hex = o.hex.slice(2)
        const which = o.hex.startsWith("bg") ? "bg" : "accent"
        o.hex = null
        if (/^#[0-9a-fA-F]{6}$/.test(hex)) void run("theme", { [which]: hex })
        else toast(t("err.generic"), "error")
      } else if (key.name === "char" && /^[0-9a-fA-F]$/.test(key.text) && o.hex.length < 9) o.hex += key.text.toUpperCase()
      return true
    }
    if (key.name === "escape" || (key.name === "char" && key.text === ",")) {
      s.overlay = null
      return true
    }
    const entries = settingsEntries(o.section)
    const moveItem = (d: number) => {
      let i = o.item
      for (let k = 0; k < entries.length; k++) {
        i = (i + d + entries.length) % entries.length
        if (selectable(entries[i]!)) break
      }
      o.item = i
    }
    if (o.focus === "sections") {
      if (key.name === "down") o.section = (o.section + 1) % SECTIONS.length
      else if (key.name === "up") o.section = (o.section + SECTIONS.length - 1) % SECTIONS.length
      else if (key.name === "right" || key.name === "enter" || key.name === "tab") {
        o.focus = "items"
        o.item = firstItem(o.section)
        return true
      } else return true
      o.item = firstItem(o.section)
      o.top = 0
      return true
    }
    if (key.name === "down") moveItem(1)
    else if (key.name === "up") moveItem(-1)
    else if (key.name === "home") o.item = firstItem(o.section)
    else if (key.name === "end") o.item = Math.max(0, entries.findLastIndex(selectable))
    else if (key.name === "left" || key.name === "tab") o.focus = "sections"
    else if (key.name === "enter" || (key.name === "char" && key.text === " ")) {
      const it = entries[o.item]
      if (it && selectable(it)) it.run?.()
    }
    return true
  }

  const handlers: Handlers = {
    settingsSection: (i) => (_x, _y, phase) => {
      const o = s.overlay
      if (phase !== "down" || o?.kind !== "settings") return
      o.section = i
      o.focus = "sections"
      o.item = firstItem(i)
      o.top = 0
      o.hex = null
      redraw()
    },
    settingsItem: (i) => (_x, _y, phase) => {
      const o = s.overlay
      if (phase !== "down" || o?.kind !== "settings") return
      o.focus = "items"
      o.item = i
      const it = settingsEntries(o.section)[i]
      if (it && selectable(it)) it.run?.()
      redraw()
    },
    act: (id, args) => (_x, _y, phase) => {
      if (phase === "down") void run(id, args ?? {})
    },
    view: (v) => (_x, _y, phase) => {
      if (phase === "down") setView(v)
    },
    homeTab: (tab) => (_x, _y, phase) => {
      if (phase !== "down") return
      s.homeTab = tab
      s.focus = "list"
    },
    libTab: (tab) => (_x, _y, phase) => {
      if (phase !== "down") return
      s.libTab = tab
      s.focus = "list"
    },
    tabletTab: (tab) => (_x, _y, phase) => {
      if (phase !== "down") return
      s.view = "home"
      s.tabletTab = tab
      if (tab !== "now") s.homeTab = tab
      s.focus = tab === "now" ? "player" : "list"
    },
    pageTab: (tab) => (_x, _y, phase) => {
      if (phase === "down" && s.page) s.page.tab = tab
    },
    row: (id, i) => (_x, _y, phase) => {
      if (phase !== "down") return
      if (id === "suggestions") return runSearch(s.search.suggestions[i] ?? "")
      const at = performance.now()
      const double = lastClick && lastClick.id === id && lastClick.i === i && at - lastClick.at <= DOUBLE_MS
      list(s, id).cursor = i
      s.focus = "list"
      s.search.focused = false
      lastClick = double ? null : { id, i, at }
      if (double) enter(id, i)
    },
    rowMenu: (id, i) => () => {
      const p = pointer ?? { x: 0, y: 0 }
      if (id === "player") {
        if (s.remote.track) openMenu(songMenu(s.remote.track, null), p.x, p.y + 1)
        return
      }
      list(s, id).cursor = i
      const row = rowsOf(id)[i]
      if (!row) return
      if (row.kind === "song") openMenu(songMenu(row.track, id === "queue" ? i + queueBase() : null), p.x, p.y + 1)
      else if (row.kind === "playlist" || row.kind === "album") openMenu(listMenu(row.id, row.kind, row.title), p.x, p.y + 1)
    },
    wheel: (id) => (dir) => {
      const ls = list(s, id)
      const rows = rowsOf(id)
      ls.top = Math.max(0, Math.min(Math.max(0, rows.length - (lastFit.get(id) ?? 1)), ls.top + dir * 3))
      if (ls.cursor < ls.top) ls.cursor = ls.top
      const fit = lastFit.get(id) ?? 1
      if (ls.cursor >= ls.top + fit) ls.cursor = ls.top + fit - 1
      redraw()
    },
    seek: (r) => (x, _y, phase) => {
      const dur = s.remote.duration || s.remote.track?.duration || 0
      if (!dur) return
      const at = Math.max(0, Math.min(1, (x - r.x) / Math.max(1, r.w - 1))) * dur
      if (phase === "up") {
        s.scrub = null
        void call("seek", { seconds: at }).then((st: Remote) => setRemote(st)).catch(fail)
      } else s.scrub = at
      redraw()
    },
    volume: (r) => (x, _y, phase) => {
      const level = Math.round(Math.max(0, Math.min(1, (x - r.x) / Math.max(1, r.w - 1))) * 100)
      s.remote.volume = level
      // The slider is Active while dragged; the level is sent on press and release, and said once.
      s.volumeDrag = phase !== "up"
      if (phase === "up") void call("volume", { level }).then((r) => after("volume", r, {})).catch(fail)
      else if (phase === "down") void call("volume", { level }).catch(fail)
      redraw()
    },
    focusSearch: (_x, _y, phase) => {
      if (phase === "down") focusSearch(true)
    },
    menuItem: (i) => {
      const fn: Hit["fn"] = (_x, _y, phase) => {
        if (phase === "down") chooseMenu(i)
      }
      menuFns.add(fn)
      return fn
    },
    closeOverlay: (_x, _y, phase) => {
      if (phase === "down") s.overlay = null
    },
    artist: (tr, textX) => (x, _y, phase) => {
      if (phase !== "down") return
      // QA r2 M6: the artist under the click; only the first one has an id, the others by name.
      const first = artistsOf(tr.artists)[0] ?? tr.artists
      const name = textX === undefined ? first : artistAt(tr.artists, x - textX)
      openPage("artist", name === first ? (tr.artistId ?? "") : "", "", "", name)
    },
    album: (tr) => (_x, _y, phase) => {
      if (phase === "down") openPage("album", tr.albumId ?? "", `${tr.album} ${tr.artists.split(",")[0]}`)
    },
    mood: (name) => (_x, _y, phase) => {
      if (phase === "down") pickMood(name)
    },
    eqBand: (band, r) => (_x, y, phase) => {
      s.eqBand = band
      s.focus = "eq"
      if (phase === "up") {
        const db = Math.round((1 - (y - r.y) / Math.max(1, r.h - 1)) * 24 - 12)
        const gains = s.remote.eq.gains.slice()
        gains[band] = db
        void call("eq.set", { gains }).then((e) => (s.remote.eq = e)).catch(fail)
      }
    },
    settingsWheel: (dir) => {
      const o = s.overlay
      if (o?.kind !== "settings") return
      // The wheel over the items moves the selection (the list follows it); else it scrolls.
      if (o.focus === "items") settingsKeys({ name: dir < 0 ? "up" : "down" } as Key)
      else o.top = Math.max(0, (o.top ?? 0) + dir * 2)
      redraw()
    },
    helpWheel: (dir) => {
      s.helpTop = Math.max(0, s.helpTop + dir * 3)
      redraw()
    },
    eqPreset: (name) => (_x, _y, phase) => {
      if (phase === "down") void call("eq.set", { preset: name }).then((e) => (s.remote.eq = e)).catch(fail)
    },
  }

  // ── Visualizer and the frame clock ───────────────────────────────────────
  let vis: { bands: number[]; peaks: number[]; mini: number[]; wave: number[]; beat: number; energy: number; signal: boolean; kbps?: number; playing: boolean } | null = null
  const shown = { bands: new Float32Array(48), peaks: new Float32Array(48), mini: new Float32Array(16), wave: new Float32Array(0) }
  // E8: the song's loudness over time (the waveform's hills), a sample every LOUD_MS while it plays.
  const loud: number[] = []
  let loudAt = 0
  const LOUD_MS = 250
  /**
   * QA r3 Now Playing M7: the history before this player saw the song play (opened paused, or
   * mid-song): the daemon's loudness of what it decoded, asked once a track. Its scale differs from
   * the live values (a level in dB vs the bands' RMS), so the first live value rescales it.
   */
  let loudAsked = ""
  let loudSeeded = 0
  function seedLoudness(id: string, tries = 6): void {
    loudAsked = id
    call<{ id: string | null; levels: number[] }>("vis.loudness", { step: LOUD_MS / 1000 })
      .then((r) => {
        if (r.id !== id || s.remote.track?.id !== id || loud.length) return
        // Being decoded again: ask once more in a moment.
        if (!r.levels.length) {
          if (tries > 1) setTimeout(() => !disposed && !loud.length && s.remote.track?.id === id && seedLoudness(id, tries - 1), 700).unref()
          return
        }
        loud.unshift(...r.levels.slice(-(256 - loud.length)))
        loudSeeded = Math.min(r.levels.length, 256)
        redraw()
      })
      .catch(() => undefined)
  }
  let visWanted: { count: number; points: number } | null = null
  let visRunning = false
  let visTimer: NodeJS.Timeout | null = null
  let visLastAsk = 0
  let pausedAt = 0
  let trackStartedAt = 0
  let blurred = false
  let blurredAt = 0
  function focusChanged(focused: boolean): void {
    if (blurred === !focused) return
    blurred = !focused
    blurredAt = performance.now()
    // Back in focus: the full rate at once.
    redraw()
  }

  function onTrackStart(): void {
    // C10: levels and peaks start from 0 on a new track.
    vis = null
    shown.bands.fill(0)
    shown.peaks.fill(0)
    shown.mini.fill(0)
    loud.length = 0
    loudSeeded = 0
    loudAsked = ""
    terrainMotion.reset()
    scopeMotion.reset()
    wavesMotion.reset()
    spectrogramMotion.reset()
    sunMotion.reset()
    trackStartedAt = performance.now()
    // C15: in fullscreen, the new track's row for 4 s.
    s.infoAt = trackStartedAt
    if (ui.accent === "album") {
      retheme()
      // The next song's pixels ahead of time: its accent is there when it starts.
      const next = s.queue[s.remote.index + 1]
      if (next?.thumb) art.rgba(next.thumb, 32)
    }
  }

  function visLoop(): void {
    if (disposed || visRunning || visTimer || !visWanted) return
    // C11: Terrain at 30 fps; blurred ≤ 20 fps.
    const interval = blurred ? 50 : s.viz === 0 && visibleViz ? 33 : 16
    const wait = visLastAsk + interval - performance.now()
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
    call("vis.frame", visWanted)
      .then((v) => {
        // C11: an answer that lands after the music paused (or the visualizer went) has nothing
        // to move: no frame for it (a slow daemon's answer used to draw one paused frame).
        if (!visWanted) return
        vis = v
        if (v.kbps) s.remote.kbps = v.kbps
        redraw()
      })
      .catch(() => undefined)
      .finally(() => {
        visRunning = false
        visLoop()
      })
  }

  let wake: NodeJS.Timeout | null = null
  let wakeAt = 0
  function wakeIn(ms: number): void {
    if (disposed) return
    const at = performance.now() + Math.max(1, ms)
    if (wake && wakeAt <= at) return
    if (wake) clearTimeout(wake)
    wakeAt = at
    wake = setTimeout(() => {
      wake = null
      redraw()
    }, Math.max(1, ms))
    wake.unref()
  }

  function position(now: number): number {
    const r = s.remote
    if (s.scrub !== null) return s.scrub
    if (!r.playing) return r.position
    const p = r.position + (now - s.remoteAt) / 1000
    const d = r.duration || r.track?.duration || 0
    return d > 0 ? Math.min(p, d) : p
  }

  function currentFault(): Fault | null {
    const order: [FaultId, boolean, "error" | "warn", string][] = [
      ["daemon", s.daemonDown, "error", "R"],
      ["mpv", s.remote.fault === "mpv" || (s.connected && !s.remote.mpv), "error", "R"],
      ["audio", s.remote.fault === "audio", "error", "R"],
      ["offline", s.offline || s.remote.fault === "offline", "warn", "R"],
      ["blocked", s.remote.fault === "blocked", "warn", "R"],
      ["signedOut", s.remote.fault === "signedOut" && !DEMO, "warn", capOf("C-l")],
    ]
    const f = order.find((x) => x[1])
    return f ? { id: f[0], color: f[2], key: f[3] } : null
  }

  /**
   * §9.1 / §16 #12: kitty graphics when auto or asked *and* the renderer sends them: tui does for
   * TERM xterm-kitty and xterm-ghostty outside tmux/screen (its graphicsOf). Anywhere else (WezTerm,
   * a forced `kitty` on another terminal) tui would draw its own half blocks: the cells engine does
   * better (corners, sextants, dithering), so it's used instead (M12).
   */
  const kitty = (): boolean => {
    if (ui.images !== "auto" && ui.images !== "kitty") return false
    const e = process.env
    if (e.TMUX || e.STY || (e.TERM ?? "").startsWith("screen")) return false
    return e.TERM === "xterm-kitty" || e.TERM === "xterm-ghostty"
  }
  /** Level 2: sixel, when the terminal says it has it (DA1 attribute 4) and kitty isn't there. */
  let sixelOk = false
  // The profile can rule images out (Terminal.app, tmux, Alacritty), whatever DA1 says.
  const sixel = (): boolean => (ui.images === "auto" || ui.images === "sixel") && sixelOk && !kitty() && terminal.images === "probe"
  /** iTerm2 3.5+: its inline images (OSC 1337), sent like sixel (after the frame, erased the same). */
  const iterm = (): boolean => (ui.images === "auto" || ui.images === "iterm") && terminal.images === "iterm" && itermImagesOk(process.env, xtversionName)
  /** Images of any kind (covers, thumbnails, icons). */
  const images = () => kitty() || sixel() || iterm()
  // sixel and iTerm2 aren't drawable through tui: they fall back to sextants (DESIGN-ISSUES #12).
  // Fonts without sextants (Terminal.app): half blocks unless a cell engine is chosen.
  const engine = (): CellEngine | null => (ui.images === "off" ? null : ui.images === "half" ? "half" : ui.images === "octant" ? "octant" : ui.images === "sextant" || terminal.sextants ? "sextant" : "half")
  /**
   * A kitty image for `w`×`h` cells, decoded at 2× the cell's pixel size (CSI 16t; 10×20 until the
   * terminal answers) so it stays sharp on HiDPI; thumbnails, mini covers and the big cover alike.
   */
  function sharpImage(url: string, w: number, h: number): Image | null {
    if (!url || !images()) return null
    const side = Math.min(1024, Math.round(Math.max(w * cellPx.w, h * cellPx.h) * 2))
    return art.image(url, side, side)
  }
  function coverCells(url: string, w: number, h: number, force?: CellEngine | null): CellImage | null {
    const eng = force === undefined ? engine() : force
    if (!eng || !url) return null
    const key = `${url}|${w}x${h}|${eng}|${depth()}`
    // Drawn cells first: the RGBA behind them may be gone from memory (it reloads from disk).
    const hit = cells.peek(key)
    if (hit) return hit
    const raw = art.raw(url, Math.max(64, w * 4))
    if (!raw) return null
    // 256 colors (Terminal.app before macOS 26's build 470): dithered across the palette.
    return cells.get(key, () => renderCells(squareCrop(raw), w, h, eng, w < 6 ? 0 : depth() === "256" ? 0.85 : 0.6, depth() === "256" ? nearest256 : undefined))
  }

  /** Whether this frame's drawing read the visualizer data. */
  let visRead = false
  /** The VisData of a frame, noting when a component reads it. */
  function watched(data: VisData): VisData {
    const out = {} as VisData
    for (const key of Object.keys(data) as (keyof VisData)[]) {
      Object.defineProperty(out, key, {
        enumerable: true,
        get: () => {
          visRead = true
          return data[key]
        },
      })
    }
    return out
  }

  let lastFit = new Map<string, number>()
  let visibleViz = false
  /** The terminal's cell size in pixels (CSI 16t), for images. */
  const cellPx = { w: 10, h: 20 }
  /** CSI 16t's answer as it came: xterm.js and Orca round the cell to whole px. */
  const reported = { w: 0, h: 0 }
  /** XTSMGRAPHICS' sixel geometry (CSI ? 2 ; 1 S): xterm.js' addon-image answers its canvas in css px. */
  let geometry: { w: number; h: number; cols: number; rows: number } | null = null
  /**
   * xterm.js (Orca, VS Code) places a sixel pixel per css px over cells of a fractional width (SF
   * Mono 14: 8.66 px) but says 9 to CSI 16t: an image sized from 9 overruns its cells by a third of
   * a px a cell (a 100-cell row outline: 4 cells). Its canvas size over the grid gives the cell
   * exactly; trusted when it agrees with CSI 16t to the px (xterm's own XTSMGRAPHICS is a limit).
   */
  function exactCell(): void {
    const exact = exactCellOf(terminal, reported, geometry)
    if (!exact || (cellPx.w === exact.w && cellPx.h === exact.h)) return
    cellPx.w = exact.w
    cellPx.h = exact.h
    // Every image is placed again at the new size (its key holds the cell), the old ones erased.
    redraw()
  }

  // ── Sixel (level 2) ─────────────────────────────────────────────────────
  /** What the last frame sent, by placement; what goes out after the next frame's bytes. */
  let sixelPlaced = new Map<string, { x: number; y: number; w: number; h: number; pw: number; ph: number }>()
  let sixelOut = ""
  const sixelCache = new Map<string, string>()
  function queueSixel(): void {
    type Rect = { x: number; y: number; w: number; h: number }
    const now = new Map<string, Rect & { image: (typeof canvas.placed)[number]["image"] }>()
    for (const im of canvas.placed) now.set(`${im.image.id}|${im.x},${im.y},${im.w}x${im.h}|${cellPx.w}x${cellPx.h}`, im)
    const pxOf = (im: Rect) => ({ pw: Math.max(1, Math.round((im.x + im.w) * cellPx.w) - Math.round(im.x * cellPx.w)), ph: Math.max(1, Math.round((im.y + im.h) * cellPx.h) - Math.round(im.y * cellPx.h)) })
    // What an image really covers: xterm.js (Orca, VS Code) answers CSI 16t with the cell rounded
    // (SF Mono 14: 8.66 px said 9), and addon-image places a sixel over ceil(px / cell) cells, so
    // an image can claim one column and one row more than ytm drew it in (its spill).
    const spill = (r: Rect): Rect => ({ x: r.x, y: r.y, w: r.w + 1, h: r.h + 1 })
    const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
    // First erase the images that are gone, spill included (tui won't rewrite cells it thinks
    // unchanged), then draw those cells again from the canvas: the erase runs after tui wrote this
    // frame's text, which may already sit there (a hint bar whose keycaps moved).
    let out = ""
    const erased: Rect[] = []
    for (const [key, r] of sixelPlaced) {
      if (now.has(key)) continue
      // Sent at another cell size, it covers ceil(px / cell) cells now, plus the spill.
      const e = spill({ x: r.x, y: r.y, w: Math.max(r.w, Math.ceil(r.pw / cellPx.w)), h: Math.max(r.h, Math.ceil(r.ph / cellPx.h)) })
      erased.push(e)
      for (let y = e.y; y < Math.min(canvas.rows, e.y + e.h); y++) {
        const w = Math.min(e.w, canvas.cols - e.x)
        if (w <= 0) continue
        const bg = canvas.bg[y * canvas.cols + e.x] ?? 0
        out += `\x1b[${y + 1};${e.x + 1}H\x1b[48;2;${(bg >> 16) & 255};${(bg >> 8) & 255};${bg & 255}m\x1b[${w}X`
        out += canvas.ansiCells(e.x, y, w)
      }
    }
    // …then send every image that is new, moved, had text drawn over it (which erases sixel
    // pixels), sits where an erase just ran (a hover swaps an icon for another in the same cells,
    // and erasing after sending would wipe the new one), or under the spill of one being sent (its
    // first column replaced by that spill): until nothing more joins.
    const send = new Set<string>()
    for (const [key, im] of now) if (!sixelPlaced.has(key) || canvas.changed(im) || erased.some((r) => overlaps(r, im))) send.add(key)
    for (let grew = true; grew; ) {
      grew = false
      for (const [key, im] of now) {
        if (send.has(key)) continue
        if ([...send].some((k) => overlaps(spill(now.get(k)!), im))) {
          send.add(key)
          grew = true
        }
      }
    }
    // Top-left first: a later image's tiles replace the spill of an earlier one, never the reverse.
    const order = [...send].map((k) => now.get(k)!).sort((a, b) => a.y - b.y || a.x - b.x)
    for (const im of order) {
      // Sized from the cell grid's own pixel edges: with a fractional cell (Orca's SF Mono 14: 8.66
      // px) slices side by side meet without a gap, and none reaches past its last cell by ≥ 1 px.
      const { pw, ph } = pxOf(im)
      const ck = `${im.image.id}|${pw}x${ph}`
      let seq = sixelCache.get(ck)
      if (!seq) {
        const bg = canvas.bg[im.y * canvas.cols + im.x] ?? 0
        // iTerm2 stretches the image to the cells itself: drawn at the image's own px (2× the cell).
        // One that fails to encode is skipped (its cells keep their text): never a dead TUI.
        try {
          seq = iterm() ? encodeIterm(im.image.pixels, im.image.width, im.image.height, im.w, im.h, bg) : encodeSixel(fitPixels(im.image, pw, ph, bg), pw, ph, bg)
        } catch {
          brokenImages++
          continue
        }
        sixelCache.set(ck, seq)
        if (sixelCache.size > 200) sixelCache.delete(sixelCache.keys().next().value!)
      }
      out += `\x1b[${im.y + 1};${im.x + 1}H${seq}`
    }
    sixelPlaced = new Map([...now].map(([k, im]) => [k, { x: im.x, y: im.y, w: im.w, h: im.h, ...pxOf(im) }]))
    // Saved and restored around it: the cursor and the colors tui left.
    if (out) sixelOut += `\x1b7${out}\x1b8`
  }
  /** The sheet's line about the terminal (`ytm dev keycaps`): what `ytm doctor --terminal` prints. */
  function keycapsInfo(): string[] {
    const r = report()
    return terminalLines(r)
  }
  function report(): TerminalReport {
    return { profile: terminal, cellPx: { ...cellPx }, reported: { ...reported }, geometry, sixel: sixelOk, kitty: kitty(), xtversion: xtversionName, images: kitty() ? "kitty" : sixel() ? "sixel" : iterm() ? "iterm" : "cells" }
  }
  /** Images dropped or skipped because they couldn't be drawn (`debug.brokenImages`, tests). */
  let brokenImages = 0
  let brokenNoted = 0
  /** Dimmed copies of images (a modal's backdrop), one per image and look, while the image lives. */
  const dimmedCopies = new WeakMap<Image, { key: string; image: Image }>()
  function dimmedImage(image: Image, k: number, to: number): Image {
    // The owner's Mac (f19f360): an image without pixels threw here and killed the TUI on every
    // modal. One that can't be dimmed is shown as it is.
    if (!drawable(image)) return image
    const key = `${k},${to}`
    const found = dimmedCopies.get(image)
    if (found?.key === key) return found.image
    const src = image.pixels
    const out = new Uint8Array(src.length)
    const tr = (to >> 16) & 255
    const tg = (to >> 8) & 255
    const tb = to & 255
    for (let i = 0; i < src.length; i += 4) {
      // Over the panel's color where the image is transparent, then faded toward it.
      const a = src[i + 3]! / 255
      out[i] = Math.round((src[i]! * a + tr * (1 - a)) * (1 - k) + tr * k)
      out[i + 1] = Math.round((src[i + 1]! * a + tg * (1 - a)) * (1 - k) + tg * k)
      out[i + 2] = Math.round((src[i + 2]! * a + tb * (1 - a)) * (1 - k) + tb * k)
      out[i + 3] = 255
    }
    const copy = createImage(out, image.width, image.height)
    dimmedCopies.set(image, { key, image: copy })
    return copy
  }
  let terrainWasOn = false
  let lastView = performance.now()

  function view(f: Frame): void {
    const started = performance.now()
    const cpuAt = process.threadCpuUsage()
    frame = f
    const now = started
    const dt = Math.min(0.05, (now - lastView) / 1000)
    lastView = now
    // A new size: the terminal's images are dropped and the visible ones sent again (kitty-store.ts).
    if (W !== f.rect.columns || H !== f.rect.rows) kittyStore.refresh()
    W = f.rect.columns
    H = f.rect.rows
    const row = pickLayout(W, H)
    layout = row.name
    fixFocus()
    const panels = s.panels[layout]
    const panel = (p: Panel) => panelOn(layout, p, panels)
    // Fewer colors (Terminal.app, xterm, a forced depth): the roles quantized apart (§3.2 kept).
    const tk = quantize(fade.at(now), depth())
    // §17: pixel icons in sextants, or half blocks when that's the images setting.
    // §17: icons as images where the terminal shows them (kitty graphics), glyphs elsewhere.
    const ctx: Ctx = { cv: canvas, tk, icons: iconSet(), now, pointer, octants: terminal.octants, wedges: terminal.wedges, sextants: terminal.sextants, glyphs: terminal.glyphs, controls: process.env.YTM_CONTROLS === "chip" ? "chip" : "tall", frames: frameStyle(ui.frames, terminal), iconImage: images() ? (name, c, r, color, bg) => iconImages.get(name, c, r, color, bg, cellPx) : undefined, pixImage: images() ? pixImage : undefined, surface: kitty() ? (key, c, r) => surfaces.get(key, c, r, cellPx) : undefined, iconMask: images() ? (name, w, h, stroke, fill) => iconImages.mask(name, w, h, stroke, fill) : undefined }
    const r = s.remote
    const playing = !!r.track && !r.paused && !r.loading
    // C9: on pause the levels release over 400 ms, then stop.
    const releasing = !!r.track && r.paused && now - pausedAt < RELEASE_MS
    const decay = Math.exp(-dt / 0.12)
    const src = vis
    if (src && playing) {
      for (let i = 0; i < shown.bands.length; i++) {
        shown.bands[i] = src.bands[i] ?? 0
        shown.peaks[i] = src.peaks[i] ?? 0
      }
      for (let i = 0; i < 16; i++) shown.mini[i] = src.mini[i] ?? 0
      shown.wave = Float32Array.from(src.wave)
      if (now - loudAt >= LOUD_MS) {
        // Loudness: the RMS of the bands (the visualizer's own analysis of the PCM).
        let sum = 0
        for (let i = 0; i < src.bands.length; i++) sum += (src.bands[i] ?? 0) ** 2
        const v = Math.sqrt(sum / Math.max(1, src.bands.length))
        // The seeded history, on the live values' scale (its last value meets the first live one).
        if (loudSeeded && loud.length === loudSeeded) {
          const last = loud[loud.length - 1]!
          if (last > 0) for (let i = 0; i < loud.length; i++) loud[i] = (loud[i]! * v) / last
        }
        loud.push(v)
        if (loud.length > 256) loud.shift()
        loudAt = now
      }
    } else {
      for (let i = 0; i < shown.bands.length; i++) {
        shown.bands[i]! *= decay
        shown.peaks[i] = Math.max(0, shown.peaks[i]! - dt * 1.6)
      }
      for (let i = 0; i < 16; i++) shown.mini[i]! *= decay
      for (let i = 0; i < shown.wave.length; i++) shown.wave[i]! *= decay
    }
    if (r.track && !loud.length && loudAsked !== r.track.id && s.connected) seedLoudness(r.track.id)
    const vizShown = (panel("visualizer") && (layout === "desktop" || layout === "laptop" || layout === "tablet")) || s.fullscreen || s.vizOverlay
    visibleViz = vizShown
    // Terrain shown again (after another view, mode or size): a fresh landscape, not a stale one.
    const terrainOn = vizShown && s.viz === 0
    if (terrainOn && !terrainWasOn) terrainMotion.reset()
    terrainWasOn = terrainOn
    if (playing && vizShown) {
      if (s.viz === 0) terrainMotion.step(shown.bands, src?.energy ?? 0, dt)
      if (s.viz === 3) scopeMotion.step(shown.wave, dt)
      if (s.viz === 2) wavesMotion.step(shown.bands, src?.beat ?? 0, dt)
      if (s.viz === 6) spectrogramMotion.step(shown.bands, dt, Math.max(16, H * 2))
      if (s.viz === 7) sunMotion.step(shown.bands, src?.energy ?? 0, src?.beat ?? 0, dt)
    } else if (releasing && vizShown) {
      if (terrainOn) terrainMotion.release(decay)
      if (s.viz === 2) wavesMotion.release(decay)
    }
    const fault = currentFault()
    const vm: VM = {
      ctx,
      W,
      H,
      layout,
      s,
      pos: position(now),
      dur: r.duration || r.track?.duration || 0,
      fault,
      panel,
      cover: coverCells,
      sharp: sharpImage,
      vis: watched({
        bands: shown.bands,
        peaks: shown.peaks,
        mini: shown.mini,
        wave: shown.wave,
        history: loud,
        beat: src?.beat ?? 0,
        energy: src?.energy ?? 0,
        signal: src ? src.signal !== false || now - trackStartedAt < 3000 : now - trackStartedAt < 3000 || !playing,
      } satisfies VisData),
      terrain: terrainMotion,
      scope: scopeMotion,
      waves: wavesMotion,
      spectrogram: spectrogramMotion,
      sun: sunMotion,
      rows: rowsOf,
      current: () => ({ id: currentId(), rows: rowsOf(currentId()) }),
      // Qn: the song's number in the queue (QA r3 H3: the playing song is 1, the next 2).
      queuedAt: (id) => {
        const i = s.queue.findIndex((q, k) => k > s.remote.index && q.id === id)
        return i > s.remote.index && s.remote.index >= 0 ? i - s.remote.index + 1 : null
      },
      flash: (id) => {
        const at = s.flashes.get(id)
        if (at === undefined) return 0
        const k = 1 - (now - at) / 600
        if (k <= 0) {
          s.flashes.delete(id)
          return 0
        }
        return 1 - (1 - k) ** 3
      },
      focusedList,
      version: VERSION,
      date: longDate(new Date()),
      time: shortTime(new Date()),
      on: handlers,
      liked: (id) => isLiked(id),
      settings: () => {
        const o = s.overlay
        const section = o?.kind === "settings" ? o.section : 0
        const hexing = o?.kind === "settings" && o.hex !== null
        return {
          title: t("settings.title"),
          sections: SECTIONS.map((id) => t(id)),
          items: settingsEntries(section).map(({ run: _, ...it }) => it),
          hint: hexing ? t("settings.customHint") : undefined,
        }
      },
      focused: (what) => (what === "list" ? s.focus === "list" || s.focus === "search" : s.focus === what),
      arcade: arcadeView(now),
      keycaps: options.devKeycaps ? keycapsInfo() : null,
      digits: options.devDigits ? keycapsInfo() : null,
      login: options.devLogin ? loginView(options.devLogin, 0) : s.overlay?.kind === "login" && picker ? picker.view(now) : null,
    }
    // QA r3 motion M1: a theme crossfade on a terminal with images. The cells fade over 300 ms; the
    // images (icons, buttons, the cover's outline) would be drawn again in every step's colors
    // (40–60 ms frames, megabytes sent, the memory up by 60 MB). They're made once, in the theme
    // the fade goes to: a first pass in its colors records every image the frame asks for, and the
    // fading pass gets the same ones back, call by call (the layout doesn't depend on colors).
    if (fade.busy(now) && images() && ctx.iconImage && ctx.pixImage) {
      const made: unknown[] = []
      const record = <A extends unknown[], R>(fn: (...a: A) => R) => (...a: A): R => {
        const out = fn(...a)
        made.push(out)
        return out
      }
      const ctx1: Ctx = { ...ctx, tk: quantize(fade.target, depth()), iconImage: record(ctx.iconImage), pixImage: record(ctx.pixImage), iconMask: ctx.iconMask && record(ctx.iconMask) }
      canvas.begin(W, H)
      drawScreen({ ...vm, ctx: ctx1 })
      let k = 0
      const replay = <A extends unknown[], R>(fn: (...a: A) => R) => (...a: A): R => (k < made.length ? (made[k++] as R) : fn(...a))
      Object.assign(ctx, { iconImage: replay(ctx.iconImage), pixImage: replay(ctx.pixImage), iconMask: ctx.iconMask && replay(ctx.iconMask) })
    }
    canvas.begin(W, H)
    menuFns = new WeakSet()
    visRead = false
    drawScreen(vm)
    // Screenshot runs (YTM_MARKS): the element rects for the fidelity crops, when they change.
    if (MARKS) {
      // …and every image's cells (icons, buttons, covers): the resize check looks for ink in each.
      const json = JSON.stringify({ cols: W, rows: H, marks: Object.fromEntries(canvas.marks), images: canvas.images.map(({ x, y, w, h }) => ({ x, y, w, h })), frames: canvas.frames })
      if (json !== marksWritten) {
        marksWritten = json
        try {
          writeFileSync(MARKS, json)
        } catch {
          // The screenshot run's file; nothing to do without it.
        }
      }
    }
    // Lists' visible rows, for PgUp/PgDn and the wheel.
    lastFit = new Map(Object.entries(s.lists).map(([id, l]) => [id, Math.max(1, l.fit ?? 10)]))
    // 16 colors: terminals show bold dark text in its bright variant (black → grey): no bold there.
    if (depth() === "16") canvas.unboldDark(BASIC_16.slice(0, 8))
    // iTerm2's inline images go out the sixel way (after the frame, erased by ytm).
    // A modal's backdrop: the images behind it as dimmed copies (a placement can't be dimmed).
    // No image may kill the TUI: one without pixels is dropped (its cells keep their text), and a
    // failure anywhere in the images' handling draws this frame without images.
    try {
      const bad = canvas.images.filter((im) => !drawable(im.image)).length
      if (bad) {
        for (const im of canvas.images) if (!drawable(im.image) && brokenNoted++ < 5) noteBrokenImage(im, terminal.id, kitty() ? "kitty" : sixel() ? "sixel" : iterm() ? "iterm" : "cells")
        canvas.images = canvas.images.filter((im) => drawable(im.image))
        brokenImages += bad
      }
      const dim = canvas.dimmed
      if (dim) {
        canvas.images = canvas.images.map((im, i) => {
          if (i >= dim.at) return im
          try {
            return { ...im, image: dimmedImage(im.image, dim.k, dim.to) }
          } catch {
            return im
          }
        })
      }
    } catch {
      canvas.images = []
      brokenImages++
    }
    canvas.imageMode = sixel() || iterm() ? "sixel" : "kitty"
    // Kitty: the deletes that keep the terminal's image storage bounded go out before this
    // frame's images (a placement never outlives its image: kitty-store.ts).
    if (canvas.imageMode === "kitty" && kitty()) {
      const pre = kittyStore.frame(canvas.images.map((i) => i.image)) + surfaces.frame()
      if (pre) process.stdout.write(pre)
    }
    // macOS terminals: only what their fonts draw (src/ui/glyphs.ts).
    const mapGlyph = glyphMapper(terminal.glyphs, terminal.sextants)
    if (mapGlyph) canvas.mapGlyphs(mapGlyph)
    canvas.flush(f)
    if (canvas.imageMode === "sixel") queueSixel()
    canvas.settle()

    // What the next frame waits for (C11: nothing moving, no frames).
    // The music's analysis only while something on screen reads it (a visualizer, the waveform, a
    // mini spectrum): Tablet's Cola or Explorar tab, for one, asks for none.
    const needVis = playing && (vizShown || visRead)
    const longBlur = blurred && now - blurredAt > 60_000
    visWanted = needVis && !longBlur ? { count: 48, points: Math.min(1024, Math.max(64, W * 2)) } : null
    if (visWanted) visLoop()
    if (fade.busy(now)) wakeIn(16)
    if (releasing) wakeIn(16)
    if (s.toast && now - s.toast.at < s.toast.ttl + 120) wakeIn(now - s.toast.at < 150 ? 16 : Math.max(16, s.toast.at + s.toast.ttl - now))
    // A flash lasts 600 ms whether or not its row is on screen (a row scrolled away, or another
    // view, never drew it to expire it): past ones go, and only a live one keeps frames coming.
    for (const [id, at] of s.flashes) if (now - at >= 600) s.flashes.delete(id)
    if (s.flashes.size) wakeIn(16)
    // C15: the fullscreen info row goes 4 s after it came.
    if (s.fullscreen && now - s.infoAt < INFO_MS) wakeIn(INFO_MS - (now - s.infoAt) + 5)
    if (r.track && r.loading) wakeIn(125 - (now % 125))
    if (s.search.focused) {
      const since = now - s.search.lastKey
      wakeIn(!Number.isFinite(since) ? 500 - (now % 500) : since < 600 ? 600 - since : 500 - ((since - 600) % 500))
    }
    if (playing && !visWanted) {
      // The time on the second boundary, and the knob on its next cell.
      const pos = position(now)
      const toSecond = (1 - (pos % 1)) * 1000
      const dur = vm.dur
      const cell = dur > 0 ? (dur / Math.max(1, W)) * 1000 : toSecond
      wakeIn(Math.min(toSecond, cell, longBlur ? 1000 : Infinity) + 5)
      // The playing row's indicator moves every 300 ms, when a list with it is on screen.
      const listShown = layout === "mobile" && s.view !== "home"
      if (!longBlur && listShown && s.view !== "search") wakeIn(300 - (now % 300))
    }
    if (W && s.quitArmed && now - s.quitArmed < QUIT_MS) wakeIn(QUIT_MS - (now - s.quitArmed))
    // §8.1: the status bar's time, once a minute.
    if (layout !== "micro" && layout !== "nano" && layout !== "none") {
      const d = new Date()
      wakeIn((60 - d.getSeconds()) * 1000 - d.getMilliseconds() + 20)
    }
    frameCount++
    frameTimes.push(performance.now() - started)
    const cpu = process.threadCpuUsage(cpuAt)
    frameCpu.push((cpu.user + cpu.system) / 1000)
    frameStamps.push(started)
    if (frameTimes.length > 4000) frameTimes.shift()
    if (frameCpu.length > 4000) frameCpu.shift()
    if (frameStamps.length > 4000) frameStamps.shift()
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    clearImmediate(boot)
    clearTimeout(suggestTimer)
    clearTimeout(prefetchTimer)
    if (wake) clearTimeout(wake)
    if (visTimer) clearTimeout(visTimer)
    if (arcade?.timer) clearTimeout(arcade.timer)
    void clientPromise?.then((c) => c.close()).catch(() => undefined)
  }

  // `ytm arcade`: the player opens with Arcade on (its song arrives with the first state).
  if (options.arcade) openArcade()

  function exitMessage(): string {
    const tr = s.remote.track
    if (!tr || s.remote.paused || s.daemonDown || s.stopped) return ""
    return t("exit.stillPlaying", { artist: tr.artists, title: tr.title })
  }

  return {
    options: { view, keys: (k) => keys(k), mouse: true, colors: depth() },
    state: s,
    frameTimes,
    frameCpu,
    frameStamps,
    frames: () => frameCount,
    client,
    dispose,
    run: (id, args = {}) => run(id, args),
    debug: {
      layout: () => layout,
      hits: () => canvas.hits,
      tokens: () => quantize(fade.at(performance.now()), depth()),
      canvas,
      brokenImages: () => brokenImages,
      /** The waveform's loudness history (samples). */
      loudness: () => loud.length,
      waves: () => wavesMotion.amp.slice(),
      arcade: () => (arcade ? { game: arcade.game, now: position(performance.now()), results: arcade.results, record: arcade.record } : null),
    },
    exitMessage: () => closingMessage ?? exitMessage(),
    focusChanged,
    sixelSupported: () => {
      if (sixelOk) return
      sixelOk = true
      terminal = withDa1(terminal, true)
      redraw()
    },
    terminalVersion: (name: string) => {
      xtversionName = name
      const next = withDa1(detectTerminal(process.env, name), sixelOk)
      if (next.id === terminal.id) return
      terminal = next
      redraw()
    },
    takeSixel: () => {
      // …and the kitty deletes of images that just left the screen (after the frame that drew over them).
      const out = sixelOut + kittyStore.takeAfter()
      sixelOut = ""
      return out
    },
    cellPixels: (w: number, h: number) => {
      if (w > 0 && h > 0) {
        reported.w = w
        reported.h = h
        cellPx.w = w
        cellPx.h = h
        exactCell()
      }
    },
    graphicsGeometry: (w: number, h: number) => {
      geometry = { w, h, cols: process.stdout.columns || W, rows: process.stdout.rows || H }
      exactCell()
    },
    terminalReport: report,
  }
}

/** The cell's size in pixels (CSI 16t) and the sixel geometry (XTSMGRAPHICS, read). */
const CELL_QUERIES = "\x1b[16t\x1b[?2;1S"

/** What tui writes for a frame identical to the last one. */
const UNCHANGED_FRAME = "\x1b[?2026h\x1b[?25l\x1b[?2026l"

/** Focus reports (CSI I / CSI O): tui's own handling swallows them, so they're read here. */
const FOCUS_IN = "\x1b[I"
const FOCUS_OUT = "\x1b[O"

/** stdin for tui, minus the focus reports, which go to `onFocus` (C11: blurred ≤ 20 fps). */
export function focusInput(stdin: NodeJS.ReadStream, onFocus: (focused: boolean) => void, onCellSize?: (w: number, h: number) => void, onSixel?: () => void, onVersion?: (name: string) => void, onGeometry?: (w: number, h: number) => void): NodeJS.ReadStream {
  const wrapped = new Map<(chunk: Uint8Array) => void, (chunk: Buffer) => void>()
  const proxy = {
    isTTY: stdin.isTTY,
    setRawMode: (mode: boolean) => (stdin.isTTY ? stdin.setRawMode(mode) : stdin),
    write: (bytes: string | Uint8Array) => (stdin as unknown as { write?: (b: string | Uint8Array) => unknown }).write?.(bytes),
    resume: () => stdin.resume(),
    pause: () => stdin.pause(),
    on(event: string, listener: (chunk: Uint8Array) => void) {
      if (event !== "data") return stdin.on(event, listener as never)
      const wrapper = (chunk: Buffer) => {
        let text = chunk.toString("latin1")
        // The answer to DA1: ESC [ ? attributes c; 4 = sixel graphics.
        const da = /\x1b\[\?([\d;]+)c/.exec(text)
        if (da) {
          if (da[1]!.split(";").includes("4")) onSixel?.()
          text = text.replace(da[0], "")
          if (!text) return
          chunk = Buffer.from(text, "latin1")
        }
        // The answer to XTVERSION: DCS > | name ST.
        const version = parseXtversion(text)
        if (version) {
          onVersion?.(version.name)
          text = text.replace(version.match, "")
          if (!text) return
          chunk = Buffer.from(text, "latin1")
        }
        // The answer to XTSMGRAPHICS (CSI ? 2 ; 1 S): ESC [ ? 2 ; status ; width ; height S.
        // Any XTSMGRAPHICS reply is cut out (an error carries 1 or 3 fields): only a success counts.
        const geo = /\x1b\[\?\d+(?:;\d*)*S/.exec(text)
        if (geo) {
          const f = geo[0].slice(3, -1).split(";")
          if (f[0] === "2" && f[1] === "0" && Number(f[2]) > 0 && Number(f[3]) > 0) onGeometry?.(Number(f[2]), Number(f[3]))
          text = text.replace(geo[0], "")
          if (!text) return
          chunk = Buffer.from(text, "latin1")
        }
        // The answer to CSI 16t: ESC [ 6 ; height ; width t (the cell's size in pixels).
        const size = /\x1b\[6;(\d+);(\d+)t/.exec(text)
        if (size) {
          onCellSize?.(Number(size[2]), Number(size[1]))
          text = text.replace(size[0], "")
          if (!text) return
          chunk = Buffer.from(text, "latin1")
        }
        if (!text.includes(FOCUS_IN) && !text.includes(FOCUS_OUT)) return listener(chunk)
        // The last report in the chunk wins.
        const inAt = text.lastIndexOf(FOCUS_IN)
        const outAt = text.lastIndexOf(FOCUS_OUT)
        onFocus(inAt > outAt)
        text = text.replaceAll(FOCUS_IN, "").replaceAll(FOCUS_OUT, "")
        if (text) listener(Buffer.from(text, "latin1"))
      }
      wrapped.set(listener, wrapper)
      stdin.on("data", wrapper)
      return proxy
    },
    off(event: string, listener: (chunk: Uint8Array) => void) {
      const wrapper = event === "data" ? wrapped.get(listener) : undefined
      stdin.off(event, (wrapper ?? listener) as never)
      wrapped.delete(listener)
      return proxy
    },
    removeListener(event: string, listener: (chunk: Uint8Array) => void) {
      return proxy.off(event, listener)
    },
  }
  return proxy as unknown as NodeJS.ReadStream
}

/**
 * The terminal output, with resizes throttled (A35): the first at once, then at most every 50 ms,
 * and a last one 50 ms after the drag stops. The renderer's own clear on resize is dropped: it
 * repaints every cell anyway, and the clear flashes on terminals without synchronized output.
 */
function throttledOutput(out: NodeJS.WriteStream, after: () => string = () => ""): NodeJS.WriteStream {
  const proxy = new EventEmitter() as NodeJS.WriteStream & { columns: number; rows: number }
  proxy.columns = out.columns
  proxy.rows = out.rows
  ;(proxy as unknown as { isTTY: boolean }).isTTY = true
  proxy.write = ((chunk: Uint8Array | string, ...rest: unknown[]) => {
    const text = typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8")
    // A frame that changed nothing is only "begin sync, hide cursor, end sync" (22 bytes): ytm never
    // shows the terminal's cursor (it draws its own caret), so that write is skipped.
    // Sixel images (level 2) go right after the frame that drew the cells under them.
    const images = after()
    if (text === UNCHANGED_FRAME) {
      if (images) out.write(images)
      const done = rest.find((r) => typeof r === "function") as (() => void) | undefined
      done?.()
      return true
    }
    return out.write(text.replaceAll("\x1b[0m\x1b[2J", "\x1b[0m") + images, ...(rest as []))
  }) as typeof out.write
  let last = 0
  let timer: NodeJS.Timeout | null = null
  const apply = () => {
    proxy.columns = out.columns
    proxy.rows = out.rows
    last = Date.now()
    proxy.emit("resize")
  }
  out.on("resize", () => {
    if (timer) clearTimeout(timer)
    if (Date.now() - last >= 50) apply()
    timer = setTimeout(apply, 50)
  })
  return proxy
}

/** Runs the player until q q (closes the UI; music keeps playing) or Q (stops it). */
export async function start(opts: { arcade?: boolean; devKeycaps?: boolean; devDigits?: boolean } = {}): Promise<number> {
  // A14: signed out (and not the demo), say so before the UI.
  if (!hasCookies() && !DEMO) process.stdout.write(t("exit.signedOut") + "\n")
  let app: ReturnType<typeof runApp> | null = null
  // QA r3 H4: stop(), not exit(): tui's exit() ends the process at once, so nothing below ran (no
  // "ytm keeps playing", and focus reporting stayed on in the user's shell).
  const devLogin = process.env.YTM_DEV_LOGIN ? (await import("../login/fixtures.ts")).devLoginState(process.env.YTM_DEV_LOGIN) : null
  const ytm = createYtm({ onQuit: () => app?.stop(), arcade: opts.arcade, devKeycaps: opts.devKeycaps, devDigits: opts.devDigits, devLogin })
  app = runApp({ ...ytm.options, output: throttledOutput(process.stdout, () => ytm.takeSixel()) as never, input: focusInput(process.stdin, (f) => ytm.focusChanged(f), (w, h) => ytm.cellPixels(w, h), () => ytm.sixelSupported(), (name) => ytm.terminalVersion(name), (w, h) => ytm.graphicsGeometry(w, h)) as never })
  // Focus reporting on (C11: a window in the background draws at ≤ 20 fps).
  // …and ask for the cell's size in pixels (images are decoded to fit it).
  // …the cell's size in pixels, and the device attributes (sixel); sixel leaves the cursor right of
  // an image instead of scrolling (8452).
  // …and the terminal's name and version (XTVERSION), which refines its profile.
  // …and the sixel geometry (XTSMGRAPHICS): xterm.js answers its canvas, the exact cell over the grid.
  const tty = process.stdout.isTTY
  if (tty) process.stdout.write(`\x1b[?1004h${CELL_QUERIES}\x1b[>q\x1b[c\x1b[?8452h`)
  // A new size (a font zoom changes the cell too): ask again.
  const requery = () => process.stdout.isTTY && process.stdout.write(CELL_QUERIES)
  process.stdout.on("resize", requery)
  // Focus reporting and sixel scrolling off on every way out (q q, Q, a signal, a crash), once.
  let restored = !tty
  const restore = () => {
    if (restored) return
    restored = true
    try {
      writeSync(1, "\x1b[?1004l\x1b[?8452l")
    } catch {
      // The terminal is gone (SIGHUP).
    }
  }
  process.once("exit", restore)
  const end = () => {
    ytm.dispose()
    app?.stop()
  }
  process.once("SIGTERM", end)
  process.once("SIGHUP", end)
  const code = await app.done()
  process.stdout.off("resize", requery)
  restore()
  // A15: the music keeps playing; say so after the alternate screen is gone.
  const message = ytm.exitMessage()
  if (message) {
    try {
      writeSync(1, message + "\n")
    } catch {
      // No terminal to say it to.
    }
  }
  // As tui's exit() did: nothing left open (a timer, a socket) keeps the process.
  process.exit(code)
}
