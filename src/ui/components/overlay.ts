/** §6.11 toast, §6.12 menu, §11.4 fault block, §11.5 empty states. */
import { wrap } from "tui"
import type { CellImage } from "../image.ts"
import { BOLD, box, type Ctx, ellipsize, hit, hline, hov, type IconName, type OnHit, padTo, type Rect, type State, width } from "./core.ts"
import { keycap, keycapWidth } from "./keycap.ts"
import { scrollbar } from "./list.ts"
import { pixelIcon } from "./pixel.ts"

export type ToastKind = "info" | "error" | "agent"

export interface ToastProps {
  text: string
  kind?: ToastKind
  /** ms since it appeared and how long it stays (2.5 s; errors 6 s; agent moods 5 s). */
  age: number
  ttl: number
  state?: State
  on?: OnHit
}

/** Toast duration by kind (§6.11, §6.13). */
export const toastTtl = (kind: ToastKind, agentMood = false) => (kind === "error" ? 6000 : agentMood ? 5000 : 2500)

/** Whether a toast still draws (in 150 ms, stays, out 120 ms). */
export const toastAlive = (age: number, ttl: number) => age >= 0 && age < ttl + 120

/**
 * §6.11 toast, right-aligned at `xr` (its last column): a `raise` pill that slides in from the right
 * over 150 ms (ease-out) and out over 120 ms. Error text in `error`; agent `◆` in warn.
 */
export function toast(ctx: Ctx, xr: number, y: number, maxW: number, p: ToastProps): number {
  const { cv, tk } = ctx
  if (!toastAlive(p.age, p.ttl)) return 0
  const s = p.state ?? "normal"
  const text = ellipsize(p.text, Math.max(1, maxW - 4))
  const w = width(text) + 4
  let shown = 1
  if (p.age < 150) shown = 1 - (1 - p.age / 150) ** 3
  else if (p.age > p.ttl) shown = 1 - (p.age - p.ttl) / 120
  const off = Math.round((1 - shown) * w)
  const x = xr - w + 1 + off
  const fill = s === "hover" ? tk.accent : tk.raise
  const fg = s === "disabled" ? tk.disabled : s === "hover" ? tk.onAccent : p.kind === "error" ? tk.error : p.kind === "agent" ? tk.warn : tk.text
  const bg = tk.bg
  // QA r3 flows M4: over an image (the terrain with the queue hidden) the toast shows, not under it.
  cv.coverImages({ x, y, w: Math.max(0, Math.min(w, xr + 1 - x)), h: 1 })
  cv.setClip(0, 0, xr + 1, cv.rows)
  let cx = cv.put(x, y, "▐", fill, bg)
  cx = cv.put(cx, y, " ", fg, fill)
  cx = cv.put(cx, y, text, fg, fill, p.kind === "error" ? BOLD : 0)
  cx = cv.put(cx, y, " ", fg, fill)
  cv.put(cx, y, "▌", fill, bg)
  cv.noClip()
  hit(ctx, { x, y, w, h: 1 }, p.on)
  return w
}

export interface MenuItem {
  label: string
  icon?: string
  key?: string
  separator?: boolean
  disabled?: boolean
  on?: OnHit
}

/**
 * A menu icon's slot: 2 cells and a blank one (§17 safe area). Symbol glyphs such as ⚙ draw wider
 * than their cell in some fonts and touched the label (QA r3 visual M8).
 */
const menuIconW = (icon: string) => Math.max(3, width(icon) + 1)

/** The size a menu needs. */
export function menuSize(items: MenuItem[], title?: string): { w: number; h: number } {
  let w = title ? width(title) + 6 : 10
  for (const it of items) if (!it.separator) w = Math.max(w, (it.icon ? menuIconW(it.icon) : 0) + width(it.label) + (it.key ? keycapWidth(it.key) + 3 : 0) + 6)
  return { w, h: items.length + 2 }
}

/**
 * §6.12 menu: rounded `accent` frame on `panel`; 1-row items (icon, label `text`, keycap right in
 * `text-3`); the hovered/selected item an active-fill tint, an accent `▌` at its left and bold
 * accent text (owner rule: no solid accent block outside the active tab pill); separators `rule`;
 * disabled items in `disabled`.
 */
