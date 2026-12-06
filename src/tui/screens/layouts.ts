/**
 * The §8 layouts and the overlays (§11.2 keys, §6.12 menus, §6.11 toast, §8.8 fullscreen and
 * overlay visualizer, C15). Composition only: every cell comes from a component.
 */
import { helpGroups } from "../../actions/keys.ts"
import { clock, type StringId, t } from "../../i18n/index.ts"
import {
  bareIcon,
  bottomNav,
  miniSpectrum,
  toggleIcon,
  type Ctx,
  clear as clearRect,
  compactTabs,
  cover,
  frame,
  icon,
  keycap,
  label,
  menu,
  menuSize,
  separator,
  slider,
  toast,
  toastAlive,
  width,
} from "../../ui/components/index.ts"
import { coverImageRect } from "../../ui/components/cover.ts"
import { PRESETS } from "../../eq.ts"
import { contentPanel, eqPanel, hintFrame, hints, NAV, nowPlaying, progressBlock, rail, rowList, sidebar, status, transport, vizArea, vizPanel } from "./parts.ts"
import type { VM } from "./vm.ts"
import { hintBar } from "../../ui/components/keycap.ts"

const PRESET_NAMES = PRESETS.map((p) => p.name)

/** Draws the whole screen for the VM's layout. */
export function drawScreen(v: VM): void {
  clearRect(v.ctx, { x: 0, y: 0, w: v.W, h: v.H }, v.ctx.tk.bg)
  if (v.s.fullscreen && v.layout !== "none" && v.layout !== "nano" && v.layout !== "micro") return fullscreenViz(v)
  switch (v.layout) {
    case "desktop":
      desktop(v)
      break
    case "laptop":
      laptop(v)
      break
    case "tablet":
      tablet(v)
      break
    case "mobile":
      mobile(v)
      break
    case "mini":
      mini(v)
      break
    case "micro":
      micro(v)
      break
    case "nano":
      nano(v)
      break
    case "none":
      return
  }
  if (v.s.vizOverlay && !v.panel("visualizer") && v.layout !== "micro" && v.layout !== "nano") vizOverlay(v)
  overlay(v)
  toastLine(v)
}

/** §8.1 Desktop. */
function desktop(v: VM): void {
  const { W, H } = v
  status(v)
  separator(v.ctx, 0, 1, W, v.ctx.tk.bg)
  const hintsOn = v.panel("hints")
  const bottom = hintsOn ? H - 3 : H
  const top = 2
  const bodyH = bottom - top
  let x = 0
  if (v.panel("sidebar")) {
    sidebar(v, { x: 0, y: top, w: 24, h: bodyH })
    x = 25
  }
  const queueOn = v.panel("queue")
  const rightW = queueOn ? Math.round(W * 0.45) : 0
  const centerW = W - x - (queueOn ? rightW + 1 : 0)
  center(v, { x, y: top, w: centerW, h: bodyH }, [26, 13])
  if (queueOn) contentPanel(v, { x: W - rightW, y: top, w: rightW, h: bodyH }, { tabs: "all" })
  if (hintsOn) hintFrame(v, { x: 0, y: H - 3, w: W, h: 3 })
}

/** The center column: Now Playing over the visualizer and/or EQ frames. */
function center(v: VM, r: { x: number; y: number; w: number; h: number }, coverSize: [number, number]): void {
  const vizOn = v.panel("visualizer")
  const eqOn = v.panel("eq")
  const npH = Math.min(r.h, vizOn || eqOn ? Math.max(coverSize[1] + 15, Math.min(28, r.h - 8)) : r.h)
  npFrame(v, { x: r.x, y: r.y, w: r.w, h: npH }, coverSize)
  let y = r.y + npH
  const rest = r.h - npH
  if (rest < 5) return
  if (vizOn && eqOn) {
    const half = Math.floor(rest / 2)
    vizPanel(v, { x: r.x, y, w: r.w, h: half })
    eqPanel(v, { x: r.x, y: y + half, w: r.w, h: rest - half }, PRESET_NAMES)
  } else if (vizOn) vizPanel(v, { x: r.x, y, w: r.w, h: rest })
  else if (eqOn) eqPanel(v, { x: r.x, y, w: r.w, h: rest }, PRESET_NAMES)
  void y
}

