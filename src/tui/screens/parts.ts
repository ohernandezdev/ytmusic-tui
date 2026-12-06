/**
 * The pieces every layout composes (DESIGN.md §8): the status bar, the sidebar and rail, the Now
 * Playing card, the visualizer frame, the content panel and its lists, the hint bar. Components only.
 */
import { capOf, joinCaps, keyOf } from "../../actions/keys.ts"
import { clock, hasString, type StringId, t } from "../../i18n/index.ts"
import { translateReason } from "../../i18n/reasons.ts"
import {
  agentTag,
  badge,
  bareIcon,
  compactTabs,
  connectionDot,
  cover,
  djRow,
  emptyState,
  faultBlock,
  frame,
  heart,
  type Hint,
  hintBar,
  icon,
  iconButton,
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
  type State as CState,
  tallTabs,
  terrain,
  toggleIcon,
  trackRow,
  underlineTabs,
  vslider,
  waveform,
  waves,
  width,
} from "../../ui/components/index.ts"
import { coverImageRect } from "../../ui/components/cover.ts"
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
const VIZ_LABELS: StringId[] = ["viz.terrain", "viz.spectrum", "viz.waves", "viz.scope"]

const tierOf = (v: VM) => (v.s.remote.tier === "premium" ? "premium" : v.s.remote.tier === "free" ? "free" : "none")

/** §8 status bar on row 0, by layout. */
export function status(v: VM, y = 0): void {
  const variant = v.layout === "desktop" ? "desktop" : v.layout === "laptop" ? "laptop" : v.layout === "tablet" ? "tablet" : "mobile"
  const r = v.s.remote
  statusBar(v.ctx, 0, y, v.W, {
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
    help: v.panel("hints") ? null : { key: "?", label: t("key.help") },
  })
}

/** §8.1 sidebar: nav, a rule, New playlist and the moods, the DJ row; at the bottom the mini spectrum, connection and tier. */
export function sidebar(v: VM, r: Rect): void {
  const inner = frame(v.ctx, r, { state: v.focused("nav") ? "hover" : "normal" })
  const x = inner.x - 1
  const w = inner.w + 2
  const bottom = r.y + r.h - 5
  // Items 2 rows apart; the active one's 3-row outline takes the blank rows around it.
  let y = inner.y + 1
  NAV.forEach((n, i) => {
    const active = v.s.view === n.view || (n.view === "home" && v.s.view === "page" && v.s.back === "home")
    const st: CState = active ? "active" : v.focused("nav") && v.s.navCursor === i ? "hover" : "normal"
    navItem(v.ctx, x, active ? y - 1 : y, w, { icon: icon(v.ctx, n.icon), label: t(n.label), state: st, on: v.on.view(n.view) })
    y += 2
  })
  separator(v.ctx, inner.x, y, inner.w)
  y += 2
  pill(v.ctx, x, y, { label: t("nav.newPlaylist"), icon: icon(v.ctx, "add"), state: v.focused("nav") && v.s.navCursor === 5 ? "hover" : "normal", max: w })
  y += 2
  SIDEBAR_MOODS.forEach((m, i) => {
    if (y > bottom - 2) return
    const active = v.s.remote.mood === m
    const st: CState = active ? "active" : v.focused("nav") && v.s.navCursor === 6 + i ? "hover" : "normal"
    navItem(v.ctx, x, active ? y - 1 : y, w, { icon: icon(v.ctx, `mood.${m}` as Parameters<typeof icon>[1]), label: t(`mood.${m}` as StringId), state: st, on: v.on.mood(m) })
    y += 2
    if (active && v.s.remote.moodReason && y <= bottom - 2) {
      // C5: the reason under the active mood.
      label(v.ctx, x + 6, y, { level: "caption", text: t("mood.reason", { reason: v.s.remote.moodReason }), w: w - 7 })
      y += 1
    }
  })
  if (v.s.agentActed && y <= bottom - 1) djLine(v, inner.x, y, inner.w)
  // Bottom: mini spectrum, connection, tier.
  const by = r.y + r.h - 4
  miniSpectrum(v.ctx, inner.x, by, inner.w, { bands: v.vis.mini })
  connectionDot(v.ctx, inner.x, by + 1, { status: v.s.daemonDown ? "down" : v.s.offline ? "offline" : "connected", label: t("status.connected") })
  badge(v.ctx, inner.x, by + 2, { tier: tierOf(v), label: t(`tier.${tierOf(v)}` as StringId), hint: tierOf(v) === "none" ? t("tier.loginHint") : undefined, on: tierOf(v) === "none" ? v.on.act("login") : undefined })
}