export function menu(ctx: Ctx, r: Rect, items: MenuItem[], p: { selected: number; title?: string; state?: State }): void {
  const { cv, tk } = ctx
  cv.coverImages(r)
  cv.fill(r.x, r.y, r.w, r.h, 0x20, tk.text, tk.panel)
  box(ctx, r, p.state === "disabled" ? tk.disabled : tk.accent, tk.panel)
  if (p.title) cv.put(r.x + 2, r.y, ` ${ellipsize(p.title, r.w - 6)} `, tk.accent, tk.panel, BOLD)
  items.forEach((it, i) => {
    const y = r.y + 1 + i
    if (y >= r.y + r.h - 1) return
    if (it.separator) {
      hline(ctx, r.x + 1, y, r.w - 2, 0x2500, tk.rule, tk.panel)
      return
    }
    const pt = ctx.pointer
    const pointed = !!pt && pt.y === y && pt.x > r.x && pt.x < r.x + r.w - 1
    const sel = (pointed || (i === p.selected && !(pt && pt.y >= r.y && pt.y < r.y + r.h && pt.x >= r.x && pt.x < r.x + r.w))) && !it.disabled
    const fill = sel ? tk.activeFill : tk.panel
    const fg = it.disabled ? tk.disabled : sel ? tk.accent : tk.text
    cv.fill(r.x + 1, y, r.w - 2, 1, 0x20, fg, fill)
    // QA r3 visual M6: the tint alone read as a faint band; an accent bar marks the row (as Settings').
    if (sel) cv.put(r.x + 1, y, "▌", tk.accent, fill)
    let cx = r.x + 2
    if (it.icon) {
      cv.put(cx, y, it.icon, it.disabled ? tk.disabled : tk.accent, fill)
      cx += menuIconW(it.icon)
    }
    const keyW = it.key ? keycapWidth(it.key) : 0
    cv.put(cx, y, ellipsize(it.label, r.x + r.w - 2 - cx - (keyW ? keyW + 1 : 0)), fg, fill, sel ? BOLD : 0)
    if (it.key) {
      const kx = r.x + r.w - 2 - keyW
      if (sel) cv.put(kx, y, ` ${it.key} `, tk.accent, fill)
      else cv.put(kx, y, ` ${it.key} `, it.disabled ? tk.disabled : tk.text3, fill)
    }
    hit(ctx, { x: r.x + 1, y, w: r.w - 2, h: 1 }, it.disabled ? undefined : it.on)
  })
}

export interface FaultProps {
  title: string
  help: string
  key: string
  color: "error" | "warn"
  state?: State
  onKey?: OnHit
}

/**
 * §11.4 Now Playing fault block: `✕` + title (H1 text), the help (text-2), the fix's keycap. The
 * title and help wrap (up to 2 and 3 lines) so the fix is never cut off. Rows used.
 */
export function faultBlock(ctx: Ctx, x: number, y: number, w: number, p: FaultProps): number {
  const { cv, tk } = ctx
  const color = p.state === "disabled" ? tk.disabled : p.color === "error" ? tk.error : tk.warn
  cv.put(x, y, "✕", color, tk.panel, BOLD)
  const title = wrap(p.title, Math.max(1, w - 2)).slice(0, 2)
  title.forEach((l, i) => cv.put(x + 2, y + i, ellipsize(l, w - 2), tk.text, tk.panel, BOLD))
  const help = wrap(p.help, Math.max(1, w)).slice(0, 3)
  help.forEach((l, i) => cv.put(x, y + title.length + i, ellipsize(l, w), tk.text2, tk.panel))
  const ky = y + title.length + help.length + 1
  keycap(ctx, x, ky, { key: p.key, on: p.onKey, state: p.state === "hover" ? "hover" : p.state === "active" ? "active" : "normal" })
  return ky - y + 1
}

/**
 * §11.4 a fault on one line (Mini, Micro): `✕ short · key` in the fault's color, the key a click
 * target. Width used.
 */