function npFrame(v: VM, r: { x: number; y: number; w: number; h: number }, coverSize: [number, number]): void {
  const inner = frame(v.ctx, r, { title: t("np.title"), icon: icon(v.ctx, "nowPlaying"), state: v.focused("player") ? "hover" : "normal" })
  // The cover shrinks to what fits: 2 cols a row, the rest of the card under it.
  const room = inner.h - 9
  let [cw, ch] = coverSize
  if (ch > room) {
    ch = Math.max(4, room)
    cw = ch * 2
  }
  if (cw > inner.w - 20) {
    cw = Math.max(8, inner.w - 20)
    ch = Math.floor(cw / 2)
  }
  nowPlaying(v, { x: inner.x, y: inner.y + 1, w: inner.w, h: inner.h - 1 }, { cover: [cw, ch], waveform: inner.h - ch >= 12, album: true, buttons: "boxed", transport: true })
}

/** §8.2 Laptop: rail, Now Playing, the content frame with Cola · Explorar. */
function laptop(v: VM): void {
  const { W, H } = v
  status(v)
  separator(v.ctx, 0, 1, W, v.ctx.tk.bg)
  const hintsOn = v.panel("hints")
  const bottom = hintsOn ? H - 3 : H
  const top = 2
  let x = 0
  if (v.panel("sidebar")) {
    rail(v, { x: 0, y: top, w: 7, h: bottom - top })
    x = 8
  }
  const queueOn = v.panel("queue")
  const rightW = queueOn ? Math.max(40, W - x - 61) : 0
  center(v, { x, y: top, w: W - x - (queueOn ? rightW + 1 : 0), h: bottom - top }, [24, 12])
  if (queueOn) contentPanel(v, { x: W - rightW, y: top, w: rightW, h: bottom - top }, { tabs: "short" })
  if (hintsOn) hintFrame(v, { x: 0, y: H - 3, w: W, h: 3 })
}

/** §8.3 Tablet: compact tabs Ahora · Cola · Explorar; the selected one; the bottom nav. */
function tablet(v: VM): void {
  const { W, H } = v
  const s = v.s
  status(v)
  separator(v.ctx, 0, 1, W, v.ctx.tk.bg)
  const queued = Math.max(0, s.queue.length - Math.max(0, s.remote.index + 1))
  compactTabs(v.ctx, 1, 2, W - 2, [
    { label: t("tab.now"), icon: icon(v.ctx, "play"), state: s.tabletTab === "now" && s.view === "home" ? "active" : "normal", on: v.on.tabletTab("now") },
    { label: t("tab.queue", { n: queued }), icon: icon(v.ctx, "queue"), state: s.tabletTab === "queue" && s.view === "home" ? "active" : "normal", on: v.on.tabletTab("queue") },
    { label: t("tab.explore"), icon: icon(v.ctx, "explore"), state: s.tabletTab === "explore" && s.view === "home" ? "active" : "normal", on: v.on.tabletTab("explore") },
  ])
  const hintsOn = v.panel("hints")
  const navH = 3
  const bottom = H - navH - (hintsOn ? 1 : 0)
  const r = { x: 0, y: 3, w: W, h: bottom - 3 }
  if (s.view !== "home" || s.tabletTab !== "now") contentPanel(v, r, { tabs: "short" })
  else {
    const inner = frame(v.ctx, r, { state: v.focused("player") ? "hover" : "normal" })
    // §15.2 degrade: cover 20×10 → 16×8 → 12×6, then waveform, then album, then bare buttons.
    const avail = inner.h
    let cw = 20
    let ch = 10
    if (avail < ch + 7) [cw, ch] = [16, 8]
    if (avail < ch + 7) [cw, ch] = [12, 6]
    const wave = avail >= ch + 7 + 3 && avail >= 20
    const album = avail >= 13
    const buttons = avail >= 12 ? "boxed" : "bare"
    nowPlaying(v, { x: inner.x, y: inner.y + Math.max(0, Math.floor((avail - (ch + (wave ? 10 : 7))) / 2)), w: inner.w, h: inner.h }, { cover: [cw, ch], waveform: wave, album, buttons, transport: true })
    if (v.panel("visualizer") && avail - (ch + 10) >= 6) vizArea(v, { x: inner.x, y: inner.y + inner.h - (avail - ch - 10) + 1, w: inner.w, h: avail - ch - 11 })
  }
  if (hintsOn) hintBar(v.ctx, 1, H - navH - 1, W - 2, hints(v))
  bottomNav(
    v.ctx,
    0,
    H - navH,
    W,
    [...NAV.slice(0, 4).map((n) => ({ icon: icon(v.ctx, n.icon), label: t(n.label), state: (s.view === n.view ? "active" : "normal") as "active" | "normal", on: v.on.view(n.view) })), { icon: icon(v.ctx, "more"), label: t("nav.more"), on: v.on.act("windows") }],
    false,
  )
}