/** §6.13 the DJ row: playing / queued / off; idle shows the taste's size. */
export function djLine(v: VM, x: number, y: number, w: number): void {
  const r = v.s.remote
  const mood = r.mood ? moodName(r.mood) : t("dj.name")
  const agentNow = r.track?.by === "agent"
  const agentNext = v.s.queue.slice(r.index + 1).some((q) => q.by === "agent")
  if (!r.dj) return djRow(v.ctx, x, y, w, { mode: "off", text: t("dj.off"), on: v.on.act("dj") })
  if (agentNow) return djRow(v.ctx, x, y, w, { mode: "playing", text: t("dj.playing", { mood }), on: v.on.act("dj") })
  if (agentNext) return djRow(v.ctx, x, y, w, { mode: "queued", text: t("dj.queued", { mood }), on: v.on.act("dj") })
  djRow(v.ctx, x, y, w, { mode: "queued", text: `◆ ${t("dj.idle", { n: v.s.taste.length })}`, on: v.on.act("dj") })
}

/** §6.5 rail (Laptop): 5×3 boxes per nav item, then +. */
export function rail(v: VM, r: Rect): void {
  frame(v.ctx, r, { state: v.focused("nav") ? "hover" : "normal" })
  let y = r.y + 1
  NAV.forEach((n, i) => {
    if (y + 3 > r.y + r.h - 1) return
    const active = v.s.view === n.view
    railItem(v.ctx, r.x + 1, y, { icon: icon(v.ctx, n.icon), state: active ? "active" : v.focused("nav") && v.s.navCursor === i ? "hover" : "normal", on: v.on.view(n.view) })
    y += 3
  })
  if (y + 3 <= r.y + r.h - 1) railItem(v.ctx, r.x + 1, y, { icon: icon(v.ctx, "add") })
}

/** The lines of the title block (title, artist, album, agent pick), for a width. */
function titleBlock(v: VM, x: number, y: number, w: number, opts: { album: boolean; center?: boolean }): number {
  const tr = v.s.remote.track!
  const align = opts.center ? "center" : "left"
  label(v.ctx, x, y, { level: "h1", text: tr.title, w, align })
  label(v.ctx, x, y + 1, { level: "body", text: tr.artists, w, align, on: v.on.artist(tr) })
  let rows = 2
  const sameAsTitle = tr.album && tr.album.replace(/\s*\(feat\..*?\)/i, "").toLowerCase() === tr.title.replace(/\s*\(feat\..*?\)/i, "").toLowerCase()
  if (opts.album && tr.album && !sameAsTitle) {
    label(v.ctx, x, y + rows, { level: "meta", text: t("np.album", { album: tr.album }), w, align, on: v.on.album(tr) })
    rows++
  }
  if (tr.by === "agent" && v.s.remote.dj) {
    agentTag(v.ctx, x, y + rows, w, { text: t("dj.pickTag"), reason: localReason(tr.reason ?? ""), state: "active" })
    rows++
  }
  return rows
}

/** C5: the daemon's English reason (`taste: X · calm · no vocals`) in the UI's language. */
export const localReason = (reason: string) => translateReason(reason)

/** A mood's name in the UI's language (the agent moods keep their id). */
export const moodName = (m: string) => (hasString(`mood.${m}`) ? t(`mood.${m}` as StringId) : m)

