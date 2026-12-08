/**
 * Sign in with your browser (docs/qa-round/login-picker.md §2): one §6.12 frame whose body is the
 * profile list, a confirmation, a busy line or a result. The screen builds the view (strings in the
 * UI's language); this draws it.
 */
import { wrap } from "tui"
import { BOLD, box, type Ctx, ellipsize, hit, hline, type OnHit, type Rect, width } from "./core.ts"
import { pill } from "./buttons.ts"
import { keycap } from "./keycap.ts"
import { scrollbar } from "./list.ts"
import { searchInput } from "./search.ts"

export interface LoginRow {
  /** The browser's color (its dot); the row's text dims when `disabled`. */
  dot: number
  browser: string
  profile: string
  tag?: string
  tagTone?: "accent" | "muted" | "warn"
  disabled?: boolean
  on?: OnHit
}

export interface LoginFixed {
  icon: string
  label: string
  on?: OnHit
}

export interface LoginList {
  kind: "list"
  /** The search field (6+ profiles); absent with fewer. */
  search?: { value: string; placeholder: string; focused: boolean; lastKey?: number }
  rows: LoginRow[]
  /** Rows the list keeps room for while a search narrows it (the panel doesn't jump as you type). */
  slots?: number
  /** Where the rows would be when there are none: [what, help] (nothing found) or [No matches]. */
  empty?: string[]
  fixed: LoginFixed[]
  /** Index over rows then fixed entries; -1 none. */
  selected: number
  /** The first profile row shown. */
  top: number
  notes: { text: string; tone: "muted" | "warn" }[]
  /** The keycaps row; `drop`: which go first when it doesn't fit (higher first; 0/absent never). */
  keys: { key: string; desc: string; drop?: number }[]
}

export interface LoginText {
  kind: "text"
  heading?: { text: string; tone: "warn" | "error" }
  /** The lead paragraph; `strong` (the source) is drawn in accent bold where it appears. */
  lead?: { text: string; strong?: string }
  paras?: string[]
  bullets?: string[]
  os?: string
  pills: string[]
  /** The focused pill. */
  focus: number
  /** In place of the pills: a spinner line (reading, waiting), and the pills after it (Cancel). */
  busy?: string
  busyPills?: string[]
  spin?: number
  onPill?: (i: number) => OnHit
}

export interface LoginBusy {
  kind: "busy"
  text: string
  spin: number
}

/** A path to type (From file…): the field, then its keys. */
export interface LoginPrompt {
  kind: "prompt"
  value: string
  placeholder: string
  keys: { key: string; desc: string }[]
}

export interface LoginView {
  title: string
  body: LoginList | LoginText | LoginBusy | LoginPrompt
}

const SPINNER = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"
export const spinnerFrame = (now: number) => [...SPINNER][Math.floor(now / 100) % 10]!
/** Profile rows shown before the list scrolls. */
export const LOGIN_VISIBLE_ROWS = 8

/**
 * The panel on a W×H screen: 64 wide (the whole width under 66 columns), as tall as its content,
 * at most 24 rows (Settings' footprint) and the screen, centered.
 */
export function loginPanelRect(view: LoginView, W: number, H: number): Rect {
  const w = W < 66 ? W : 64
  const h = Math.min(24, H, bodyRows(view.body, w - 4) + 2)
  return { x: Math.floor((W - w) / 2), y: Math.floor((H - h) / 2), w, h }
}

const wrapped = (s: string, w: number) => (s ? wrap(s, Math.max(1, w)) : [])

/** Rows a body takes inside the frame (blank rows around it included). */
function bodyRows(b: LoginView["body"], iw: number): number {
  if (b.kind === "busy") return 3
  if (b.kind === "prompt") return 1 + 3 + 1 + 1 + 1
  if (b.kind === "list") {
    const rows = Math.max(Math.min(LOGIN_VISIBLE_ROWS, b.slots ?? 0), b.rows.length ? Math.min(LOGIN_VISIBLE_ROWS, b.rows.length) : (b.empty?.length ?? 1))
    const notes = b.notes.reduce((n, x) => n + Math.min(2, wrapped(x.text, iw - 3).length), 0)
    return 1 + (b.search ? 4 : 0) + rows + 1 + b.fixed.length + 1 + notes + 1 + 1 + 1
  }
  let n = 1
  if (b.heading) n += wrapped(b.heading.text, iw - 2).length + 1
  if (b.lead) n += wrapped(b.lead.text, iw).length + 1
  for (const p of b.paras ?? []) n += wrapped(p, iw).length + 1
  if (b.bullets?.length) n += b.bullets.reduce((k, x) => k + wrapped(x, iw - 2).length, 0) + 1
  if (b.os) n += wrapped(b.os, iw - 2).length + 1
  // The busy line gets a row of its own when pills (Cancel) go under it.
  if (b.busy && b.busyPills?.length) n += 2
  return n + 1 + 1
}

