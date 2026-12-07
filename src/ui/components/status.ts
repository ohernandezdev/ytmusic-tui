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
  /** E1: the 2-row logo over the shell's top line and the rule under the bar (their colors). */
  tallLogo?: { frameLine: number; rule: number }
  /** §18: 2×1 pixel icons (signal, network, clock). */
  bigIcons?: boolean
  /** §18 Mobile: a ⚙ at the right end that opens Settings. */
  settings?: OnHit
}

/** §17 the logo: the play triangle in a rounded accent square, 2×1 cells (an image where shown). */
export function logoBig(ctx: Ctx, x: number, y: number, bg?: number): number {
  return pixelIcon(ctx, x, y, { name: "logo", size: "sm", fg: ctx.tk.accent, bg: bg ?? ctx.tk.bg })
}

/**
 * E1 the reference's logo where images show: a bold rounded box with a solid play triangle about
 * twice the cap height, centered on the status row. The image spans the row above (the shell's
 * top line, `frameLine`) and the row below (the status rule, `rule`) and draws both through its
 * cells, so the logo can overhang the row. 4 cols; null where there are no images.
 */
export function logoTall(ctx: Ctx, x: number, y: number, colors: { frameLine: number; rule: number }): number | null {
  const { cv, tk } = ctx
  const r = { x, y: y - 1, w: 4, h: 3 }
  if (!ctx.pixImage || y < 1 || !cv.inClip(r)) return null
  const image = ctx.pixImage(`logoTall|${tk.accent},${tk.bg},${colors.frameLine},${colors.rule}`, 4, 3, (w, h) => logoPixels(w, h, tk.accent, tk.bg, colors.frameLine, colors.rule))
  if (!image) return null
  cv.fill(r.x, r.y, r.w, r.h, 0x20, tk.text, tk.bg)
  cv.images.push({ ...r, image })
  return 4
}

function logoPixels(w: number, h: number, accent: number, bg: number, frameLine: number, rule: number): Uint8Array {
  const rgb = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255]
  const A = rgb(accent)
  const B = rgb(bg)
  const F = rgb(frameLine)
  const R = rgb(rule)
  const row = h / 3
  const out = new Uint8Array(w * h * 4)
  // The box: 1.35 rows tall, centered on the middle row; a 2.5 screen-px stroke, radius 0.24 of it.
  const bh = row * 1.35
  const bw = Math.min(w * 0.9, bh * 1.32)
  const cx = w / 2
  const cy = row * 1.5
  const rad = bh * 0.24
  const lw = row * 0.12
  // The triangle: pointing right, 0.42 of the box tall.
  const th = bh * 0.42
  const tx0 = cx - th * 0.38
  const tx1 = cx + th * 0.5
  const mix = (a: number[], b: number[], t: number) => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t]
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const X = px + 0.5
      const Y = py + 0.5
      let c = B
      // The shell's top line (heavy, centered in row 0) and the rule (light, centered in row 2).
      if (Math.abs(Y - row * (10 / 21)) <= row * (1 / 21)) c = F
      if (Math.abs(Y - (row * 2 + row * (10.5 / 21))) <= row * (0.5 / 21)) c = R
      const qx = Math.abs(X - cx) - (bw / 2 - rad)
      const qy = Math.abs(Y - cy) - (bh / 2 - rad)
      const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rad
      // Inside the box: the bg (covering the lines).
      if (d < 0) c = B
      c = mix(c, A, Math.max(0, Math.min(1, lw / 2 + 0.5 - Math.abs(d + lw / 2))))
      // The triangle (anti-aliased by its edge distances).
      const e1 = X - tx0
      const slope = th / 2 / (tx1 - tx0)
      const e2 = (tx1 - X) * slope - Math.abs(Y - cy)
      const tri = Math.max(0, Math.min(1, Math.min(e1 + 0.5, e2 + 0.5)))
      if (tri > 0) c = mix(c, A, tri)
      const i = (py * w + px) * 4
      out[i] = c[0]!
      out[i + 1] = c[1]!
      out[i + 2] = c[2]!
      out[i + 3] = 255
    }
  }
  return out
}

/**
 * E1 (judging #4): the reference's signal meter, a dotted EQ: columns of stacked square dots
 * rising left to right (the left ones a dot or two, the right ones full).
 */