export function faultLine(ctx: Ctx, x: number, y: number, w: number, p: { short: string; key: string; color: "error" | "warn"; bg?: number; onKey?: OnHit }): number {
  const { cv, tk } = ctx
  const color = p.color === "error" ? tk.error : tk.warn
  const bg = p.bg ?? tk.panel
  if (w < 3) return 0
  const key = ` · ${p.key}`
  const short = ellipsize(p.short, Math.max(1, w - 2 - width(key)))
  let cx = cv.put(x, y, "✕ ", color, bg, BOLD)
  cx = cv.put(cx, y, short, color, bg, BOLD)
  const kx = cx
  cx = cv.put(cx, y, ellipsize(key, Math.max(0, x + w - cx)), color, bg)
  hit(ctx, { x: kx, y, w: cx - kx, h: 1 }, p.onKey)
  return cx - x
}

/** §11.5 empty state: one `text-2` line (centered), optional `text-3` hint under it. */
export function emptyState(ctx: Ctx, r: Rect, p: { text: string; hint?: string; state?: State }): void {
  const { cv, tk } = ctx
  const y = r.y + Math.max(0, Math.floor((r.h - (p.hint ? 2 : 1)) / 2))
  cv.put(r.x, y, padTo(p.text, r.w, "center"), p.state === "disabled" ? tk.disabled : tk.text2, tk.panel)
  if (p.hint && r.h > 1) cv.put(r.x, y + 1, padTo(p.hint, r.w, "center"), tk.text3, tk.panel)
}

/** An overlay's area: images drawn under it go (terminals would show them on top). */
export function overlayArea(ctx: Ctx, r: Rect): void {
  ctx.cv.coverImages(r)
}

/** A modal's backdrop: what's behind `r` dims (its images too), the panel stays bright. */
export function backdrop(ctx: Ctx, r: Rect): void {
  ctx.cv.backdrop(r, ctx.tk.bg, 0.6)
}

/**
 * A name to type (QA r3 flows H1, + Nueva playlist), styled as the §6.12 menus: a centered panel
 * with an accent frame and its title in the frame, the screen dimmed behind it; a raised field
 * (a rounded box on `raise`, a cell of padding, the caret in accent, the placeholder in text-3
 * until a key) and the keys under it as keycaps.
 */
export function promptPanel(ctx: Ctx, r: Rect, p: { title: string; icon?: string; value: string; placeholder: string; hints: { key: string; desc: string }[] }): void {
  const { cv, tk } = ctx
  backdrop(ctx, r)
  cv.coverImages(r)
  cv.fill(r.x, r.y, r.w, r.h, 0x20, tk.text, tk.panel)
  box(ctx, r, tk.accent, tk.panel)
  if (p.title) cv.put(r.x + 2, r.y, ` ${ellipsize(`${p.icon ? `${p.icon} ` : ""}${p.title}`, r.w - 6)} `, tk.accent, tk.panel, BOLD)
  if (r.h < 5 || r.w < 12) return
  // The field: 3 rows, 2 columns in from the frame.
  const f = { x: r.x + 2, y: r.y + 2, w: r.w - 4, h: 3 }
  cv.fill(f.x, f.y, f.w, f.h, 0x20, tk.text, tk.panel)
  cv.fill(f.x + 1, f.y + 1, f.w - 2, 1, 0x20, tk.text, tk.raise)
  box({ ...ctx, frames: "light" }, f, tk.accentDim, tk.panel)
  const tw = f.w - 5
  const x = f.x + 2
  const y = f.y + 1
  if (!p.value) {
    cv.put(x, y, "▏", tk.accent, tk.raise)
    cv.put(x + 1, y, ellipsize(p.placeholder, tw), tk.text3, tk.raise)
  } else {
    const shown = width(p.value) > tw ? `…${[...p.value].slice(-(tw - 1)).join("")}` : p.value
    const end = cv.put(x, y, shown, tk.text, tk.raise)
    cv.put(end, y, "▏", tk.accent, tk.raise, BOLD)
  }
  // The keys, as keycaps, under the field.
  if (r.h >= 8) {
    let kx = f.x
    for (const h of p.hints) {
      kx += keycap(ctx, kx, f.y + f.h + 1, { key: h.key }) + 1
      kx = cv.put(kx, f.y + f.h + 1, h.desc, tk.text2, tk.panel) + 3
    }
  }
}

