/**
 * The §8 layouts and the overlays (§11.2 keys, §6.12 menus, §6.11 toast, §8.8 fullscreen and
 * overlay visualizer, C15). Composition only: every cell comes from a component.
 */
import { helpGroups } from "../../actions/keys.ts"
import { clock, type StringId, t } from "../../i18n/index.ts"
import {
  bareIcon,
  region,
  scrollbar,
  bottomNav,
  navLine,
  miniSpectrum,
  toggleIcon,
  type Ctx,
  clear as clearRect,
  compactTabs,
  tallTabs,
  agentTag,
  cover,
  faultBlock,
  faultLine,
  frame,
  icon,
  keycap,
  label,
  menu,
  menuSize,
  overlayArea,
  promptPanel,
  backdrop,
  separator,
  settingsPanel,
  shellFrame,
  slider,
  toast,
  toastAlive,
  width,
  ellipsize,
  mark,
} from "../../ui/components/index.ts"
import { wrap } from "tui"
import { coverImageRect } from "../../ui/components/cover.ts"
import { PRESETS } from "../../eq.ts"
import { mobilePlan } from "./parts.ts"
import { cardRows, contentPanel, panelHeader, mobileCard, tabletCard, eqPanel, faultHelp, fitCard, hintFrame, hints, localReason, NAV, nowPlaying, progressBlock, rail, rowList, sidebar, status, transport, vizArea, vizPanel } from "./parts.ts"
import type { VM } from "./vm.ts"
import { hintBar } from "../../ui/components/keycap.ts"
import { arcadeArea } from "../../ui/components/arcade.ts"
import { digitsSheet } from "./digits.ts"
import { loginPanel, loginPanelRect } from "../../ui/components/login.ts"
import { keycapsSheet } from "./keycaps.ts"

const PRESET_NAMES = PRESETS.map((p) => p.name)

/** Draws the whole screen for the VM's layout. */
export function drawScreen(v: VM): void {
  clearRect(v.ctx, { x: 0, y: 0, w: v.W, h: v.H }, v.ctx.tk.bg)
  if (v.keycaps) return keycapsSheet(v, v.keycaps)
  if (v.digits) return digitsSheet(v, v.digits)
  if (v.arcade) {
    // The Arcade takes the screen: the shell and the status bar, the game inside.
    const roomy = v.layout === "desktop" || v.layout === "laptop" || v.layout === "tablet" || v.layout === "mobile"
    arcadeArea(v.ctx, roomy ? shell(v, 0, true) : { x: 0, y: 0, w: v.W, h: v.H }, v.arcade)
    overlay(v)
    toastLine(v)
    return
  }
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
  loginOverlay(v)
  toastLine(v)
}

/** Sign in with your browser (docs/qa-round/login-picker.md §2): over everything, the screen dimmed. */
function loginOverlay(v: VM): void {
  if (!v.login) return
  const small = v.W < 66 || v.H < 26 || v.layout === "mobile" || v.layout === "mini"
  const r = loginPanelRect(v.login, v.W, v.H, small)
  if (!small) backdrop(v.ctx, r)
  mark(v.ctx, "login", r)
  loginPanel(v.ctx, r, v.login)
}

/**
 * FIDELITY-SPEC §1: the window shell (a rounded frame around everything), the status bar on its
 * first row with a rule under it; what's inside starts at row 3, a column in from each side. The
 * area left for the panels.
 */
/** Where the status bar's right part starts on this frame (the toast stays left of it). */
let statusRight = 0

function shell(v: VM, bottomRows: number, surface = false): { x: number; y: number; w: number; h: number } {
  const { W, H } = v
  shellFrame(v.ctx, { x: 0, y: 0, w: W, h: H }, surface)
  statusRight = status(v, 1, 2, W - 4)
  separator(v.ctx, 1, 2, W - 2, v.ctx.tk.bg)
  return { x: 2, y: 3, w: W - 4, h: H - 4 - bottomRows }
}

