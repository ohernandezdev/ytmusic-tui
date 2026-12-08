/**
 * The pieces every layout composes (DESIGN.md §8): the status bar, the sidebar and rail, the Now
 * Playing card, the visualizer frame, the content panel and its lists, the hint bar. Components only.
 */
import { wrap } from "tui"
import { capOf, joinCaps, keyOf } from "../../actions/keys.ts"
import { clock, hasString, type StringId, t } from "../../i18n/index.ts"
import { translateReason } from "../../i18n/reasons.ts"
import { fixCommand } from "../../doctor.ts"
import {
  glyphTransport,
  agentTag,
  badge,
  outlinedBadge,
  bareIcon,
  compactTabs,
  connectionDot,
  cover,
  djRow,
  ellipsize,
  emptyState,
  faultBlock,
  frame,
  heart,
  type Hint,
  hintBar,
  hintPanel,
  icon,
  iconButton,
  iconButtonSize,
  label,
  listHeader,
  listItem,
  miniSpectrum,
  navItem,
  noSignal,
  pill,
  pillWidth,
  primaryButton,
  railItem,
  type Rect,
  region,
  scope,
  scrollbar,
  searchInput,
  separator,
  slider,
  spectrum,
  statusBar,
  type IconName,
  ICON_NAMES,
  mark,
  pixelIcon,
  type State as CState,
  tallTabs,
  terrain,
  toggleIcon,
  trackRow,
  underlineTabs,
  underlineTabsWidth,
  vslider,
  waveform,
  wavesRibbons,
  mirrorBars,
  radial,
  spectrogram,
  synthSun,
  width,
} from "../../ui/components/index.ts"
import { coverImageRect } from "../../ui/components/cover.ts"
import { VIZ_NAMES } from "../../ui/settings.ts"
import { mix } from "../../ui/tokens.ts"
import type { Track } from "../../ytmusic.ts"
import { list, type Row, type View } from "../state.ts"
import type { VM } from "./vm.ts"

export const NAV: { view: View; icon: Parameters<typeof icon>[1]; label: StringId }[] = [
  { view: "home", icon: "home", label: "nav.home" },
  { view: "search", icon: "search", label: "nav.search" },
  { view: "library", icon: "library", label: "nav.library" },
  { view: "playlists", icon: "playlists", label: "nav.playlists" },
  { view: "liked", icon: "liked", label: "nav.liked" },
]
export const SIDEBAR_MOODS = ["focus", "coding", "gaming", "workout", "travel"] as const
const VIZ_LABELS = VIZ_NAMES.map((n) => `viz.${n}` as StringId)

const tierOf = (v: VM) => (v.s.remote.tier === "premium" ? "premium" : v.s.remote.tier === "free" ? "free" : "none")

/** §8 status bar on row 0, by layout. */
/** The status bar; returns where its right part starts (the toast goes left of it, §6.11). */
export function status(v: VM, y = 0, x = 0, w = v.W): number {
  mark(v.ctx, "E1", { x, y, w, h: 1 })
  const variant = v.layout === "desktop" ? "desktop" : v.layout === "laptop" ? "laptop" : v.layout === "tablet" ? "tablet" : "mobile"
  const r = v.s.remote
  return statusBar(v.ctx, x, y, w, {
    variant,
    version: v.version,
    title: t("app.title"),
    titleShort: t("app.titleShort"),
    premium: r.tier === "premium",
    kbps: r.track && r.kbps ? r.kbps : null,
    loading: !!r.track && r.loading,
    kbpsText: r.tier === "premium" ? t("status.hifi", { n: r.kbps }) : t("status.kbps", { n: r.kbps }),
    kbpsLoading: t("status.kbpsLoading"),
    date: v.date,
    time: v.time,
    icons: { signal: icon(v.ctx, "signal"), network: icon(v.ctx, "network"), clock: icon(v.ctx, "clock"), play: icon(v.ctx, "play") },
    fault: v.fault ? { short: t(`fault.${v.fault.id}.short` as StringId), color: v.fault.color } : null,
    // E21 (judging #4): Mobile's bar is the logo and the time (? and ⚙ stay keys and in the menu).
    help: v.panel("hints") || v.layout === "mobile" ? null : { key: "?", label: t("key.help") },
    // §17: the 3×2 logo where a rule row is under the bar (not Mobile); §18: 2×1 status icons,
    // and Mobile's ⚙ for Settings.
    // E21: Mobile too gets the outlined logo box (the glyph form is a filled block).
    bigLogo: true,
    // E1: the reference's 2-row logo where the shell's line and the status rule frame the bar.
    tallLogo: (v.layout === "desktop" || v.layout === "laptop") && y === 1 ? { frameLine: v.ctx.tk.frame, rule: v.ctx.tk.rule } : undefined,
    bigIcons: true,
    settings: undefined,
  })
}

/** The sidebar's keyboard order: the views, the moods, then Settings (§18). */
export const NAV_SETTINGS = NAV.length + SIDEBAR_MOODS.length

/**
 * §8.1 sidebar (§17/§18 at the ref's size): nav items and moods with 2×1 icons, 2 rows apart (the
 * active one's 3-row outline takes the blank rows around it); the DJ row; `⚙ Ajustes` pinned above
 * the mini spectrum, connection and tier.
 */
export function sidebar(v: VM, r: Rect): void {
  const inner = frame(v.ctx, r, { state: v.focused("nav") ? "hover" : "normal" })
  const x = inner.x - 1
  const w = inner.w + 2
  const by = r.y + r.h - 5
  const sy = by - 3
  const hover = (i: number) => v.focused("nav") && v.s.navCursor === i
  let y = inner.y + 1
  NAV.forEach((n, i) => {
    const active = v.s.view === n.view || (n.view === "home" && v.s.view === "page" && v.s.back === "home")
    navItem(v.ctx, x, active ? y - 1 : y, w, { icon: icon(v.ctx, n.icon), big: n.icon, label: t(n.label), state: active ? "active" : hover(i) ? "hover" : "normal", on: v.on.view(n.view) })
    y += 2
  })
  mark(v.ctx, "E2", { x: r.x, y: r.y, w: r.w, h: y - r.y + 1 })
  separator(v.ctx, inner.x, y, inner.w)
  y += 1
  // E2 (judging #4): "+ Nueva playlist" between the nav and the moods (the reference's), no gap.
  navItem(v.ctx, x, y, w, { icon: icon(v.ctx, "add"), big: "add", label: t("nav.newPlaylist"), state: "normal", on: v.on.act("playlist.new") })
  y += 2
  SIDEBAR_MOODS.forEach((m, i) => {
    if (y > sy - 3) return
    const active = v.s.remote.mood === m || v.s.moodPending === m
    const name = `mood.${m}` as Parameters<typeof icon>[1]
    navItem(v.ctx, x, active ? y - 1 : y, w, { icon: icon(v.ctx, name), big: name, label: moodLabelOf(v, m), state: active ? "active" : hover(NAV.length + i) ? "hover" : "normal", on: v.on.mood(m) })
    y += 2
  })
  if (v.s.agentActed && y <= sy - 2) {
    djLine(v, inner.x, y, inner.w)
    if (y + 1 <= sy - 2) moodReasonLine(v, inner.x, y + 1, inner.w)
  }
  const sActive = v.s.overlay?.kind === "settings"
  navItem(v.ctx, x, sActive ? sy - 1 : sy, w, { icon: icon(v.ctx, "settings"), big: "settings", label: t("settings.title"), state: sActive ? "active" : hover(NAV_SETTINGS) ? "hover" : "normal", on: v.on.act("settings") })
  // E3: a 2-row mini waveform, then "● YT Music" with the tier badge right-aligned on its row, and
  // the connection's state under it.
  mark(v.ctx, "E3", { x: r.x, y: by - 2, w: r.w, h: r.y + r.h - by + 2 })
  // E3: a 2-row mini waveform, then "● YT Music" with the tier as an outlined pill at the right,
  // and the connection's state under it in accent.
  // E3: the same loudness history, a thin bar each column, a dotted tail on the right.
  // Judging #4: an image where shown (low, ragged, a dashed tail); the glyph bars elsewhere.
  // QA r3 first run M3 (§6.10, §15.7): signed out, the `! Sin cuenta` badge (warn, a click logs in)
  // never fit beside "YT Music" in the 24-column sidebar; it takes the mini waveform's rows.
  const signedOut = v.s.remote.tier === "signed-out" && !v.s.remote.demo
  if (signedOut) {
    const label = `! ${t("tier.none")}`
    const bw = Math.min(inner.w, width(label) + 2)
    outlinedBadge(v.ctx, inner.x + Math.floor((inner.w - bw) / 2), by - 1, { tier: "none", label, on: v.on.act("login") })
  } else waveform(v.ctx, inner.x, by - 1, inner.w, 2, { levels: v.vis.history, series: true, pitch: 1, tail: 0.2, image: "wave-mini", look: "mini" })
  const conn = v.s.daemonDown ? "down" : v.s.offline ? "offline" : "connected"
  // The footer uses the frame's whole inside (1 col of padding): the pill fits beside the name.
  const fx = r.x + 2
  const fw = r.w - 4
  // "YT Music" in a pale accent; its state (judging #6) in pale near-white text, as the reference.
  const pale = mix(v.ctx.tk.text, v.ctx.tk.accent, 0.3)
  connectionDot(v.ctx, fx, by + 2, { status: conn, label: t("status.connected"), fg: conn === "connected" ? pale : undefined })
  const tierLabel = t(`tier.${tierOf(v)}` as StringId)
  const bw = width(tierLabel) + 2
  if (!signedOut && bw <= fw - width(t("status.connected")) - 3) outlinedBadge(v.ctx, fx + fw - bw, by + 2, { tier: tierOf(v), label: tierLabel, on: tierOf(v) === "none" ? v.on.act("login") : undefined })
  // E3: the state in plain text (not bold).
  label(v.ctx, fx + 2, by + 3, { level: conn === "connected" ? "body" : "caption", fg: conn === "connected" ? mix(v.ctx.tk.text, v.ctx.tk.accent, 0.12) : undefined, text: t(conn === "connected" ? "status.online" : conn === "offline" ? "fault.offline.short" : "fault.daemon.short"), w: inner.w - 2 })
}