/** §11.4 / §11.5: the title block replaced by a fault or by "nothing playing". */
function emptyBlock(v: VM, x: number, y: number, w: number): void {
  if (v.fault) {
    faultBlock(v.ctx, x, y, w, {
      title: t(`fault.${v.fault.id}.title` as StringId),
      help: t(`fault.${v.fault.id}.help` as StringId),
      key: v.fault.key,
      color: v.fault.color,
      onKey: v.on.act(v.fault.key === "R" ? "retry" : "login"),
    })
    return
  }
  label(v.ctx, x, y, { level: "h1", text: t("np.nothing"), w })
  label(v.ctx, x, y + 1, { level: "meta", text: t("np.nothingHelp"), w })
}

export type CardSize = { cover: [number, number]; waveform: boolean; album: boolean; buttons: "boxed" | "bare"; transport: boolean }

/** §8.1 / §8.2 / §8.3 Now Playing card inside a content rect. Returns the rows used. */
export function nowPlaying(v: VM, inner: Rect, size: CardSize): void {
  const r = v.s.remote
  const tr = r.track
  const [cw, ch] = size.cover
  const cx = inner.x
  let y = inner.y
  const showTrack = !!tr && !v.fault
  const ir = coverImageRect({ x: 0, y: 0, w: cw, h: ch })
  cover(v.ctx, { x: cx, y, w: cw, h: ch }, { image: showTrack && tr!.thumb ? v.cover(tr!.thumb, ir.w, ir.h) : null, sharp: showTrack && tr!.thumb ? v.sharp(tr!.thumb, ir.w, ir.h) : null, state: showTrack ? "normal" : "disabled" })
  const tx = cx + cw + 3
  const tw = Math.max(0, inner.x + inner.w - tx)
  if (showTrack) {
    const rows = titleBlock(v, tx, y, tw, { album: size.album })
    const by = y + rows + 1
    if (size.buttons === "boxed" && by + 3 <= y + ch) {
      iconButton(v.ctx, tx, by, { icon: r.liked ? icon(v.ctx, "heartFull") : icon(v.ctx, "heart"), state: r.liked ? "active" : "normal", on: v.on.act("like") })
      iconButton(v.ctx, tx + 6, by, { icon: icon(v.ctx, "add"), on: v.on.act("queue.add") })
      iconButton(v.ctx, tx + 12, by, { icon: icon(v.ctx, "more"), on: v.on.rowMenu("player", 0) })
    } else {
      heart(v.ctx, tx, by, { liked: r.liked, glyphs: [icon(v.ctx, "heart"), icon(v.ctx, "heartFull")], on: v.on.act("like") })
      bareIcon(v.ctx, tx + 2, by, { icon: icon(v.ctx, "add"), on: v.on.act("queue.add") })
      bareIcon(v.ctx, tx + 5, by, { icon: icon(v.ctx, "more"), on: v.on.rowMenu("player", 0) })
    }
  } else emptyBlock(v, tx, y + 1, tw)
  y += ch + 1
  const fullW = inner.w
  if (size.waveform && y + 2 < inner.y + inner.h) {
    waveform(v.ctx, inner.x, y, fullW, 2, { levels: v.vis.bands, state: showTrack ? "normal" : "disabled" })
    y += 3
  }
  progressBlock(v, inner.x, y, fullW)
  y += 3
  if (size.transport && y + 3 <= inner.y + inner.h) transport(v, inner.x, y, fullW)
}

/** `3:28 / 5:07` over the progress bar (2 rows). */
export function progressBlock(v: VM, x: number, y: number, w: number): void {
  const r = v.s.remote
  const dur = v.dur
  label(v.ctx, x, y, { level: "meta", text: r.track ? `${clock(v.pos)} / ${clock(dur)}` : "", w })
  const value = dur > 0 ? v.pos / dur : 0
  const rect = { x, y: y + 1, w, h: 1 }
  slider(v.ctx, x, y + 1, w, { value, state: !r.track ? "disabled" : v.s.scrub !== null ? "active" : "normal", preview: v.s.scrub !== null ? clock(v.s.scrub) : undefined, on: v.on.seek(rect) })
}

