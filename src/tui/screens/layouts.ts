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
  miniSpectrum,
  toggleIcon,
  type Ctx,
  clear as clearRect,
  compactTabs,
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
  separator,
  settingsPanel,
  shellFrame,
  slider,
  toast,
  toastAlive,
  width,
} from "../../ui/components/index.ts"
import { coverImageRect } from "../../ui/components/cover.ts"
import { PRESETS } from "../../eq.ts"
import { cardRows, contentPanel, eqPanel, faultHelp, fitCard, hintFrame, hints, localReason, NAV, nowPlaying, progressBlock, rail, rowList, sidebar, status, transport, vizArea, vizPanel } from "./parts.ts"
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

/**
 * FIDELITY-SPEC §1: the window shell (a rounded frame around everything), the status bar on its
 * first row with a rule under it; what's inside starts at row 3, a column in from each side. The
 * area left for the panels.
 */
function shell(v: VM, bottomRows: number): { x: number; y: number; w: number; h: number } {
  const { W, H } = v
  shellFrame(v.ctx, { x: 0, y: 0, w: W, h: H })
  status(v, 1, 2, W - 4)
  separator(v.ctx, 1, 2, W - 2, v.ctx.tk.bg)
  return { x: 2, y: 3, w: W - 4, h: H - 4 - bottomRows }
}

/** §8.1 Desktop, at the reference's proportions: sidebar 14.5 %, Now Playing 33 %, the queue the rest. */
function desktop(v: VM): void {
  const { W, H } = v
  const hintsOn = v.panel("hints")
  const area = shell(v, hintsOn ? 3 : 0)
  const top = area.y
  const bodyH = area.h
  let x = area.x
  const right = area.x + area.w
  if (v.panel("sidebar")) {
    const sw = Math.max(22, Math.min(36, Math.round(W * 0.145)))
    sidebar(v, { x, y: top, w: sw, h: bodyH })
    x += sw + 1
  }
  const queueOn = v.panel("queue")
  const centerW = queueOn ? Math.max(44, Math.round(W * 0.33)) : right - x
  // §18 wide terminals: the cover grows with the column (40 % of it, up to 40×20).
  const cw = Math.max(12, Math.min(40, Math.round(((centerW - 6) * 0.4) / 2) * 2))
  center(v, { x, y: top, w: centerW, h: bodyH }, [cw, cw / 2])
  if (queueOn) contentPanel(v, { x: x + centerW + 1, y: top, w: right - (x + centerW + 1), h: bodyH }, { tabs: "all" })
  if (hintsOn) hintFrame(v, { x: area.x, y: H - 4, w: area.w, h: 3 })
}

/** Rows the visualizer frame needs for ≥ 6 rows of picture (frame 2 + tabs 3), and the EQ's. */
const VIZ_MIN = 11
const EQ_MIN = 8