/** §8.4 Mobile: the centered player column, or a list view; icon-only bottom nav. */
function mobile(v: VM): void {
  const { W, H } = v
  const s = v.s
  status(v)
  const navH = 3
  const body = { x: 0, y: 1, w: W, h: H - 1 - navH }
  if (s.view !== "home") contentPanel(v, body, { tabs: "short" })
  else {
    const inner = frame(v.ctx, body, { state: v.focused("player") ? "hover" : "normal" })
    const tr = s.remote.track
    const free = inner.h - 8
    const ch = Math.max(3, Math.min(12, free, Math.floor((inner.w - 6) / 2)))
    const cw = ch * 2
    const cx = inner.x + Math.floor((inner.w - cw) / 2)
    let y = inner.y + Math.max(0, Math.floor((inner.h - ch - 8) / 2))
    const ir = coverImageRect({ x: 0, y: 0, w: cw, h: ch })
    cover(v.ctx, { x: cx, y, w: cw, h: ch }, { image: tr && !v.fault && tr.thumb ? v.cover(tr.thumb, ir.w, ir.h) : null, sharp: tr && !v.fault && tr.thumb ? v.sharp(tr.thumb, ir.w, ir.h) : null, state: tr && !v.fault ? "normal" : "disabled" })
    // ‹ › beside the cover: previous / next track.
    label(v.ctx, cx - 2, y + Math.floor(ch / 2), { level: "meta", text: "‹", w: 1, on: v.on.act("prev") })
    label(v.ctx, cx + cw + 1, y + Math.floor(ch / 2), { level: "meta", text: "›", w: 1, on: v.on.act("next") })
    y += ch + 1
    if (tr && !v.fault) {
      label(v.ctx, inner.x, y, { level: "h1", text: tr.title, w: inner.w, align: "center" })
      label(v.ctx, inner.x, y + 1, { level: "meta", text: tr.artists, w: inner.w, align: "center", on: v.on.artist(tr) })
    } else label(v.ctx, inner.x, y, { level: "h1", text: v.fault ? t(`fault.${v.fault.id}.title` as StringId) : t("np.nothing"), w: inner.w, align: "center" })
    progressBlock(v, inner.x, y + 2, inner.w)
    if (y + 7 <= inner.y + inner.h) transport(v, inner.x, y + 4, inner.w)
  }
  bottomNav(
    v.ctx,
    0,
    H - navH,
    W,
    NAV.map((n) => ({ icon: icon(v.ctx, n.icon), label: t(n.label), state: (s.view === n.view ? "active" : "normal") as "active" | "normal", on: v.on.view(n.view) })),
    true,
  )
}