/** A sidebar mood's label: its name, and a spinner while its queue is being refined (§18 instant moods). */
function moodLabelOf(v: VM, m: string): string {
  const name = t(`mood.${m}` as StringId)
  if (v.s.moodRefining !== m) return name
  return `${name} ${"⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"[Math.floor(v.ctx.now / 100) % 10]}`
}

/**
 * §6.13 the mood's reason, under the DJ row (it names the active mood): `“{reason}”` in text-3,
 * truncated. QA r2 Now Playing M6: it showed only in a 5 s toast, and nowhere for the coding moods
 * the sidebar doesn't list.
 */
export function moodReasonLine(v: VM, x: number, y: number, w: number): void {
  const r = v.s.remote
  if (!r.dj || !r.mood || !r.moodReason) return
  label(v.ctx, x + 2, y, { level: "caption", text: `“${localReason(r.moodReason)}”`, w: Math.max(1, w - 3) })
}

/** §6.13 the DJ row: playing / queued / off; idle shows the taste's size. */
export function djLine(v: VM, x: number, y: number, w: number): void {
  const r = v.s.remote
  const mood = r.mood ? moodName(r.mood) : ""
  const agentNow = r.track?.by === "agent"
  const agentQueued = v.s.queue.slice(r.index + 1).filter((q) => q.by === "agent").length
  if (!r.dj) return djRow(v.ctx, x, y, w, { mode: "off", text: t("dj.off"), on: v.on.act("dj") })
  // #12: when the row is narrow, "DJ · " goes before the state does (playing vs next).
  const fit = (full: string, short: string) => (width(full) <= w ? full : short)
  // QA r3 Now Playing M9: an agent's song without a mood: what it did ("◆ DJ · DJ" said nothing).
  if (agentNow && mood) return djRow(v.ctx, x, y, w, { mode: "playing", text: fit(t("dj.playing", { mood }), t("dj.playingShort", { mood })), on: v.on.act("dj") })
  if (agentNow) return djRow(v.ctx, x, y, w, { mode: "playing", text: fit(t("dj.pickNow"), t("dj.pickNowShort")), on: v.on.act("dj") })
  if (agentQueued && mood) return djRow(v.ctx, x, y, w, { mode: "queued", text: fit(t("dj.queued", { mood }), t("dj.queuedShort", { mood })), on: v.on.act("dj") })
  if (agentQueued) return djRow(v.ctx, x, y, w, { mode: "queued", text: fit(t("dj.pickQueued", { n: agentQueued }), t("dj.pickQueuedShort", { n: agentQueued })), on: v.on.act("dj") })
  djRow(v.ctx, x, y, w, { mode: "queued", text: `◆ ${t("dj.idle", { n: v.s.taste.length })}`, on: v.on.act("dj") })
}

/** §6.5 / §17 rail (Laptop): a 6×3 box per nav item around its 2×1 icon; Settings last (§18). */
/** E19: the icon rail, unframed (the reference's), its items 3 rows apart. */
export function rail(v: VM, r: Rect): void {
  let y = r.y
  NAV.forEach((n, i) => {
    if (y + 4 > r.y + r.h - 4) return
    const active = v.s.view === n.view
    railItem(v.ctx, r.x + 1, y, { icon: icon(v.ctx, n.icon), big: n.icon, state: active ? "active" : v.focused("nav") && v.s.navCursor === i ? "hover" : "normal", on: v.on.view(n.view) })
    y += 4
  })
  // E19 (judging #4): the reference's + (a new playlist) after the views.
  if (y + 4 <= r.y + r.h - 4) {
    railItem(v.ctx, r.x + 1, y, { icon: icon(v.ctx, "add"), big: "add", state: "normal", on: v.on.act("playlist.new") })
    y += 4
  }
  const sy = r.y + r.h - 4
  if (sy >= y) railItem(v.ctx, r.x + 1, sy, { icon: icon(v.ctx, "settings"), big: "settings", state: v.s.overlay?.kind === "settings" ? "active" : v.focused("nav") && v.s.navCursor === NAV_SETTINGS ? "hover" : "normal", on: v.on.act("settings") })
}

/** The lines of the title block (title, artist, album, agent pick), for a width. */
/** C5: the daemon's English reason in the UI's language. */
export const localReason = (reason: string) => translateReason(reason)

/** A mood's name in the UI's language. */
export const moodName = (m: string) => (hasString(`mood.${m}`) ? t(`mood.${m}` as StringId) : m)

/** Where a label's text starts: `x`, or centered as padTo centers it (the ellipsized text). */
function textStart(text: string, x: number, w: number, align: "left" | "center"): number {
  return align === "center" ? x + Math.floor(Math.max(0, w - width(ellipsize(text, w))) / 2) : x
}

function titleBlock(v: VM, x: number, y: number, w: number, opts: { album: boolean; center?: boolean; room: number; spaced?: boolean; measure?: boolean; max?: number }): number {
  // `measure`: only count the rows (layouts place the block with it).
  const draw = !opts.measure
  const tr = v.s.remote.track!
  const align = opts.center ? "center" : "left"
  // `max`: the rows the block may take (Tablet's buttons sit right under it). The album goes
  // first, then the agent's tag (QA r3 Now Playing M8: at 81×22 nothing said the agent picked the
  // song): ◆ in warn before the title instead, as Mini and Micro show it.
  const agent = tr.by === "agent" && !!v.s.remote.dj
  const sameAlbum = tr.album && tr.album.replace(/\s*\(feat\..*?\)/i, "").toLowerCase() === tr.title.replace(/\s*\(feat\..*?\)/i, "").toLowerCase()
  let pick = agent
  const max = opts.max
  if (max !== undefined) {
    const rows = (album: boolean, tag: boolean) => 2 + (album && tr.album && !sameAlbum ? 1 : 0) + (tag ? 1 : 0)
    if (rows(opts.album, agent) > max) opts = { ...opts, album: false, spaced: false }
    if (rows(false, agent) > max) pick = false
  }
  if (agent && !pick) {
    const mark = `${icon(v.ctx, "agent")} `
    if (draw && !opts.center) label(v.ctx, x, y, { level: "h1", text: mark, w: 2, fg: v.ctx.tk.warn })
    if (!opts.center) {
      x += 2
      w = Math.max(1, w - 2)
    }
  }

  // Judging #5: a title too long for the line loses its "(feat. …)" (the artist line names them),
  // so it reads whole on one line as the reference's; else it wraps to a second line before it's
  // cut, and then the block is tight (no blank rows: it was twice the reference's height).
  const short = width(tr.title) > w ? tr.title.replace(/\s*[([](feat\.?|ft\.|with|con)\s[^)\]]*[)\]]\s*$/i, "").trim() || tr.title : tr.title
  const lines = width(short) > w && opts.room >= (opts.album ? 6 : 4) ? wrap(short, w).slice(0, 2) : [short]
  if (lines.length === 2 && wrap(short, w).length > 2) lines[1] = ellipsize(wrap(short, w).slice(1).join(" "), w)
  if (lines.length > 1) opts = { ...opts, spaced: false }
  if (draw) lines.forEach((l, i) => label(v.ctx, x, y + i, { level: "h1", text: l, w, align }))
  const ty = y + lines.length - 1
  // E6: with room, a blank row between the lines (the reference's rhythm).
  const step = opts.spaced ? 2 : 1
  // E6: the title bold in text, the artist in text, the album a step down in text-2.
  // E6 (judging #3): the artist near-white, one step under the bold title (text at ~88 %); the
  // album stays text-2.
  if (draw) label(v.ctx, x, ty + step, { level: "body", text: tr.artists, w, align, on: v.on.artist(tr, textStart(tr.artists, x, w, align)) })
  let rows = lines.length + step
  const sameAsTitle = tr.album && tr.album.replace(/\s*\(feat\..*?\)/i, "").toLowerCase() === tr.title.replace(/\s*\(feat\..*?\)/i, "").toLowerCase()
  if (opts.album && tr.album && !sameAsTitle) {
    if (opts.spaced) rows++
    // E6: the album after a disc icon at icon size (a 2×1 slot), both in text-2.
    if (draw && !opts.center && w > 8) {
      pixelIcon(v.ctx, x, y + rows, { name: "album", size: "sm", fg: v.ctx.tk.text2, bg: v.ctx.tk.panel })
      label(v.ctx, x + 3, y + rows, { level: "meta", text: tr.album, w: w - 3, on: v.on.album(tr) })
    } else if (draw) label(v.ctx, x, y + rows, { level: "meta", text: t("np.album", { album: tr.album }), w, align, on: v.on.album(tr) })
    rows++
  }
  if (pick) {
    // §6.13: the tag, then (#12) its reason on a row of its own when the line is too short for both.
    const reason = localReason(tr.reason ?? "")
    const one = `${t("dj.pickTag")} · ${reason}`
    if (!reason || width(one) <= w || rows + 2 > opts.room) {
      if (draw) agentTag(v.ctx, x, y + rows, w, { text: t("dj.pickTag"), reason, state: "active" })
      rows++
    } else {
      if (draw) agentTag(v.ctx, x, y + rows, w, { text: t("dj.pickTag"), state: "active" })
      if (draw) label(v.ctx, x + 2, y + rows + 1, { level: "meta", text: reason, w: w - 2 })
      rows += 2
    }
  }
  return rows
}