/** Draws the panel in `r` (the backdrop is the screen's). */
export function loginPanel(ctx: Ctx, r: Rect, view: LoginView): void {
  const { cv, tk } = ctx
  cv.coverImages(r)
  cv.fill(r.x, r.y, r.w, r.h, 0x20, tk.text, tk.panel)
  box(ctx, r, tk.accent, tk.panel)
  cv.put(r.x + 2, r.y, ` ${ellipsize(view.title, r.w - 6)} `, tk.accent, tk.panel, BOLD)
  const x = r.x + 2
  const iw = r.w - 4
  const bottom = r.y + r.h - 1
  const b = view.body
  if (b.kind === "busy") {
    cv.put(x, r.y + 2, spinnerFrame(b.spin), tk.accent, tk.panel)
    cv.put(x + 2, r.y + 2, ellipsize(b.text, iw - 2), tk.text2, tk.panel)
    return
  }
  if (b.kind === "list") return listBody(ctx, r, b)
  if (b.kind === "prompt") {
    searchInput(ctx, x, r.y + 2, iw, { value: b.value, placeholder: b.placeholder, icon: "≡", state: "hover" })
    let kx = x
    for (const k of b.keys) {
      kx += keycap(ctx, kx, r.y + 6, { key: k.key }) + 1
      kx = cv.put(kx, r.y + 6, k.desc, tk.text2, tk.panel) + 3
    }
    return
  }
  let y = r.y + 2
  // On a screen too short for it all, the text stops a row above the pills (never under them).
  const textEnd = bottom - 2 - (b.busy && b.busyPills?.length ? 2 : 0)
  const line = (s: string, cx: number, fg: number, attr = 0) => {
    if (y < textEnd) cv.put(cx, y, s, fg, tk.panel, attr)
    y++
  }
  if (b.heading) {
    const fg = b.heading.tone === "error" ? tk.error : tk.accent
    const mark = b.heading.tone === "error" ? "✕" : "!"
    wrapped(b.heading.text, iw - 2).forEach((s, i) => line(`${i ? " " : mark} ${s}`, x, fg, BOLD))
    y++
  }
  if (b.lead) {
    for (const s of wrapped(b.lead.text, iw)) {
      if (y < textEnd) strongLine(ctx, x, y, s, b.lead.strong)
      y++
    }
    y++
  }
  for (const p of b.paras ?? []) {
    for (const s of wrapped(p, iw)) line(s, x, tk.text2)
    y++
  }
  if (b.bullets?.length) {
    for (const bullet of b.bullets) wrapped(bullet, iw - 2).forEach((s, i) => line(`${i ? " " : "•"} ${s}`, x, tk.text2))
    y++
  }
  if (b.os) {
    wrapped(b.os, iw - 2).forEach((s, i) => {
      if (y < textEnd && !i) cv.put(x, y, "!", tk.accent, tk.panel, BOLD)
      line(s, x + 2, tk.text)
    })
    y++
  }
  // The pills (or the busy line and its pills) on the last row before the bottom padding.
  const pills = b.busy ? (b.busyPills ?? []) : b.pills
  let py = Math.min(y, bottom - 1 - (b.busy && pills.length ? 2 : 0))
  let px = x
  if (b.busy) {
    cv.put(px, py, spinnerFrame(b.spin ?? 0), tk.accent, tk.panel)
    cv.put(px + 2, py, ellipsize(b.busy, iw - 2), tk.text2, tk.panel)
    py += 2
    pills.forEach((p, i) => (px += pill(ctx, px, py, { label: p, state: "active", on: b.onPill?.(i) }) + 2))
    return
  }
  b.pills.forEach((p, i) => {
    px += pill(ctx, px, py, { label: p, state: i === b.focus ? "active" : "normal", on: b.onPill?.(i) }) + 2
  })
}

/** A line with `strong` (when it's on this line, whole) in accent bold, the rest in text. */
function strongLine(ctx: Ctx, x: number, y: number, s: string, strong?: string): void {
  const { cv, tk } = ctx
  const at = strong ? s.indexOf(strong) : -1
  if (at < 0) {
    cv.put(x, y, s, tk.text, tk.panel)
    return
  }
  let cx = cv.put(x, y, s.slice(0, at), tk.text, tk.panel)
  cx = cv.put(cx, y, strong!, tk.accent, tk.panel, BOLD)
  cv.put(cx, y, s.slice(at + strong!.length), tk.text, tk.panel)
}