/** §8.1 Desktop, at the reference's proportions: sidebar 14.5 %, Now Playing 33 %, the queue the rest. */
function desktop(v: VM): void {
  const { W, H } = v
  const hintsOn = v.panel("hints")
  // E17: the keycap panel takes 5 rows where there's height for it.
  const hintH = H >= 40 ? 5 : 3
  const area = shell(v, hintsOn ? hintH : 0)
  const top = area.y
  const bodyH = area.h
  let x = area.x
  const right = area.x + area.w
  if (v.panel("sidebar")) {
    const sw = Math.max(24, Math.min(36, Math.round(W * 0.155)))
    sidebar(v, { x, y: top, w: sw, h: bodyH })
    x += sw + 1
  }
  const queueOn = v.panel("queue")
  // §18 wide terminals: past 160 columns the extra width goes to Now Playing first, until its
  // cover reaches 40×20 (a 102-column panel), then to the queue (QA r3 Now Playing M10: at 250×80
  // the queue took it all and the cover stayed 32×16).
  const base = Math.max(44, Math.round(W * 0.33))
  const centerW = queueOn ? Math.max(base, Math.min(WIDE_NP, base + Math.max(0, W - 160))) : right - x
  // §18 wide terminals: the cover grows with the column (40 % of it, up to 40×20).
  const cw = Math.max(12, Math.min(40, Math.round(((centerW - 2) * 0.4) / 2) * 2))
  center(v, { x, y: top, w: centerW, h: bodyH }, [cw, cw / 2])
  if (queueOn) contentPanel(v, { x: x + centerW + 1, y: top, w: right - (x + centerW + 1), h: bodyH }, { tabs: "all" })
  if (hintsOn) hintFrame(v, { x: area.x, y: H - 1 - hintH, w: area.w, h: hintH })
}

/** The Now Playing column that holds a 40×20 cover (40 % of its inside). */
const WIDE_NP = 102

/** Rows the visualizer frame needs for ≥ 6 rows of picture (frame 2 + tabs 3), and the EQ's. */
const VIZ_MIN = 11
const EQ_MIN = 8

/** The center column: Now Playing over the visualizer and/or EQ frames. */
function center(v: VM, r: { x: number; y: number; w: number; h: number }, coverSize: [number, number], packed = false): void {
  const vizOn = v.panel("visualizer")
  const eqOn = v.panel("eq")
  const below = (vizOn ? VIZ_MIN : 0) + (eqOn ? EQ_MIN : 0)
  // §8.1: Now Playing is 28 rows when the frames under it keep their minimum (more for a §18 wide
  // cover); it shrinks (the card degrades with it) before they lose theirs, and takes the whole
  // column when they're off.
  const want = Math.max(28, cardRows(fitCard(Infinity, coversFor(coverSize, r.w - 2), true)) + 3)
  const npH = below ? Math.max(Math.min(want, r.h - below), Math.min(r.h, 13)) : r.h
  npFrame(v, { x: r.x, y: r.y, w: r.w, h: npH }, coverSize, packed)
  const y = r.y + npH
  const rest = r.h - npH
  if (rest < 5) return
  if (vizOn && eqOn) {
    const half = Math.max(VIZ_MIN, rest - EQ_MIN)
    vizPanel(v, { x: r.x, y, w: r.w, h: Math.min(rest, half) })
    if (rest - half >= 5) eqPanel(v, { x: r.x, y: y + half, w: r.w, h: rest - half }, PRESET_NAMES)
  } else if (vizOn) vizPanel(v, { x: r.x, y, w: r.w, h: rest })
  else if (eqOn) eqPanel(v, { x: r.x, y, w: r.w, h: rest }, PRESET_NAMES)
}

/** The cover steps for a Now Playing column `w` wide, from `coverSize` down to 12×6. */
function coversFor(coverSize: [number, number], w: number): [number, number][] {
  const all: [number, number][] = [[40, 20], [36, 18], [32, 16], [28, 14], [26, 13], [24, 12], [22, 11], [20, 10], [18, 9], [16, 8], [14, 7], [12, 6]]
  return all.filter((c, i) => c[1] <= coverSize[1] && (c[0] <= w - 20 || i === all.length - 1))
}