/** §11.4 / §11.5: the title block replaced by a fault or by "nothing playing" (the help wraps). */
function emptyBlock(v: VM, x: number, y: number, w: number): void {
  if (v.fault) {
    faultBlock(v.ctx, x, y, w, {
      title: t(`fault.${v.fault.id}.title` as StringId),
      help: faultHelp(v),
      key: v.fault.key,
      color: v.fault.color,
      onKey: v.on.act(v.fault.key === "R" ? "retry" : "login"),
    })
    return
  }
  label(v.ctx, x, y, { level: "h1", text: t("np.nothing"), w })
  // F11: the key hint in full, on two rows when it doesn't fit one.
  const help = t("np.nothingHelp")
  if (width(help) <= w) label(v.ctx, x, y + 1, { level: "meta", text: help, w })
  else help.split(" · ").forEach((part, i) => label(v.ctx, x, y + 1 + i, { level: "meta", text: part, w }))
}

/** A fault's help line: `blocked` says what fits the account (demo, signed out, signed in). */
export function faultHelp(v: VM): string {
  const f = v.fault!
  if (f.id === "blocked") return t(v.s.remote.demo ? "fault.blocked.helpDemo" : v.s.signedIn ? "fault.blocked.helpSigned" : "fault.blocked.help")
  // ytm's own copy when it has a build for this system (no root); else the system's package.
  return t(`fault.${f.id}.help` as StringId, f.id === "mpv" ? { cmd: fixCommand("mpv") } : undefined)
}

/**
 * A Now Playing card's size. §17: `big` = the 9×5 primary with 3×2 pixel secondaries (5 rows) and
 * 7×4 action buttons; otherwise the 7×3 primary (3 rows) and 5×3 buttons. `wave` rows: 2, or 1 when
 * tight (§17: the waveform drops to 1 row before anything else goes).
 */
export type CardSize = { cover: [number, number]; waveform: boolean; album: boolean; buttons: "boxed" | "bare"; transport: boolean; gaps?: boolean; big?: boolean; wave?: 1 | 2 | 4; mid?: boolean; packed?: boolean }

/** Rows the transport takes. */
export const transportRows = (big: boolean) => (big ? 4 : 3)

/** The rows a Now Playing card takes for a size (layouts budget with it). */
export function cardRows(size: CardSize): number {
  const gaps = size.gaps !== false
  return size.cover[1] + (gaps ? 1 : 0) + (size.waveform ? (size.wave ?? 2) + 1 : 0) + 2 + (gaps && !size.packed ? 1 : 0) + (size.transport ? transportRows(!!size.big) : 0)
}

/**
 * §15.2 degrade for a card in `avail` rows: the cover 20×10 → 16×8 → 12×6, then the waveform, then
 * the album line, then bare buttons, then the gaps. The transport is never dropped.
 */
export function fitCard(avail: number, covers: [number, number][] = [[20, 10], [16, 8], [12, 6]], big = false): CardSize {
  const steps: CardSize[] = []
  // §17: the waveform drops to 1 row before the cover shrinks.
  // E8: a 4-row waveform first (the reference's), then 2, then 1, before the cover shrinks.
  for (const cover of covers) for (const wave of [4, 2, 1] as const) steps.push({ cover, waveform: true, wave, album: true, buttons: "boxed", transport: true, big })
  const small = covers[covers.length - 1]!
  steps.push({ cover: small, waveform: false, album: true, buttons: "boxed", transport: true, big })
  steps.push({ cover: small, waveform: false, album: false, buttons: "boxed", transport: true, big })
  steps.push({ cover: small, waveform: false, album: false, buttons: "bare", transport: true, big })
  steps.push({ cover: small, waveform: false, album: false, buttons: "bare", transport: true, gaps: false, big })
  return steps.find((s) => cardRows(s) <= avail) ?? steps[steps.length - 1]!
}

/**
 * E4: a panel's header inside its frame, as the reference draws it: the 2×1 icon and the name in
 * accent on the first row, a rule across the panel under it.
 */
export function panelHeader(v: VM, x: number, y: number, w: number, title: string, iconName: IconName): void {
  const tk = v.ctx.tk
  pixelIcon(v.ctx, x, y, { name: iconName, size: "sm", fg: tk.accent, bg: tk.panel })
  label(v.ctx, x + 3, y, { level: "h2", text: title, w: w - 3 })
  separator(v.ctx, x, y + 1, w)
}

/** §8.1 / §8.2 / §8.3 Now Playing card inside a content rect. */
export function nowPlaying(v: VM, inner: Rect, size: CardSize, pad = 0): void {
  const r = v.s.remote
  const tr = r.track
  const [cw, ch] = size.cover
  const gaps = size.gaps !== false
  const cx = inner.x
  let y = inner.y
  const showTrack = !!tr && !v.fault
  const ir = coverImageRect({ x: 0, y: 0, w: cw, h: ch })
  cover(v.ctx, { x: cx, y, w: cw, h: ch }, { image: showTrack && tr!.thumb ? v.cover(tr!.thumb, ir.w, ir.h) : null, sharp: showTrack && tr!.thumb ? v.sharp(tr!.thumb, ir.w, ir.h) : null, state: showTrack ? "normal" : "disabled" })
  mark(v.ctx, "E5", { x: cx, y, w: cw, h: ch })
  // Judging #5: 2 cols between the cover and the text (the album line was cut by one).
  const tx = cx + cw + 2
  // QA: the text column runs to a cell from the frame (the title truncates late).
  // Judging #4: the text column keeps 2 cols from the frame (the wrapped title touched it).
  const tw = Math.max(0, inner.x + inner.w - tx)
  mark(v.ctx, "E6", { x: tx, y, w: tw, h: Math.max(1, ch - 4) })
  if (showTrack) {
    const boxed = size.buttons === "boxed"
    // §17: 7×4 action buttons with 3×2 pixel icons when the cover is tall enough for them.
    // The spec'd buttons (6×2 images or 7×3 glyph forms), gaps of about 27 % of their width.
    const [bw0, bh0] = iconButtonSize(v.ctx)
    // Gaps of about 27 % of the width with images; a cell with glyphs (the text column is narrow).
    const step = bw0 + (v.ctx.pixImage ? Math.max(1, Math.round(bw0 * 0.27)) : 1)
    const bigButtons = boxed && !!size.big && ch >= 6 && tw >= step * 2 + bw0
    const bh = bigButtons ? bh0 : 3
    // E6 / E7: the text top-aligned with the cover, the buttons bottom-aligned with it.
    const spaced = ch - (boxed ? bh : 1) >= 6
    const tOpts = { album: size.album, room: ch - (boxed ? bh + 1 : 2), spaced }
    const need = titleBlock(v, tx, y, tw, { ...tOpts, measure: true })
    // E19 packed (Laptop, judging #6): the buttons right under the album line, as the reference's.
    const under = y + need + 1
    const by = size.packed && boxed && under + bh <= y + ch ? under : Math.max(y + need, y + ch - (boxed ? bh : 1))
    // E19 (judging #3): the text top-aligned with the cover, the buttons at its bottom (the reference's).
    const ty = y
    titleBlock(v, tx, ty, tw, tOpts)
    // M14: + adds to a playlist (a quick menu of yours; the queue when signed out), never re-queues.
    mark(v.ctx, "E7", { x: tx, y: by, w: Math.min(tw, 28), h: bh })
    if (bigButtons) {
      iconButton(v.ctx, tx, by, { icon: "", big: r.liked ? "heartFull" : "heart", toggled: r.liked, on: v.on.act("like", tr ? { videoId: tr.id, track: tr } : {}) })
      // + adds the song to one of your playlists (the queue when signed out).
      iconButton(v.ctx, tx + step, by, { icon: "", big: "add", on: v.on.act("playlist.menu") })
      iconButton(v.ctx, tx + step * 2, by, { icon: "", big: "more", on: v.on.rowMenu("player", 0) })
    } else if (boxed) {
      iconButton(v.ctx, tx, by, { icon: r.liked ? icon(v.ctx, "heartFull") : icon(v.ctx, "heart"), toggled: r.liked, on: v.on.act("like", tr ? { videoId: tr.id, track: tr } : {}) })
      iconButton(v.ctx, tx + 6, by, { icon: icon(v.ctx, "add"), on: v.on.act("playlist.menu") })
      iconButton(v.ctx, tx + 12, by, { icon: icon(v.ctx, "more"), on: v.on.rowMenu("player", 0) })
    } else {
      heart(v.ctx, tx, by, { liked: r.liked, glyphs: [icon(v.ctx, "heart"), icon(v.ctx, "heartFull")], on: v.on.act("like", tr ? { videoId: tr.id, track: tr } : {}) })
      bareIcon(v.ctx, tx + 2, by, { icon: icon(v.ctx, "add"), on: v.on.act("playlist.menu") })
      bareIcon(v.ctx, tx + 5, by, { icon: icon(v.ctx, "more"), on: v.on.rowMenu("player", 0) })
    }
  } else emptyBlock(v, tx, y, tw)
  // Spare rows (E19): spread over the gaps under the cover, under the waveform and over the
  // transport (judging #5: half of them over the transport read as an empty band).
  // Packed (Laptop, judging #6): no blank row over the transport (its outline keeps the margin),
  // at most 1 spare row a gap, the rest to the waveform's height.
  const gapsN = size.waveform ? 3 : 2
  const packed = !!size.packed
  const spread = packed ? Math.min(pad, gapsN) : pad
  const share = (i: number) => Math.floor(spread / gapsN) + (i < spread % gapsN ? 1 : 0)
  // QA r3 visual M4: the waveform tops out at 4 rows (E8, the reference's Laptop: ~2–4); what the
  // packed card has left is a blank band over the time, not a 7-row waveform.
  const waveExtra = packed && size.waveform ? Math.max(0, Math.min(4 - (size.wave ?? 2), pad - spread)) : 0
  const rest = packed ? Math.max(0, pad - spread - waveExtra) : 0
  y += ch + (gaps ? 1 : 0) + share(0)
  const fullW = inner.w
  if (size.waveform) {
    const wr = (size.wave ?? 2) + waveExtra
    waveform(v.ctx, inner.x, y, fullW, wr, { levels: v.vis.history, series: true, image: "wave-np", state: showTrack ? "normal" : "disabled" })
    mark(v.ctx, "E8", { x: inner.x, y, w: fullW, h: wr })
    y += wr + 1 + share(2)
  }
  y += rest
  progressBlock(v, inner.x, y, fullW)
  y += 2 + (gaps && !packed ? 1 : 0) + share(1)
  if (size.transport) transport(v, inner.x, y, fullW, size.big ? "lg" : size.mid ? "md" : "sm")
}