/** One row of the Settings panel (§18). */
export interface SettingsItem {
  label: string
  kind: "choice" | "toggle" | "action" | "info" | "caption" | "input"
  /** Choice/toggle: selected. */
  on?: boolean
  /** A color swatch (presets). */
  swatch?: number
  /** A 6×3 preview of the cover in this image engine. */
  preview?: CellImage | null
  disabled?: boolean
}

export interface SettingsPanelProps {
  title: string
  /** The title's icon (§5: an icon, a space, then the H2 text), drawn in the title's color. */
  iconName?: IconName
  sections: string[]
  section: number
  items: SettingsItem[]
  item: number
  focus: "sections" | "items"
  hint?: string
  /** The items' first row scrolled to (§6.14); the panel keeps the selected item in view. */
  top?: number
  /** The wheel over the items. */
  onWheel?: (dir: number) => void
  onSection: (i: number) => OnHit
  onItem: (i: number) => OnHit
}

/**
 * Rows a Settings item takes: a cover preview 3, a long info row 2 (it wraps, QA r3 flows M5: the
 * font tip was cut), anything else 1.
 */
export const settingsItemRows = (it: SettingsItem, w = Infinity) => (it.preview !== undefined ? 3 : it.kind === "info" && width(it.label) > w ? 2 : 1)

/**
 * §18 Settings panel: a §6.12 frame titled `⚙ Ajustes`; the sections as vertical tabs on the left
 * (the current one `accent`, with a raise fill while they have the focus), the section's items on
 * the right: ● / ○ choices with swatches or cover previews, [✓] toggles, › actions, captions. The
 * items scroll (§6.14 bar at the right) when they don't fit: the selected one stays in view, and
 * the last choice shows what's after it (QA r3 flows M5 / visual M5: the contrast captions).
 * Returns the items' top row as drawn.
 */
