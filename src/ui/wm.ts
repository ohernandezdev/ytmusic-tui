/**
 * The window manager: which windows show, where. Pure: (terminal size, layout row, the user's
 * picks) → rects. Docked stacks, Winamp-style: Main / EQ / Visualization / Album Art in a dock
 * column (left from `dockLeftFrom` cols, else on top), Browser and Playlist in the rest. When the
 * picks don't fit at their minimums it degrades: EQ to a windowshade bar, then Main, then the
 * windows become tabs in a 1-row strip (the selected one gets the space).
 */
import type { LayoutRow } from "./layout.ts"

export type WinId = "main" | "eq" | "viz" | "browser" | "playlist" | "art"
export const WIN_IDS: WinId[] = ["main", "eq", "viz", "browser", "playlist", "art"]
const DOCK: WinId[] = ["main", "eq", "viz", "art"]

export interface WinSpec {
  /** Minimum cols × rows. */
  min: [number, number]
  /** Preferred rows at a width (Infinity: takes what's left). */
  pref: (w: number) => number
  /** Preferred cols when it shares a row (Playlist next to Browser). */
  prefW?: number
  /** Ctrl+W / a title-bar double click collapses it to one row. */
  shadeable: boolean
  /** Alt+<key> toggles it. */
  key: string
  /** t() id of its name. */
  name: string
}

export const WINDOWS: Record<WinId, WinSpec> = {
  main: { min: [36, 6], pref: (w) => (w >= 56 ? 16 : 7), shadeable: true, key: "w", name: "c.win.main" },
  eq: { min: [56, 9], pref: () => 13, shadeable: true, key: "g", name: "c.win.eq" },
  viz: { min: [20, 5], pref: () => Infinity, shadeable: false, key: "v", name: "c.win.viz" },
  browser: { min: [40, 8], pref: () => Infinity, shadeable: false, key: "l", name: "c.win.browser" },
  playlist: { min: [30, 6], pref: () => Infinity, prefW: 48, shadeable: true, key: "e", name: "c.win.playlist" },
  art: { min: [12, 6], pref: (w) => Math.floor((w - 4) / 2) + 5, shadeable: false, key: "a", name: "c.win.art" },
}

/** What the user picked, for the current size class. */
export interface WmConfig {
  visible: WinId[]
  /** Collapsed to windowshade by the user (Ctrl+W, w). */
  shaded: WinId[]
  /** When each window was last toggled on (newest wins space). */
  recency: Partial<Record<WinId, number>>
  /** Maximized (F): it gets the whole terminal. */
  full: WinId | null
  /** The selected tab, in tab mode. */
  tab: WinId | null
}

export type Mode = "full" | "mini" | "shade"
export interface Tile {
  id: WinId
  x: number
  y: number
  w: number
  h: number
  mode: Mode
}
export interface Tiling {
  tiles: Tile[]
  /** The tab strip (row `y`), when the picks don't fit even degraded. */
  strip: { y: number; tabs: WinId[]; sel: WinId } | null
  /** The degrade steps taken: "eq", "main", "tabs". */
  degraded: string[]
}

interface Item {
  id: WinId | "area"
  min: number
  pref: number
  grow: boolean
}

/** Rows for a vertical stack: minimums first, then preferences by recency, then the growers. */
function allocate(items: Item[], total: number, order: (WinId | "area")[]): number[] | null {
  const h = items.map((i) => i.min)
  let rem = total - h.reduce((a, b) => a + b, 0)
  if (rem < 0) return null
  const viz = items.some((i) => i.id === "viz" && i.grow)
  for (const id of order) {
    const k = items.findIndex((i) => i.id === id)
    if (k < 0 || items[k]!.grow) continue
    // Album Art shares with a grower (the Visualization): at most half of what's left.
    const cap = id === "art" && viz ? Math.floor(rem / 2) : rem
    const add = Math.min(items[k]!.pref - h[k]!, cap)
    if (add > 0) {
      h[k]! += add
      rem -= add
    }
  }
  // The area (Browser, Playlist) first takes up to 14 rows, then growers share what's left.
  const area = items.findIndex((i) => i.id === "area")
  if (area >= 0) {
    const add = Math.min(Math.max(0, 14 - h[area]!), rem)
    h[area]! += add
    rem -= add
  }
  const growers = items.map((it, k) => (it.grow ? k : -1)).filter((k) => k >= 0)
  for (let n = 0; n < growers.length; n++) {
    const add = Math.floor(rem / (growers.length - n))
    h[growers[n]!]! += add
    rem -= add
  }
  return h
}

function byRecency(ids: WinId[], cfg: WmConfig): WinId[] {
  return ids
    .map((id, k) => ({ id, k, t: cfg.recency[id] ?? -1 }))
    .sort((a, b) => b.t - a.t || a.k - b.k)
    .map((x) => x.id)
}