export function progressBlock(v: VM, x: number, y: number, w: number): void {
  const r = v.s.remote
  const dur = v.dur
  // E9 (judging #3): the time in a soft light accent, regular weight.
  label(v.ctx, x, y, { level: "body", fg: mix(v.ctx.tk.accent, v.ctx.tk.text, 0.45), text: r.track ? `${clock(v.pos)} / ${clock(dur)}` : "", w })
  mark(v.ctx, "E9", { x, y, w: Math.min(w, 16), h: 1 })
  mark(v.ctx, "E10", { x, y: y + 1, w, h: 1 })
  const value = dur > 0 ? v.pos / dur : 0
  const rect = { x, y: y + 1, w, h: 1 }
  slider(v.ctx, x, y + 1, w, { value, thick: true, state: !r.track ? "disabled" : v.s.scrub !== null ? "active" : "normal", preview: v.s.scrub !== null ? clock(v.s.scrub) : undefined, on: v.on.seek(rect) })
}

/**
 * §8.1 transport, centered: ⇄ ⏮ [primary] ⏭ ↻ and the volume slider at the right. §17 `big`: the
 * 9×5 primary with a 5×3 pixel icon and 3×2 pixel secondaries on its middle rows (5 rows); else the
 * 7×3 primary with glyphs on its middle row (3 rows).
 */
export function transport(v: VM, x: number, y: number, w: number, mode: "lg" | "md" | "sm" | "line" = "sm"): void {
  const big = mode === "lg"
  mark(v.ctx, "E11", { x, y, w, h: big ? 5 : mode === "line" ? 1 : 3 })
  const r = v.s.remote
  // F9: under a fault nothing claims to play: ▶, disabled.
  const playing = !!r.track && !r.paused && !v.fault
  const usable = !v.fault && (!!r.track || v.s.queue.length > 0)
  const primary = { icon: playing ? icon(v.ctx, "pause") : icon(v.ctx, "play"), state: (usable ? "normal" : "disabled") as CState, loading: !v.fault && !!r.track && r.loading, on: v.on.act("toggle") }
  let cx: number
  // A terminal with a limited glyph set and no images (Terminal.app, iTerm2 < 3.5, Windows Terminal,
  // the Windows console): five equal glyph buttons, centered in the row's rows
  // (odd/tasks/macos-terminals.md; the console maps their glyphs to Consolas').
  if ((mode === "lg" || mode === "md") && v.ctx.glyphs && v.ctx.glyphs !== "any" && !v.ctx.pixImage) {
    glyphTransport(v.ctx, x, y + (big ? 1 : 0), w, [
      { name: "shuffle", toggled: r.shuffle, on: v.on.act("shuffle") },
      { name: "prev", state: r.track ? "normal" : "disabled", on: v.on.act("prev") },
      { name: playing ? "pause" : "play", primary: true, state: primary.state, on: primary.on },
      { name: "next", state: r.track ? "normal" : "disabled", on: v.on.act("next") },
      { name: "repeat", toggled: r.repeat, on: v.on.act("repeat") },
    ])
    return
  }
  if (mode === "line") {
    // One row of glyphs, as Mini's: ⇄ ⏮ ❚❚ ⏭ ↻ (the button shows what it does; it blinks loading).
    const blink = primary.loading && Math.floor(v.ctx.now / 125) % 2 === 1
    let bx = x + Math.max(0, Math.floor((w - 17) / 2))
    bx += toggleIcon(v.ctx, bx, y, { icon: icon(v.ctx, "shuffle"), state: r.shuffle ? "active" : "normal", on: v.on.act("shuffle") })
    bx += bareIcon(v.ctx, bx, y, { icon: icon(v.ctx, "prev"), state: r.track ? "normal" : "disabled", on: v.on.act("prev") })
    bx += bareIcon(v.ctx, bx, y, { icon: blink ? " " : primary.icon, state: !usable ? "disabled" : playing ? "active" : "normal", on: primary.on })
    bx += bareIcon(v.ctx, bx, y, { icon: icon(v.ctx, "next"), state: r.track ? "normal" : "disabled", on: v.on.act("next") })
    toggleIcon(v.ctx, bx, y, { icon: icon(v.ctx, "repeat"), state: r.repeat ? "active" : "normal", on: v.on.act("repeat") })
    return
  }
  if (big) {
    // E11: the five controls evenly spaced (a compact centered group on wide panels, E20), the row
    // centered on the 10×4 primary (its 2-row icon exactly in the middle).
    const slot = Math.min(w / 5, 13)
    const x0 = x + (w - slot * 5) / 2
    const at = (i: number, cw: number) => Math.round(x0 + slot * (i + 0.5) - cw / 2)
    const iy = y + 1
    toggleIcon(v.ctx, at(0, 4), iy, { icon: "", big: "shuffle", state: r.shuffle ? "active" : "normal", on: v.on.act("shuffle") })
    // On: a dot under the toggle (the icon itself never fills).
    if (r.shuffle) label(v.ctx, at(0, 4) + 1, iy + 2, { level: "caption", state: "active", text: "•", w: 2, align: "center" })
    if (r.repeat) label(v.ctx, at(4, 4) + 1, iy + 2, { level: "caption", state: "active", text: "•", w: 2, align: "center" })
    bareIcon(v.ctx, at(1, 4), iy, { icon: "", big: "prev", state: r.track ? "normal" : "disabled", on: v.on.act("prev") })
    primaryButton(v.ctx, at(2, 10), y, { ...primary, big: playing ? "pause" : "play" })
    bareIcon(v.ctx, at(3, 4), iy, { icon: "", big: "next", state: r.track ? "normal" : "disabled", on: v.on.act("next") })
    toggleIcon(v.ctx, at(4, 4), iy, { icon: "", big: "repeat", state: r.repeat ? "active" : "normal", on: v.on.act("repeat") })
    return
  } else if (mode === "md") {
    // Tablet under 26 rows: the 7×3 primary between 4×2 pixel secondaries, centered on its middle
    // (QA r3 visual H1: the same rounded shape as the big one, the fill to its rim, the icon the
    // row's biggest; it was a glyph box with a tiny ❚❚ inside an inset fill).
    const total = 4 + 2 + 4 + 2 + 7 + 2 + 4 + 2 + 4
    cx = x + Math.max(0, Math.floor((w - total) / 2))
    cx += toggleIcon(v.ctx, cx, y, { icon: "", big: "shuffle", state: r.shuffle ? "active" : "normal", on: v.on.act("shuffle") }) + 2
    cx += bareIcon(v.ctx, cx, y, { icon: "", big: "prev", state: r.track ? "normal" : "disabled", on: v.on.act("prev") }) + 2
    primaryButton(v.ctx, cx, y, { ...primary, big: playing ? "pause" : "play", size: [7, 3] })
    cx += 7 + 2
    cx += bareIcon(v.ctx, cx, y, { icon: "", big: "next", state: r.track ? "normal" : "disabled", on: v.on.act("next") }) + 2
    cx += toggleIcon(v.ctx, cx, y, { icon: "", big: "repeat", state: r.repeat ? "active" : "normal", on: v.on.act("repeat") })
  } else {
    const total = 3 + 3 + 2 + 7 + 2 + 3 + 3
    cx = x + Math.max(0, Math.floor((w - total) / 2))
    cx += toggleIcon(v.ctx, cx, y + 1, { icon: icon(v.ctx, "shuffle"), state: r.shuffle ? "active" : "normal", on: v.on.act("shuffle") })
    cx += bareIcon(v.ctx, cx, y + 1, { icon: icon(v.ctx, "prev"), state: r.track ? "normal" : "disabled", on: v.on.act("prev") })
    cx += 1
    primaryButton(v.ctx, cx, y, primary)
    cx += 8
    cx += bareIcon(v.ctx, cx, y + 1, { icon: icon(v.ctx, "next"), state: r.track ? "normal" : "disabled", on: v.on.act("next") })
    cx += toggleIcon(v.ctx, cx, y + 1, { icon: icon(v.ctx, "repeat"), state: r.repeat ? "active" : "normal", on: v.on.act("repeat") })
  }
  // The reference has no volume control on this row: + / - and the volume toast (DESIGN-ISSUES #24).
  void cx
}

