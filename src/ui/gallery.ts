/**
 * `ytm dev components`: every §6 component (src/ui/components/catalog.ts) in its four states, at
 * the current theme and language. ↑ ↓ PgUp PgDn scroll, t next theme, l language, i icons, q quits.
 * `--print` writes one frame as ANSI to stdout and exits (for screenshots and tests).
 */
import { type Frame, runApp } from "tui"
import { getLang, setLang, t } from "../i18n/index.ts"
import { Canvas } from "./canvas.ts"
import { CATALOG } from "./components/catalog.ts"
import { barsIcon, type Ctx, frame, type IconName, type IconSet, iconButtonStyle, label, pixelIcon, STATES, type State } from "./components/index.ts"
import { LG, type PixelSize } from "./icons/pixel.ts"
import { ACCENT_PRESETS, BG_PRESETS, derive, type Tokens } from "./tokens.ts"

const STATE_LABEL: Record<State, Parameters<typeof t>[0]> = {
  normal: "gallery.state.normal",
  hover: "gallery.state.hover",
  active: "gallery.state.active",
  disabled: "gallery.state.disabled",
}

/** Draws the gallery on `cv` (cols × rows), scrolled by `top` rows; returns the content height. */
export function drawGallery(cv: Canvas, tk: Tokens, icons: IconSet, cols: number, rows: number, top: number, now = 0): number {
  cv.begin(cols, rows)
  const ctx: Ctx = { cv, tk, icons, now }
  const inner = frame(ctx, { x: 0, y: 0, w: cols, h: rows }, { title: t("gallery.title"), state: "hover" })
  cv.setClip(inner.x, inner.y, inner.x + inner.w, inner.y + inner.h - 1)
  let y = inner.y - top
  y += drawIcons(ctx, inner.x, y, inner.w)
  for (const e of CATALOG) {
    label(ctx, inner.x, y, { level: "caption", text: `${e.section}  ${e.id}`, w: inner.w })
    y += 1
    const colW = Math.max(e.w, 14) + 2
    const across = colW * 4 <= inner.w
    STATES.forEach((s, i) => {
      const x = across ? inner.x + i * colW : inner.x
      const sy = across ? y : y + i * (e.h + 1)
      label(ctx, x, sy, { level: "meta", text: t(STATE_LABEL[s]), w: colW - 2 })
      e.draw(ctx, x, sy + 1, s)
    })
    y += across ? e.h + 2 : 4 * (e.h + 1) + 1
  }
  cv.noClip()
  label(ctx, inner.x, rows - 1, { level: "caption", text: ` ${t("gallery.hint")} `, w: inner.w, bg: tk.bg })
  return y + top - inner.y
}

/**
 * §17 / §18: every pixel icon at 3×2 (sextants, then the half-block fallback) and 2×1, and the
 * 5×3 play/pause and 2×2 row heart and indicator, in the four states (the icon button's colors).
 */
function drawIcons(ctx: Ctx, x: number, y0: number, w: number): number {
  const names = Object.keys(LG) as (IconName | "logo")[]
  let y = y0
  const grid = (title: string, size: PixelSize, list: (IconName | "logo")[], engine: "sextant" | "half") => {
    label(ctx, x, y, { level: "caption", text: title, w })
    y += 1
    const [cw, ch] = size === "lg" ? [3, 2] : size === "xl" ? [5, 3] : size === "row" ? [2, 2] : [2, 1]
    const slot = Math.max(cw + 2, 9)
    const per = Math.max(1, Math.floor((w - 12) / slot))
    for (const st of STATES) {
      const style = iconButtonStyle(ctx, st)
      label(ctx, x, y, { level: "meta", text: t(STATE_LABEL[st]), w: 11 })
      const c: Ctx = { ...ctx, pixels: engine }
      list.forEach((name, i) => {
        const gx = x + 12 + (i % per) * slot
        const gy = y + Math.floor(i / per) * (ch + 1)
        ctx.cv.fill(gx - 1, gy, cw + 2, ch, 0x20, style.fg, style.fill)
        pixelIcon(c, gx, gy, { name, size, fg: style.fg, bg: style.fill })
        if (st === "normal" && size === "lg" && engine === "sextant") label(ctx, gx + cw + 1, gy + ch - 1, { level: "caption", text: name.replace("mood.", ""), w: slot - cw - 2 })
      })
      y += Math.ceil(list.length / per) * (ch + 1)
    }
    y += 1
  }
  grid("§17  3×2 · 6×6 px · sextants", "lg", names, "sextant")
  grid("§17  3×2 · 3×4 px · half blocks (fallback)", "lg", names, "half")
  grid("§17  5×3 · 10×9 px · primary", "xl", ["play", "pause"], "sextant")
  grid("§18  2×1 · 4×3 px · tabs, status bar", "sm", names, "sextant")
  grid("§18  2×2 · 4×6 px · list-row heart", "row", ["heart", "heartFull"], "sextant")
  label(ctx, x, y, { level: "caption", text: "§18  2×2 · playing indicator", w })
  for (let i = 0; i < 3; i++) barsIcon(ctx, x + 12 + i * 4, y + 1, { heights: ([[0.3, 0.85, 0.5], [0.85, 0.5, 0.3], [0.5, 0.3, 0.85]] as [number, number, number][])[i]!, fg: ctx.tk.accent, bg: ctx.tk.panel })
  return y + 4 - y0
}

