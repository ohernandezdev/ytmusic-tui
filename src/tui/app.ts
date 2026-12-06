/**
 * The TUI's controller: the daemon connection and its events, what's loaded, the keys (from the
 * action registry, src/actions), the mouse, the visualizer loop and the frame clock. It draws
 * nothing itself: each frame builds a view model and hands it to src/tui/screens.
 */
import { EventEmitter } from "node:events"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { type AppOptions, type Frame, type Image, type Key, runApp } from "tui"
import { capOf, KeyMap } from "../actions/keys.ts"
import { ACTIONS } from "../actions/registry.ts"
import type { ActionCtx, UiHost } from "../actions/types.ts"
import { Art } from "../art.ts"
import { Client } from "../client.ts"
import { hasCookies } from "../config.ts"
import { PRESETS } from "../eq.ts"
import { getLang, hasString, isLang, longDate, setLang, shortTime, type StringId, t } from "../i18n/index.ts"
import { RpcError } from "../rpc.ts"
import { Canvas, type Hit } from "../ui/canvas.ts"
import { type Ctx, type IconSet, ScopeMotion, TerrainMotion, toastTtl } from "../ui/components/index.ts"
import { CellCache, type CellEngine, type CellImage, renderCells, squareCrop } from "../ui/image.ts"
import { colorOf, loadUi, saveUi, type UiSettings } from "../ui/settings.ts"
import { albumAccent, derive, NEON, ThemeFade, type Tokens } from "../ui/tokens.ts"
import type { AlbumSummary, ArtistPage, ArtistSummary, HomeSection, PlaylistSummary, PlaylistView, Track } from "../ytmusic.ts"
import { type LayoutName, type Panel, PANELS, panelOn, pickLayout } from "./layout.ts"
import { drawScreen } from "./screens/layouts.ts"
import { SIDEBAR_MOODS } from "./screens/parts.ts"
import type { Fault, Handlers, VisData, VM } from "./screens/vm.ts"
import { EMPTY_REMOTE, type FaultId, type Focus, type HomeTab, list, type MenuEntry, type Page, type Remote, type Row, type State, type View } from "./state.ts"

// Read here, not from demo.ts: that module loads youtubei.js, which the UI doesn't need (memory).
const DEMO = /^(1|true|yes)$/i.test(process.env.YTM_DEMO ?? "")
const DOUBLE_MS = 400
const UNDO_MS = 5000
const QUIT_MS = 1500
const RELEASE_MS = 400
const VIEWS: View[] = ["home", "search", "library", "playlists", "liked"]
const VIZ_MODES = ["terrain", "spectrum", "waves", "scope"]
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
  frameStamps: number[]
  frames: () => number
  client: () => Promise<Client>
  dispose: () => void
  /** Runs an action as its key would (tests, the daemon's ui.do relay). */
  run: (id: string, args?: Record<string, unknown>) => Promise<unknown>
  debug: { layout: () => LayoutName; hits: () => Hit[]; tokens: () => Tokens; canvas: Canvas }
  /** What to print after the UI closes (A15). */
  exitMessage: () => string
}

export interface YtmOptions {
  onQuit?: () => void
}