export function vizPanel(v: VM, r: Rect, fullscreenHint = false): void {
  mark(v.ctx, "E18", r)
  const inner = frame(v.ctx, r, { state: v.focused("viz") ? "hover" : "normal" })
  // The tab row uses the frame's inside to a cell from the border (the reference's four fit).
  const tabWin = vizTabWindow(inner.w + 2, v.s.viz)
  underlineTabs(
    v.ctx,
    inner.x - 1,
    inner.y,
    inner.w + 2,
    // More tabs than fit: a window that keeps the active one in view (‹ › mark what's hidden).
    tabWin.map((i, k) => {
      // An arrow picks the hidden tab next to it.
      const to = i === -1 ? tabWin[k + 1]! - 1 : i === -2 ? tabWin[k - 1]! + 1 : i
      return { label: i < 0 ? (i === -1 ? "‹" : "›") : t(VIZ_LABELS[i]!), state: (v.s.viz === i ? "active" : "normal") as CState, on: v.on.act("viz", { mode: VIZ_NAMES[to] }) }
    }),
  )
  // E18: the terrain fills the frame edge to edge (a cell from each side); the others keep the padding.
  const edge = v.s.viz === 0 ? 2 : 0
  const area = { x: inner.x - edge, y: inner.y + 2, w: inner.w + 2 * edge, h: Math.max(0, inner.h - 2 - (fullscreenHint ? 1 : 0)) }
  vizArea(v, area)
}

/** The visualizer tabs that fit `w` (as underlineTabs draws them), the active one in view; -1/-2: ‹ ›. */
export function vizTabWindow(w: number, active: number): number[] {
  const n = VIZ_LABELS.length
  const label = (i: number) => (i === -1 ? "‹" : i === -2 ? "›" : t(VIZ_LABELS[i]!))
  const fits = (ids: number[]) => underlineTabsWidth(ids.map(label)) <= w
  const all = Array.from({ length: n }, (_, i) => i)
  if (fits(all)) return all
  // §10 v1.4 (QA r3 motion M7): ‹ / › for the tabs hidden on each side (judging #3 had dropped
  // them, and three modes were nowhere on screen).
  const ids = (s: number, e: number) => Array.from({ length: e - s }, (_, k) => s + k)
  const withArrows = (s: number, e: number) => [...(s > 0 ? [-1] : []), ...ids(s, e), ...(e < n ? [-2] : [])]
  let start = Math.max(0, Math.min(active, n - 1))
  let end = start + 1
  // Grow to the right, then to the left, while it fits with the arrows it then needs.
  while (end < n && fits(withArrows(start, end + 1))) end++
  while (start > 0 && fits(withArrows(start - 1, end))) start--
  return withArrows(start, end)
}

export function vizArea(v: VM, area: Rect): void {
  if (area.h <= 0) return
  if (v.s.remote.track && !v.vis.signal) return noSignal(v.ctx, area, t("viz.noSignal"))
  switch (v.s.viz) {
    case 0:
      return terrain(v.ctx, area, { motion: v.terrain })
    case 1:
      return spectrum(v.ctx, area, { bands: v.vis.bands, peaks: v.vis.peaks })
    case 2:
      return wavesRibbons(v.ctx, area, { motion: v.waves })
    case 3:
      return scope(v.ctx, area, { motion: v.scope, beat: v.vis.beat })
    case 4:
      return mirrorBars(v.ctx, area, { bands: v.vis.bands })
    case 5:
      return radial(v.ctx, area, { bands: v.vis.bands, beat: v.vis.beat, energy: v.vis.energy ?? 0 })
    case 6:
      return spectrogram(v.ctx, area, { motion: v.spectrogram })
    default:
      return synthSun(v.ctx, area, { motion: v.sun })
  }
}

/** §8.9 EQ panel: a vertical slider per band, the focused one's dB above it; presets as pills. */
export function eqPanel(v: VM, r: Rect, presets: string[]): void {
  const inner = frame(v.ctx, r, { title: t("eq.title"), state: v.focused("eq") ? "hover" : "normal" })
  const eq = v.s.remote.eq
  const bands = eq.gains.length
  const gap = Math.max(2, Math.floor(inner.w / bands))
  const h = Math.max(3, inner.h - 3)
  eq.gains.forEach((g, b) => {
    const x = inner.x + b * gap + 1
    const rect = { x, y: inner.y + 1, w: 1, h }
    const focused = v.focused("eq") && v.s.eqBand === b
    vslider(v.ctx, x, inner.y + 1, h, { value: (g + 12) / 24, state: !eq.on ? "disabled" : focused ? "hover" : "normal", preview: t("eq.db", { db: g > 0 ? `+${g}` : g }), on: v.on.eqBand(b, rect) })
  })
  // QA r2 M7: each band's frequency under its slider (Pre, 31 … 16k), when there's the row.
  if (inner.h >= 6) {
    EQ_BANDS.forEach((f, b) => {
      const x = inner.x + b * gap + 1
      const focused = v.focused("eq") && v.s.eqBand === b
      label(v.ctx, x - 1, inner.y + 1 + h, { level: focused ? "body" : "meta", text: b === 0 ? t("eq.preamp") : f, w: 3, align: "center" })
    })
  }
  // The presets that fit, from the one that keeps the active preset in view (11 don't fit).
  const fits = (from: number, upTo: number) => presets.slice(from, upTo + 1).reduce((w, n) => w + pillWidth(n) + 1, 0) <= inner.w + 1
  const active = Math.max(0, presets.indexOf(eq.preset))
  let first = 0
  while (first < active && !fits(first, active)) first++
  let px = inner.x
  for (const name of presets.slice(first)) {
    if (px + pillWidth(name) > inner.x + inner.w) break
    px += pill(v.ctx, px, inner.y + inner.h - 1, { label: name, state: eq.preset === name ? "active" : "normal", on: v.on.eqPreset(name) }) + 1
  }
}

/** The EQ's bands: the preamp (its label from t()), then 31 Hz … 16 kHz (§8.9). */
const EQ_BANDS = ["", "31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"]

/** A row's glyphs. */
const glyphs = (v: VM) => ({ play: icon(v.ctx, "play"), heart: [icon(v.ctx, "heart"), icon(v.ctx, "heartFull")] as [string, string], agent: icon(v.ctx, "agent") })

/**
 * A list of rows (songs, albums, playlists, moods, headings) in `r`: header, rows (3 tall with
 * thumbnails when `tall`), the cursor kept in view, a scrollbar. Clicks and the wheel go to `id`.
 */