/** §8.1 transport: ⇄ ⏮ [primary 7×3] ⏭ ↻, centered; the bare icons on the primary's middle row. */
export function transport(v: VM, x: number, y: number, w: number): void {
  const r = v.s.remote
  const total = 3 + 3 + 2 + 7 + 2 + 3 + 3
  let cx = x + Math.max(0, Math.floor((w - total) / 2))
  const playing = !!r.track && !r.paused
  cx += toggleIcon(v.ctx, cx, y + 1, { icon: icon(v.ctx, "shuffle"), state: r.shuffle ? "active" : "normal", on: v.on.act("shuffle") })
  cx += bareIcon(v.ctx, cx, y + 1, { icon: icon(v.ctx, "prev"), state: r.track ? "normal" : "disabled", on: v.on.act("prev") })
  cx += 1
  primaryButton(v.ctx, cx, y, { icon: playing ? icon(v.ctx, "pause") : icon(v.ctx, "play"), state: r.track || v.s.queue.length ? (r.paused ? "normal" : "active") : "disabled", loading: !!r.track && r.loading, on: v.on.act("toggle") })
  cx += 8
  cx += bareIcon(v.ctx, cx, y + 1, { icon: icon(v.ctx, "next"), state: r.track ? "normal" : "disabled", on: v.on.act("next") })
  toggleIcon(v.ctx, cx, y + 1, { icon: icon(v.ctx, "repeat"), state: r.repeat ? "active" : "normal", on: v.on.act("repeat") })
}

/** §8.1 the visualizer frame: underline tabs, then the visualizer. */
export function vizPanel(v: VM, r: Rect, fullscreenHint = false): void {
  const inner = frame(v.ctx, r, { state: v.focused("viz") ? "hover" : "normal" })
  underlineTabs(
    v.ctx,
    inner.x,
    inner.y,
    inner.w,
    VIZ_LABELS.map((l, i) => ({ label: t(l), state: v.s.viz === i ? "active" : "normal", on: v.on.act("viz", { mode: ["terrain", "spectrum", "waves", "scope"][i] }) })),
  )
  const area = { x: inner.x, y: inner.y + 3, w: inner.w, h: Math.max(0, inner.h - 3 - (fullscreenHint ? 1 : 0)) }
  vizArea(v, area)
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
      return waves(v.ctx, area, { samples: v.vis.wave })
    default:
      return scope(v.ctx, area, { motion: v.scope, beat: v.vis.beat })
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
  let px = inner.x
  for (const name of presets) {
    if (px + pillWidth(name) > inner.x + inner.w) break
    px += pill(v.ctx, px, inner.y + inner.h - 1, { label: name, state: eq.preset === name ? "active" : "normal", on: v.on.eqPreset(name) }) + 1
  }
}

/** A row's glyphs. */
const glyphs = (v: VM) => ({ play: icon(v.ctx, "play"), heart: [icon(v.ctx, "heart"), icon(v.ctx, "heartFull")] as [string, string], agent: icon(v.ctx, "agent") })

/**
 * A list of rows (songs, albums, playlists, moods, headings) in `r`: header, rows (3 tall with
 * thumbnails when `tall`), the cursor kept in view, a scrollbar. Clicks and the wheel go to `id`.
 */
