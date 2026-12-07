/** §4 typography: one label component with the five levels, plus links (artist and album names). */
import { type Ctx, hit, type OnHit, padTo, type State, text, width } from "./core.ts"

export type Level = "h1" | "h2" | "body" | "meta" | "caption"

export interface LabelProps {
  level: Level
  text: string
  /** Cells it may take; it's cut with `…` (§4). */
  w: number
  align?: "left" | "right" | "center"
  state?: State
  bg?: number
  /** A link (artist, album): hover and focus show it in `accent`. */
  on?: OnHit
  /** A color of its own in Normal (the artist's near-white, the time's soft accent). */
  fg?: number
}

/** The color and weight of a level in a state. */
export function levelStyle(ctx: Ctx, level: Level, state: State = "normal"): { fg: number; bold: boolean } {
  const tk = ctx.tk
  if (state === "disabled") return { fg: tk.disabled, bold: level === "h1" || level === "h2" }
  if (state === "hover" || state === "active") return { fg: tk.accent, bold: level !== "caption" && level !== "meta" ? true : state === "active" }
  switch (level) {
    case "h1":
      return { fg: tk.text, bold: true }
    case "h2":
      return { fg: tk.accent, bold: true }
    case "body":
      return { fg: tk.text, bold: false }
    case "meta":
      return { fg: tk.text2, bold: false }
    case "caption":
      return { fg: tk.text3, bold: false }
  }
}

/** Draws a label; its width in cells. */
export function label(ctx: Ctx, x: number, y: number, p: LabelProps): number {
  const style = levelStyle(ctx, p.level, p.state)
  const fg = p.fg !== undefined && (p.state ?? "normal") === "normal" ? p.fg : style.fg
  const bold = style.bold
  const bg = p.bg ?? ctx.tk.panel
  const s = p.align && p.align !== "left" ? padTo(p.text, p.w, p.align) : p.text
  const end = text(ctx, x, y, p.w, s, fg, bg, bold)
  const used = end - x
  hit(ctx, { x, y, w: Math.max(1, Math.min(used, p.w)), h: 1 }, p.on)
  return used
}

export const labelWidth = (s: string) => width(s)