export function rowList(v: VM, r: Rect, id: string, rows: Row[], opts: { tall: boolean; header?: boolean; empty?: string; playing?: number; first?: number }): void {
  const ls = list(v.s, id)
  const focused = v.focusedList() === id
  region(v.ctx, r, { wheel: v.on.wheel(id) })
  if (!rows.length) {
    emptyState(v.ctx, { x: r.x, y: r.y, w: r.w, h: Math.min(r.h, 3) }, { text: opts.empty ?? t("empty.list") })
    return
  }
  let y = r.y
  const w = r.w - 1
  if (opts.header && r.h > 4) {
    listHeader(v.ctx, r.x, y, w, opts.tall, { num: t("col.number"), title: t("col.title"), artist: t("col.artist"), duration: t("col.duration") })
    mark(v.ctx, "E13", { x: r.x, y, w, h: 1 })
    y += 1
  }
  if (opts.tall) {
    separator(v.ctx, r.x, y, w)
    y += 1
  }
  // E14: tall rows are 2 (the content row, the rule row): 12 in the queue, as the reference's.
  const rowH = opts.tall ? 2 : 1
  const cy = (y0: number) => y0
  const fit = Math.max(1, Math.floor((r.y + r.h - y) / rowH))
  ls.fit = fit
  ls.cursor = Math.max(0, Math.min(rows.length - 1, ls.cursor))
  if (ls.cursor < ls.top) ls.top = ls.cursor
  if (ls.cursor >= ls.top + fit) ls.top = ls.cursor - fit + 1
  ls.top = Math.max(0, Math.min(ls.top, Math.max(0, rows.length - fit)))
  // E15 (the reference's): the playing song is `▶ 1`, the next 2 (DESIGN-ISSUES #26); QA r3 H3:
  // toasts, Q markers, Mini's up next, `ytm queue` and MCP use the same numbers. `first`: the
  // number of the first row (Mini's up next starts at the next song, 2).
  let n = opts.first ?? 1
  for (let i = 0; i < ls.top; i++) if (rows[i]!.kind === "song") n++
  mark(v.ctx, "E14", { x: r.x, y: y + (opts.playing === ls.top ? rowH : 0), w, h: Math.min(r.y + r.h - y, rowH * 6) })
  for (let i = ls.top; i < rows.length && y + rowH <= r.y + r.h; i++) {
    const row = rows[i]!
    if (i === opts.playing) mark(v.ctx, "E15", { x: r.x, y: y - 1, w, h: rowH + 1 })
    const sel = i === ls.cursor ? (focused ? "focused" : "unfocused") : null
    if (row.kind === "heading") {
      // A heading: its name, then (tall) the rule the next row's frame can sit on.
      label(v.ctx, r.x, y, { level: "h1", text: row.title, w })
      if (opts.tall) separator(v.ctx, r.x, y + 1, w)
      y += opts.tall ? 2 : 1
      continue
    }
    // Songs are numbered; albums, playlists and artists carry their icon instead (F13).
    const index = row.kind === "song" ? n++ : 0
    if (row.kind === "song") {
      const tr = row.track
      trackRow(v.ctx, r.x, cy(y), w, {
        index,
        title: tr.title,
        artist: tr.artists,
        album: tr.album,
        duration: tr.duration ? clock(tr.duration) : "",
        liked: v.liked(tr.id),
        playing: opts.playing === i,
        // QA r3 visual M7: in a fault (or loading) nothing plays: the indicator freezes in text-2.
        paused: v.s.remote.paused || !!v.fault || !v.s.remote.playing,
        selected: sel,
        // In the queue itself rows are numbered; elsewhere a song already upcoming shows Qn.
        queuedAt: id === "queue" || id === "upnext" || id === "radio" ? null : v.queuedAt(tr.id),
        agent: tr.by === "agent",
        reason: tr.reason ? localReason(tr.reason) : undefined,
        flash: v.flash(tr.id),
        thumb: opts.tall && tr.thumb ? v.cover(tr.thumb, 2, 1) : null,
        sharp: opts.tall && tr.thumb ? v.sharp(tr.thumb, 4, 2) : null,
        tall: opts.tall,
        glyphs: glyphs(v),
        on: v.on.row(id, i),
        onMenu: v.on.rowMenu(id, i),
        onArtist: v.on.artist(tr),
      })
    } else if (row.kind === "mood") {
      // The mood's own icon (as in the sidebar), else the generic one.
      const moodIcon = `mood.${row.id}` as IconName
      listItem(v.ctx, r.x, cy(y), w, { text: row.title, meta: row.meta, iconName: (ICON_NAMES as string[]).includes(moodIcon) ? moodIcon : "explore", selected: sel, on: v.on.row(id, i), state: v.s.remote.mood === row.id ? "active" : "normal" })
    } else {
      trackRow(v.ctx, r.x, cy(y), w, {
        index,
        title: row.title,
        artist: row.meta,
        duration: "",
        noHeart: true,
        kindIcon: icon(v.ctx, row.kind === "album" ? "album" : row.kind === "playlist" ? "playlists" : "explore"),
        selected: sel,
        thumb: opts.tall && row.thumb ? v.cover(row.thumb, 2, 1) : null,
        sharp: opts.tall && row.thumb ? v.sharp(row.thumb, 4, 2) : null,
        tall: opts.tall,
        glyphs: glyphs(v),
        on: v.on.row(id, i),
        onMenu: v.on.rowMenu(id, i),
      })
    }
    y += rowH
  }
  scrollbar(v.ctx, r.x + r.w - 1, r.y, r.h, { top: ls.top, visible: fit, total: rows.length, focused })
}

/** The search view: the input, then suggestions or the grouped results. */
function searchView(v: VM, r: Rect, tall: boolean): void {
  const q = v.s.search
  searchInput(v.ctx, r.x, r.y, r.w, {
    value: q.value,
    placeholder: q.focused ? t("search.placeholder") : `${t("search.placeholder")} · ${t("search.placeholderKey")}`,
    icon: icon(v.ctx, "search"),
    state: q.focused ? (q.selected && q.value ? "active" : "hover") : "normal",
    lastKey: q.lastKey,
    on: v.on.focusSearch,
  })
  const body = { x: r.x, y: r.y + 4, w: r.w, h: r.h - 4 }
  if (q.focused && q.suggestions.length && q.value !== q.submitted) {
    q.suggestions.forEach((sug, i) => {
      if (i < body.h) listItem(v.ctx, body.x, body.y + i, body.w, { text: sug, icon: icon(v.ctx, "search"), selected: q.sugIndex === i ? "focused" : null, on: v.on.row("suggestions", i) })
    })
    return
  }
  if (q.loading) return void emptyState(v.ctx, { ...body, h: 2 }, { text: t("loading") })
  if (q.error) return void emptyState(v.ctx, { ...body, h: 2 }, { text: t(q.error as StringId) })
  const rows = v.rows("search")
  if (!q.submitted) {
    // §11.5: first run, nothing searched: Home's first shelf under its name.
    const home = v.rows("recommended")
    if (home.length) {
      label(v.ctx, body.x, body.y, { level: "caption", text: t(v.s.home.error ? "search.homeFailed" : "search.pick"), w: body.w })
      // QA r3 first run M5: where the shelf's heading and two tall rows don't fit (Tablet at 22 rows
      // showed none), one-row rows: the heading and at least two songs to pick.
      const roomy = body.h - 1 >= 2 + 2 * 2
      rowList(v, { ...body, y: body.y + 1, h: body.h - 1 }, "recommended", home, { tall: tall && roomy, header: false, playing: home.findIndex((x) => x.kind === "song" && x.track.id === v.s.remote.track?.id) })
    } else emptyState(v.ctx, { ...body, h: 2 }, { text: t("search.homeFailed") })
    return
  }
  rowList(v, body, "search", rows, { tall, header: true, empty: t("search.noResults", { q: q.submitted }), playing: rows.findIndex((x) => x.kind === "song" && x.track.id === v.s.remote.track?.id) })
}

/** The open artist / album / playlist page (DESIGN-ISSUES #2). */
function pageView(v: VM, r: Rect, tall: boolean): void {
  const p = v.s.page!
  label(v.ctx, r.x, r.y, { level: "h1", text: p.title || t("loading"), w: r.w })
  label(v.ctx, r.x, r.y + 1, { level: "meta", text: p.meta, w: r.w })
  let px = r.x
  // M17: ghost pills (accent icons), filled only on hover; each with its §7 icon.
  px += pill(v.ctx, px, r.y + 3, { label: t("page.play"), icon: icon(v.ctx, "play"), on: v.on.act("page.play") }) + 1
  px += pill(v.ctx, px, r.y + 3, { label: t("page.shuffle"), icon: icon(v.ctx, "shuffle"), on: v.on.act("page.shuffle") }) + 1
  pill(v.ctx, px, r.y + 3, { label: t("page.radio"), icon: icon(v.ctx, "radio"), on: v.on.act("page.radio") })
  let y = r.y + 5
  if (p.kind === "artist") {
    compactTabs(v.ctx, r.x, y, r.w, [
      { label: t("tab.songs"), state: p.tab === "songs" ? "active" : "normal", on: v.on.pageTab("songs") },
      { label: t("tab.albums"), state: p.tab === "albums" ? "active" : "normal", on: v.on.pageTab("albums") },
    ])
    y += 2
  }
  if (p.loading) return void emptyState(v.ctx, { x: r.x, y, w: r.w, h: 2 }, { text: t("loading") })
  const rows = v.rows("page")
  rowList(v, { x: r.x, y, w: r.w, h: r.y + r.h - y }, "page", rows, { tall, header: true, playing: rows.findIndex((x) => x.kind === "song" && x.track.id === v.s.remote.track?.id) })
}

