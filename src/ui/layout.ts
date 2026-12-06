/**
 * Size classes and the layout table (odd/tasks/responsive.md): the first row that fits the
 * terminal wins, so every size from 1×1 up has exactly one. Rows with `wm` tile the windows the
 * user picked (src/ui/wm.ts); the others draw one fixed screen. A new design drops in as new rows.
 */
import type { WinId } from "./wm.ts"

export type SizeClass = "large" | "medium" | "small"
export type LayoutName = "large" | "medium" | "small" | "mini" | "micro" | "nano" | "tooSmall"

export interface LayoutRow {
  name: LayoutName
  fits: (w: number, h: number) => boolean
  /** Where visibility is stored (state.json, per size class). */
  sizeClass: SizeClass
  /** Tiles the user's windows; else a fixed screen of that name. */
  wm: boolean
  /** The windows shown until the user toggles one (`h`: the terminal's rows). */
  defaults: (h: number) => { visible: WinId[]; shaded: WinId[] }
  /** The dock column (Main, EQ, Visualization, Album Art) sits left from this width; else on top. */
  dockLeftFrom: number
  /** The dock column's width when it's on the left. */
  dockWidth: number
}

const ALL: WinId[] = ["main", "eq", "viz", "browser", "playlist", "art"]
const none = () => ({ visible: [] as WinId[], shaded: [] as WinId[] })

export const LAYOUTS: LayoutRow[] = [
  { name: "large", fits: (w, h) => w >= 150 && h >= 44, sizeClass: "large", wm: true, defaults: () => ({ visible: ALL.slice(), shaded: [] }), dockLeftFrom: 120, dockWidth: 56 },
  {
    name: "medium",
    fits: (w, h) => w >= 80 && h >= 24,
    sizeClass: "medium",
    wm: true,
    defaults: (h) => ({ visible: h >= 30 ? ["main", "viz", "browser"] : ["main", "browser"], shaded: [] }),
    dockLeftFrom: 120,
    dockWidth: 56,
  },
  { name: "small", fits: (w, h) => w >= 50 && h >= 12, sizeClass: "small", wm: true, defaults: () => ({ visible: ["main", "browser"], shaded: ["main"] }), dockLeftFrom: 120, dockWidth: 56 },
  { name: "mini", fits: (w, h) => w >= 36 && h >= 5, sizeClass: "small", wm: false, defaults: none, dockLeftFrom: 0, dockWidth: 0 },
  { name: "micro", fits: (w) => w >= 20, sizeClass: "small", wm: false, defaults: none, dockLeftFrom: 0, dockWidth: 0 },
  { name: "nano", fits: (w) => w >= 12, sizeClass: "small", wm: false, defaults: none, dockLeftFrom: 0, dockWidth: 0 },
  { name: "tooSmall", fits: () => true, sizeClass: "small", wm: false, defaults: none, dockLeftFrom: 0, dockWidth: 0 },
]

export function pickRow(w: number, h: number): LayoutRow {
  return LAYOUTS.find((l) => l.fits(w, h)) ?? LAYOUTS[LAYOUTS.length - 1]!
}

export const pickLayout = (w: number, h: number): LayoutName => pickRow(w, h).name