export function settingsPanel(ctx: Ctx, r: Rect, p: SettingsPanelProps): number {
  const { cv, tk } = ctx
  cv.coverImages(r)
  cv.fill(r.x, r.y, r.w, r.h, 0x20, tk.text, tk.panel)
  box(ctx, r, tk.accent, tk.panel)
  // QA r3 visual M8: the icon in accent, 2 cells (a gear glyph overruns 1) and a blank cell after it.
  let tx = cv.put(r.x + 2, r.y, " ", tk.accent, tk.panel)
  if (p.iconName && r.w >= 16) {
    tx += pixelIcon(ctx, tx, r.y, { name: p.iconName, size: "sm", fg: tk.accent, bg: tk.panel })
    tx = cv.put(tx, r.y, " ", tk.accent, tk.panel)
  }
  tx = cv.put(tx, r.y, ellipsize(p.title, r.x + r.w - 4 - tx), tk.accent, tk.panel, BOLD)
  cv.put(tx, r.y, " ", tk.accent, tk.panel)
  const secW = Math.min(20, Math.max(12, Math.floor(r.w * 0.3)))
  const top = r.y + 2
  const bottom = r.y + r.h - (p.hint ? 2 : 1)
  // Sections.
  p.sections.forEach((name, i) => {
    const y = top + i
    if (y >= bottom) return
    const current = i === p.section
    const st = hov(ctx, { x: r.x + 1, y, w: secW, h: 1 }, current ? "active" : "normal")
    const fill = current && p.focus === "sections" ? tk.raise : st === "hover" ? tk.raise : tk.panel
    cv.fill(r.x + 1, y, secW, 1, 0x20, tk.text, fill)
    if (current) cv.put(r.x + 1, y, "▌", tk.accent, fill)
    cv.put(r.x + 3, y, ellipsize(name, secW - 3), current ? tk.accent : tk.text2, fill, current ? BOLD : 0)
    hit(ctx, { x: r.x + 1, y, w: secW, h: 1 }, p.onSection(i))
  })
  for (let y = r.y + 1; y < r.y + r.h - 1; y++) cv.cell(r.x + secW + 1, y, 0x2502, tk.rule, tk.panel)
  // Items: their rows, then the window of them that fits.
  const ix = r.x + secW + 3
  // The scrollbar a cell in from the border (as the keys overlay's), a cell after the items.
  const iw = r.x + r.w - 4 - ix
  const textW = (it: SettingsItem) => Math.max(1, iw - (it.kind === "info" ? 0 : 2))
  const rows = p.items.map((it) => settingsItemRows(it, textW(it)))
  const starts: number[] = []
  let total = 0
  for (const n of rows) {
    starts.push(total)
    total += n
  }
  const visible = Math.max(1, bottom - top)
  const span = Math.max(0, total - visible)
  let first = Math.max(0, Math.min(span, p.top ?? 0))
  const sel = p.items[p.item] ? p.item : -1
  if (sel >= 0 && p.focus === "items") {
    // The selected item in view; the last selectable one shows everything after it too.
    const lastPick = p.items.reduce((last, it, i) => (it.kind !== "info" && it.kind !== "caption" && !it.disabled ? i : last), -1)
    if (sel === lastPick) first = span
    else if (starts[sel]! < first) first = Math.max(0, starts[sel]! - (sel > 0 && p.items[sel - 1]!.kind === "caption" ? rows[sel - 1]! : 0))
    else if (starts[sel]! + rows[sel]! > first + visible) first = starts[sel]! + rows[sel]! - visible
  }
  first = Math.max(0, Math.min(span, first))
  if (p.onWheel) cv.hit(ix - 1, top, iw + 2, visible, () => undefined, false, undefined, p.onWheel)
  p.items.forEach((it, i) => {
    const n = rows[i]!
    const y = top + starts[i]! - first
    if (starts[i]! < first || y + n > bottom) return
    const sel = i === p.item && p.focus === "items"
    const interactive = it.kind !== "info" && it.kind !== "caption" && !it.disabled
    const st = interactive ? hov(ctx, { x: ix - 1, y, w: iw + 1, h: n }, sel ? "hover" : "normal") : "normal"
    const fill = st === "hover" ? tk.raise : tk.panel
    cv.fill(ix - 1, y, iw + 1, n, 0x20, tk.text, fill)
    if (sel) cv.put(ix - 1, y, "▌", tk.accent, fill)
    const fg = it.disabled ? tk.disabled : it.kind === "caption" ? tk.text3 : it.kind === "info" ? tk.text2 : it.on ? tk.accent : tk.text
    let cx = ix
    if (it.kind === "choice") cx = cv.put(cx, y, it.on ? "● " : "○ ", it.disabled ? tk.disabled : tk.accent, fill)
    else if (it.kind === "toggle") cx = cv.put(cx, y, it.on ? "[✓] " : "[ ] ", it.disabled ? tk.disabled : tk.accent, fill)
    else if (it.kind === "action") cx = cv.put(cx, y, "› ", it.disabled ? tk.disabled : tk.accent, fill)
    if (it.swatch !== undefined) {
      cv.put(cx, y, "██", it.swatch, fill)
      cx += 3
    }
    let right = ix + iw
    if (it.preview) {
      const pw = it.preview.w
      right -= pw + 1
      for (let py = 0; py < it.preview.h && py < 3; py++)
        for (let px = 0; px < pw; px++) {
          const k = py * it.preview.w + px
          cv.cell(right + 1 + px, y + py, it.preview.ch[k]!, it.preview.fg[k]!, it.preview.bg[k]!)
        }
    }
    const text = it.label + (it.kind === "input" ? "▏" : "")
    const at = it.on || it.kind === "caption" ? BOLD : 0
    if (it.kind === "info" && n === 2) {
      // A long info row wraps to two (the second cut only if it's longer still).
      const lines = wrap(text, Math.max(1, right - cx))
      cv.put(cx, y, ellipsize(lines[0] ?? "", Math.max(1, right - cx)), fg, fill, at)
      cv.put(cx, y + 1, ellipsize(lines.slice(1).join(" "), Math.max(1, right - cx)), fg, fill, at)
    } else cv.put(cx, y + (n > 1 ? 1 : 0), ellipsize(text, Math.max(1, right - cx)), fg, fill, at)
    if (interactive) hit(ctx, { x: ix - 1, y, w: iw + 1, h: n }, p.onItem(i))
  })
  scrollbar(ctx, r.x + r.w - 3, top, visible, { top: first, visible, total, focused: p.focus === "items" })
  if (p.hint) cv.put(r.x + 2, r.y + r.h - 2, ellipsize(p.hint, r.w - 4), tk.text3, tk.panel)
  return first
}