/**
 * QA r3 first run M11 (§11.5): signed out, the library's lists aren't empty, they're out of reach:
 * they say how to sign in.
 */
const signedOutEmpty = (v: VM) => (!v.s.signedIn && !v.s.remote.demo ? t("err.signedOut") : undefined)

/** The content panel (§8.1 right frame; §8.2 with fewer tabs). */
export function contentPanel(v: VM, r: Rect, opts: { tabs: "all" | "short" | "none" }): void {
  // §16 #2 (QA r2 M4): an artist or album page is one frame titled `◉ {album}` / `{artist}`.
  const page = v.s.view === "page" && v.s.page && v.s.page.title ? v.s.page : null
  const titled = page ? { title: page.title, ...(page.kind === "album" ? { icon: icon(v.ctx, "album"), iconName: "album" as IconName } : {}) } : {}
  const inner = frame(v.ctx, r, { state: v.focused("list") || v.focused("search") ? "hover" : "normal", ...titled })
  const area = { x: inner.x - 1, y: inner.y, w: inner.w + 2, h: inner.h }
  const tall = true
  const s = v.s
  if (s.view === "search") return searchView(v, area, tall)
  if (s.view === "page" && s.page) return pageView(v, area, tall)
  if (s.view === "library") {
    tallTabs(
      v.ctx,
      area.x,
      area.y,
      area.w,
      (["playlists", "songs", "albums", "artists"] as const).map((k) => ({
        label: t(k === "playlists" ? "nav.playlists" : k === "songs" ? "tab.songs" : k === "albums" ? "tab.albums" : "search.artists"),
        icon: icon(v.ctx, k === "playlists" ? "playlists" : k === "songs" ? "liked" : k === "albums" ? "album" : "explore"),
        big: k === "playlists" ? "playlists" : k === "songs" ? "liked" : k === "albums" ? "album" : "explore",
        state: s.libTab === k ? "active" : "normal",
        on: v.on.libTab(k),
      })),
    )
    const cur = v.current()
    return rowList(v, { ...area, y: area.y + 3, h: area.h - 3 }, cur.id, cur.rows, { tall, header: cur.rows[0]?.kind === "song", empty: signedOutEmpty(v), playing: cur.rows.findIndex((x) => x.kind === "song" && x.track.id === s.remote.track?.id) })
  }
  if (s.view === "playlists" || s.view === "liked") {
    const cur = v.current()
    label(v.ctx, area.x, area.y, { level: "h2", text: t(s.view === "playlists" ? "nav.playlists" : "nav.liked"), w: area.w })
    return rowList(v, { ...area, y: area.y + 2, h: area.h - 2 }, cur.id, cur.rows, { tall, header: cur.rows[0]?.kind === "song", empty: signedOutEmpty(v), playing: cur.rows.findIndex((x) => x.kind === "song" && x.track.id === s.remote.track?.id) })
  }
  // Home: Cola (n) · Recomendado · Explorar · Radio.
  const tabs = (opts.tabs === "all" ? (["queue", "recommended", "explore", "radio"] as const) : (["queue", "explore"] as const)).map((k) => ({
    label: k === "queue" ? t("tab.queue", { n: Math.max(0, s.queue.length - Math.max(0, s.remote.index + 1)) }) : t(`tab.${k}` as StringId),
    icon: icon(v.ctx, k === "queue" ? "queue" : k === "recommended" ? "recommended" : k === "explore" ? "explore" : "radio"),
    big: (k === "queue" ? "queue" : k === "recommended" ? "recommended" : k === "explore" ? "explore" : "radio") as IconName,
    state: (s.homeTab === k ? "active" : "normal") as CState,
    on: v.on.homeTab(k),
  }))
  const strip = opts.tabs === "none" ? 0 : 3
  if (strip) tallTabs(v.ctx, area.x, area.y, area.w, tabs)
  if (strip) mark(v.ctx, "E12", { x: r.x, y: r.y, w: r.w, h: strip + 1 })
  const cur = v.current()
  const body = { ...area, y: area.y + strip, h: area.h - strip }
  if (cur.id === "explore" && s.remote.dj !== undefined && s.agentActed) {
    djLine(v, body.x, body.y, body.w)
    moodReasonLine(v, body.x, body.y + 1, body.w)
    body.y += 2
    body.h -= 2
  }
  rowList(v, body, cur.id, cur.rows, {
    tall,
    header: cur.id !== "explore",
    empty: cur.id === "queue" ? t("empty.queue") : undefined,
    // The queue's rows start at the playing song: ▶ 1, then 2, 3… as `ytm queue`, ytm_queue_list,
    // the toasts and the Q markers number them (QA r3 H3).
    playing: cur.id === "queue" ? (s.remote.index >= 0 && s.remote.track ? 0 : -1) : cur.rows.findIndex((x) => x.kind === "song" && x.track.id === s.remote.track?.id),
  })
}

/** §11.3 hints for the focused area, as hint-bar entries; the fix first in a fault. */
export function hints(v: VM): Hint[] {
  const s = v.s
  const out: Hint[] = []
  if (v.fault) out.push({ key: v.fault.key, desc: t(v.fault.key === "R" ? "key.retry" : "key.login"), fault: true })
  const f = s.focus
  const cur = v.focusedList()
  // §11.3 by what's selected: the row's kind, not only the list it's in.
  const row = cur ? v.rows(cur)[list(s, cur).cursor] : undefined
  if (f === "search") out.push({ key: t("key.enter"), desc: t("key.search") }, { key: "↑ ↓", desc: t("key.suggestions") }, { key: t("key.esc"), desc: t("key.leave") })
  else if (f === "viz") out.push({ key: keyOf("viz"), desc: t("key.mode") }, { key: keyOf("fullscreen"), desc: t("key.fullscreen") })
  // QA r2 M7: the EQ's own keys while it has the focus (← → aren't Previous/Next there).
  else if (f === "eq") out.push({ key: "← →", desc: t("key.band") }, { key: "↑ ↓", desc: t("key.db") }, { key: t("key.esc"), desc: t("key.leave") })
  else if (f === "list" && cur === "queue")
    out.push({ key: t("key.enter"), desc: t("key.jumpHere") }, { key: keyOf("queue.remove"), desc: t("key.remove") }, { key: joinCaps([capOf("S-up"), capOf("S-down")]), desc: t("key.move") }, { key: keyOf("queue.undo"), desc: t("key.undo") })
  else if (f === "list" && row?.kind === "mood") out.push({ key: t("key.enter"), desc: t("key.moodHint") })
  else if (f === "list" && row && row.kind !== "song" && row.kind !== "heading") out.push({ key: t("key.enter"), desc: t("key.open") }, { key: keyOf("shuffle-play"), desc: t("key.shuffle") }, { key: t("key.esc"), desc: t("key.back") })
  else if (f === "list") out.push({ key: t("key.enter"), desc: t("key.play") }, { key: keyOf("queue.add"), desc: t("key.add") }, { key: keyOf("queue.next"), desc: t("key.playNext") }, { key: keyOf("radio"), desc: t("key.radio") })
  else
    out.push(
      // E17: the reference's eight groups (Shift+← → seek stays in `?`).
      { key: t("key.space"), desc: t("key.playPause"), rank: 9 },
      { key: "← →", desc: t("key.prevNext"), rank: 8 },
      { key: "↑ ↓", desc: t("key.navigate"), rank: 3 },
      { key: t("key.enter"), desc: t("key.select"), rank: 6 },
      { key: capOf("L"), desc: t("key.like"), rank: 7 },
      { key: "P", desc: t("key.playlist"), rank: 2 },
    )
  if (f !== "search") out.push({ key: keyOf("search"), desc: t("key.search") })
  out.push({ key: keyOf("help"), desc: t("key.help") })
  return out
}

/** §8.1 the hint bar frame (3 rows). */
export function hintFrame(v: VM, r: Rect): void {
  mark(v.ctx, "E17", r)
  hintPanel(v.ctx, r, hints(v), f2(v))
}
const f2 = (v: VM) => (v.s.focus === "search" ? 1 : 2)

export { width }

/**
 * E20 Tablet Now Playing: the cover on the left; beside it the title block with the action
 * buttons bottom-aligned to the cover, and right of that the waveform, time and progress; the
 * transport centered below.
 */