function npFrame(v: VM, r: { x: number; y: number; w: number; h: number }, coverSize: [number, number], packed = false): void {
  mark(v.ctx, "E4", { x: r.x, y: r.y, w: r.w, h: 3 })
  const inner = frame(v.ctx, r, { state: v.focused("player") ? "hover" : "normal" })
  // E4 (the reference's): the header inside the panel, its icon and name in accent, a rule under it.
  panelHeader(v, r.x + 2, inner.y, r.w - 4, t("np.title"), "nowPlaying")
  // Covers from the layout's own down to 12×6 that leave the title column ≥ 20 wide; the card
  // degrades (§15.2) to the rows there are, then sits in the middle of the spare ones (M8).
  const covers = coversFor(coverSize, inner.w)
  const avail = inner.h - 2
  const size = { ...fitCard(avail, covers, true), packed }
  const rows = cardRows(size)
  // E19 (judging #3): the card right under the header, not floating in the middle.
  const lead = Math.min(1, Math.max(0, avail - rows))
  const top = inner.y + 2 + lead
  nowPlaying(v, { x: inner.x, y: top, w: inner.w, h: rows }, size, Math.max(0, avail - rows - lead))
}

/** §8.2 / E19 Laptop: the shell (status inside), an unframed icon rail, Now Playing and the queue. */
function laptop(v: VM): void {
  const { H } = v
  const hintsOn = v.panel("hints")
  const hintH = H >= 40 ? 5 : 3
  const area = shell(v, hintsOn ? hintH : 0)
  const top = area.y
  const right = area.x + area.w
  let x = area.x
  if (v.panel("sidebar")) {
    rail(v, { x, y: top, w: 10, h: area.h })
    x += 10
  }
  const queueOn = v.panel("queue")
  // The reference: Now Playing about 55 % of what's right of the rail, the queue the rest.
  const centerW = queueOn ? Math.max(44, Math.round((right - x) * 0.55)) : right - x
  // Judging #5: the cover about 42 % of the panel (the reference's), so the title, the artist, the
  // album and the buttons fill its height instead of leaving a band between them.
  const cw = Math.max(12, Math.min(36, Math.round((centerW * 0.42) / 2) * 2))
  center(v, { x, y: top, w: centerW, h: area.h }, [cw, cw / 2], true)
  if (queueOn) contentPanel(v, { x: x + centerW + 1, y: top, w: right - (x + centerW + 1), h: area.h }, { tabs: "short" })
  if (hintsOn) hintFrame(v, { x: area.x, y: H - 1 - hintH, w: area.w, h: hintH })
}

/** §8.3 / E20 Tablet: the shell, compact tabs Ahora · Cola · Explorar, the card, the bottom nav. */
function tablet(v: VM): void {
  const s = v.s
  const area = shell(v, 0, true)
  const queued = Math.max(0, s.queue.length - Math.max(0, s.remote.index + 1))
  // E20: the reference's tall pill tabs.
  tallTabs(v.ctx, area.x, area.y, area.w, [
    { label: t("tab.now"), icon: icon(v.ctx, "play"), big: "play", state: s.tabletTab === "now" && s.view === "home" ? "active" : "normal", on: v.on.tabletTab("now") },
    { label: t("tab.queue", { n: queued }), icon: icon(v.ctx, "queue"), big: "queue", state: s.tabletTab === "queue" && s.view === "home" ? "active" : "normal", on: v.on.tabletTab("queue") },
    { label: t("tab.explore"), icon: icon(v.ctx, "explore"), big: "explore", state: s.tabletTab === "explore" && s.view === "home" ? "active" : "normal", on: v.on.tabletTab("explore") },
  ], true)
  const hintsOn = v.panel("hints")
  const navH = 5
  const navY = area.y + area.h - navH
  const top = area.y + 3
  const bottom = navY - (hintsOn ? 1 : 0)
  const r = { x: area.x, y: top, w: area.w, h: bottom - top }
  // The compact tabs above are the only tab strip (the content frame draws none of its own).
  if (s.view !== "home" || s.tabletTab !== "now") contentPanel(v, r, { tabs: "none" })
  else tabletCard(v, r)
  if (hintsOn) hintBar(v.ctx, area.x, bottom, area.w, hints(v))
  bottomNav(
    v.ctx,
    area.x,
    navY,
    area.w,
    [...NAV.slice(0, 4).map((n) => ({ icon: icon(v.ctx, n.icon), big: n.icon, label: t(n.label), state: (s.view === n.view ? "active" : "normal") as "active" | "normal", on: v.on.view(n.view) })), { icon: icon(v.ctx, "more"), big: "more" as const, label: t("nav.more"), on: v.on.act("windows") }],
    false,
    true,
  )
}