export function signalPixels(w: number, h: number, color: number, bg: number): Uint8Array {
  const out = new Uint8Array(w * h * 4)
  const cols = 7
  const rows = 5
  const pitchX = w / cols
  const pitchY = (h * 0.8) / rows
  const dot = Math.max(2, Math.round(Math.min(pitchX, pitchY) * 0.62))
  const base = Math.round(h * 0.9)
  for (let i = 0; i < w * h; i++) {
    out[i * 4] = (bg >> 16) & 255
    out[i * 4 + 1] = (bg >> 8) & 255
    out[i * 4 + 2] = bg & 255
    out[i * 4 + 3] = 255
  }
  for (let c = 0; c < cols; c++) {
    const n = Math.max(1, Math.round(((c + 1) / cols) * rows))
    for (let r = 0; r < n; r++) {
      const x0 = Math.round(c * pitchX + (pitchX - dot) / 2)
      const y0 = Math.round(base - (r + 1) * pitchY + (pitchY - dot) / 2)
      for (let y = Math.max(0, y0); y < Math.min(h, y0 + dot); y++) {
        for (let x = Math.max(0, x0); x < Math.min(w, x0 + dot); x++) {
          const o = (y * w + x) * 4
          out[o] = (color >> 16) & 255
          out[o + 1] = (color >> 8) & 255
          out[o + 2] = color & 255
        }
      }
    }
  }
  return out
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

/** Draws the bar; returns where its right part (rate, clock, `? Ayuda`) starts: a toast stays left of it. */
export function statusBar(ctx: Ctx, x: number, y: number, w: number, p: StatusProps): number {
  const { cv, tk } = ctx
  const bg = tk.bg
  // Its color a cell past each end too (judging #6: the shell's panel showed by the clock).
  cv.fill(x - (x > 0 ? 1 : 0), y, w + (x > 0 ? 2 : 1), 1, 0x20, tk.text, bg)
  // Right side first: it never drops; the left is cut to what's left.
  const parts: { s: string; fg: number; bold?: boolean; pix?: IconName; bars?: boolean }[] = []
  // §18: status icons as 2×1 pixel icons (2 cells, drawn where their placeholder text goes).
  const pix = (name: IconName, glyph: string) => (p.bigIcons ? { s: "  ", pix: name } : { s: glyph })
  const gap = p.variant === "desktop" ? "   " : "  "
  if (p.fault) parts.push({ s: `● ${p.fault.short}`, fg: p.fault.color === "error" ? tk.error : tk.warn }, { s: gap, fg: tk.text2 })
  if (p.variant === "desktop" || p.variant === "laptop") {
    if (p.loading || p.kbps === null) parts.push({ s: p.kbpsLoading, fg: tk.text3 })
    // E1: an 8-step signal stair (braille) and the rate in accent, the wifi icon in accent, the date in text.
    else if (p.premium) parts.push({ s: "⢀⣠⣴⣾", fg: tk.accent, bars: true }, { s: ` ${p.kbpsText}`, fg: tk.accent })
    // QA r3 first run M12: the signal and the accent rate are Premium's; Free shows the rate in text-2.
    else parts.push({ s: p.kbpsText, fg: tk.text2 })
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
    } else if (q.bars && ctx.pixImage && cv.inClip({ x: rx, y, w: width(q.s), h: 1 })) {
      // E1: solid rising signal bars (an image where shown), the braille stair elsewhere.
      const n = width(q.s)
      const image = ctx.pixImage(`signal2|${q.fg},${bg}|${n}`, n, 1, (iw, ih) => signalPixels(iw, ih, q.fg, bg))
      if (image) {
        cv.fill(rx, y, n, 1, 0x20, q.fg, bg)
        cv.images.push({ x: rx, y, w: n, h: 1, image })
      } else cv.put(rx, y, q.s, q.fg, bg)
      rx += n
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
  let cx = x + ((p.tallLogo && logoTall(ctx, x, y, p.tallLogo)) || (p.bigLogo ? logoBig(ctx, x, y, bg) : logo(ctx, x, y, p.icons.play, bg)))
  const room = () => rightStart - 2 - cx
  if (room() < 4) return rightStart
  cx = cv.put(cx + 1, y, "ytm", tk.accent, bg, BOLD)
  const sep = p.variant === "desktop" ? "  " : " "
  if ((p.variant === "desktop" || p.variant === "laptop") && room() > width(p.version) + 2) cx = cv.put(cx + sep.length, y, p.version, tk.text, bg)
  if (p.variant !== "mobile" && room() > 8) {
    cx = cv.put(cx + sep.length, y, "──→", tk.text2, bg)
    const t = p.variant === "desktop" ? p.title : p.titleShort
    cv.put(cx + sep.length, y, ellipsize(t, room() - sep.length), tk.text, bg)
  }
  return rightStart
}
