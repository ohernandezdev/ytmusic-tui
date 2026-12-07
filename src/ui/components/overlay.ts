/** §6.11 toast, §6.12 menu, §11.4 fault block, §11.5 empty states. */
import { wrap } from "tui"
import type { CellImage } from "../image.ts"
import { BOLD, box, type Ctx, ellipsize, hit, hline, hov, type OnHit, padTo, type Rect, type State, width } from "./core.ts"
import { keycap, keycapWidth } from "./keycap.ts"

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

/** The size a menu needs. */
export function menuSize(items: MenuItem[], title?: string): { w: number; h: number } {
  let w = title ? width(title) + 6 : 10
  for (const it of items) if (!it.separator) w = Math.max(w, (it.icon ? width(it.icon) + 1 : 0) + width(it.label) + (it.key ? keycapWidth(it.key) + 3 : 0) + 6)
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
    if (it.icon) cx = cv.put(cx, y, it.icon + " ", it.disabled ? tk.disabled : tk.accent, fill)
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
  sections: string[]
  section: number
  items: SettingsItem[]
  item: number
  focus: "sections" | "items"
  hint?: string
  onSection: (i: number) => OnHit
  onItem: (i: number) => OnHit
}

/** Rows a Settings item takes (a cover preview takes 3). */
export const settingsItemRows = (it: SettingsItem) => (it.preview !== undefined ? 3 : 1)

/**
 * §18 Settings panel: a §6.12 frame titled `⚙ Ajustes`; the sections as vertical tabs on the left
 * (the current one `accent`, with a raise fill while they have the focus), the section's items on
 * the right: ● / ○ choices with swatches or cover previews, [✓] toggles, › actions, captions.
 */
export function settingsPanel(ctx: Ctx, r: Rect, p: SettingsPanelProps): void {
  const { cv, tk } = ctx
  cv.coverImages(r)
  cv.fill(r.x, r.y, r.w, r.h, 0x20, tk.text, tk.panel)
  box(ctx, r, tk.accent, tk.panel)
  cv.put(r.x + 2, r.y, ` ${ellipsize(p.title, r.w - 6)} `, tk.accent, tk.panel, BOLD)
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
  // Items.
  const ix = r.x + secW + 3
  const iw = r.x + r.w - 2 - ix
  let y = top
  p.items.forEach((it, i) => {
    const rows = settingsItemRows(it)
    if (y + rows > bottom) return
    const sel = i === p.item && p.focus === "items"
    const interactive = it.kind !== "info" && it.kind !== "caption" && !it.disabled
    const st = interactive ? hov(ctx, { x: ix - 1, y, w: iw + 1, h: rows }, sel ? "hover" : "normal") : "normal"
    const fill = st === "hover" ? tk.raise : tk.panel
    cv.fill(ix - 1, y, iw + 1, rows, 0x20, tk.text, fill)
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
    cv.put(cx, y + (rows > 1 ? 1 : 0), ellipsize(it.label + (it.kind === "input" ? "▏" : ""), Math.max(1, right - cx)), fg, fill, it.on || it.kind === "caption" ? BOLD : 0)
    if (interactive) hit(ctx, { x: ix - 1, y, w: iw + 1, h: rows }, p.onItem(i))
    y += rows
  })
  if (p.hint) cv.put(r.x + 2, r.y + r.h - 2, ellipsize(p.hint, r.w - 4), tk.text3, tk.panel)
}