/** §8.4 / E21 Mobile: the shell, the centered player column (or a list view), the icon nav. */
function mobile(v: VM): void {
  const s = v.s
  const area = shell(v, 0, true)
  // QA r3 review: the nav gives way before the transport does: its big icons (4 rows), then its
  // one-row items under a rule (3), then a bare row (1), then nothing, whichever first lets the
  // card keep the transport it has with the whole height.
  const player = s.view === "home" && s.tabletTab === "now"
  const best = mobilePlan(v, area.w, area.h).t
  const navH = !player ? 4 : ([4, 3, 1, 0].find((n) => mobilePlan(v, area.w, area.h - n).t === best) ?? 0)
  const body = { x: area.x, y: area.y, w: area.w, h: area.h - navH }
  // QA r2 H2: the queue (Tab, ], Alt+E) in place of the player; Esc goes back.
  if (s.view !== "home" || s.tabletTab !== "now") contentPanel(v, body, { tabs: "short" })
  else mobileCard(v, body)
  if (!navH) return
  const items = NAV.map((n) => ({ icon: icon(v.ctx, n.icon), big: n.icon, label: t(n.label), state: (s.view === n.view ? "active" : "normal") as "active" | "normal", on: v.on.view(n.view) }))
  const ny = area.y + area.h - navH
  if (navH === 1) navLine(v.ctx, area.x, ny, area.w, items)
  else bottomNav(v.ctx, area.x, ny, area.w, items, navH === 4)
}

/**
 * The one-line state glyph: ▶ playing, ❚❚ paused, ■ stopped (Micro/Nano's status, what *is*);
 * C10: while a track loads it blinks at 4 Hz (a blank of its width every other 125 ms).
 */
const stateGlyph = (v: VM) => {
  const r = v.s.remote
  if (r.track && r.loading && !v.fault && Math.floor(v.ctx.now / 125) % 2) return " "
  return !r.track ? "■" : r.paused || v.fault ? icon(v.ctx, "pause") : icon(v.ctx, "play")
}
/** A transport's play button: what pressing it does (❚❚ while playing), blinking while loading. */
const actionGlyph = (v: VM) => {
  const r = v.s.remote
  if (r.track && r.loading && !v.fault && Math.floor(v.ctx.now / 125) % 2) return " "
  return r.track && !r.paused && !v.fault ? icon(v.ctx, "pause") : icon(v.ctx, "play")
}

/** §8.5 Mini (§15.3: 7 rows): title line, 6×3 cover + title/artist/time, progress, transport; extra rows: up next. */
function mini(v: VM): void {
  const { W, H } = v
  const tr = v.s.remote.track
  const r = { x: 0, y: 0, w: W, h: Math.min(H, 7) }
  const inner = frame(v.ctx, r, { title: v.fault ? t(`fault.${v.fault.id}.short` as StringId) : t("np.title"), icon: icon(v.ctx, "nowPlaying"), state: "hover" })
  const x = r.x + 2
  const showTrack = !!tr && !v.fault
  // QA r3 visual M3: sharp (kitty) where the terminal shows images, as every other layout's cover.
  cover(v.ctx, { x, y: inner.y, w: 6, h: 3 }, { image: showTrack && tr!.thumb ? v.cover(tr!.thumb, 6, 3) : null, sharp: showTrack && tr!.thumb ? v.sharp(tr!.thumb, 6, 3) : null, state: showTrack ? "normal" : "disabled" })
  const tx = x + 8
  const tw = r.w - tx - 2
  if (v.fault) {
    // M4: the fault in place of the title, its help under it.
    faultLine(v.ctx, tx, inner.y, tw, { short: t(`fault.${v.fault.id}.short` as StringId), key: v.fault.key, color: v.fault.color, onKey: v.on.act(v.fault.key === "R" ? "retry" : "login") })
    label(v.ctx, tx, inner.y + 1, { level: "meta", text: faultHelp(v), w: tw })
  } else {
    label(v.ctx, tx, inner.y, { level: "h1", text: `${tr?.by === "agent" ? "◆ " : ""}${tr?.title ?? t("np.nothing")}`, w: tw })
    label(v.ctx, tx, inner.y + 1, { level: "meta", text: tr?.artists ?? "", w: tw })
    label(v.ctx, tx, inner.y + 2, { level: "meta", text: tr ? `${clock(v.pos)} / ${clock(v.dur)}` : "", w: tw })
  }
  slider(v.ctx, x, inner.y + 3, r.w - 4, { value: v.dur ? v.pos / v.dur : 0, state: showTrack ? "normal" : "disabled", on: v.on.seek({ x, y: inner.y + 3, w: r.w - 4, h: 1 }) })
  // The transport on one row: ⇄ ⏮ ❚❚ ⏭ ↻ (bare icons; M5: the button shows what it does, like
  // every other layout's primary).
  let bx = x + Math.max(0, Math.floor((r.w - 4 - 17) / 2))
  bx += toggleIcon(v.ctx, bx, inner.y + 4, { icon: icon(v.ctx, "shuffle"), state: v.s.remote.shuffle ? "active" : "normal", on: v.on.act("shuffle") })
  bx += bareIcon(v.ctx, bx, inner.y + 4, { icon: icon(v.ctx, "prev"), on: v.on.act("prev") })
  bx += bareIcon(v.ctx, bx, inner.y + 4, { icon: actionGlyph(v), state: v.fault ? "disabled" : showTrack && !v.s.remote.paused ? "active" : "normal", on: v.on.act("toggle") })
  bx += bareIcon(v.ctx, bx, inner.y + 4, { icon: icon(v.ctx, "next"), on: v.on.act("next") })
  toggleIcon(v.ctx, bx, inner.y + 4, { icon: icon(v.ctx, "repeat"), state: v.s.remote.repeat ? "active" : "normal", on: v.on.act("repeat") })
  if (H > 8) {
    const up = v.s.queue.slice(v.s.remote.index + 1)
    // Numbered as the queue numbers them (QA r3 H3): the playing song is 1, so the next is 2.
    rowList(v, { x: 1, y: 7, w: W - 2, h: H - 7 }, "upnext", up.map((track) => ({ kind: "song" as const, track })), { tall: false, empty: t("empty.queue"), first: v.s.remote.index >= 0 ? 2 : 1 })
  }
}

