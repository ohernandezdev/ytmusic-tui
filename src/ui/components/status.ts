/**
 * §8 status bar (row 0, no frame, on `bg`) in its four widths, with the §11.4 fault and the §11.3
 * `? Ayuda` cap for layouts without a hint bar; and the logo `▐▶▌`.
 */
import { BOLD, type Ctx, ellipsize, hit, type IconName, type OnHit, type State, width } from "./core.ts"
import { keycap, keycapWidth } from "./keycap.ts"
import { pixelIcon } from "./pixel.ts"

export type StatusVariant = "desktop" | "laptop" | "tablet" | "mobile"

export interface StatusProps {
  variant: StatusVariant
  version: string
  title: string
  titleShort: string
  premium: boolean
  /** Live kbps; null while loading (`— kbps` in text-3) or unknown. */
  kbps: number | null
  loading: boolean
  kbpsText: string
  kbpsLoading: string
  /** `Dom, 06 Dic 12:34` (desktop) / `12:34`. */
  date: string
  time: string
  icons: { signal: string; network: string; clock: string; play: string }
  fault?: { short: string; color: "error" | "warn" } | null
  /** `?` + its label at the right end (layouts without a hint bar). */
  help?: { key: string; label: string } | null
  state?: State
  /** §17: the 3×2 logo over this row and the next (layouts with a separator row under the bar). */
  bigLogo?: boolean
  /** §18: 2×1 pixel icons (signal, network, clock). */
  bigIcons?: boolean
  /** §18 Mobile: a ⚙ at the right end that opens Settings. */
  settings?: OnHit
}

/** §17 the logo: the play triangle in a rounded accent square, 2×1 cells (an image where shown). */
export function logoBig(ctx: Ctx, x: number, y: number, bg?: number): number {
  return pixelIcon(ctx, x, y, { name: "logo", size: "sm", fg: ctx.tk.accent, bg: bg ?? ctx.tk.bg })
}

/** The logo `▐▶▌` in accent: a filled rounded box with ▶. */
export function logo(ctx: Ctx, x: number, y: number, play: string, bg?: number): number {
  const { cv, tk } = ctx
  const b = bg ?? tk.bg
  let cx = cv.put(x, y, "▐", tk.accent, b)
  cx = cv.put(cx, y, play, tk.onAccent, tk.accent, BOLD)
  cx = cv.put(cx, y, "▌", tk.accent, b)
  return cx - x
}

export function statusBar(ctx: Ctx, x: number, y: number, w: number, p: StatusProps): void {
  const { cv, tk } = ctx
  const bg = tk.bg
  cv.fill(x, y, w, 1, 0x20, tk.text, bg)
  // Right side first: it never drops; the left is cut to what's left.
  const parts: { s: string; fg: number; bold?: boolean; pix?: IconName }[] = []
  // §18: status icons as 2×1 pixel icons (2 cells, drawn where their placeholder text goes).
  const pix = (name: IconName, glyph: string) => (p.bigIcons ? { s: "  ", pix: name } : { s: glyph })
  const gap = p.variant === "desktop" ? "   " : "  "
  if (p.fault) parts.push({ s: `● ${p.fault.short}`, fg: p.fault.color === "error" ? tk.error : tk.warn }, { s: gap, fg: tk.text2 })
  if (p.variant === "desktop" || p.variant === "laptop") {
    if (p.loading || p.kbps === null) parts.push({ s: p.kbpsLoading, fg: tk.text3 })
    // E1: an 8-step signal stair (braille) and the rate in accent, the wifi icon in accent, the date in text.
    else parts.push({ s: "⢀⣠⣴⣾", fg: tk.accent }, { s: ` ${p.kbpsText}`, fg: tk.accent })
    // The network icon only as an image: as a glyph (⇅) it read as noise (QA, Ptyxis).
    if (p.bigIcons) parts.push({ s: gap, fg: tk.text2 }, { ...pix("network", p.icons.network), fg: tk.accent }, { s: gap, fg: tk.text2 })
    else parts.push({ s: gap, fg: tk.text2 })
    parts.push({ s: p.variant === "desktop" ? p.date : p.time, fg: tk.text })
  } else parts.push({ ...pix("clock", p.icons.clock), fg: tk.text2 }, { s: ` ${p.time}`, fg: tk.text2 })
  if (p.settings) parts.push({ s: "  ", fg: tk.text2 }, { ...pix("settings", "⚙"), fg: tk.accent })
  let rightW = parts.reduce((s, q) => s + width(q.s), 0)
  const helpW = p.help ? keycapWidth(p.help.key) + 1 + width(p.help.label) + 2 : 0
  if (rightW + helpW > w - 8) {
    // Narrow: keep the fault (or the time) only.
    parts.splice(0, parts.length, p.fault ? { s: `● ${p.fault.short}`, fg: p.fault.color === "error" ? tk.error : tk.warn } : { s: p.time, fg: tk.text2 })
    rightW = width(parts[0]!.s)
  }
  let rx = x + w - rightW - (rightW + helpW <= w - 8 ? helpW : 0) - 1
  const rightStart = rx
  for (const q of parts) {
    if (q.pix) {
      pixelIcon(ctx, rx, y, { name: q.pix, size: "sm", fg: q.fg, bg, on: q.pix === "settings" ? p.settings : undefined })
      rx += 2
    } else {
      const at = rx
      rx = cv.put(rx, y, q.s, q.fg, bg, q.bold ? BOLD : 0)
      if (q.s === "⚙") hit(ctx, { x: at, y, w: rx - at, h: 1 }, p.settings)
    }
  }
  if (p.help && rightW + helpW <= w - 8) {
    rx += 2
    rx += keycap(ctx, rx, y, { key: p.help.key, bg })
    cv.put(rx + 1, y, p.help.label, tk.text2, bg)
  }
  // Left side.
  let cx = x + (p.bigLogo ? logoBig(ctx, x, y, bg) : logo(ctx, x, y, p.icons.play, bg))
  const room = () => rightStart - 2 - cx
  if (room() < 4) return
  cx = cv.put(cx + 1, y, "ytm", tk.accent, bg, BOLD)
  const sep = p.variant === "desktop" ? "  " : " "
  if ((p.variant === "desktop" || p.variant === "laptop") && room() > width(p.version) + 2) cx = cv.put(cx + sep.length, y, p.version, tk.text, bg)
  if (p.variant !== "mobile" && room() > 8) {
    cx = cv.put(cx + sep.length, y, "──→", tk.text2, bg)
    const t = p.variant === "desktop" ? p.title : p.titleShort
    cv.put(cx + sep.length, y, ellipsize(t, room() - sep.length), tk.text, bg)
  }
}