/** The one-line state glyph: ▶ playing, ❚❚ paused, ■ stopped. */
const stateGlyph = (v: VM) => (!v.s.remote.track ? "■" : v.s.remote.paused ? icon(v.ctx, "pause") : icon(v.ctx, "play"))

/** §8.5 Mini (§15.3: 7 rows): title line, 6×3 cover + title/artist/time, progress, transport; extra rows: up next. */
function mini(v: VM): void {
  const { W, H } = v
  const tr = v.s.remote.track
  const r = { x: 0, y: 0, w: W, h: Math.min(H, 7) }
  const inner = frame(v.ctx, r, { title: v.fault ? t(`fault.${v.fault.id}.short` as StringId) : t("np.title"), icon: icon(v.ctx, "nowPlaying"), state: "hover" })
  const x = r.x + 2
  cover(v.ctx, { x, y: inner.y, w: 6, h: 3 }, { image: tr?.thumb ? v.cover(tr.thumb, 6, 3) : null, state: tr ? "normal" : "disabled" })
  const tx = x + 8
  const tw = r.w - tx - 2
  label(v.ctx, tx, inner.y, { level: "h1", text: `${tr?.by === "agent" ? "◆ " : ""}${tr?.title ?? t("np.nothing")}`, w: tw })
  label(v.ctx, tx, inner.y + 1, { level: "meta", text: tr?.artists ?? "", w: tw })
  label(v.ctx, tx, inner.y + 2, { level: "meta", text: tr ? `${clock(v.pos)} / ${clock(v.dur)}` : "", w: tw })
  slider(v.ctx, x, inner.y + 3, r.w - 4, { value: v.dur ? v.pos / v.dur : 0, state: tr ? "normal" : "disabled", on: v.on.seek({ x, y: inner.y + 3, w: r.w - 4, h: 1 }) })
  // The transport on one row: ⇄ ⏮ ▶ ⏭ ↻ (bare icons, the play state in accent).
  let bx = x + Math.max(0, Math.floor((r.w - 4 - 17) / 2))
  bx += toggleIcon(v.ctx, bx, inner.y + 4, { icon: icon(v.ctx, "shuffle"), state: v.s.remote.shuffle ? "active" : "normal", on: v.on.act("shuffle") })
  bx += bareIcon(v.ctx, bx, inner.y + 4, { icon: icon(v.ctx, "prev"), on: v.on.act("prev") })
  bx += bareIcon(v.ctx, bx, inner.y + 4, { icon: stateGlyph(v), state: tr && !v.s.remote.paused ? "active" : "normal", on: v.on.act("toggle") })
  bx += bareIcon(v.ctx, bx, inner.y + 4, { icon: icon(v.ctx, "next"), on: v.on.act("next") })
  toggleIcon(v.ctx, bx, inner.y + 4, { icon: icon(v.ctx, "repeat"), state: v.s.remote.repeat ? "active" : "normal", on: v.on.act("repeat") })
  if (H > 8) {
    const up = v.s.queue.slice(v.s.remote.index + 1)
    rowList(v, { x: 1, y: 7, w: W - 2, h: H - 7 }, "upnext", up.map((track) => ({ kind: "song" as const, track })), { tall: false, empty: t("empty.queue") })
  }
}