/** Browser and Playlist in a rect: side by side when both fit, else stacked. */
function placeArea(area: WinId[], x: number, y: number, w: number, h: number, shaded: Set<WinId>): Tile[] | null {
  if (!area.length) return []
  const one = (id: WinId): Tile | null => {
    if (shaded.has(id)) return { id, x, y, w, h: 1, mode: "shade" }
    const [mw, mh] = WINDOWS[id].min
    return w >= mw && h >= mh ? { id, x, y, w, h, mode: "full" } : null
  }
  if (area.length === 1) {
    const t = one(area[0]!)
    return t ? [t] : null
  }
  const [b, p] = area as [WinId, WinId]
  const bMin = WINDOWS[b].min
  const pMin = WINDOWS[p].min
  if (!shaded.has(p) && w >= bMin[0] + pMin[0] && h >= Math.max(bMin[1], pMin[1])) {
    // The Playlist takes up to its preferred width while the Browser keeps 70 cols (its full form).
    const pw = Math.max(pMin[0], Math.min(WINDOWS[p].prefW ?? pMin[0], w - Math.max(bMin[0], 70)))
    return [
      { id: b, x, y, w: w - pw, h, mode: "full" },
      { id: p, x: x + w - pw, y, w: pw, h, mode: "full" },
    ]
  }
  const ph = shaded.has(p) ? 1 : Math.max(pMin[1], Math.min(10, Math.floor(h / 3)))
  if (h - ph < bMin[1] || w < Math.max(bMin[0], shaded.has(p) ? 0 : pMin[0])) return null
  return [
    { id: b, x, y, w, h: h - ph, mode: "full" },
    { id: p, x, y: y + h - ph, w, h: ph, mode: shaded.has(p) ? "shade" : "full" },
  ]
}

/** The least height the area needs at width `w`. */
function areaMin(area: WinId[], w: number, shaded: Set<WinId>): number {
  if (!area.length) return 0
  const hs = area.map((id) => (shaded.has(id) ? 1 : WINDOWS[id].min[1]))
  if (area.length === 2 && !shaded.has(area[1]!) && w >= WINDOWS[area[0]!].min[0] + WINDOWS[area[1]!].min[0]) return Math.max(...hs)
  return hs.reduce((a, b) => a + b, 0)
}

function dockItem(id: WinId, w: number, shaded: Set<WinId>): Item | null {
  if (shaded.has(id)) return { id, min: 1, pref: 1, grow: false }
  const s = WINDOWS[id]
  if (w < s.min[0]) return null
  const pref = s.pref(w)
  return { id, min: s.min[1], pref: Math.max(s.min[1], pref), grow: pref === Infinity }
}

/** Stacks dock windows (and the area, at the bottom) in a column; null when they don't fit. */
function stack(ids: WinId[], area: WinId[], x: number, y: number, w: number, h: number, shaded: Set<WinId>, cfg: WmConfig): Tile[] | null {
  const items: Item[] = []
  for (const id of ids) {
    const it = dockItem(id, w, shaded)
    if (!it) return null
    items.push(it)
  }
  if (area.length) items.push({ id: "area", min: areaMin(area, w, shaded), pref: Infinity, grow: true })
  const hs = allocate(items, h, [...byRecency(ids, cfg), "area"])
  if (!hs) return null
  const tiles: Tile[] = []
  let cy = y
  for (let k = 0; k < items.length; k++) {
    const it = items[k]!
    const ih = hs[k]!
    if (it.id === "area") {
      const a = placeArea(area, x, cy, w, ih, shaded)
      if (!a) return null
      tiles.push(...a)
    } else {
      const id = it.id
      const mode: Mode = shaded.has(id) ? "shade" : id === "main" && (ih < 16 || w < 56) ? "mini" : "full"
      tiles.push({ id, x, y: cy, w, h: ih, mode })
    }
    cy += ih
  }
  return tiles
}

function place(row: LayoutRow, W: number, H: number, vis: WinId[], shaded: Set<WinId>, cfg: WmConfig): Tile[] | null {
  const dock = vis.filter((id) => DOCK.includes(id))
  const area = vis.filter((id) => !DOCK.includes(id))
  if (dock.length && area.length && W >= row.dockLeftFrom) {
    const dw = row.dockWidth
    const left = stack(dock, [], 0, 0, dw, H, shaded, cfg)
    const right = placeArea(area, dw + 1, 0, W - dw - 1, H, shaded)
    return left && right ? [...left, ...right] : null
  }
  return stack(dock, area, 0, 0, W, H, shaded, cfg)
}

export function tile(row: LayoutRow, W: number, H: number, cfg: WmConfig): Tiling {
  let vis = WIN_IDS.filter((id) => cfg.visible.includes(id))
  if (!vis.length) vis = ["browser"]
  if (cfg.full && W >= 1 && H >= 1) return { tiles: [{ id: cfg.full, x: 0, y: 0, w: W, h: H, mode: "full" }], strip: null, degraded: [] }
  const user = new Set(cfg.shaded.filter((id) => WINDOWS[id].shadeable && vis.includes(id)))
  const steps: { shaded: WinId[]; degraded: string[] }[] = [
    { shaded: [], degraded: [] },
    { shaded: ["eq"], degraded: ["eq"] },
    { shaded: ["eq", "main"], degraded: ["eq", "main"] },
  ]
  for (const step of steps) {
    const shaded = new Set([...user, ...step.shaded.filter((id) => vis.includes(id))])
    const tiles = place(row, W, H, vis, shaded, cfg)
    if (tiles) return { tiles, strip: null, degraded: step.degraded.filter((id) => (vis as string[]).includes(id)) }
  }
  // Tabs: newest first; the selected one gets every row under the strip.
  const tabs = byRecency(vis, cfg)
  const sel = cfg.tab && tabs.includes(cfg.tab) ? cfg.tab : tabs[0]!
  const mode: Mode = sel === "main" && (H - 1 < 16 || W < 56) ? "mini" : "full"
  return { tiles: [{ id: sel, x: 0, y: 1, w: W, h: H - 1, mode }], strip: { y: 0, tabs, sel }, degraded: ["eq", "main", "tabs"].filter((d) => d === "tabs" || (vis as string[]).includes(d)) }
}
