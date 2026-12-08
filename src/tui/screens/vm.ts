import type { ArcadeView } from "../../ui/components/arcade.ts"
import type { SettingsItem } from "../../ui/components/overlay.ts"
import type { LoginView } from "../../ui/components/login.ts"
/**
 * What the screens get from the controller: the drawing context, the state, derived values and
 * click handlers. Screens compose components only (test/screens-lint.test.ts); they never draw cells.
 */
import type { Image } from "tui"
import type { CellImage } from "../../ui/image.ts"
import type { Ctx, OnHit, Rect, ScopeMotion, SpectrogramMotion, SunMotion, TerrainMotion, WavesMotion } from "../../ui/components/index.ts"
import type { Track } from "../../ytmusic.ts"
import type { LayoutName, Panel } from "../layout.ts"
import type { FaultId, HomeTab, LibTab, Row, State, TabletTab, View } from "../state.ts"

export interface Fault {
  id: FaultId
  color: "error" | "warn"
  key: string
}

export interface VisData {
  bands: ArrayLike<number>
  peaks: ArrayLike<number>
  mini: ArrayLike<number>
  wave: ArrayLike<number>
  beat: number
  energy: number
  /** E8: the song's loudness over time, a sample every ~0.3 s, the newest last (since it started). */
  history: ArrayLike<number>
  /** C1: false when 3 s into a track there's no audio data. */
  signal: boolean
}

export interface Handlers {
  /** §18 Settings: a section, an item. */
  settingsSection: (i: number) => OnHit
  settingsItem: (i: number) => OnHit
  /** Runs a registered action (as its key would). */
  act: (id: string, args?: Record<string, unknown>) => OnHit
  view: (v: View) => OnHit
  homeTab: (t: HomeTab) => OnHit
  libTab: (t: LibTab) => OnHit
  tabletTab: (t: TabletTab) => OnHit
  pageTab: (t: "songs" | "albums") => OnHit
  /** A list row: click selects, double click is Enter. */
  row: (listId: string, i: number) => OnHit
  rowMenu: (listId: string, i: number) => () => void
  wheel: (listId: string) => (dir: number) => void
  seek: (r: Rect) => OnHit
  volume: (r: Rect) => OnHit
  focusSearch: OnHit
  menuItem: (i: number) => OnHit
  closeOverlay: OnHit
  /** `textX`: where the artists text starts on screen, so a click opens the artist under it. */
  artist: (t: Track, textX?: number) => OnHit
  album: (t: Track) => OnHit
  mood: (name: string) => OnHit
  eqBand: (band: number, r: Rect) => OnHit
  eqPreset: (name: string) => OnHit
  helpWheel: (dir: number) => void
  settingsWheel: (dir: number) => void
}

/** §18 what the Settings panel shows (the open overlay's section). */
export interface SettingsView {
  title: string
  sections: string[]
  items: SettingsItem[]
  hint?: string
}

export interface VM {
  settings: () => SettingsView
  /** C1: whether a song is liked (every heart). */
  liked: (id: string) => boolean
  ctx: Ctx
  W: number
  H: number
  layout: LayoutName
  s: State
  /** The position shown (interpolated, or the scrub), seconds. */
  pos: number
  dur: number
  fault: Fault | null
  panel: (p: Panel) => boolean
  /** A cover's cells at a size, or null while it loads. */
  cover: (url: string, w: number, h: number) => CellImage | null
  /** §9.1 the sharp image of a cover (kitty), or null when the engine is a cell one. */
  sharp: (url: string, w: number, h: number) => Image | null
  vis: VisData
  terrain: TerrainMotion
  scope: ScopeMotion
  waves: WavesMotion
  spectrogram: SpectrogramMotion
  sun: SunMotion
  /** The rows of a list (queue, search, library…). */
  rows: (listId: string) => Row[]
  /** The list the content panel shows now, and its rows. */
  current: () => { id: string; rows: Row[] }
  queuedAt: (id: string) => number | null
  flash: (id: string) => number
  focusedList: () => string | null
  version: string
  date: string
  time: string
  on: Handlers
  /** Where Tab's focus is: which frame is drawn in `accent`. */
  focused: (what: string) => boolean
  /** The Arcade when it's open (it takes the screen). */
  arcade: ArcadeView | null
  /** `ytm dev keycaps`: the sheet (it takes the screen) and its lines about the terminal. */
  keycaps: string[] | null
  /** `ytm dev arcade-digits`: the big digits sheet (it takes the screen) and its lines about the terminal. */
  digits: string[] | null
  /** Sign in with your browser (docs/qa-round/login-picker.md): the picker when it's open. */
  login: LoginView | null
}

export type { Rect }
