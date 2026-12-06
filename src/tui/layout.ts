/**
 * DESIGN.md §8 layouts: the first that fits wins, on every resize. Below 12 cols nothing is drawn
 * (§2). Panels (§8.8) are toggled per size class and remembered; a layout's defaults apply until
 * the user toggles one.
 */
export type LayoutName = "desktop" | "laptop" | "tablet" | "mobile" | "mini" | "micro" | "nano" | "none"
export type Panel = "visualizer" | "queue" | "sidebar" | "hints" | "eq"
export const PANELS: Panel[] = ["visualizer", "queue", "sidebar", "hints", "eq"]

interface Row {
  name: LayoutName
  fits: (w: number, h: number) => boolean
  /** The panels shown by default; the ones the layout can show at all. */
  defaults: Panel[]
  allowed: Panel[]
}

export const LAYOUTS: Row[] = [
  { name: "desktop", fits: (w, h) => w >= 150 && h >= 40, defaults: ["sidebar", "queue", "visualizer", "hints"], allowed: PANELS },
  // E19: the reference's Laptop has no visualizer: Now Playing takes the column (V / Settings
  // still show it).
  { name: "laptop", fits: (w, h) => w >= 110 && h >= 30, defaults: ["sidebar", "queue"], allowed: PANELS },
  { name: "tablet", fits: (w, h) => w >= 80 && h >= 20, defaults: [], allowed: ["visualizer", "hints"] },
  { name: "mobile", fits: (w, h) => w >= 30 && h >= 14, defaults: [], allowed: [] },
  // §15.3: Mini needs 7 rows; rows 5–6 use Micro.
  { name: "mini", fits: (w, h) => w >= 36 && h >= 7, defaults: [], allowed: [] },
  { name: "micro", fits: (w) => w >= 20, defaults: [], allowed: [] },
  { name: "nano", fits: (w) => w >= 12, defaults: [], allowed: [] },
  { name: "none", fits: () => true, defaults: [], allowed: [] },
]

export function pickLayout(w: number, h: number): Row {
  return LAYOUTS.find((l) => l.fits(w, h))!
}

/** Whether `panel` shows in `layout`, given the user's toggles for that size class. */
export function panelOn(layout: LayoutName, panel: Panel, picks: Record<string, boolean> | undefined): boolean {
  const row = LAYOUTS.find((l) => l.name === layout)!
  if (!row.allowed.includes(panel)) return false
  const pick = picks?.[panel]
  return pick ?? row.defaults.includes(panel)
}
