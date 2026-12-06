/** §6.10 badges (tier) and the connection dot; §6.13 agent tag and DJ row. */
import { BOLD, type Ctx, ellipsize, hit, hov, type OnHit, type State, width } from "./core.ts"

export type Tier = "premium" | "free" | "none"

export interface BadgeProps {
  tier: Tier
  label: string
  /** "ytm login", shown after the badge when signed out. */
  hint?: string
  state?: State
  on?: OnHit
  bg?: number
  /** The most cells it may take (the label, then the hint, are cut with …). */
  w?: number
}

/**
 * §6.10 as resolved in §15.7: no caps, a leading glyph. `✦ Premium` accent bold, `◇ Free` text-2,
 * `! Sin cuenta · ytm login` warn. Hover and Active: raise fill (never a solid color block).
 */
export function badge(ctx: Ctx, x: number, y: number, p: BadgeProps): number {
  const { cv, tk } = ctx
  const s = p.state ?? "normal"
  const bg = p.bg ?? tk.panel
  const glyph = p.tier === "premium" ? "✦" : p.tier === "free" ? "◇" : "!"
  let fg = p.tier === "premium" ? tk.accent : p.tier === "free" ? tk.text2 : tk.warn
  if (s === "disabled") fg = tk.disabled
  // E3: the badge as a tinted cap (active-fill, rounded half-block ends) with its text in color.
  const fill = s === "hover" || s === "active" ? tk.raise : tk.activeFill
  const bold = p.tier === "premium" || s === "active" || s === "hover" ? BOLD : 0
  const max = p.w ?? Infinity
  const head = ellipsize(`${glyph} ${p.label}`, Math.max(1, max))
  let cx = cv.put(x, y, head, fg, fill, bold)
  const room = max - width(head)
  if (p.hint && room > 3) cx = cv.put(cx, y, ellipsize(` · ${p.hint}`, room), s === "disabled" ? tk.disabled : tk.warn, fill)
  hit(ctx, { x, y, w: cx - x, h: 1 }, s === "disabled" ? undefined : p.on)
  return cx - x
}

export type Connection = "connected" | "offline" | "down"

/** §6.10 `● YT Music`: the dot accent (connected), warn (offline), error (daemon down). */
export function connectionDot(ctx: Ctx, x: number, y: number, p: { status: Connection; label: string; state?: State; bg?: number }): number {
  const { cv, tk } = ctx
  const bg = p.bg ?? tk.panel
  const dot = p.state === "disabled" ? tk.disabled : p.status === "connected" ? tk.accent : p.status === "offline" ? tk.warn : tk.error
  let cx = cv.put(x, y, "●", dot, bg)
  cx = cv.put(cx + 1, y, p.label, p.state === "disabled" ? tk.disabled : p.state === "hover" ? tk.accent : tk.text, bg)
  return cx - x
}

export type AgentState = "playing" | "queued" | "off"

/** §6.13 agent tag `◆ text` in `warn` (the ◆ always there). Bold when the agent is playing. */
export function agentTag(ctx: Ctx, x: number, y: number, w: number, p: { text: string; reason?: string; state?: State; bg?: number }): number {
  const { cv, tk } = ctx
  const bg = p.bg ?? tk.panel
  const s = p.state ?? "normal"
  const fg = s === "disabled" ? tk.disabled : tk.warn
  let cx = cv.put(x, y, ellipsize(p.text, w), fg, bg, s === "active" || s === "hover" ? BOLD : 0)
  if (p.reason && cx < x + w - 3) cx = cv.put(cx, y, ellipsize(` · ${p.reason}`, x + w - cx), s === "disabled" ? tk.disabled : tk.text2, bg)
  return cx - x
}

/**
 * §6.13 DJ row. playing: `◆ DJ · {mood}` warn bold; queued: ◆ warn + text `text-2`; off: `text-3`.
 * Hover shows it's clickable (raise fill); the click toggles DJ.
 */
export function djRow(ctx: Ctx, x: number, y: number, w: number, p: { mode: AgentState; text: string; state?: State; on?: OnHit }): void {
  const { cv, tk } = ctx
  const s = p.on ? hov(ctx, { x, y, w, h: 1 }, p.state) : (p.state ?? "normal")
  const fill = s === "hover" || s === "active" ? tk.raise : tk.panel
  cv.fill(x, y, w, 1, 0x20, tk.text, fill)
  const text = ellipsize(p.text, w)
  if (s === "disabled") cv.put(x, y, text, tk.disabled, fill)
  else if (p.mode === "off") cv.put(x, y, text, tk.text3, fill)
  else if (p.mode === "playing") cv.put(x, y, text, tk.warn, fill, BOLD)
  else {
    const dw = width("◆ ")
    cv.put(x, y, text.slice(0, 1), tk.warn, fill)
    cv.put(x + dw, y, text.slice(2), tk.text2, fill)
  }
  hit(ctx, { x, y, w, h: 1 }, s === "disabled" ? undefined : p.on)
}

/**
 * E3 the tier as an outlined pill: `▕ Premium ▏` on its row, its top (▁) on the row above and its
 * bottom (▔) on the row below, so the outline hugs the label (accent-dim, accent when hovered);
 * the label in the tier's color on the active-fill tint. Its width: the label + 2.
 */
export function outlinedBadge(ctx: Ctx, x: number, y: number, p: BadgeProps): number {
  const { cv, tk } = ctx
  const s = p.state ?? "normal"
  const bg = p.bg ?? tk.panel
  const fg = s === "disabled" ? tk.disabled : p.tier === "premium" ? tk.accent : p.tier === "free" ? tk.text2 : tk.warn
  const line = s === "disabled" ? tk.disabled : s === "hover" || s === "active" ? tk.accent : p.tier === "none" ? tk.warn : tk.accentDim
  let cx = cv.put(x, y, "▕", line, bg)
  cx = cv.put(cx, y, p.label, fg, tk.activeFill, p.tier === "premium" ? BOLD : 0)
  cx = cv.put(cx, y, "▏", line, bg)
  for (let i = x + 1; i < cx - 1; i++) {
    cv.cell(i, y - 1, 0x2581, line, bg)
    cv.cell(i, y + 1, 0x2594, line, bg)
  }
  hit(ctx, { x, y: y - 1, w: cx - x, h: 3 }, s === "disabled" ? undefined : p.on)
  return cx - x
}
