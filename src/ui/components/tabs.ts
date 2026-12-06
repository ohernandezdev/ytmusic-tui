/** §6.4 tabs: tall (3 rows), compact (1 row pill), underline (visualizer tabs). */
import { BOLD, type Ctx, ellipsize, hit, hline, hov, type IconName, type OnHit, type State, width } from "./core.ts"
import { pixelIcon } from "./pixel.ts"

export interface Tab {
  label: string
  icon?: string
  /** §17/§18: a 2×1 pixel icon before the label instead of the glyph. */
  big?: IconName
  state?: State
  on?: OnHit
}

const fgOf = (ctx: Ctx, s: State) => (s === "disabled" ? ctx.tk.disabled : s === "hover" ? ctx.tk.text : ctx.tk.text2)

/**
 * §6.4 tall tabs (frames with ≥ 20 rows): the active tab is an `accent` pill over 3 rows
 * (`▗▄…▄▖` / `▐ icon label ▌` / `▝▀…▀▘`); inactive ones are `text-2` (hover `text`) on the middle
 * row; a `rule` line runs on the bottom row from the last tab to `x + w`. Returns the rows used (3).
 */
export function tallTabs(ctx: Ctx, x: number, y: number, w: number, tabs: Tab[]): number {
  const { cv, tk } = ctx
  const bg = tk.panel
  let cx = x
  // E12: the rule under the whole tab row (the active pill draws over it).
  hline(ctx, x, y + 2, w, 0x2500, tk.frame, bg)
  for (const tab of tabs) {
    const iconText = tab.big ? "   " : tab.icon ? `${tab.icon} ` : ""
    const label = iconText + tab.label
    const tw = width(label) + 4
    const s = hov(ctx, { x: cx, y, w: tw, h: 3 }, tab.state)
    if (cx + tw > x + w) break
    // E12: inactive icons and labels in text (the reference's white).
    const big = () => tab.big && pixelIcon(ctx, cx + 2, y + 1, { name: tab.big, size: "sm", fg: s === "active" ? tk.onAccent : s === "disabled" ? tk.disabled : s === "hover" ? tk.accent : tk.text, bg: s === "active" ? tk.accent : bg })
    if (s === "active") {
      cv.cell(cx, y, 0x2597, tk.accent, bg)
      hline(ctx, cx + 1, y, tw - 2, 0x2584, tk.accent, bg)
      cv.cell(cx + tw - 1, y, 0x2596, tk.accent, bg)
      cv.put(cx, y + 1, "▐", tk.accent, bg)
      cv.fill(cx + 1, y + 1, tw - 2, 1, 0x20, tk.onAccent, tk.accent)
      cv.put(cx + 2, y + 1, label, tk.onAccent, tk.accent, BOLD)
      cv.put(cx + tw - 1, y + 1, "▌", tk.accent, bg)
      cv.cell(cx, y + 2, 0x259d, tk.accent, bg)
      hline(ctx, cx + 1, y + 2, tw - 2, 0x2580, tk.accent, bg)
      cv.cell(cx + tw - 1, y + 2, 0x2598, tk.accent, bg)
    } else {
      cv.put(cx + 2, y + 1, label, s === "normal" ? tk.text : s === "hover" ? tk.accent : fgOf(ctx, s), bg)
    }
    big()
    hit(ctx, { x: cx, y, w: tw, h: 3 }, s === "disabled" ? undefined : tab.on)
    cx += tw + 1
  }
  return 3
}

/** §6.4 compact tabs (1 row): the active one an `accent` pill with on-accent text; inactive `text-2`. */
export function compactTabs(ctx: Ctx, x: number, y: number, w: number, tabs: Tab[]): number {
  const { cv, tk } = ctx
  const bg = tk.panel
  let cx = x
  for (const tab of tabs) {
    const label = (tab.big ? "   " : tab.icon ? `${tab.icon} ` : "") + tab.label
    const room = x + w - cx
    if (room < 5) break
    const text = ellipsize(label, room - 4)
    const tw = width(text) + 4
    const s = hov(ctx, { x: cx, y, w: tw, h: 1 }, tab.state)
    if (s === "active") {
      cv.put(cx, y, "▐", tk.accent, bg)
      cv.fill(cx + 1, y, tw - 2, 1, 0x20, tk.onAccent, tk.accent)
      cv.put(cx + 2, y, text, tk.onAccent, tk.accent, BOLD)
      cv.put(cx + tw - 1, y, "▌", tk.accent, bg)
    } else cv.put(cx + 2, y, text, fgOf(ctx, s), bg)
    if (tab.big) pixelIcon(ctx, cx + 2, y, { name: tab.big, size: "sm", fg: s === "active" ? tk.onAccent : s === "disabled" ? tk.disabled : tk.accent, bg: s === "active" ? tk.accent : bg })
    hit(ctx, { x: cx, y, w: tw, h: 1 }, s === "disabled" ? undefined : tab.on)
    cx += tw + 1
  }
  return 1
}

/** §6.4 underline tabs (visualizers): active bold `text` with `▔` in `accent` under it on the next row. */
export function underlineTabs(ctx: Ctx, x: number, y: number, w: number, tabs: Tab[]): number {
  const { cv, tk } = ctx
  const bg = tk.panel
  let cx = x
  for (const tab of tabs) {
    const room = x + w - cx
    if (room < 2) break
    const text = ellipsize((tab.icon ? `${tab.icon} ` : "") + tab.label, room)
    const tw = width(text)
    const s = hov(ctx, { x: cx, y, w: tw, h: 2 }, tab.state)
    if (s === "active") {
      cv.put(cx, y, text, tk.text, bg, BOLD)
      hline(ctx, cx, y + 1, tw, 0x2594, tk.accent, bg)
    } else cv.put(cx, y, text, fgOf(ctx, s), bg)
    hit(ctx, { x: cx, y, w: tw, h: 2 }, s === "disabled" ? undefined : tab.on)
    cx += tw + 3
  }
  return 2
}