/** The center column: Now Playing over the visualizer and/or EQ frames. */
function center(v: VM, r: { x: number; y: number; w: number; h: number }, coverSize: [number, number]): void {
  const vizOn = v.panel("visualizer")
  const eqOn = v.panel("eq")
  const below = (vizOn ? VIZ_MIN : 0) + (eqOn ? EQ_MIN : 0)
  // §8.1: Now Playing is 28 rows when the frames under it keep their minimum (more for a §18 wide
  // cover); it shrinks (the card degrades with it) before they lose theirs, and takes the whole
  // column when they're off.
  const want = Math.max(28, cardRows(fitCard(Infinity, coversFor(coverSize, r.w - 2), true)) + 3)
  const npH = below ? Math.max(Math.min(want, r.h - below), Math.min(r.h, 13)) : r.h
  npFrame(v, { x: r.x, y: r.y, w: r.w, h: npH }, coverSize)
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

function npFrame(v: VM, r: { x: number; y: number; w: number; h: number }, coverSize: [number, number]): void {
  const inner = frame(v.ctx, r, { title: t("np.title"), icon: icon(v.ctx, "nowPlaying"), state: v.focused("player") ? "hover" : "normal" })
  // Covers from the layout's own down to 12×6 that leave the title column ≥ 20 wide; the card
  // degrades (§15.2) to the rows there are, then sits in the middle of the spare ones (M8).
  const covers = coversFor(coverSize, inner.w)
  const avail = inner.h - 1
  const size = fitCard(avail, covers, true)
  const rows = cardRows(size)
  const top = inner.y + 1 + Math.max(0, Math.floor((avail - rows) / 2))
  nowPlaying(v, { x: inner.x, y: top, w: inner.w, h: rows }, size)
}

/** §8.2 Laptop: rail, Now Playing, the content frame with Cola · Explorar. */
function laptop(v: VM): void {
  const { W, H } = v
  // The rule first: §17's 3×2 logo sits over it.
  separator(v.ctx, 0, 1, W, v.ctx.tk.bg)
  status(v)
  const hintsOn = v.panel("hints")
  const bottom = hintsOn ? H - 3 : H
  const top = 2
  let x = 0
  if (v.panel("sidebar")) {
    rail(v, { x: 0, y: top, w: 8, h: bottom - top })
    x = 9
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
  // The rule first: §17's 3×2 logo sits over it.
  separator(v.ctx, 0, 1, W, v.ctx.tk.bg)
  status(v)
  const queued = Math.max(0, s.queue.length - Math.max(0, s.remote.index + 1))
  compactTabs(v.ctx, 1, 2, W - 2, [
    { label: t("tab.now"), icon: icon(v.ctx, "play"), big: "play", state: s.tabletTab === "now" && s.view === "home" ? "active" : "normal", on: v.on.tabletTab("now") },
    { label: t("tab.queue", { n: queued }), icon: icon(v.ctx, "queue"), big: "queue", state: s.tabletTab === "queue" && s.view === "home" ? "active" : "normal", on: v.on.tabletTab("queue") },
    { label: t("tab.explore"), icon: icon(v.ctx, "explore"), big: "explore", state: s.tabletTab === "explore" && s.view === "home" ? "active" : "normal", on: v.on.tabletTab("explore") },
  ])
  const hintsOn = v.panel("hints")
  const navH = 3
  const bottom = H - navH - (hintsOn ? 1 : 0)
  const r = { x: 0, y: 3, w: W, h: bottom - 3 }
  // The compact tabs above are the only tab strip (the content frame draws none of its own).
  if (s.view !== "home" || s.tabletTab !== "now") contentPanel(v, r, { tabs: "none" })
  else {
    const inner = frame(v.ctx, r, { state: v.focused("player") ? "hover" : "normal" })
    const avail = inner.h
    // §17: the 9×5 primary from 26 rows up; below, the 7×3 one between 3×2 pixel secondaries.
    const size = H >= 26 ? fitCard(avail, undefined, true) : { ...fitCard(avail - 0), mid: true }
    const rows = cardRows(size)
    // Room for a visualizer under the card (≥ 6 rows): the card at the top, else centered.
    const vizRows = v.panel("visualizer") ? avail - rows - 1 : 0
    const top = vizRows >= 6 ? inner.y : inner.y + Math.max(0, Math.floor((avail - rows) / 2))
    nowPlaying(v, { x: inner.x, y: top, w: inner.w, h: rows }, size)
    if (vizRows >= 6) vizArea(v, { x: inner.x, y: top + rows + 1, w: inner.w, h: vizRows })
  }
  if (hintsOn) hintBar(v.ctx, 1, H - navH - 1, W - 2, hints(v))
  bottomNav(
    v.ctx,
    0,
    H - navH,
    W,
    [...NAV.slice(0, 4).map((n) => ({ icon: icon(v.ctx, n.icon), big: n.icon, label: t(n.label), state: (s.view === n.view ? "active" : "normal") as "active" | "normal", on: v.on.view(n.view) })), { icon: icon(v.ctx, "more"), big: "more" as const, label: t("nav.more"), on: v.on.act("windows") }],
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
    // Under the cover: title, artist, time, progress, the 5-row transport (§17), gaps.
    const free = inner.h - 10
    const ch = Math.max(3, Math.min(12, free, Math.floor((inner.w - 6) / 2)))
    const cw = ch * 2
    const cx = inner.x + Math.floor((inner.w - cw) / 2)
    let y = inner.y + Math.max(0, Math.floor((inner.h - ch - 10) / 2))
    const ir = coverImageRect({ x: 0, y: 0, w: cw, h: ch })
    cover(v.ctx, { x: cx, y, w: cw, h: ch }, { image: tr && !v.fault && tr.thumb ? v.cover(tr.thumb, ir.w, ir.h) : null, sharp: tr && !v.fault && tr.thumb ? v.sharp(tr.thumb, ir.w, ir.h) : null, state: tr && !v.fault ? "normal" : "disabled" })
    // ‹ › beside the cover: previous / next track.
    label(v.ctx, cx - 2, y + Math.floor(ch / 2), { level: "meta", text: "‹", w: 1, on: v.on.act("prev") })
    label(v.ctx, cx + cw + 1, y + Math.floor(ch / 2), { level: "meta", text: "›", w: 1, on: v.on.act("next") })
    y += ch + 1
    if (v.fault) {
      // H4: §11.4's block (✕ title, help, the fix's key) under the empty cover; ▶ on the primary.
      const fw = Math.min(inner.w - 2, 44)
      const rows = faultBlock(v.ctx, inner.x + Math.floor((inner.w - fw) / 2), y, fw, {
        title: t(`fault.${v.fault.id}.title` as StringId),
        help: faultHelp(v),
        key: v.fault.key,
        color: v.fault.color,
        onKey: v.on.act(v.fault.key === "R" ? "retry" : "login"),
      })
      if (y + rows + 6 <= inner.y + inner.h) transport(v, inner.x, y + rows + 1, inner.w, "lg")
      else if (y + rows + 4 <= inner.y + inner.h) transport(v, inner.x, y + rows + 1, inner.w, "md")
    } else {
      if (tr) {
        label(v.ctx, inner.x, y, { level: "h1", text: `${tr.by === "agent" ? "◆ " : ""}${tr.title}`, w: inner.w, align: "center" })
        label(v.ctx, inner.x, y + 1, { level: "meta", text: tr.artists, w: inner.w, align: "center", on: v.on.artist(tr) })
        // #13: an agent's pick says so (and why) under the artist when the column has the rows.
        if (tr.by === "agent" && v.s.remote.dj && y + 8 <= inner.y + inner.h) {
          const tag = t("dj.pickTag")
          const reason = localReason(tr.reason ?? "")
          const tw = Math.min(inner.w, width(reason ? `${tag} · ${reason}` : tag))
          agentTag(v.ctx, inner.x + Math.floor((inner.w - tw) / 2), y + 2, tw, { text: tag, reason, state: "active" })
          y += 1
        }
      } else label(v.ctx, inner.x, y, { level: "h1", text: t("np.nothing"), w: inner.w, align: "center" })
      progressBlock(v, inner.x, y + 2, inner.w)
      // §17: Mobile uses the 9×5 primary (the 7×3 one when the column is short).
      if (y + 9 <= inner.y + inner.h) transport(v, inner.x, y + 4, inner.w, "lg")
      else if (y + 7 <= inner.y + inner.h) transport(v, inner.x, y + 4, inner.w, "md")
    }
  }
  bottomNav(
    v.ctx,
    0,
    H - navH,
    W,
    NAV.map((n) => ({ icon: icon(v.ctx, n.icon), big: n.icon, label: t(n.label), state: (s.view === n.view ? "active" : "normal") as "active" | "normal", on: v.on.view(n.view) })),
    true,
  )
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
  cover(v.ctx, { x, y: inner.y, w: 6, h: 3 }, { image: showTrack && tr!.thumb ? v.cover(tr!.thumb, 6, 3) : null, state: showTrack ? "normal" : "disabled" })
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
    rowList(v, { x: 1, y: 7, w: W - 2, h: H - 7 }, "upnext", up.map((track) => ({ kind: "song" as const, track })), { tall: false, empty: t("empty.queue") })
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
    menu(v.ctx, { x, y, w, h }, items, { selected: o.selected, title: o.title })
    return
  }
  if (o.kind === "settings") return settingsOverlay(v)
  helpOverlay(v)
}

/** §18 Settings: a centered 64×24 frame; the whole screen when smaller or on Mobile/Mini. */
function settingsOverlay(v: VM): void {
  const o = v.s.overlay
  if (o?.kind !== "settings") return
  const small = v.W < 66 || v.H < 26 || v.layout === "mobile" || v.layout === "mini"
  const w = small ? v.W : 64
  const h = small ? v.H : 24
  const view = v.settings()
  settingsPanel(v.ctx, { x: Math.floor((v.W - w) / 2), y: Math.floor((v.H - h) / 2), w, h }, {
    title: view.title,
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
  overlayArea(v.ctx, r)
  const inner = frame(v.ctx, r, { title: t("help.title"), icon: "?", state: "hover" })
  region(v.ctx, r, { wheel: v.on.helpWheel })
  const groups = helpGroups()
  // The focused area's group first.
  const first = v.s.focus === "list" ? (v.focusedList() === "queue" ? "queue" : "browse") : v.s.focus === "viz" ? "view" : "playback"
  groups.sort((a, b) => (a.group === first ? -1 : b.group === first ? 1 : 0))
  const cols = inner.w >= 64 ? 2 : 1
  const colW = Math.floor((inner.w - 1) / cols)
  // Lines per column: a heading, its rows, a blank.
  type Line = { heading?: string; key?: string; label?: string }
  const columns: Line[][] = Array.from({ length: cols }, () => [])
  const order = cols === 2 ? [[groups[0]!, groups[2]!], [groups[1]!, groups[3]!]] : [groups]
  order.forEach((gs, c) => {
    for (const g of gs) {
      columns[c]!.push({ heading: g.title })
      for (const row of g.rows) columns[c]!.push({ key: row.key, label: row.label })
      columns[c]!.push({})
    }
  })
  const total = Math.max(...columns.map((c) => c.length))
  const visible = inner.h
  const top = Math.max(0, Math.min(v.s.helpTop, Math.max(0, total - visible)))
  v.s.helpTop = top
  columns.forEach((lines, c) => {
    const x = inner.x + c * colW
    const keyW = Math.min(18, Math.max(...lines.map((l) => (l.key ? width(l.key) + 2 : 0)))) + 1
    lines.slice(top, top + visible).forEach((l, i) => {
      const y = inner.y + i
      if (l.heading) label(v.ctx, x, y, { level: "h2", text: l.heading, w: colW - 1 })
      else if (l.key) {
        keycap(v.ctx, x, y, { key: width(l.key) > keyW - 3 ? l.key.slice(0, keyW - 3) : l.key })
        label(v.ctx, x + keyW, y, { level: "meta", text: l.label ?? "", w: colW - keyW - 1 })
      }
    })
  })
  scrollbar(v.ctx, inner.x + inner.w, inner.y, visible, { top, visible, total, focused: true })
}

/**
 * §6.11 the toast, never on a frame's border (M2): Desktop/Laptop in the hint bar's row (on the
 * status bar without hints), Tablet/Mobile on the status bar, Mini on its time row; Micro/Nano as
 * a whole line of its own (row 2 when there is one), and never over a fault's line (M3).
 */
function toastLine(v: VM): void {
  const tt = v.s.toast
  if (!tt || v.s.fullscreen) return
  const age = v.ctx.now - tt.at
  if (!toastAlive(age, tt.ttl)) return
  const p = { text: tt.text, kind: tt.kind, age, ttl: tt.ttl }
  const { W, H } = v
  switch (v.layout) {
    case "desktop":
    case "laptop":
      if (v.panel("hints")) toast(v.ctx, W - 3, H - 2, Math.min(W - 6, 70), p)
      else toast(v.ctx, W - 2, 0, Math.min(W - 4, 70), p)
      return
    case "tablet":
    case "mobile":
      toast(v.ctx, W - 1, 0, W, p)
      return
    case "mini": {
      // The time row, right of the cover (x 10…W-3), inside the frame.
      const y = Math.min(H, 7) >= 5 ? 3 : 0
      toast(v.ctx, W - 3, y, Math.max(1, W - 12), p)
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