export function tabletCard(v: VM, r: Rect): void {
  const rem = v.s.remote
  const tr = rem.track
  const showTrack = !!tr && !v.fault
  const tRows = r.h >= 15 ? 4 : 3
  // The cover takes what the transport and a blank row leave (a spare row when it stays ≥ 6 tall);
  // under 22 rows it shrinks below 6 rather than push the transport onto the nav (80×20 did).
  const ch = Math.max(3, Math.min(14, Math.floor((r.w * 0.24) / 2), Math.max(r.h - tRows - 2, Math.min(6, r.h - tRows - 1))))
  const cw = ch * 2
  const y = r.y + Math.max(0, Math.floor((r.h - ch - 1 - tRows) / 2))
  const ir = coverImageRect({ x: 0, y: 0, w: cw, h: ch })
  cover(v.ctx, { x: r.x + 1, y, w: cw, h: ch }, { image: showTrack && tr!.thumb ? v.cover(tr!.thumb, ir.w, ir.h) : null, sharp: showTrack && tr!.thumb ? v.sharp(tr!.thumb, ir.w, ir.h) : null, state: showTrack ? "normal" : "disabled" })
  const tx = r.x + cw + 4
  const rest = r.x + r.w - tx - 1
  // The text column takes about 45 % of what's right of the cover, the waveform column the rest.
  const textW = Math.max(26, Math.round(rest * 0.45))
  const wx = tx + textW + 2
  const ww = r.x + r.w - 1 - wx
  if (showTrack) {
    const [bw0, bh0] = iconButtonSize(v.ctx)
    // The text above the buttons (bottom-aligned with the cover): what doesn't fit goes (album, then
    // the agent's tag for a ◆ on the title).
    titleBlock(v, tx, y, textW, { album: true, room: ch - 4, spaced: ch >= 11, max: ch >= bh0 + 2 ? ch - bh0 : ch - 1 })
    // Gaps of about 27 % of the width with images; a cell with glyphs (the text column is narrow).
    const step = bw0 + (v.ctx.pixImage ? Math.max(1, Math.round(bw0 * 0.27)) : 1)
    if (ch >= bh0 + 2) {
      const by = y + ch - bh0
      iconButton(v.ctx, tx, by, { icon: "", big: rem.liked ? "heartFull" : "heart", toggled: rem.liked, on: v.on.act("like", { videoId: tr!.id, track: tr }) })
      iconButton(v.ctx, tx + step, by, { icon: "", big: "add", on: v.on.act("playlist.menu") })
      iconButton(v.ctx, tx + step * 2, by, { icon: "", big: "more", on: v.on.rowMenu("player", 0) })
    } else {
      // No room for the boxed buttons: the bare ones on the cover's last row.
      const by = y + ch - 1
      heart(v.ctx, tx, by, { liked: rem.liked, glyphs: [icon(v.ctx, "heart"), icon(v.ctx, "heartFull")], on: v.on.act("like", { videoId: tr!.id, track: tr }) })
      bareIcon(v.ctx, tx + 2, by, { icon: icon(v.ctx, "add"), on: v.on.act("playlist.menu") })
      bareIcon(v.ctx, tx + 5, by, { icon: icon(v.ctx, "more"), on: v.on.rowMenu("player", 0) })
    }
  } else emptyBlock(v, tx, y, textW)
  if (ww >= 12) {
    const wr = ch >= 10 ? 4 : ch >= 6 ? 2 : 1
    const wy = y + Math.max(0, Math.floor((ch - wr - 3) / 2))
    waveform(v.ctx, wx, wy, ww, wr, { levels: v.vis.history, series: true, image: "wave-tablet", state: showTrack ? "normal" : "disabled" })
    progressBlock(v, wx, wy + wr + 1, ww)
  } else progressBlock(v, tx, y + ch - 5, textW)
  transport(v, r.x, y + ch + 1, r.w, tRows === 4 ? "lg" : "md")
}

/**
 * E21 Mobile Now Playing: the cover centered with big ‹ › on its sides, the title (bold) and
 * the artist centered, the time and a full-width progress, the transport.
 */
type MobilePlan = { cover: boolean; t: "lg" | "md" | "line"; blank: boolean; artist: boolean }
const TRANSPORT_ROWS = { lg: 5, md: 3, line: 1 }
/** The rows a Mobile card takes for a plan (a cover `ch` rows tall). */
function mobileRows(v: VM, p: MobilePlan, ch: number): number {
  const text = v.fault ? 7 : 1 + (p.artist ? 1 : 0) + (p.blank ? 1 : 0) + 2
  return (p.cover ? ch + 1 : 0) + text + (p.t === "line" ? 1 : 0) + TRANSPORT_ROWS[p.t]
}

/**
 * The Mobile card's plan for `w`×`h`: the transport as big as the width allows comes first (the
 * owner, QA r3 review: the music's controls matter more than the cover, the blank row or the
 * nav), then the cover, the blank row, the artist; the 7×3 and the one-row glyph transports only
 * where the big one can't fit.
 */
export function mobilePlan(v: VM, w: number, h: number): MobilePlan {
  // The big row needs ~40 columns (its 10-wide primary between 4-wide icons), the 7×3 one 31.
  const tiers = (["lg", "md", "line"] as const).filter((t) => (t === "lg" ? w >= 40 : t === "md" ? w >= 31 : true))
  const plans: MobilePlan[] = []
  for (const t of tiers) plans.push({ cover: true, t, blank: true, artist: true }, { cover: false, t, blank: true, artist: true }, { cover: false, t, blank: false, artist: true })
  plans.push({ cover: false, t: "line", blank: false, artist: false })
  return plans.find((p) => mobileRows(v, p, 3) <= h) ?? plans[plans.length - 1]!
}

export function mobileCard(v: VM, inner: Rect): void {
  const tr = v.s.remote.track
  const bottom = inner.y + inner.h
  // QA r3 Now Playing H4 (§1 player first, §8.4): the column always ends with the time and the
  // transport, and never runs into the nav. What goes as the height shrinks: the cover first (and
  // its ‹ ›), then the big transport for the 7×3 one, then that for the one-row glyphs (as Mini's),
  // then the blank row and the artist.
  const agent = !!tr && tr.by === "agent" && !!v.s.remote.dj && !v.fault
  const plan = mobilePlan(v, inner.w, inner.h)
  const need = (p: MobilePlan, ch: number) => mobileRows(v, p, ch)
  const tRows = TRANSPORT_ROWS
  // The cover takes the rows the rest leaves (3 to 12), as wide as the column allows.
  const ch = plan.cover ? Math.max(3, Math.min(12, inner.h - need(plan, 0) - 1, Math.floor((inner.w - 10) / 2))) : 0
  const tag = agent && plan.cover && need(plan, ch) + 1 <= inner.h ? 1 : 0
  const used = need(plan, ch) + tag
  let y = inner.y + Math.max(0, Math.floor((inner.h - used) / 2))
  if (plan.cover) {
    const cw = ch * 2
    const cx = inner.x + Math.floor((inner.w - cw) / 2)
    const ir = coverImageRect({ x: 0, y: 0, w: cw, h: ch })
    cover(v.ctx, { x: cx, y, w: cw, h: ch }, { image: tr && !v.fault && tr.thumb ? v.cover(tr.thumb, ir.w, ir.h) : null, sharp: tr && !v.fault && tr.thumb ? v.sharp(tr.thumb, ir.w, ir.h) : null, state: tr && !v.fault ? "normal" : "disabled" })
    // ‹ › beside the cover, vertically centered on it: previous / next track (E21: the ref's size).
    const my = y + Math.floor((ch - 2) / 2)
    // E21 (judging #4): ‹ › at the panel's edges, not hugging the cover.
    pixelIcon(v.ctx, inner.x, my, { name: "chevronLeft", size: "lg", fg: v.ctx.tk.accent, bg: v.ctx.tk.panel, on: v.on.act("prev") })
    pixelIcon(v.ctx, inner.x + inner.w - 4, my, { name: "chevronRight", size: "lg", fg: v.ctx.tk.accent, bg: v.ctx.tk.panel, on: v.on.act("next") })
    y += ch + 1
  }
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
    const ty = Math.min(y + rows + 1, bottom - tRows[plan.t])
    transport(v, inner.x, ty, inner.w, plan.t)
    return
  }
  if (tr) {
    // E21: 2 cols of margin each side; the artist near-white, a step under the title (E6).
    label(v.ctx, inner.x + 2, y, { level: "h1", text: `${tr.by === "agent" ? "◆ " : ""}${tr.title}`, w: inner.w - 4, align: "center" })
    if (plan.artist) label(v.ctx, inner.x + 2, y + 1, { level: "body", text: tr.artists, w: inner.w - 4, align: "center", on: v.on.artist(tr, textStart(tr.artists, inner.x + 2, inner.w - 4, "center")) })
    // #13: an agent's pick says so (and why) under the artist when the column has the rows.
    if (tag) {
      const pick = t("dj.pickTag")
      const reason = localReason(tr.reason ?? "")
      const tw = Math.min(inner.w, width(reason ? `${pick} · ${reason}` : pick))
      agentTag(v.ctx, inner.x + Math.floor((inner.w - tw) / 2), y + 2, tw, { text: pick, reason, state: "active" })
    }
  } else label(v.ctx, inner.x, y, { level: "h1", text: t("np.nothing"), w: inner.w, align: "center" })
  y += 1 + (plan.artist ? 1 : 0) + tag
  // E21: a blank row before the time (the reference's breathing room).
  if (plan.blank) y++
  progressBlock(v, inner.x + 1, y, inner.w - 2)
  y += 2
  // §17: Mobile uses the 9×5 primary (the 7×3 one when the column is short, the glyphs shorter still).
  if (plan.t === "line") y++
  transport(v, inner.x, y, inner.w, plan.t)
}