export function rowList(v: VM, r: Rect, id: string, rows: Row[], opts: { tall: boolean; header?: boolean; empty?: string; playing?: number }): void {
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
    y += 1
  }
  if (opts.tall) {
    separator(v.ctx, r.x, y, w)
    y += 1
  }
  const rowH = opts.tall ? 3 : 1
  const fit = Math.max(1, Math.floor((r.y + r.h - y) / rowH))
  ls.fit = fit
  ls.cursor = Math.max(0, Math.min(rows.length - 1, ls.cursor))
  if (ls.cursor < ls.top) ls.top = ls.cursor
  if (ls.cursor >= ls.top + fit) ls.top = ls.cursor - fit + 1
  ls.top = Math.max(0, Math.min(ls.top, Math.max(0, rows.length - fit)))
  let n = 1
  for (let i = 0; i < ls.top; i++) if (rows[i]!.kind !== "heading") n++
  for (let i = ls.top; i < rows.length && y + rowH <= r.y + r.h; i++) {
    const row = rows[i]!
    const sel = i === ls.cursor ? (focused ? "focused" : "unfocused") : null
    if (row.kind === "heading") {
      // A heading: its name, then (tall) the rule the next row's frame can sit on.
      label(v.ctx, r.x, y, { level: "h1", text: row.title, w })
      if (opts.tall) separator(v.ctx, r.x, y + 1, w)
      y += opts.tall ? 2 : 1
      continue
    }
    const index = n++
    if (row.kind === "song") {
      const tr = row.track
      trackRow(v.ctx, r.x, y, w, {
        index,
        title: tr.title,
        artist: tr.artists,
        album: tr.album,
        duration: tr.duration ? clock(tr.duration) : "",
        liked: v.s.remote.track?.id === tr.id ? v.s.remote.liked : false,
        playing: opts.playing === i,
        paused: v.s.remote.paused,
        selected: sel,
        // In the queue itself rows are numbered; elsewhere a song already upcoming shows Qn.
        queuedAt: id === "queue" || id === "upnext" || id === "radio" ? null : v.queuedAt(tr.id),
        agent: tr.by === "agent",
        reason: tr.reason ? localReason(tr.reason) : undefined,
        flash: v.flash(tr.id),
        thumb: opts.tall && tr.thumb ? v.cover(tr.thumb, 4, 2) : null,
        tall: opts.tall,
        glyphs: glyphs(v),
        on: v.on.row(id, i),
        onMenu: v.on.rowMenu(id, i),
        onArtist: v.on.artist(tr),
      })
    } else if (row.kind === "mood") {
      listItem(v.ctx, r.x, y, w, { text: row.title, meta: row.meta, icon: icon(v.ctx, "explore"), selected: sel, on: v.on.row(id, i), state: v.s.remote.mood === row.id ? "active" : "normal" })
    } else {
      trackRow(v.ctx, r.x, y, w, {
        index,
        title: row.title,
        artist: row.meta,
        duration: "",
        noHeart: true,
        selected: sel,
        thumb: opts.tall && row.thumb ? v.cover(row.thumb, 4, 2) : null,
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
      rowList(v, { ...body, y: body.y + 1, h: body.h - 1 }, "recommended", home, { tall, header: false, playing: home.findIndex((x) => x.kind === "song" && x.track.id === v.s.remote.track?.id) })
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
  px += pill(v.ctx, px, r.y + 3, { label: t("page.play"), icon: icon(v.ctx, "play"), state: "active", on: v.on.act("page.play") }) + 1
  px += pill(v.ctx, px, r.y + 3, { label: t("page.shuffle"), icon: icon(v.ctx, "shuffle"), on: v.on.act("page.shuffle") }) + 1
  pill(v.ctx, px, r.y + 3, { label: t("page.radio"), icon: icon(v.ctx, "radio").length > 2 ? "" : icon(v.ctx, "radio"), on: v.on.act("page.radio") })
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

/** The content panel (§8.1 right frame; §8.2 with fewer tabs). */
export function contentPanel(v: VM, r: Rect, opts: { tabs: "all" | "short" }): void {
  const inner = frame(v.ctx, r, { state: v.focused("list") || v.focused("search") ? "hover" : "normal" })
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
        state: s.libTab === k ? "active" : "normal",
        on: v.on.libTab(k),
      })),
    )
    const cur = v.current()
    return rowList(v, { ...area, y: area.y + 3, h: area.h - 3 }, cur.id, cur.rows, { tall, header: cur.rows[0]?.kind === "song", playing: cur.rows.findIndex((x) => x.kind === "song" && x.track.id === s.remote.track?.id) })
  }
  if (s.view === "playlists" || s.view === "liked") {
    const cur = v.current()
    label(v.ctx, area.x, area.y, { level: "h2", text: t(s.view === "playlists" ? "nav.playlists" : "nav.liked"), w: area.w })
    return rowList(v, { ...area, y: area.y + 2, h: area.h - 2 }, cur.id, cur.rows, { tall, header: cur.rows[0]?.kind === "song", playing: cur.rows.findIndex((x) => x.kind === "song" && x.track.id === s.remote.track?.id) })
  }
  // Home: Cola (n) · Recomendado · Explorar · Radio.
  const tabs = (opts.tabs === "all" ? (["queue", "recommended", "explore", "radio"] as const) : (["queue", "explore"] as const)).map((k) => ({
    label: k === "queue" ? t("tab.queue", { n: Math.max(0, s.queue.length - Math.max(0, s.remote.index + 1)) }) : t(`tab.${k}` as StringId),
    icon: icon(v.ctx, k === "queue" ? "queue" : k === "recommended" ? "recommended" : k === "explore" ? "explore" : "radio"),
    state: (s.homeTab === k ? "active" : "normal") as CState,
    on: v.on.homeTab(k),
  }))
  tallTabs(v.ctx, area.x, area.y, area.w, tabs)
  const cur = v.current()
  const body = { ...area, y: area.y + 3, h: area.h - 3 }
  if (s.homeTab === "explore" && s.remote.dj !== undefined && s.agentActed) {
    djLine(v, body.x, body.y, body.w)
    body.y += 2
    body.h -= 2
  }
  rowList(v, body, cur.id, cur.rows, {
    tall,
    header: s.homeTab !== "explore",
    empty: s.homeTab === "queue" ? t("empty.queue") : undefined,
    playing: s.homeTab === "queue" ? s.remote.index : cur.rows.findIndex((x) => x.kind === "song" && x.track.id === s.remote.track?.id),
  })
}