/** §8.6 Micro: one line by priority; more rows add next ▸, keycaps, a spectrum. */
function micro(v: VM): void {
  const { W, H } = v
  const tr = v.s.remote.track
  if (v.fault) {
    label(v.ctx, 0, 0, { level: "body", text: t("fault.line", { short: t(`fault.${v.fault.id}.short` as StringId), key: v.fault.key }), w: W, bg: v.ctx.tk.bg })
  } else {
    const el = clock(v.pos)
    const total = tr ? clock(v.dur) : ""
    const artist = tr?.artists.split(",")[0]?.trim() ?? ""
    const title = `${tr?.by === "agent" ? "◆ " : ""}${tr?.title ?? t("np.nothing")}`
    let x = 0
    x += label(v.ctx, x, 0, { level: "body", text: `${stateGlyph(v)} `, w: 3, bg: v.ctx.tk.bg })
    x += label(v.ctx, x, 0, { level: "meta", text: `${el} `, w: el.length + 1, bg: v.ctx.tk.bg })
    const rest = W - x
    const barW = rest >= 40 ? 6 : 0
    const artistW = rest >= 30 && artist ? Math.min(width(artist), 14) + 1 : 0
    const totalW = rest >= 20 && total ? total.length + 1 : 0
    const titleW = Math.max(1, rest - barW - artistW - totalW - (barW ? 2 : 0))
    x += label(v.ctx, x, 0, { level: "h1", text: title, w: titleW, bg: v.ctx.tk.bg }) + 1
    if (barW) {
      slider(v.ctx, x, 0, barW, { value: v.dur ? v.pos / v.dur : 0, state: tr ? "normal" : "disabled" })
      x += barW + 1
    }
    if (artistW) x += label(v.ctx, x, 0, { level: "meta", text: artist, w: artistW - 1, bg: v.ctx.tk.bg }) + 1
    if (totalW) label(v.ctx, W - total.length, 0, { level: "meta", text: total, w: total.length, bg: v.ctx.tk.bg })
  }
  if (H >= 2) {
    const next = v.s.queue[v.s.remote.index + 1]
    label(v.ctx, 0, 1, { level: "meta", text: next ? `${t("micro.next")} ▸ ${next.title}` : "", w: W, bg: v.ctx.tk.bg })
  }
  if (H >= 3) hintBar(v.ctx, 0, 2, W, [{ key: t("key.space"), desc: t("key.playPause") }, { key: "← →", desc: t("key.prevNext") }, { key: "?", desc: t("key.help") }], 1, v.ctx.tk.bg)
  if (H >= 4) {
    miniSpectrum(v.ctx, 0, 3, W, { bands: v.vis.mini })
  }
}

/** §8.7 Nano: `▶ 1:23 ♪`, centered. */
function nano(v: VM): void {
  const text = v.fault ? `✕ ${v.fault.key}` : `${stateGlyph(v)} ${clock(v.pos)} ♪`
  label(v.ctx, 0, 0, { level: "body", text, w: v.W, align: "center", bg: v.ctx.tk.bg })
}

/** §8.8 F: the visualizer fills the screen; C15: a 4 s info row on entering, track change and toasts. */
function fullscreenViz(v: VM): void {
  const r = { x: 0, y: 0, w: v.W, h: v.H }
  const inner = frame(v.ctx, r, { title: t(["viz.terrain", "viz.spectrum", "viz.waves", "viz.scope"][v.s.viz] as StringId), state: "hover" })
  const showInfo = v.s.toast ? toastAlive(v.ctx.now - v.s.toast.at, v.s.toast.ttl) : false
  vizArea(v, { x: inner.x, y: inner.y, w: inner.w, h: inner.h - (showInfo ? 1 : 0) })
  if (showInfo) infoRow(v, inner.x, inner.y + inner.h - 1, inner.w)
}

/** C15's row: ▶ title — artist, the time right-aligned. */
function infoRow(v: VM, x: number, y: number, w: number): void {
  const tr = v.s.remote.track
  if (!tr) return
  const time = `${clock(v.pos)} / ${clock(v.dur)}`
  const used = label(v.ctx, x, y, { level: "h1", text: `▶ ${tr.title}`, w: Math.max(1, w - time.length - 2) })
  label(v.ctx, x + used, y, { level: "meta", text: ` — ${tr.artists}`, w: Math.max(0, w - used - time.length - 2) })
  label(v.ctx, x + w - time.length, y, { level: "meta", text: time, w: time.length })
}

