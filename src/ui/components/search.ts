/** §6.15 search input: a rounded frame, placeholder `text-3`, caret `█` that blinks only after typing stops. */
import { BOLD, box, type Ctx, ellipsize, hit, type OnHit, type State, width } from "./core.ts"

export interface SearchProps {
  value: string
  placeholder: string
  icon: string
  /** `hover` = focused (accent frame, caret); `active` = focused with the text selected. */
  state?: State
  /** ms of the last key: solid caret for 600 ms after it, then 1 Hz blink starting on. */
  lastKey?: number
  on?: OnHit
}

/** Whether the caret shows at `now`. */
export function caretOn(now: number, lastKey = -Infinity): boolean {
  const since = now - lastKey
  if (!Number.isFinite(since)) return Math.floor(now / 500) % 2 === 0
  if (since < 600) return true
  return Math.floor((since - 600) / 500) % 2 === 0
}

/** Draws the 3-row input at (x, y), `w` wide. */
export function searchInput(ctx: Ctx, x: number, y: number, w: number, p: SearchProps): void {
  const { cv, tk } = ctx
  const s = p.state ?? "normal"
  const focused = s === "hover" || s === "active"
  const line = s === "disabled" ? tk.disabled : focused ? tk.accent : tk.accentDim
  cv.fill(x, y, w, 3, 0x20, tk.text, tk.panel)
  box(ctx, { x, y, w, h: 3 }, line, tk.panel)
  let cx = cv.put(x + 2, y + 1, p.icon, s === "disabled" ? tk.disabled : focused ? tk.accent : tk.text2, tk.panel)
  cx += 1
  const room = x + w - 2 - cx - 1
  if (!p.value) {
    if (focused && caretOn(ctx.now, p.lastKey)) cv.put(cx, y + 1, "█", tk.accent, tk.panel)
    cv.put(cx + (focused ? 1 : 0), y + 1, ellipsize(p.placeholder, room - 1), s === "disabled" ? tk.disabled : tk.text3, tk.panel)
  } else {
    // The tail of a long value stays visible.
    let v = p.value
    while (width(v) > room && v.length) v = v.slice(1)
    if (s === "active") cx = cv.put(cx, y + 1, v, tk.onAccent, tk.accent, BOLD)
    else cx = cv.put(cx, y + 1, v, s === "disabled" ? tk.disabled : tk.text, tk.panel)
    if (focused && s !== "active" && caretOn(ctx.now, p.lastKey)) cv.put(cx, y + 1, "█", tk.accent, tk.panel)
  }
  hit(ctx, { x, y, w, h: 3 }, s === "disabled" ? undefined : p.on)
}