function listBody(ctx: Ctx, r: Rect, b: LoginList): void {
  const { cv, tk } = ctx
  const x = r.x + 2
  const iw = r.w - 4
  const bottom = r.y + r.h - 1
  let y = r.y + 2
  if (b.search) {
    searchInput(ctx, x, y, iw, { value: b.search.value, placeholder: b.search.placeholder, icon: "⌕", state: b.search.focused ? "hover" : "normal", lastKey: b.search.lastKey })
    y += 4
  }
  // Rows below the list: the rule, fixed entries, the rule, notes, a blank, the keys.
  const notes = b.notes.flatMap((n) => wrapped(n.text, iw - 3).slice(0, 2).map((s, i) => ({ s, i, tone: n.tone })))
  const below = 1 + b.fixed.length + 1 + notes.length + 1 + 1 + 1
  const visible = Math.max(1, Math.min(LOGIN_VISIBLE_ROWS, bottom - below - y))
  const rowW = iw - (b.rows.length > visible ? 2 : 0)
  const bw = Math.max(0, ...b.rows.map((row) => width(row.browser)))
  if (b.rows.length) {
    const top = Math.max(0, Math.min(b.top, b.rows.length - visible))
    for (let i = 0; i < visible && top + i < b.rows.length; i++) drawRow(ctx, r.x + 1, y + i, rowW + 1, bw, b.rows[top + i]!, top + i === b.selected)
    scrollbar(ctx, x + iw - 1, y, visible, { top, visible, total: b.rows.length, focused: true })
    y += Math.max(Math.min(visible, b.rows.length), Math.min(visible, b.slots ?? 0))
  } else {
    const lines = b.empty ?? []
    lines.forEach((s, i) => cv.put(x, y + i, ellipsize(s, iw), i === 0 && lines.length > 1 ? tk.text : i === 0 ? tk.text3 : tk.text2, tk.panel))
    y += Math.max(1, lines.length, Math.min(visible, b.slots ?? 0))
  }
  hline(ctx, x, y++, iw, 0x2500, tk.rule, tk.panel)
  b.fixed.forEach((f, i) => {
    const sel = b.rows.length + i === b.selected
    const fill = sel ? tk.activeFill : tk.panel
    cv.fill(r.x + 1, y, iw + 1, 1, 0x20, tk.text, fill)
    if (sel) cv.put(r.x + 1, y, "▌", tk.accent, fill)
    cv.put(x, y, f.icon, tk.accent, fill)
    cv.put(x + 3, y, ellipsize(f.label, iw - 3), sel ? tk.accent : tk.text, fill, sel ? BOLD : 0)
    hit(ctx, { x: r.x + 1, y, w: iw + 1, h: 1 }, f.on)
    y++
  })
  hline(ctx, x, y++, iw, 0x2500, tk.rule, tk.panel)
  for (const n of notes) {
    // Red is for errors only: a note that matters is text with an accent mark (in Ámbar the warn
    // token is a pink that reads as red, C13).
    if (n.i === 0) cv.put(x, y, n.tone === "warn" ? "!" : "i", n.tone === "warn" ? tk.accent : tk.text3, tk.panel)
    cv.put(x + 3, y, n.s, n.tone === "warn" ? tk.text : tk.text3, tk.panel)
    y++
  }
  y++
  // Keys that don't fit go, the highest `drop` first (Rescan before the arrows; never Enter or Esc).
  const keyW = (k: LoginList["keys"][number]) => width(k.key) + 2 + 1 + width(k.desc)
  let keys = b.keys
  while (keys.length > 1 && keys.reduce((n, k) => n + keyW(k), 0) + 3 * (keys.length - 1) > iw) {
    const worst = keys.reduce((a, k) => ((k.drop ?? 0) > (a.drop ?? 0) ? k : a), keys[0]!)
    if (!worst.drop) break
    keys = keys.filter((k) => k !== worst)
  }
  let kx = x
  for (const k of keys) {
    kx += keycap(ctx, kx, y, { key: k.key }) + 1
    kx = cv.put(kx, y, k.desc, tk.text2, tk.panel) + 3
  }
}

/** A profile row: bar · dot · browser (padded) · profile · tag at the right. */
function drawRow(ctx: Ctx, x0: number, y: number, w: number, bw: number, row: LoginRow, sel: boolean): void {
  const { cv, tk } = ctx
  const fill = sel && !row.disabled ? tk.activeFill : tk.panel
  cv.fill(x0, y, w, 1, 0x20, tk.text, fill)
  if (sel && !row.disabled) cv.put(x0, y, "▌", tk.accent, fill)
  const dim = row.disabled ? tk.disabled : null
  cv.put(x0 + 1, y, "●", dim ?? row.dot, fill)
  const tagFg = row.tagTone === "warn" ? tk.text2 : row.tagTone === "accent" ? tk.accentDim : tk.text3
  const tagW = row.tag ? width(row.tag) : 0
  const right = x0 + w - 1
  if (row.tag) cv.put(right - tagW, y, row.tag, tagFg, fill)
  const bx = x0 + 4
  const attr = sel && !row.disabled ? BOLD : 0
  cv.put(bx, y, row.browser, dim ?? (sel ? tk.accent : tk.text), fill, attr)
  const px = bx + bw + 2
  cv.put(px, y, ellipsize(row.profile, Math.max(1, right - px - (tagW ? tagW + 2 : 0))), dim ?? (sel ? tk.accent : tk.text2), fill, attr)
  hit(ctx, { x: x0, y, w, h: 1 }, row.disabled ? undefined : row.on)
}