/** V: the visualizer over the middle of the screen. */
function vizOverlay(v: VM): void {
  const w = Math.min(v.W - 4, 80)
  const h = Math.min(v.H - 4, 18)
  if (w < 20 || h < 6) return
  vizPanel(v, { x: Math.floor((v.W - w) / 2), y: Math.floor((v.H - h) / 2), w, h })
}

/** The open overlay: §11.2 keys or a §6.12 menu. */
function overlay(v: VM): void {
  const o = v.s.overlay
  if (!o) return
  if (o.kind === "menu") {
    const items = o.items.map((it, i) => ({ label: it.label, key: it.key, separator: it.separator, disabled: it.disabled, on: v.on.menuItem(i) }))
    const size = menuSize(items, o.title)
    const w = Math.min(size.w, v.W)
    const h = Math.min(size.h, v.H)
    const x = Math.max(0, Math.min(o.x, v.W - w))
    const y = Math.max(0, Math.min(o.y, v.H - h))
    menu(v.ctx, { x, y, w, h }, items, { selected: o.selected, title: o.title })
    return
  }
  helpOverlay(v)
}

/** §11.2 keys overlay: up to 76×22, four groups side by side (stacked when narrow). */
function helpOverlay(v: VM): void {
  const small = v.W < 76 || v.H < 22 || v.layout === "mobile" || v.layout === "mini" || v.layout === "micro"
  const w = small ? v.W : 76
  const h = small ? v.H : Math.min(v.H, 22)
  const r = { x: Math.floor((v.W - w) / 2), y: Math.floor((v.H - h) / 2), w, h }
  const inner = frame(v.ctx, r, { title: t("help.title"), icon: "?", state: "hover" })
  const groups = helpGroups()
  // The focused area's group first.
  const first = v.s.focus === "list" ? (v.focusedList() === "queue" ? "queue" : "browse") : v.s.focus === "viz" ? "view" : "playback"
  groups.sort((a, b) => (a.group === first ? -1 : b.group === first ? 1 : 0))
  const cols = inner.w >= 60 ? 2 : 1
  const colW = Math.floor(inner.w / cols)
  const keyW = 14
  let col = 0
  let y = inner.y
  for (const g of groups) {
    // A group starts in the next column when it wouldn't fit this one.
    if (y > inner.y && y + 1 + g.rows.length > inner.y + inner.h && col + 1 < cols) {
      col++
      y = inner.y
    }
    const x = inner.x + col * colW
    if (y >= inner.y + inner.h) break
    label(v.ctx, x, y, { level: "h2", text: g.title, w: colW - 1 })
    y++
    for (const row of g.rows) {
      if (y >= inner.y + inner.h) break
      keycap(v.ctx, x, y, { key: row.key.length > keyW - 2 ? row.key.slice(0, keyW - 2) : row.key })
      label(v.ctx, x + keyW, y, { level: "meta", text: row.label, w: colW - keyW - 1 })
      y++
    }
    y++
  }
}

/** §6.11 the toast: bottom-right above the hint bar, or on the status bar in small layouts. */
function toastLine(v: VM): void {
  const tt = v.s.toast
  if (!tt || v.s.fullscreen) return
  const age = v.ctx.now - tt.at
  if (!toastAlive(age, tt.ttl)) return
  const y = v.layout === "desktop" || v.layout === "laptop" ? (v.panel("hints") ? v.H - 4 : v.H - 2) : v.layout === "tablet" ? v.H - 4 : 0
  const maxW = v.layout === "micro" || v.layout === "nano" || v.layout === "mini" || v.layout === "mobile" ? v.W : Math.min(v.W - 2, 70)
  toast(v.ctx, v.W - 2, y, maxW, { text: tt.text, kind: tt.kind, age, ttl: tt.ttl })
}

export type { Ctx }