/** §8.6 Micro: one line by priority; more rows add next ▸, keycaps (§11.3), a spectrum. */
function micro(v: VM): void {
  const { W, H } = v
  const tr = v.s.remote.track
  if (v.fault) {
    faultLine(v.ctx, 0, 0, W, { short: t(`fault.${v.fault.id}.short` as StringId), key: v.fault.key, color: v.fault.color, bg: v.ctx.tk.bg, onKey: v.on.act(v.fault.key === "R" ? "retry" : "login") })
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
  // M6: §11.3's hints for what's focused, as many as fit.
  if (H >= 3) hintBar(v.ctx, 0, 2, W, hints(v), 1, v.ctx.tk.bg)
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
  const showInfo = v.ctx.now - v.s.infoAt < 4000
  const tr = v.s.remote.track
  // An agent's pick adds its tag and reason on a row above the info row.
  const agentRow = showInfo && !!tr && tr.by === "agent" && !!v.s.remote.dj
  const rows = showInfo ? (agentRow ? 2 : 1) : 0
  vizArea(v, { x: inner.x, y: inner.y, w: inner.w, h: inner.h - rows })
  if (agentRow) agentTag(v.ctx, inner.x, inner.y + inner.h - 2, inner.w, { text: t("dj.pickTag"), reason: localReason(tr!.reason ?? ""), state: "active" })
  if (showInfo) infoRow(v, inner.x, inner.y + inner.h - 1, inner.w)
}

/** C15's row: ▶ title — artist, the time right-aligned; a live toast's text instead of the title. */
function infoRow(v: VM, x: number, y: number, w: number): void {
  const tr = v.s.remote.track
  const tt = v.s.toast
  if (tt && toastAlive(v.ctx.now - tt.at, tt.ttl)) {
    label(v.ctx, x, y, { level: tt.kind === "error" ? "h1" : "body", text: tt.text, w })
    return
  }
  if (!tr) {
    label(v.ctx, x, y, { level: "meta", text: t("np.nothing"), w })
    return
  }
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
  overlayArea(v.ctx, { x: Math.floor((v.W - w) / 2), y: Math.floor((v.H - h) / 2), w, h })
  vizPanel(v, { x: Math.floor((v.W - w) / 2), y: Math.floor((v.H - h) / 2), w, h })
}

/** The open overlay: §11.2 keys or a §6.12 menu. */
function overlay(v: VM): void {
  const o = v.s.overlay
  if (!o) return
  if (o.kind === "menu") {
    let items = o.items.map((it, i) => ({ label: it.label, icon: it.icon ? icon(v.ctx, it.icon) : undefined, key: it.key, separator: it.separator, disabled: it.disabled, on: v.on.menuItem(i) }))
    // Too narrow for the full labels: the short ones (never a cut label).
    if (menuSize(items, o.title).w > v.W) items = items.map((it, i) => ({ ...it, label: o.items[i]!.short ?? it.label }))
    const size = menuSize(items, o.title)
    const w = Math.min(size.w, v.W)
    const h = Math.min(size.h, v.H)
    const x = o.center ? Math.floor((v.W - w) / 2) : Math.max(0, Math.min(o.x, v.W - w))
    const y = o.center ? Math.floor((v.H - h) / 2) : Math.max(0, Math.min(o.y, v.H - h))
    // A centered menu is a modal (the quit menu): the screen dims behind it.
    if (o.center) backdrop(v.ctx, { x, y, w, h })
    menu(v.ctx, { x, y, w, h }, items, { selected: o.selected, title: o.title })
    return
  }
  if (o.kind === "settings") return settingsOverlay(v)
  if (o.kind === "prompt") return promptOverlay(v)
  helpOverlay(v)
}

/**
 * QA r3 flows H1: a name to type (+ Nueva playlist), centered: a §6.12 frame titled with what it
 * makes, the field (the placeholder in text-3 until a key), the keys under it.
 */
function promptOverlay(v: VM): void {
  const o = v.s.overlay
  if (o?.kind !== "prompt") return
  const w = Math.min(v.W - 4, 52)
  const h = Math.min(v.H, 8)
  promptPanel(v.ctx, { x: Math.floor((v.W - w) / 2), y: Math.floor((v.H - h) / 2), w, h }, {
    title: o.title,
    icon: icon(v.ctx, "add"),
    value: o.value,
    placeholder: o.placeholder,
    hints: [
      { key: t("key.enter"), desc: t("prompt.create") },
      { key: t("key.esc"), desc: t("prompt.cancel") },
    ],
  })
}

/** §18 Settings: a centered 64×24 frame; the whole screen when smaller or on Mobile/Mini. */
function settingsOverlay(v: VM): void {
  const o = v.s.overlay
  if (o?.kind !== "settings") return
  const small = v.W < 66 || v.H < 26 || v.layout === "mobile" || v.layout === "mini"
  const w = small ? v.W : 64
  const h = small ? v.H : 24
  const view = v.settings()
  if (!small) backdrop(v.ctx, { x: Math.floor((v.W - w) / 2), y: Math.floor((v.H - h) / 2), w, h })
  o.top = settingsPanel(v.ctx, { x: Math.floor((v.W - w) / 2), y: Math.floor((v.H - h) / 2), w, h }, {
    title: view.title,
    iconName: "settings",
    top: o.top,
    onWheel: v.on.settingsWheel,
    sections: view.sections,
    section: o.section,
    items: view.items,
    item: o.item,
    focus: o.focus,
    hint: view.hint,
    onSection: v.on.settingsSection,
    onItem: v.on.settingsItem,
  })
}

/**
 * §11.2 keys overlay: up to 76×22 (the whole screen below that), the four groups in two columns
 * (one when narrow), every key of §11.1; it scrolls (↑ ↓ PgUp PgDn, the wheel) with a §6.14 bar.
 */
function helpOverlay(v: VM): void {
  const small = v.W < 76 || v.H < 22 || v.layout === "mobile" || v.layout === "mini" || v.layout === "micro"
  const w = small ? v.W : 76
  const h = small ? v.H : Math.min(v.H, 22)
  const r = { x: Math.floor((v.W - w) / 2), y: Math.floor((v.H - h) / 2), w, h }
  if (!small) backdrop(v.ctx, r)
  overlayArea(v.ctx, r)
  const inner = frame(v.ctx, r, { title: t("help.title"), icon: "?", state: "hover" })
  region(v.ctx, r, { wheel: v.on.helpWheel })
  const groups = helpGroups()
  // The focused area's group first.
  const first = v.s.focus === "list" ? (v.focusedList() === "queue" ? "queue" : "browse") : v.s.focus === "viz" ? "view" : "playback"
  groups.sort((a, b) => (a.group === first ? -1 : b.group === first ? 1 : 0))
  const cols = inner.w >= 64 ? 2 : 1
  const colW = Math.floor((inner.w - 1) / cols)
  // Lines per column: a heading, its rows, a blank. QA r2 M8: each group's keycaps take its own
  // widest cap (not the column's), and a description too long wraps to a second row, never "…".
  type Line = { heading?: string; key?: string; label?: string; keyW?: number }
  const columns: Line[][] = Array.from({ length: cols }, () => [])
  const order = cols === 2 ? [[groups[0]!, groups[2]!], [groups[1]!, groups[3]!]] : [groups]
  order.forEach((gs, c) => {
    for (const g of gs) {
      columns[c]!.push({ heading: g.title })
      const keyW = Math.min(18, Math.max(...g.rows.map((row) => width(row.key) + 2))) + 1
      const textW = colW - keyW - 1
      for (const row of g.rows) {
        const lines = width(row.label) > textW ? wrap(row.label, textW) : [row.label]
        const shown = lines.length > 2 ? [lines[0]!, ellipsize(lines.slice(1).join(" "), textW)] : lines
        shown.forEach((text, i) => columns[c]!.push({ ...(i === 0 ? { key: row.key } : {}), label: text, keyW }))
      }
      columns[c]!.push({})
    }
  })
  const total = Math.max(...columns.map((c) => c.length))
  const visible = inner.h
  const top = Math.max(0, Math.min(v.s.helpTop, Math.max(0, total - visible)))
  v.s.helpTop = top
  columns.forEach((lines, c) => {
    const x = inner.x + c * colW
    lines.slice(top, top + visible).forEach((l, i) => {
      const y = inner.y + i
      const keyW = l.keyW ?? 0
      if (l.heading) label(v.ctx, x, y, { level: "h2", text: l.heading, w: colW - 1 })
      else if (l.label !== undefined) {
        if (l.key) keycap(v.ctx, x, y, { key: width(l.key) > keyW - 3 ? l.key.slice(0, keyW - 3) : l.key })
        label(v.ctx, x + keyW, y, { level: "meta", text: l.label, w: colW - keyW - 1 })
      }
    })
  })
  scrollbar(v.ctx, inner.x + inner.w, inner.y, visible, { top, visible, total, focused: true })
}

/**
 * §6.11 the toast, never on a frame's border (M2) and never over `/ Buscar`, `? Ayuda` or the clock
 * (§11.3; QA r2 core M3, Now Playing M5): Desktop/Laptop on the last content row above the hint
 * bar's frame, right-aligned; without a hint bar, and in Tablet/Mobile, on the status bar left of
 * its right part (rate, clock, `? Ayuda`), the toast truncated, not them. Mini under its frame when
 * there's a row (else its time row); Micro/Nano as a whole line of its own (row 2 when there is
 * one), and never over a fault's line (M3).
 */
function toastLine(v: VM): void {
  const tt = v.s.toast
  if (!tt || v.s.fullscreen) return
  const age = v.ctx.now - tt.at
  if (!toastAlive(age, tt.ttl)) return
  const p = { text: tt.text, kind: tt.kind, age, ttl: tt.ttl }
  const { W, H } = v
  // The status bar: from after the logo and "ytm" (col 10) to 2 cells before its right part.
  const onStatus = () => {
    const xr = statusRight - 3
    if (xr - 10 >= 8) toast(v.ctx, xr, 1, xr - 10, p)
  }
  switch (v.layout) {
    case "desktop":
    case "laptop":
      if (v.panel("hints") && !v.arcade) {
        const hintH = H >= 40 ? 5 : 3
        toast(v.ctx, W - 5, H - 3 - hintH, Math.min(W - 10, 70), p)
      } else onStatus()
      return
    case "tablet":
    case "mobile":
      onStatus()
      return
    case "mini": {
      // Under the frame when there's a row; else the time row, right of the cover (x 10…W-3).
      if (H >= 8) toast(v.ctx, W - 2, 7, Math.max(1, W - 4), p)
      else toast(v.ctx, W - 3, Math.min(H, 7) >= 5 ? 3 : 0, Math.max(1, W - 12), p)
      return
    }
    case "micro":
    case "nano": {
      if (v.fault) return
      const y = H >= 2 ? 1 : 0
      clearRect(v.ctx, { x: 0, y, w: W, h: 1 }, v.ctx.tk.bg)
      toast(v.ctx, W - 1, y, W, p)
      return
    }
  }
}


export type { Ctx }