export function createYtm(options: YtmOptions = {}): Ytm {
  let ui: UiSettings = loadUi()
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
    quitArmed: 0,
    removeArmed: 0,
    undoAt: 0,
    panels: ui.panels,
    firstRun: false,
    scrub: null,
    eqBand: 0,
    agentActed: false,
    moodBuilding: null,
  }

  let frame: Frame | null = null
  let disposed = false
  let frameCount = 0
  const frameTimes: number[] = []
  const frameStamps: number[] = []
  const redraw = () => frame?.redraw()
  const canvas = new Canvas()
  const art = new Art(redraw)
  const cells = new CellCache(300)
  const keymap = new KeyMap()
  const terrainMotion = new TerrainMotion()
  const scopeMotion = new ScopeMotion()
  let pointer: { x: number; y: number } | null = null
  let layout: LayoutName = "desktop"
  let W = 0
  let H = 0

  // ── Theme ────────────────────────────────────────────────────────────────
  const accentOf = (): number => {
    if (ui.accent !== "album") return ui.accent
    const thumb = s.remote.track?.thumb
    const px = thumb ? art.rgba(thumb, 32) : null
    return (px && albumAccent(px, ui.bg)) ?? NEON
  }
  let accentNow = accentOf()
  const fade = new ThemeFade(derive(ui.bg, accentNow, { album: ui.accent === "album" }))
  function retheme(now = performance.now()): void {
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
    return t("err.generic", { what: m.split("\n")[0]!.slice(0, 60) })
  }
  function toast(text: string, kind: "info" | "error" | "agent" = "info", ttl?: number): void {
    s.toast = { text, kind, at: performance.now(), ttl: ttl ?? toastTtl(kind === "agent" ? "info" : kind) }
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
      case "mood-changed":
        s.remote.mood = data.mood
        s.remote.moodReason = data.reason
        if (s.moodBuilding) {
          toast(t("mood.ready", { mood: moodLabel(data.mood), n: Math.max(0, s.queue.length - s.remote.index - 1) }))
          s.moodBuilding = null
        }
        break
      case "agent-action":
        s.agentActed = true
        s.undoAt = performance.now()
        toast(t("toast.agentMood", { mood: moodLabel(data.mood), n: data.added }), "agent", 5000)
        break
      case "agent-refused":
        s.agentActed = true
        toast(t("toast.agentRefused"), "info")
        break
      case "error":
        toast(hasString(String(data.id)) ? t(data.id as StringId) : errorText(data.message), "error")
        break
      case "ui":
        void local(String(data.action), (data.args ?? {}) as Record<string, unknown>)
        break
    }
    redraw()
  }

  const moodLabel = (m: string) => (hasString(`mood.${m}`) ? t(`mood.${m}` as StringId) : m)

  const boot = setImmediate(() => {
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
        redraw()
        call<{ name: string; signedIn: boolean }>("account")
          .then((a) => {
            s.account = a.name
            s.signedIn = a.signedIn
            loadLibrary()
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
    call<HomeSection[]>("home")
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
        // The results take the keys: Enter plays.
        qs.focused = false
        s.focus = "list"
        const rows = rowsOf("search")
        list(s, "search").cursor = Math.max(0, rows.findIndex((x) => x.kind === "song"))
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
          page.meta = [kind === "album" ? t("page.album") : "", v.owner, t("page.songs", { n: v.count.match(/[\d.,]+/)?.[0] ?? v.tracks.length })].filter(Boolean).join(" · ")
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
        for (const sec of s.home.sections.slice(0, 6)) {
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
        return s.library.playlists.map((p) => ({ kind: "playlist", id: p.id, title: p.name, meta: p.count.match(/[\d.,]+/) ? t("page.songs", { n: p.count.match(/[\d.,]+/)![0] }) : "", thumb: p.thumb }))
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
  function currentId(): string {
    if (s.view === "search") return "search"
    if (s.view === "page") return "page"
    if (s.view === "library") return `lib.${s.libTab}`
    if (s.view === "playlists") return "playlists"
    if (s.view === "liked") return "liked"
    if (layout === "tablet" || layout === "mobile") return s.tabletTab === "explore" ? "explore" : "queue"
    return s.homeTab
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
  async function run(id: string, args: Record<string, unknown> = {}): Promise<unknown> {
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
        toast(r.liked ? t("toast.liked") : t("toast.unliked"))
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
        toast(r.undone ? (r.undone === "mood" ? t("toast.restored") : `↶ ${t("toast.restored")}`) : t("toast.nothingToUndo"))
        break
      case "dj":
        s.remote.dj = r.dj
        toast(r.dj ? t("toast.djOn") : t("toast.djOff"))
        break
      case "radio":
        toast(t("toast.radio", { title: r.track?.title ?? "" }))
        break
      case "mood.set":
        break
    }
  }

  /** The page's pills: play, shuffle, radio. */
  async function pageAction(id: string): Promise<unknown> {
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
        const on = typeof args.on === "boolean" ? args.on : !panelOn(cls, name, s.panels[cls])
        s.panels = { ...s.panels, [cls]: { ...(s.panels[cls] ?? {}), [name]: on } }
        saveUi({ panels: s.panels })
        toast(t(on ? "toast.panelOn" : "toast.panelOff", { name: t(`panel.${name === "visualizer" ? "visualizer" : name}` as StringId) }))
        break
      }
      case "windows":
        openMenu(windowsMenu(), Math.floor(W / 2) - 16, Math.floor(H / 2) - 6, t("menu.windows"))
        break
      case "fullscreen":
        s.fullscreen = !s.fullscreen
        if (s.fullscreen) toast(s.remote.track ? `▶ ${s.remote.track.title}` : t("np.nothing"))
        break
      case "viz": {
        const mode = typeof args.mode === "string" ? VIZ_MODES.indexOf(args.mode) : -1
        s.viz = mode >= 0 ? mode : (s.viz + 1) % 4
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
        quit()
        break
      case "search":
        setView("search")
        focusSearch(true)
        if (typeof args.query === "string" && args.query.trim()) runSearch(args.query)
        break
      case "open.artist": {
        const tr = host.target()
        const row = selectedRow()
        if (row?.kind === "artist") openPage("artist", row.id, row.title, row.thumb, row.title)
        else if (typeof args.name === "string" || typeof args.artistId === "string") openPage("artist", String(args.artistId ?? ""), "", "", String(args.name ?? ""))
        else if (tr) openPage("artist", tr.artistId ?? "", "", "", tr.artists.split(",")[0]!.trim())
        else toast(t("err.noArtist"), "error")
        break
      }
      case "open.album": {
        const tr = host.target()
        const row = selectedRow()
        if (row?.kind === "album") openPage("album", row.id, row.title, row.thumb)
        else if (typeof args.query === "string" && args.query) openPage("album", /^MPRE/.test(args.query) ? args.query : "", args.query)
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
      case "theme":
      case "lang": {
        // Saved by the action when state.json is writable; applied here either way.
        const saved = loadUi()
        const bg = colorOf(args.bg, "bg")
        const accent = colorOf(args.accent, "accent")
        ui = { ...ui, ...saved, ...(typeof bg === "number" ? { bg } : {}), ...(accent !== null ? { accent } : {}), ...(isLang(args.lang) ? { lang: args.lang } : {}) }
        if (isLang(args.lang)) setLang(args.lang)
        if (id === "lang") toast(t("toast.lang"))
        retheme()
        break
      }
      default:
        return false
    }
    redraw()
    return true
  }

  function setView(v: View): void {
    s.view = v
    s.page = null
    s.pages = []
    s.focus = "list"
    s.navCursor = Math.max(0, VIEWS.indexOf(v))
    if (v === "home") s.tabletTab = s.tabletTab === "now" ? "now" : s.tabletTab
    if (v === "search") focusSearch(true)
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

  function login(): void {
    toast(t("loading"))
    import("../auth.ts")
      .then(({ signIn }) => signIn("chrome"))
      .then(async (r) => {
        if (!r.signedIn) return toast(t("fault.signedOut.help"), "error")
        await call("auth.reload").catch(() => undefined)
        s.signedIn = true
        s.account = r.name
        toast(t("toast.signedIn", { name: r.name }))
        loadLibrary(true)
      })
      .catch(fail)
  }

  function quit(): void {
    // §15.9: q twice within 1.5 s.
    const now = performance.now()
    if (now - s.quitArmed < QUIT_MS) {
      close()
      return
    }
    s.quitArmed = now
    toast(t("toast.quitAgain"), "info", QUIT_MS)
  }

  function close(): void {
    dispose()
    options.onQuit?.()
  }

  // ── Menus ────────────────────────────────────────────────────────────────
  function openMenu(items: MenuEntry[], x: number, y: number, title?: string): void {
    s.overlay = { kind: "menu", items, x, y, selected: items.findIndex((i) => !i.separator && !i.disabled), title }
    redraw()
  }

  const item = (label: StringId, keyId: string, fn: () => void, disabled = false): MenuEntry => ({ label: t(label), key: keyId ? capOf(keyId) : undefined, run: fn, disabled })
  const sep: MenuEntry = { label: "", separator: true }

  /** C12: the song menu (and the queue row's). */
  function songMenu(tr: Track, queueIndex: number | null): MenuEntry[] {
    const items: MenuEntry[] = [
      item("menu.play", "enter", () => void call("play", { track: tr, when: "now" }).catch(fail)),
      item("menu.playNext", "N", () => void run("queue.next", { videoId: tr.id })),
      item("menu.addQueue", "a", () => void call("queue.add", { track: tr }).then((r) => after("queue.add", r, {})).catch(fail)),
    ]
    if (queueIndex !== null) items.push(item("menu.removeQueue", "d", () => void call("queue.remove", { index: queueIndex }).then((r) => after("queue.remove", r, {})).catch(fail)))
    items.push(
      sep,
      item("menu.radio", "o", () => void run("radio", { videoId: tr.id })),
      item("menu.album", "g b", () => openPage("album", tr.albumId ?? "", `${tr.album} ${tr.artists.split(",")[0]}`), !tr.album),
      item("menu.artist", "g a", () => openPage("artist", tr.artistId ?? "", "", "", tr.artists.split(",")[0]!.trim()), !tr.artists),
      sep,
      item(s.remote.track?.id === tr.id && s.remote.liked ? "menu.unlike" : "menu.like", "L", () => void run("like", { videoId: tr.id })),
      item("menu.addPlaylist", "", () => undefined, true),
    )
    return items
  }

  function listMenu(id: string, kind: "playlist" | "album", title: string): MenuEntry[] {
    return [
      item("menu.open", "enter", () => openPage(kind, id, title)),
      item("menu.play", "", () => void call("play", { playlistId: id, when: "now" }).catch(fail)),
      item("menu.shuffle", "H", () => void run("shuffle-play", { playlistId: id })),
      item("menu.addAll", "a", () => void call("queue.add", { playlistId: id }).then((r) => after("queue.add", r, { name: title })).catch(fail)),
      item("menu.radio", "o", () => void run("radio", { playlistId: id })),
    ]
  }

  function windowsMenu(): MenuEntry[] {
    const p = (name: Panel, key: string, label: StringId): MenuEntry => ({
      label: `${panelOn(layout, name, s.panels[layout]) ? "●" : "○"} ${t(label)}`,
      key,
      run: () => void local("panel", { name }),
      disabled: !panelAllowed(name),
    })
    return [
      p("visualizer", capOf("M-v"), "panel.visualizer"),
      p("queue", capOf("M-e"), "panel.queue"),
      p("sidebar", capOf("M-b"), "panel.sidebar"),
      p("hints", capOf("M-h"), "panel.hints"),
      p("eq", capOf("M-g"), "panel.eq"),
      sep,
      { label: t("menu.theme"), run: () => openMenu(themeMenu(), Math.floor(W / 2) - 16, Math.floor(H / 2) - 8, t("theme.title")) },
    ]
  }

  function themeMenu(): MenuEntry[] {
    const tk = fade.target
    const ratios = [
      ["text", tk.text],
      ["text-2", tk.text2],
      ["text-3", tk.text3],
    ] as const
    const contrastOf = (c: number) => {
      const l = (v: number) => {
        const x = v / 255
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
      }
      const lum = (c2: number) => 0.2126 * l((c2 >> 16) & 255) + 0.7152 * l((c2 >> 8) & 255) + 0.0722 * l(c2 & 255)
      const a = lum(c)
      const b = lum(tk.panel)
      return ((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(1)
    }
    const set = (key: string, value: string) => () => void run("theme", key === "bg" ? { bg: value } : { accent: value })
    return [
      ...(["midnight", "black", "deepBlue", "plum", "graphite", "warm"] as const).map((b) => ({ label: `${t("theme.background")}: ${t(`theme.bg.${b}`)}`, run: set("bg", b) })),
      sep,
      ...(["neon", "cyan", "magenta", "amber", "album"] as const).map((a) => ({ label: `${t("theme.accent")}: ${t(`theme.accent.${a}`)}`, run: set("accent", a) })),
      sep,
      { label: `${t("theme.language")}: ${t(getLang() === "es" ? "lang.en" : "lang.es")}`, run: () => void run("lang", { lang: getLang() === "es" ? "en" : "es" }) },
      sep,
      ...ratios.map(([n, c]) => ({ label: t("theme.ratio", { token: n, ratio: contrastOf(c) }), disabled: true })),
    ]
  }

  const panelAllowed = (p: Panel) => panelOn(layout, p, { [p]: true })

  // ── Keys ─────────────────────────────────────────────────────────────────
  function keys(key: Key): boolean {
    if (key.event === "release") return false
    if (key.name === "mouse") return mouse(key)
    if (key.name === "focus" || key.name === "blur") {
      blurred = key.name === "blur"
      blurredAt = performance.now()
      return true
    }
    if (key.name === "paste") {
      if (s.search.focused) {
        s.search.value += key.text.replace(/\s+/g, " ")
        scheduleSuggestions()
      }
      return true
    }
    if (key.ctrl && key.name === "char" && key.text.toLowerCase() === "c") {
      // Ctrl+C = q twice.
      close()
      return true
    }
    if (s.overlay) return overlayKeys(key)
    if (s.search.focused && inputKeys(key)) return true
    if (navKeys(key)) return true
    const bound = keymap.resolve(key)
    if (!bound) return false
    if ("chord" in bound) return true
    const id = bound.action.id
    // Keys that depend on the focused row.
    const row = selectedRow()
    const lid = focusedList()
    if (id === "queue.add" && row && row.kind !== "song" && row.kind !== "heading" && row.kind !== "mood" && row.kind !== "artist") {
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
        .then(() => {
          list(s, "queue").cursor += Number(bound.args.by ?? 0)
          after("queue.move", {}, {})
        })
        .catch(fail)
      return true
    }
    if (id === "shuffle-play") {
      const pid = row && (row.kind === "playlist" || row.kind === "album") ? row.id : s.view === "page" && s.page && s.page.kind !== "artist" ? s.page.id : ""
      if (!pid) return false
      void run("shuffle-play", { playlistId: pid })
      return true
    }
    if (id === "radio" && row && (row.kind === "playlist" || row.kind === "album")) {
      void run("radio", { playlistId: row.id })
      return true
    }
    if (id === "like" && !s.remote.track && row?.kind !== "song") {
      toast(t("err.likeNothing"), "error")
      return true
    }
    if (id === "like" && !s.signedIn && !DEMO) {
      toast(t("err.signedOut"), "error")
      return true
    }
    if (id === "like") {
      const target = row?.kind === "song" ? row.track.id : s.remote.track?.id
      void run("like", target ? { videoId: target } : {})
      return true
    }
    if (id === "queue.undo") {
      if (performance.now() - s.undoAt > UNDO_MS) {
        toast(t("toast.nothingToUndo"))
        return true
      }
      s.undoAt = 0
    }
    if (id === "retry" && !currentFault()) return false
    if (id === "mood.set") return false
    void run(id, bound.args)
    return true
  }

  /** A19: `d` on the playing row asks again before removing it. */
  function removeQueueRow(qi: number): void {
    if (qi === s.remote.index && performance.now() - s.removeArmed > 2500) {
      s.removeArmed = performance.now()
      toast(t("toast.removeAgain"))
      return
    }
    s.removeArmed = 0
    void call("queue.remove", { index: qi })
      .then((r) => after("queue.remove", r, {}))
      .catch(fail)
  }

  function overlayKeys(key: Key): boolean {
    const o = s.overlay!
    if (key.name === "escape" || (o.kind === "help" && key.name === "char" && key.text === "?")) {
      s.overlay = null
      return true
    }
    if (o.kind !== "menu") return true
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
      const i = o.items.findIndex((it) => it.key && it.key.toLowerCase() === key.text.toLowerCase() && !it.disabled)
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
      // A21: Esc leaves the input and keeps the text; Esc in an empty input goes back.
      q.focused = false
      q.selected = false
      q.suggestions = []
      s.focus = q.submitted ? "list" : "player"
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
      else {
        // §11.5: ↓ from the input moves into the list.
        q.focused = false
        s.focus = "list"
      }
      return true
    }
    if (key.name === "up") {
      q.sugIndex = Math.max(-1, q.sugIndex - 1)
      return true
    }
    if (key.name === "backspace") {
      q.value = q.selected ? "" : q.value.slice(0, -1)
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
    if (key.name === "escape" || (key.name === "backspace" && s.focus !== "search")) {
      if (s.fullscreen) s.fullscreen = false
      else if (s.vizOverlay) s.vizOverlay = false
      else if (goBack()) return true
      // A21: Esc in the results goes back to the input, keeping the text.
      else if (s.view === "search" && s.focus === "list" && key.name === "escape") focusSearch(true)
      else return key.name === "escape"
      return true
    }
    if (s.focus === "nav") {
      const n = VIEWS.length + 1 + SIDEBAR_MOODS.length
      if (key.name === "down" || ch === "j") s.navCursor = Math.min(n - 1, s.navCursor + 1)
      else if (key.name === "up" || ch === "k") s.navCursor = Math.max(0, s.navCursor - 1)
      else if (key.name === "home") s.navCursor = 0
      // A22: ← and → don't seek or skip from the nav.
      else if (key.name === "left" || key.name === "right") return true
      else if (key.name === "end") s.navCursor = n - 1
      else if (key.name === "enter") {
        const i = s.navCursor
        if (i < VIEWS.length) setView(VIEWS[i]!)
        else if (i > VIEWS.length) pickMood(SIDEBAR_MOODS[i - VIEWS.length - 1]!)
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
    const step = (d: number) => {
      let i = ls.cursor
      for (let k = 0; k < rows.length; k++) {
        i = Math.max(0, Math.min(rows.length - 1, i + d))
        if (rows[i]?.kind !== "heading" || i === 0 || i === rows.length - 1) break
      }
      ls.cursor = i
      const r = rows[i]
      if (r?.kind === "song") prefetchSoon(r.track)
    }
    if (key.shift && (key.name === "up" || key.name === "down")) return false
    if (key.name === "down" || ch === "j") step(1)
    else if (key.name === "up" || ch === "k") step(-1)
    else if (key.name === "pagedown") step(page)
    else if (key.name === "pageup") step(-page)
    else if (key.name === "home") ls.cursor = 0
    else if (key.name === "end") ls.cursor = Math.max(0, rows.length - 1)
    else if (key.name === "enter") enter(id, ls.cursor)
    else if (key.name === "left" && s.view === "page" && !key.shift) goBack()
    else return false
    return true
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
    const at = order.indexOf(s.focus === "search" ? "list" : s.focus)
    s.focus = order[(at + d + order.length) % order.length]!
    s.search.focused = false
    if (s.focus === "list" && (layout === "tablet" || layout === "mobile") && s.view === "home" && s.tabletTab === "now") s.tabletTab = "queue"
  }

  let prefetchTimer: NodeJS.Timeout | undefined
  function prefetchSoon(tr: Track): void {
    clearTimeout(prefetchTimer)
    prefetchTimer = setTimeout(() => void call("prefetch", { ids: [tr.id] }).catch(() => undefined), 150)
  }

  function pickMood(m: string): void {
    // C5: "building…" at once, then the count.
    s.moodBuilding = m
    toast(t("mood.building", { mood: moodLabel(m) }), "agent", 15000)
    void call("mood.set", { mood: m, reason: "", when: s.remote.track ? "next" : "now" })
      .then((r) => {
        s.moodBuilding = null
        s.undoAt = performance.now()
        toast(t("mood.ready", { mood: moodLabel(m), n: r.added }))
      })
      .catch((e) => {
        s.moodBuilding = null
        fail(e)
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
      if (s.overlay?.kind === "help") {
        s.overlay = null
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

  const handlers: Handlers = {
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
      if (phase !== "move") void call("volume", { level }).catch(fail)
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
    artist: (tr) => (_x, _y, phase) => {
      if (phase === "down") openPage("artist", tr.artistId ?? "", "", "", tr.artists.split(",")[0]!.trim())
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
    eqPreset: (name) => (_x, _y, phase) => {
      if (phase === "down") void call("eq.set", { preset: name }).then((e) => (s.remote.eq = e)).catch(fail)
    },
  }

  // ── Visualizer and the frame clock ───────────────────────────────────────
  let vis: { bands: number[]; peaks: number[]; mini: number[]; wave: number[]; beat: number; energy: number; signal: boolean; kbps?: number; playing: boolean } | null = null
  const shown = { bands: new Float32Array(48), peaks: new Float32Array(48), mini: new Float32Array(16), wave: new Float32Array(0) }
  let visWanted: { count: number; points: number } | null = null
  let visRunning = false
  let visTimer: NodeJS.Timeout | null = null
  let visLastAsk = 0
  let pausedAt = 0
  let trackStartedAt = 0
  let blurred = false
  let blurredAt = 0

  function onTrackStart(): void {
    // C10: levels and peaks start from 0 on a new track.
    vis = null
    shown.bands.fill(0)
    shown.peaks.fill(0)
    shown.mini.fill(0)
    terrainMotion.reset()
    scopeMotion.reset()
    trackStartedAt = performance.now()
    if (ui.accent === "album") retheme()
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
      ["signedOut", s.remote.fault === "signedOut" && !DEMO, "warn", capOf("C-l")],
    ]
    const f = order.find((x) => x[1])
    return f ? { id: f[0], color: f[2], key: f[3] } : null
  }

  /** §9.1: kitty when asked or detected (kitty, Ghostty, WezTerm; never inside tmux/screen). */
  const kitty = (): boolean => {
    if (ui.images === "kitty") return true
    if (ui.images !== "auto" || process.env.TMUX || process.env.STY) return false
    const e = process.env
    return e.TERM === "xterm-kitty" || !!e.KITTY_WINDOW_ID || /^(ghostty|wezterm)$/i.test(e.TERM_PROGRAM ?? "")
  }
  // sixel and iTerm2 aren't drawable through tui: they fall back to sextants (DESIGN-ISSUES #12).
  const engine = (): CellEngine | null => (ui.images === "off" ? null : ui.images === "half" ? "half" : ui.images === "octant" ? "octant" : "sextant")
  function sharpImage(url: string, w: number, h: number): Image | null {
    if (!url || !kitty()) return null
    return art.image(url, w * 8, h * 16)
  }
  function coverCells(url: string, w: number, h: number): CellImage | null {
    const eng = engine()
    if (!eng || !url) return null
    const key = `${url}|${w}x${h}|${eng}`
    const raw = art.raw(url, Math.max(64, w * 4))
    if (!raw) return null
    return cells.get(key, () => renderCells(squareCrop(raw), w, h, eng))
  }

  let lastFit = new Map<string, number>()
  let visibleViz = false
  let lastView = performance.now()

  function view(f: Frame): void {
    const started = performance.now()
    frame = f
    const now = started
    const dt = Math.min(0.05, (now - lastView) / 1000)
    lastView = now
    W = f.rect.columns
    H = f.rect.rows
    const row = pickLayout(W, H)
    layout = row.name
    if (s.focus === "nav" && !(layout === "desktop" || layout === "laptop")) s.focus = "player"
    const panels = s.panels[layout]
    const panel = (p: Panel) => panelOn(layout, p, panels)
    const tk = fade.at(now)
    const ctx: Ctx = { cv: canvas, tk, icons: ui.icons as IconSet, now, pointer }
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
    } else {
      for (let i = 0; i < shown.bands.length; i++) {
        shown.bands[i]! *= decay
        shown.peaks[i] = Math.max(0, shown.peaks[i]! - dt * 1.6)
      }
      for (let i = 0; i < 16; i++) shown.mini[i]! *= decay
      for (let i = 0; i < shown.wave.length; i++) shown.wave[i]! *= decay
    }
    const vizShown = (panel("visualizer") && (layout === "desktop" || layout === "laptop" || layout === "tablet")) || s.fullscreen || s.vizOverlay
    visibleViz = vizShown
    if (playing && vizShown) {
      if (s.viz === 0) terrainMotion.step(shown.bands, src?.energy ?? 0, dt)
      if (s.viz === 3) scopeMotion.step(shown.wave, dt)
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
      vis: {
        bands: shown.bands,
        peaks: shown.peaks,
        mini: shown.mini,
        wave: shown.wave,
        beat: src?.beat ?? 0,
        energy: src?.energy ?? 0,
        signal: src ? src.signal !== false || now - trackStartedAt < 3000 : now - trackStartedAt < 3000 || !playing,
      } satisfies VisData,
      terrain: terrainMotion,
      scope: scopeMotion,
      rows: rowsOf,
      current: () => ({ id: currentId(), rows: rowsOf(currentId()) }),
      queuedAt: (id) => {
        const i = s.queue.findIndex((q, k) => k > s.remote.index && q.id === id)
        return i > s.remote.index && s.remote.index >= 0 ? i - s.remote.index : null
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
      focused: (what) => (what === "list" ? s.focus === "list" || s.focus === "search" : s.focus === what),
    }
    canvas.begin(W, H)
    menuFns = new WeakSet()
    drawScreen(vm)
    // Lists' visible rows, for PgUp/PgDn and the wheel.
    lastFit = new Map(Object.entries(s.lists).map(([id, l]) => [id, Math.max(1, l.fit ?? 10)]))
    canvas.flush(f)

    // What the next frame waits for (C11: nothing moving, no frames).
    const needVis = playing && (vizShown || layout === "desktop" || layout === "laptop" || layout === "tablet" || (layout === "micro" && H >= 4))
    const longBlur = blurred && now - blurredAt > 60_000
    visWanted = needVis && !longBlur ? { count: 48, points: Math.min(1024, Math.max(64, W * 2)) } : null
    if (visWanted) visLoop()
    if (fade.busy(now)) wakeIn(16)
    if (releasing) wakeIn(16)
    if (s.toast && now - s.toast.at < s.toast.ttl + 120) wakeIn(now - s.toast.at < 150 ? 16 : Math.max(16, s.toast.at + s.toast.ttl - now))
    if (s.flashes.size) wakeIn(16)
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
    frameStamps.push(started)
    if (frameTimes.length > 4000) frameTimes.shift()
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
    void clientPromise?.then((c) => c.close()).catch(() => undefined)
  }

  function exitMessage(): string {
    const tr = s.remote.track
    if (!tr || s.remote.paused || s.daemonDown) return ""
    return t("exit.stillPlaying", { artist: tr.artists, title: tr.title })
  }

  return {
    options: { view, keys: (k) => keys(k), mouse: true },
    state: s,
    frameTimes,
    frameStamps,
    frames: () => frameCount,
    client,
    dispose,
    run: (id, args = {}) => run(id, args),
    debug: { layout: () => layout, hits: () => canvas.hits, tokens: () => fade.at(performance.now()), canvas },
    exitMessage,
  }
}

/**
 * The terminal output, with resizes throttled (A35): the first at once, then at most every 50 ms,
 * and a last one 50 ms after the drag stops. The renderer's own clear on resize is dropped: it
 * repaints every cell anyway, and the clear flashes on terminals without synchronized output.
 */
function throttledOutput(out: NodeJS.WriteStream): NodeJS.WriteStream {
  const proxy = new EventEmitter() as NodeJS.WriteStream & { columns: number; rows: number }
  proxy.columns = out.columns
  proxy.rows = out.rows
  ;(proxy as unknown as { isTTY: boolean }).isTTY = true
  proxy.write = ((chunk: Uint8Array | string, ...rest: unknown[]) => {
    const text = typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8")
    return out.write(text.replaceAll("\x1b[0m\x1b[2J", "\x1b[0m"), ...(rest as []))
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
export async function start(): Promise<number> {
  // A14: signed out (and not the demo), say so before the UI.
  if (!hasCookies() && !DEMO) process.stdout.write(t("exit.signedOut") + "\n")
  let app: ReturnType<typeof runApp> | null = null
  const ytm = createYtm({ onQuit: () => app?.exit(0) })
  app = runApp({ ...ytm.options, output: throttledOutput(process.stdout) as never })
  const end = () => {
    ytm.dispose()
    app?.exit(0)
  }
  process.once("SIGTERM", end)
  process.once("SIGHUP", end)
  const code = await app.done()
  // A15: the music keeps playing; say so after the alternate screen is gone.
  const message = ytm.exitMessage()
  if (message) process.stdout.write(message + "\n")
  return code
}