/** The canvas as ANSI truecolor text, one line a row. */
export function toAnsi(cv: Canvas): string {
  const out: string[] = []
  for (let y = 0; y < cv.rows; y++) {
    let line = ""
    let last = ""
    for (let x = 0; x < cv.cols; x++) {
      const i = y * cv.cols + x
      const ch = cv.ch[i]!
      if (ch === -2) continue
      const fg = cv.fg[i]!
      const bg = cv.bg[i]!
      const sgr = `\x1b[${cv.at[i]! & 1 ? "1" : "22"};38;2;${(fg >> 16) & 255};${(fg >> 8) & 255};${fg & 255};48;2;${(bg >> 16) & 255};${(bg >> 8) & 255};${bg & 255}m`
      if (sgr !== last) line += sgr
      last = sgr
      line += ch === -1 ? (cv.clusters.get(i) ?? " ") : ch === 0 ? " " : String.fromCodePoint(ch)
    }
    out.push(line + "\x1b[0m")
  }
  return out.join("\n")
}

/** Themes the `t` key cycles through: every background × accent preset. */
const THEMES = BG_PRESETS.flatMap((b) => ACCENT_PRESETS.map((a) => ({ bg: b, accent: a })))

export async function runGallery(args: string[], theme: { bg: number; accent: number; icons: IconSet }): Promise<number> {
  let tk = derive(theme.bg, theme.accent)
  let icons = theme.icons
  const cv = new Canvas()
  if (args.includes("--print")) {
    const cols = Number(args[args.indexOf("--cols") + 1]) || process.stdout.columns || 160
    const rows = Number(args[args.indexOf("--rows") + 1]) || 400
    const height = drawGallery(cv, tk, icons, cols, rows, 0)
    drawGallery(cv, tk, icons, cols, Math.min(rows, height + 3), 0)
    process.stdout.write(toAnsi(cv) + "\n")
    return 0
  }
  let top = 0
  let height = 0
  let themeAt = THEMES.findIndex((x) => x.bg.hex === theme.bg && x.accent.hex === theme.accent)
  const app = runApp({
    mouse: false,
    view(f: Frame) {
      const cols = f.cells.columns
      const rows = f.cells.rows
      height = drawGallery(cv, tk, icons, cols, rows, top, Date.now())
      cv.flush(f)
    },
    keys(key) {
      const page = 10
      const ch = key.name === "char" ? key.text : ""
      if (ch === "q" || key.name === "escape") app.exit(0)
      else if (key.name === "down" || ch === "j") top = Math.min(Math.max(0, height - 5), top + 1)
      else if (key.name === "up" || ch === "k") top = Math.max(0, top - 1)
      else if (key.name === "pagedown" || ch === " ") top = Math.min(Math.max(0, height - 5), top + page)
      else if (key.name === "pageup") top = Math.max(0, top - page)
      else if (ch === "t") {
        themeAt = (themeAt + 1) % THEMES.length
        tk = derive(THEMES[themeAt]!.bg.hex, THEMES[themeAt]!.accent.hex)
      } else if (ch === "l") setLang(getLang() === "es" ? "en" : "es")
      else if (ch === "i") icons = icons === "nerd" ? "unicode" : "nerd"
      else return false
      return true
    },
  })
  return app.done()
}
