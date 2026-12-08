import type { IconName } from "../ui/components/core.ts"
/** The TUI's state: what the daemon says, what's loaded, and where the user is. */
import { EQ_DEFAULT, type EqState } from "../config.ts"
import type { AlbumSummary, ArtistSummary, HomeSection, PlaylistSummary, Track } from "../ytmusic.ts"

/** What the right frame (or the tablet's tabs, or a mobile view) shows. */
export type View = "home" | "search" | "library" | "playlists" | "liked" | "page"
export type HomeTab = "queue" | "recommended" | "explore" | "radio"
export type LibTab = "playlists" | "songs" | "albums" | "artists"
export type TabletTab = "now" | "queue" | "explore"
export type Focus = "nav" | "player" | "list" | "search" | "viz" | "eq"
export type FaultId = "daemon" | "mpv" | "audio" | "offline" | "blocked" | "signedOut"

export interface ListState {
  cursor: number
  /** First row shown. */
  top: number
  /** Rows that fit, at the last frame. */
  fit?: number
}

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
  /** Keyboard media keys (Settings › DJ). */
  mediaKeys?: boolean
  /** An agent's change can be undone (Settings › DJ › undo the agent's last change). */
  agentUndo?: boolean
  mpv: boolean
  kbps: number
  eq: EqState
  repeat: boolean
  shuffle: boolean
  liked: boolean
  tier: "premium" | "free" | "signed-out" | "unknown"
  fault: "mpv" | "audio" | "offline" | "blocked" | "signedOut" | null
  /** The daemon plays the demo library (no account). */
  demo: boolean
}

export interface Page {
  kind: "artist" | "album" | "playlist"
  id: string
  title: string
  loading: boolean
  error: string
  meta: string
  tracks: Track[]
  albums: AlbumSummary[]
  tab: "songs" | "albums"
  thumb: string
}

/** A row of a list: a song, or something that opens (playlist, album, artist, mood). */
export type Row =
  | { kind: "song"; track: Track }
  | { kind: "playlist"; id: string; title: string; meta: string; thumb: string }
  | { kind: "album"; id: string; title: string; meta: string; thumb: string }
  | { kind: "artist"; id: string; title: string; meta: string; thumb: string }
  | { kind: "mood"; id: string; title: string; meta: string }
  | { kind: "heading"; title: string }

export type Overlay =
  | { kind: "help" }
  | { kind: "settings"; section: number; item: number; focus: "sections" | "items"; hex: string | null; top?: number }
  | { kind: "menu"; items: MenuEntry[]; x: number; y: number; selected: number; title?: string; center?: boolean; quit?: boolean }
  /** A name to type (+ Nueva playlist): Enter creates, Esc cancels; empty uses the placeholder. */
  | { kind: "prompt"; title: string; value: string; placeholder: string }
  /** Sign in with your browser (docs/qa-round/login-picker.md): src/login/tui.ts holds its state. */
  | { kind: "login" }
  | null

export interface MenuEntry {
  label: string
  /** §7: the item's icon (M16). */
  icon?: IconName
  key?: string
  /** A shorter label for windows too narrow for the full one (the quit menu at Mini). */
  short?: string
  separator?: boolean
  disabled?: boolean
  run?: () => void
}

export interface Toast {
  text: string
  kind: "info" | "error" | "agent"
  at: number
  ttl: number
}

export interface State {
  view: View
  homeTab: HomeTab
  libTab: LibTab
  tabletTab: TabletTab
  /** Mobile: the player (home) or a list view. */
  focus: Focus
  navCursor: number
  connected: boolean
  everConnected: boolean
  daemonDown: boolean
  offline: boolean
  signedIn: boolean
  account: string
  remote: Remote
  remoteAt: number
  queue: Track[]
  home: { loading: boolean; error: string; sections: HomeSection[] }
  moods: { names: string[]; genres: { title: string; section: string }[] }
  search: {
    value: string
    focused: boolean
    /** The text is selected: the first printable key replaces it (A20). */
    selected: boolean
    lastKey: number
    submitted: string
    loading: boolean
    error: string
    songs: Track[]
    albums: AlbumSummary[]
    artists: ArtistSummary[]
    suggestions: string[]
    sugIndex: number
  }
  library: { loading: boolean; loaded: boolean; error: string; playlists: PlaylistSummary[]; liked: Track[]; likedLoaded: boolean }
  taste: { name: string; weight: number }[]
  page: Page | null
  /** Pages behind the open one (Esc / ← goes back). */
  pages: Page[]
  /** Where the user was before the page or search (A21). */
  back: View
  lists: Record<string, ListState>
  overlay: Overlay
  /** F: the visualizer (or the focused panel) fills the screen. */
  fullscreen: boolean
  /** V: the visualizer over the screen (layouts without its frame). */
  vizOverlay: boolean
  viz: number
  toast: Toast | null
  /** Rows flashing after a queue add: track id → when. */
  flashes: Map<string, number>
  /** q pressed once (§15.9): when. */
  quitArmed: number
  /** Q pressed once: when (stopping takes Q twice). */
  stopArmed: number
  /** The music was stopped on the way out: nothing keeps playing. */
  stopped: boolean
  /** An agent's change is undoable with U while its songs are upcoming (#16). */
  agentUndo: boolean
  /** §18 instant moods: the mood the user just picked (active at once, before the daemon says so). */
  moodPending: string | null
  /** C1 (round 2): the account's liked songs (every heart and the menu read them). */
  likedIds: Set<string>
  /** The mood whose upcoming queue the daemon is still refining (a spinner beside it). */
  moodRefining: string | null
  /** C15: when the fullscreen visualizer's info row last appeared (enter, track change, toast). */
  infoAt: number
  /** The keys overlay's first row (it scrolls). */
  helpTop: number
  /** d on the playing row pressed once (A19): when. */
  removeArmed: number
  /** The last undoable edit, for the 5 s `u` window. */
  undoAt: number
  /** The playlist just created (U deletes it within the undo window). */
  createdPlaylist: { id: string; title: string; at: number } | null
  /** When the panels the user toggled were toggled, per size class. */
  panels: Record<string, Record<string, boolean>>
  firstRun: boolean
  /** The start is done: the daemon's state read and the first run's search field opened (or not). */
  booted: boolean
  /** A seek drag in progress: the position it shows. */
  scrub: number | null
  /** A volume drag in progress. */
  volumeDrag: boolean
  eqBand: number
  /** The last agent action, for C5's "hidden until an agent has acted". */
  agentActed: boolean
  /** C5: a user mood pick in progress. */
  moodBuilding: string | null
}

export const EMPTY_REMOTE: Remote = {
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
  kbps: 0,
  eq: EQ_DEFAULT,
  repeat: false,
  shuffle: false,
  liked: false,
  tier: "unknown",
  fault: null,
  demo: false,
}

export const list = (s: State, id: string): ListState => (s.lists[id] ??= { cursor: 0, top: 0 })