/** §11.3 hints for the focused area, as hint-bar entries; the fix first in a fault. */
export function hints(v: VM): Hint[] {
  const s = v.s
  const out: Hint[] = []
  if (v.fault) out.push({ key: v.fault.key, desc: t(v.fault.key === "R" ? "key.retry" : "key.login"), fault: true })
  const f = s.focus
  const cur = v.focusedList()
  if (f === "search") out.push({ key: t("key.enter"), desc: t("key.search") }, { key: "↑↓", desc: t("key.suggestions") }, { key: t("key.esc"), desc: t("key.leave") })
  else if (f === "viz") out.push({ key: "v", desc: t("key.mode") }, { key: "F", desc: t("key.fullscreen") })
  else if (f === "list" && cur === "queue") out.push({ key: t("key.enter"), desc: t("key.jumpHere") }, { key: "d", desc: t("key.remove") }, { key: joinCaps([capOf("S-up"), capOf("S-down")]), desc: t("key.move") }, { key: "u", desc: t("key.undo") })
  else if (f === "list" && cur && /explore/.test(cur)) out.push({ key: t("key.enter"), desc: t("key.moodHint") })
  else if (f === "list" && cur && /playlists|albums|artists/.test(cur)) out.push({ key: t("key.enter"), desc: t("key.open") }, { key: "H", desc: t("key.shuffle") }, { key: t("key.esc"), desc: t("key.back") })
  else if (f === "list") out.push({ key: t("key.enter"), desc: t("key.play") }, { key: "a", desc: t("key.add") }, { key: "N", desc: t("key.playNext") }, { key: "o", desc: t("key.radio") })
  else
    out.push(
      { key: t("key.space"), desc: s.remote.paused || !s.remote.track ? t("key.play") : t("key.pause") },
      { key: "← →", desc: t("key.prevNext") },
      { key: ", .", desc: t("key.seek") },
      { key: capOf("L"), desc: t("key.like") },
    )
  if (f !== "search") out.push({ key: keyOf("search"), desc: t("key.search") })
  out.push({ key: keyOf("help"), desc: t("key.help") })
  return out
}

/** §8.1 the hint bar frame (3 rows). */
export function hintFrame(v: VM, r: Rect): void {
  const inner = frame(v.ctx, r, {})
  hintBar(v.ctx, inner.x, inner.y, inner.w, hints(v), f2(v))
}
const f2 = (v: VM) => (v.s.focus === "search" ? 1 : 2)

export { width }
