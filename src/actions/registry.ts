/**
 * Every UI action, once (DESIGN.md §11.1 keys, §6.12 menus, §11 mouse). Handlers talk to the daemon
 * through `ctx.call`; UI-only actions run in the TUI (`ctx.ui.local`) or, from the CLI and MCP, are
 * sent to every open TUI through the daemon (`ui.do`).
 */
import { clock, t as tr } from "../i18n/index.ts"
import { SETTING_KEYS, setSetting, VIZ_NAMES } from "../ui/settings.ts"
import type { Track } from "../ytmusic.ts"
import type { ActionCtx, ActionDef, ArgSpec } from "./types.ts"

const line = (t: Partial<Track> | null | undefined) => (t ? `${t.title ?? ""}${t.artists ? ` · ${t.artists}` : ""}${t.duration ? `  ${clock(t.duration)}` : ""}` : "")

/**
 * QA r3 first run H2: a fault that keeps the music from playing, in one sentence with its fix (the
 * CLI and agents read it; the player shows the same fault as a state).
 */
export const FAULTS: Record<string, string> = {
  mpv: "No sound: mpv (the player) is missing. ytm doctor --fix installs it; then try again",
  audio: "No sound: no audio device found. Check that PipeWire or PulseAudio is running, then ytm retry",
  blocked: "No sound: YouTube is asking to check you're not a bot. Sign in (ytm login) or wait a few minutes, then ytm retry",
  offline: "No sound: you're offline. Connect, then ytm retry",
}
const faultLine = (s: any) => (s?.fault && FAULTS[s.fault] ? `${FAULTS[s.fault]}\n` : "")
const playing = (s: any) => faultLine(s) + (s?.track ? `${s.fault ? "Stopped" : s.loading ? "Loading" : s.paused ? "Paused" : "Playing"}: ${line(s.track)}` : "Nothing playing")

/**
 * After a play from the CLI or MCP: waits (≤ 8 s) for the song to start, and fails with the fault
 * when it can't (mpv missing, no audio device, YouTube's bot check, offline) instead of saying
 * "Playing" (QA r3 first run H2). The player shows faults itself.
 */
async function started(ctx: ActionCtx, r: any): Promise<void> {
  const id = r?.track?.id
  if (ctx.via === "tui" || !id) return
  const deadline = Date.now() + 8000
  for (;;) {
    const s = await ctx.call("status").catch(() => null)
    if (!s || s.track?.id !== id) return
    if (s.fault && FAULTS[s.fault]) throw Object.assign(new Error(FAULTS[s.fault]), { code: `fault-${s.fault}` })
    if (s.playing || Date.now() > deadline) return
    await new Promise((done) => setTimeout(done, 150))
  }
}

const USER_ASKED: ArgSpec = { name: "userAsked", type: "boolean", optional: true, flags: { "--user-asked": true }, description: "The user asked for this (agents only)." }
const REASON: ArgSpec = { name: "reason", type: "string", optional: true, flags: { "--reason": "" }, description: "Why, in a few words (agents must say why they add songs; the player shows it)." }
const VIDEO: ArgSpec = { name: "videoId", type: "string", optional: true, flags: { "--id": "" }, description: "A song's videoId; the selected or playing song when absent." }
const SHOW: ArgSpec = { name: "show", type: "boolean", optional: true, flags: { "--show": true }, description: "Also open the page in the open player (agents: userAsked)." }
const PANELS = ["visualizer", "queue", "sidebar", "hints", "eq"] as const
const VIEWS = ["home", "search", "library", "playlists", "liked", "queue", "explore", "now"] as const
const VIZ = VIZ_NAMES

/** A UI-only action: the TUI runs it, or the daemon relays it to every open TUI. */
async function ui(ctx: ActionCtx, id: string, args: Record<string, unknown>): Promise<unknown> {
  if (ctx.ui && (await ctx.ui.local(id, args))) return { ok: true }
  return ctx.call("ui.do", { action: id, args })
}

/**
 * An action only an open player can do (a view, a panel, a visualizer…): with none open it fails in
 * a sentence (QA r3 first run M13: it printed `{ "delivered": 0 }` and exited 0).
 */
async function uiOnly(ctx: ActionCtx, id: string, args: Record<string, unknown>): Promise<unknown> {
  const r = (await ui(ctx, id, args)) as { delivered?: number } | undefined
  if (r && r.delivered === 0) throw Object.assign(new Error("No player is open: run ytm to open one"), { code: "no-player" })
  return r
}

/** The song an action targets: its videoId argument, else the TUI's selection, else what plays (CLI, MCP). */
async function target(ctx: ActionCtx, args: Record<string, any>): Promise<{ videoId?: string; track?: Track }> {
  if (args.videoId) return { videoId: String(args.videoId), ...(args.track && typeof args.track === "object" ? { track: args.track as Track } : {}) }
  const t = ctx.ui?.target() ?? ((await ctx.call("status").catch(() => null))?.track as Track | null)
  return t ? { videoId: t.id, track: t } : {}
}

/**
 * QA r3 H3: one queue numbering everywhere (the player's queue tab, toasts, Q markers, Mini, `ytm
 * queue`, MCP): the playing song is 1, the next 2… (with nothing playing, the first row is 1). The
 * daemon's rows are absolute: this turns a position into a row.
 */
async function rowOf(ctx: ActionCtx, position: number): Promise<number> {
  if (!Number.isInteger(position) || position < 1) throw new Error("positions start at 1 (the playing song; the next is 2), as ytm queue numbers them")
  const q = await ctx.call("queue.list")
  return Math.max(0, q.current) + position - 1
}

/** The queue as the player shows it: the playing song ▶ 1, then 2, 3… */
function queueLines(q: { current: number; tracks: Track[] }): string {
  const from = Math.max(0, q.current)
  return q.tracks
    .slice(from)
    .map((t: Track, i: number) => `${i === 0 && q.current >= 0 ? "▶" : " "} ${String(i + 1).padStart(3)}. ${line(t)}${t.reason ? `   ← ${t.reason}` : ""}`)
    .join("\n")
}

/**
 * QA r2 H3: a playlist named by its id, or by its name in your library ("Night Drive"), as its id.
 */
async function playlistIdOf(ctx: ActionCtx, nameOrId: string): Promise<string> {
  const want = nameOrId.trim()
  if (!want) throw new Error("name a playlist: its id or its name (ytm library lists them)")
  if (/^(VL|PL|RD|OLAK|MPRE|LM$)[\w-]*$/.test(want)) return want
  const list = (await ctx.call("library")) as { id: string; name: string }[]
  const key = want.toLowerCase()
  const found = list.find((p) => p.name.toLowerCase() === key) ?? list.find((p) => p.name.toLowerCase().includes(key))
  if (!found) throw new Error(`no playlist named "${want}" in your library (ytm library lists them)`)
  return found.id
}

/**
 * A queue result for the CLI and MCP: the player's numbering (the playing song 1, the next 2), so
 * the `index` an add returns is the one `queue rm` / `queue jump` take (QA r2 L10, twittero, r3 H3).
 */
function positioned(r: any): any {
  if (!r || typeof r !== "object" || typeof r.position !== "number") return r
  return { ...r, index: r.position }
}

const statusArgs = (args: Record<string, any>) => (args.userAsked ? { userAsked: true } : {})

export const ACTIONS: ActionDef[] = [
  // ── Playback ──────────────────────────────────────────────────────────
  {
    id: "toggle",
    cls: "now-playing",
    label: "action.toggle",
    group: "playback",
    args: [USER_ASKED],
    keys: [{ key: "space" }],
    mouse: "click the play/pause button",
    cli: ["toggle"],
    description: "Play or pause.",
    run: (ctx, a) => ctx.call("toggle", statusArgs(a)),
    format: playing,
  },
  {
    id: "pause",
    cls: "now-playing",
    label: "action.pause",
    group: "playback",
    args: [USER_ASKED],
    keys: [],
    mouse: "click the pause button while playing",
    cli: ["pause"],
    description: "Pause.",
    run: (ctx) => ctx.call("pause"),
    format: playing,
  },
  {
    id: "resume",
    cls: "now-playing",
    label: "action.resume",
    group: "playback",
    args: [USER_ASKED],
    keys: [],
    mouse: "click the play button while paused",
    cli: ["resume"],
    description: "Resume. After the user paused, agents need userAsked: true.",
    run: (ctx, a) => ctx.call("resume", statusArgs(a)),
    format: playing,
  },
  {
    id: "next",
    cls: "now-playing",
    label: "action.next",
    group: "playback",
    args: [USER_ASKED],
    keys: [{ key: "right" }, { key: "n" }],
    mouse: "click ⏭",
    cli: ["next"],
    description: "Skip to the next song (agents: userAsked: true).",
    run: (ctx, a) => ctx.call("next", statusArgs(a)),
    format: playing,
  },
  {
    id: "prev",
    cls: "now-playing",
    label: "action.prev",
    group: "playback",
    args: [USER_ASKED],
    keys: [{ key: "left" }, { key: "p" }],
    mouse: "click ⏮",
    cli: ["prev"],
    description: "The previous song; after 3 s, the start of this one.",
    run: (ctx, a) => ctx.call("prev", statusArgs(a)),
    format: playing,
  },
  {
    id: "seek",
    cls: "now-playing",
    label: "action.seek",
    group: "playback",
    args: [{ name: "seconds", type: "string", positional: true, description: "Seconds: 90 jumps there, +10 / -10 move." },
      { name: "relative", type: "boolean", optional: true, description: "Move by seconds instead of jumping." }, USER_ASKED],
    keys: [
      { key: "S-right", args: { seconds: "+5" } },
      { key: "S-left", args: { seconds: "-5" } },
    ],
    mouse: "click or drag the progress bar",
    cli: ["seek"],
    description: "Seek: an absolute position, or +n / -n seconds.",
    run: (ctx, a) => {
      const s = String(a.seconds ?? "0")
      const relative = a.relative === true || /^[+-]/.test(s)
      return ctx.call("seek", { seconds: Number(s), relative })
    },
    format: (s) => `${clock(s.position)} / ${clock(s.duration)}`,
  },
  {
    id: "volume",
    cls: "now-playing",
    label: "action.volume",
    group: "playback",
    args: [{ name: "level", type: "string", optional: true, positional: true, description: "0–100, or +n / -n." }, USER_ASKED],
    keys: [{ key: "+", args: { level: "+5" } }, { key: "-", args: { level: "-5" } }],
    mouse: "click or drag the volume slider",
    cli: ["vol"],
    cliAliases: [["volume"]],
    mcp: "ytm_volume",
    description: "Set or change the volume (0–100); without a level, report it.",
    run: async (ctx, a) => {
      if (a.level === undefined || a.level === "") return { volume: (await ctx.call("status")).volume }
      const v = String(a.level)
      return ctx.call("volume", /^[+-]/.test(v) ? { delta: Number(v) } : { level: Number(v) })
    },
    format: (r) => `vol ${r.volume}%`,
  },
  {
    id: "stop",
    cls: "now-playing",
    label: "action.stop",
    group: "view",
    args: [USER_ASKED],
    keys: [{ key: "Q" }],
    mouse: "none",
    cli: ["stop"],
    description: "Stop and quit: stop the music and the player daemon, and close the TUI.",
    run: (ctx) => ctx.call("stop"),
    format: () => "Stopped.",
  },
  {
    id: "like",
    cls: "account",
    label: "action.like",
    group: "playback",
    args: [VIDEO, { name: "on", type: "boolean", optional: true, positional: true, description: "on likes, off removes; toggles when absent." }, USER_ASKED],
    keys: [{ key: "L" }],
    mouse: "click ♡ (Now Playing or a row)",
    cli: ["like"],
    description: "Like or unlike a song (the playing one by default).",
    run: async (ctx, a) => {
      const t = await target(ctx, a)
      return ctx.call("like", { ...(t.videoId ? { videoId: t.videoId } : {}), ...(t.track ? { track: t.track } : {}), ...(typeof a.on === "boolean" ? { on: a.on } : {}), ...statusArgs(a) })
    },
    format: (r) => (r.liked ? "♥ Liked" : "♡ Removed from Liked"),
  },
  {
    id: "playlist.create",
    cls: "account",
    label: "action.playlistCreate",
    group: "playback",
    args: [{ name: "title", type: "string", optional: true, positional: true, rest: true, description: "Its name (\"New playlist\" in the UI's language when absent)." }, USER_ASKED],
    keys: [],
    mouse: "+ Nueva playlist in the sidebar (+ in the rail)",
    cli: ["playlist", "create"],
    description: "Create a private playlist on your account, with the playing song in it.",
    run: (ctx, a) => ctx.call("playlist.create", { title: a.title ? String(a.title) : tr("nav.newPlaylist"), ...statusArgs(a) }),
    format: (r) => `Created "${r.title}" (${r.playlistId}) with ${r.count} song${r.count === 1 ? "" : "s"}.`,
  },
  {
    id: "playlist.add",
    cls: "account",
    label: "action.playlistAdd",
    group: "playback",
    args: [{ name: "playlistId", type: "string", positional: true, description: "The playlist (an id from `ytm library`)." }, VIDEO, USER_ASKED],
    keys: [],
    mouse: "+ in Now Playing › a playlist",
    cli: ["playlist", "add"],
    description: "Add a song (the playing one by default) to one of your playlists.",
    run: async (ctx, a) => {
      const t = await target(ctx, a)
      return ctx.call("playlist.add", { playlistId: String(a.playlistId), ...(t.videoId ? { videoId: t.videoId } : {}), ...statusArgs(a) })
    },
    format: (r) => `Added to ${r.playlistId}.`,
  },
  {
    id: "shuffle",
    cls: "user-queue",
    label: "action.shuffle",
    group: "playback",
    args: [{ name: "on", type: "boolean", optional: true, positional: true, description: "on / off; toggles when absent." }, USER_ASKED],
    keys: [{ key: "S" }],
    mouse: "click ⇄",
    cli: ["shuffle"],
    description: "Shuffle the upcoming songs on or off.",
    run: async (ctx, a) => ctx.call("shuffle", { on: typeof a.on === "boolean" ? a.on : !(await ctx.call("status")).shuffle }),
    format: (r) => `Shuffle ${r.shuffle ? "on" : "off"}`,
  },
  {
    id: "repeat",
    cls: "now-playing",
    label: "action.repeat",
    group: "playback",
    args: [{ name: "on", type: "boolean", optional: true, positional: true, description: "on / off; toggles when absent." }, USER_ASKED],
    keys: [{ key: "C-r" }],
    mouse: "click ↻",
    cli: ["repeat"],
    description: "Repeat the queue on or off.",
    run: async (ctx, a) => ctx.call("repeat", { on: typeof a.on === "boolean" ? a.on : !(await ctx.call("status")).repeat }),
    format: (r) => `Repeat ${r.repeat ? "on" : "off"}`,
  },
  {
    id: "play",
    cls: "now-playing",
    label: "action.play",
    group: "browse",
    args: [{ name: "query", type: "string", optional: true, positional: true, rest: true, description: "A search query (its top song)." },
      VIDEO,
      { name: "playlistId", type: "string", optional: true, flags: { "--playlist": "" }, description: "A playlist or album: its id (VL…, PL…, MPRE…) or a playlist's name in your library." },
      { name: "when", type: "enum", values: ["now", "next", "queue"], optional: true, flags: { "--next": "next", "--queue": "queue" }, description: "now (default for people), next, or queue." },
      USER_ASKED, REASON],
    keys: [{ key: "enter" }],
    mouse: "double click a row",
    cli: ["play"],
    description: "Play a query, a videoId or a playlist. when=now replaces what plays (agents: userAsked).",
    run: async (ctx, a) => {
      const p: Record<string, unknown> = { when: a.when ?? (ctx.via === "mcp" ? "next" : "now"), ...statusArgs(a), ...(a.reason ? { reason: a.reason } : {}) }
      const q = String(a.query ?? "")
      if (a.playlistId) p.playlistId = await playlistIdOf(ctx, String(a.playlistId))
      else if (/^(VL|PL|RD|OLAK|MPRE)[\w-]+$/.test(q)) p.playlistId = q
      else if (a.videoId) p.videoId = a.videoId
      else if (q) p.query = q
      else {
        const t = await target(ctx, a)
        if (!t.videoId) throw new Error("name a query, videoId or playlistId")
        p.videoId = t.videoId
      }
      const r = positioned(await ctx.call("play", p))
      await started(ctx, r)
      return r
    },
    // QA r3 flows L9: a playlist or album queued says how many songs went in, not just the first.
    format: (r) => (r.when !== "now" && r.queued > 1 ? `${r.when === "next" ? "Up next" : "Queued"}: ${r.queued} songs, from ${line(r.track)}` : `${r.when === "now" ? "Playing" : r.when === "next" ? "Up next" : "Queued"}: ${line(r.track)}`),
  },
  {
    id: "shuffle-play",
    cls: "now-playing",
    label: "action.shufflePlay",
    group: "browse",
    args: [{ name: "playlistId", type: "string", positional: true, rest: true, description: "A playlist or album: its id, or a playlist's name in your library." }, USER_ASKED],
    keys: [{ key: "H" }],
    mouse: "context menu › Shuffle",
    cli: ["shuffle-play"],
    description: "Play a playlist or album shuffled, from a random song.",
    run: async (ctx, a) => {
      const r = await ctx.call("play", { playlistId: await playlistIdOf(ctx, String(a.playlistId ?? "")), when: "now", shuffle: true })
      await started(ctx, r)
      return r
    },
    format: (r) => `Playing shuffled: ${line(r.track)}`,
  },
  {
    id: "radio",
    cls: "safe-queue",
    label: "action.radio",
    group: "browse",
    args: [VIDEO, { name: "playlistId", type: "string", optional: true, flags: { "--playlist": "" }, description: "Radio from a playlist instead." }, USER_ASKED, REASON],
    keys: [{ key: "o" }],
    mouse: "context menu › Start radio",
    cli: ["radio"],
    description: "Start a radio from a song (the selected or playing one) or a playlist.",
    run: async (ctx, a) => {
      const t = a.playlistId ? {} : await target(ctx, a)
      if (!t.videoId && !a.playlistId) throw new Error("nothing to start a radio from")
      return positioned(await ctx.call("radio", { ...(a.playlistId ? { playlistId: a.playlistId } : { videoId: t.videoId }), ...statusArgs(a), ...(a.reason ? { reason: a.reason } : {}) }))
    },
    format: (r) => `Radio: ${line(r.track)} · ${r.queued} songs`,
  },
  // ── Queue ─────────────────────────────────────────────────────────────
  {
    id: "queue.list",
    cls: "read",
    label: "action.queueList",
    group: "queue",
    args: [],
    keys: [],
    mouse: "click the Cola tab",
    cli: ["queue", "list"],
    cliAliases: [["queue"]],
    description: "The queue: every song; `position` is the number the player shows and queue rm/mv/jump take (the playing song 1, the next 2; null for songs already played).",
    run: async (ctx) => {
      const q = await ctx.call("queue.list")
      const from = Math.max(0, q.current)
      return { ...q, tracks: (q.tracks as Track[]).map((t, i) => ({ ...t, position: i >= from ? i - from + 1 : null })) }
    },
    format: (q) => (q.tracks.length ? queueLines(q) : "Queue is empty"),
  },
  {
    id: "queue.add",
    cls: "safe-queue",
    label: "action.queueAdd",
    group: "queue",
    args: [{ name: "query", type: "string", optional: true, positional: true, rest: true, description: "A search query (its top song)." }, VIDEO, { name: "playlistId", type: "string", optional: true, flags: { "--playlist": "" }, description: "Queue a whole playlist or album." }, REASON, USER_ASKED],
    keys: [{ key: "A" }],
    mouse: "context menu › Add to queue",
    cli: ["queue", "add"],
    description: "Add to the queue: after your picks, before autoplay.",
    run: async (ctx, a) => positioned(await ctx.call("queue.add", queueTarget(ctx, a))),
    format: (r) => (r.queued > 1 ? `queued ${r.queued} songs: #${r.position}–#${r.last}` : `queued #${r.position}: ${r.track?.title ?? ""}${r.track?.artists ? ` — ${r.track.artists}` : ""}`),
  },
  {
    id: "queue.next",
    cls: "safe-queue",
    label: "action.queueNext",
    group: "queue",
    args: [{ name: "query", type: "string", optional: true, positional: true, rest: true, description: "A search query (its top song)." }, VIDEO, REASON, USER_ASKED],
    keys: [{ key: "N" }],
    mouse: "context menu › Play next",
    cli: ["queue", "next"],
    description: "Play next, right after the current song.",
    run: async (ctx, a) => positioned(await ctx.call("queue.add", { ...queueTarget(ctx, a), when: "next" })),
    format: (r) => `Plays next: ${line(r.track)}`,
  },
  {
    id: "queue.remove",
    cls: "user-queue",
    label: "action.queueRemove",
    group: "queue",
    args: [{ name: "index", type: "number", positional: true, description: "The position, as the player and `queue` number it: 1 = the playing song, 2 = the next." }, USER_ASKED],
    keys: [{ key: "delete" }, { key: "X" }],
    mouse: "context menu › Remove from queue",
    cli: ["queue", "rm"],
    cliAliases: [["queue", "remove"]],
    description: "Remove a row from the queue.",
    run: async (ctx, a) => ctx.call("queue.remove", { index: await rowOf(ctx, Number(a.index)), ...statusArgs(a) }),
    format: (r) => `Removed${r.track ? ` ${line(r.track)}` : ""} · ${r.length} in queue`,
  },
  {
    id: "queue.move",
    cls: "user-queue",
    label: "action.queueMove",
    group: "queue",
    args: [
      { name: "from", type: "number", positional: true, description: "The position to move, as the player numbers it (2 = the next song; 1, the playing one, stays)." },
      { name: "to", type: "number", positional: true, description: "The position it goes to (2 = next)." },
      USER_ASKED,
    ],
    keys: [
      { key: "S-up", args: { by: -1 } },
      { key: "S-down", args: { by: 1 } },
    ],
    mouse: "none (Shift+↑ ↓ in the queue)",
    cli: ["queue", "mv"],
    cliAliases: [["queue", "move"]],
    description: "Move a queue row.",
    run: async (ctx, a) => ctx.call("queue.move", { from: await rowOf(ctx, Number(a.from)), to: await rowOf(ctx, Number(a.to)) }),
    format: (r) => `Moved${r.track ? ` ${line(r.track)}` : ""} to #${r.position}`,
  },
  {
    id: "queue.undo",
    cls: "user-queue",
    label: "action.undo",
    group: "queue",
    args: [{ name: "by", type: "enum", values: ["agent"], optional: true, flags: { "--agent-change": "agent" }, description: "agent: the agent's last change only (Settings › DJ), never the user's." }, USER_ASKED],
    keys: [{ key: "U" }, { key: "C-z" }],
    mouse: "Settings › DJ › Undo the agent's last change",
    cli: ["undo"],
    cliAliases: [["queue", "undo"]],
    description: "Undo the last queue add, remove, move, clear or mood (within 5 s in the TUI; the last one from the CLI). An edit the queue no longer shows (its songs played) isn't undone.",
    run: (ctx, a) => ctx.call("queue.undo", a.by === "agent" ? { by: "agent" } : {}),
    format: (r) => (r.undone ? `Undone: ${r.undone}` : "Nothing to undo"),
  },
  {
    id: "queue.clear",
    cls: "user-queue",
    label: "action.queueClear",
    group: "queue",
    args: [USER_ASKED],
    keys: [],
    mouse: "none",
    cli: ["queue", "clear"],
    description: "Clear the upcoming songs.",
    run: (ctx) => ctx.call("queue.clear"),
    format: () => "Cleared the upcoming queue",
  },
  {
    id: "queue.jump",
    cls: "now-playing",
    label: "action.queueJump",
    group: "queue",
    args: [{ name: "index", type: "number", positional: true, description: "The position to play, as the player numbers it: 2 = the next song." }, USER_ASKED],
    keys: [],
    mouse: "double click a queue row",
    cli: ["queue", "jump"],
    description: "Play the queue from a row.",
    run: async (ctx, a) => ({ ...(await ctx.call("queue.jump", { index: await rowOf(ctx, Number(a.index)), ...statusArgs(a) })), index: Number(a.index) }),
    format: (r) => `Playing #${r.index}`,
  },
  // ── Browse ────────────────────────────────────────────────────────────
  {
    id: "status",
    cls: "read",
    label: "action.status",
    group: "browse",
    args: [],
    keys: [],
    mouse: "none",
    cli: ["now"],
    mcp: "ytm_now_playing",
    description: "What plays: track, position, volume, mood, who picked it, DJ on/off, tier.",
    run: (ctx) => ctx.call("status"),
    format: (s) => {
      const tier = s.tier && s.tier !== "unknown" ? ` · ${s.tier === "premium" ? "Premium" : s.tier === "free" ? "Free" : "signed out"}` : ""
      if (!s.track) return faultLine(s) + "Nothing playing" + (s.mood ? ` · mood ${s.mood}` : "") + ` · dj ${s.dj ? "on" : "off"}${tier}`
      return [
        playing(s),
        `${clock(s.position)} / ${clock(s.duration)} · vol ${s.volume}% · queue ${s.upcoming} up next · source ${s.source}` +
          (s.mood ? ` · mood ${s.mood}${s.moodReason ? ` (${s.moodReason})` : ""}` : "") +
          ` · dj ${s.dj ? "on" : "off"}${tier}`,
      ].join("\n")
    },
  },
  {
    id: "search",
    cls: "read",
    label: "action.search",
    group: "browse",
    args: [{ name: "query", type: "string", optional: true, positional: true, rest: true, description: "What to search for." }],
    keys: [{ key: "/" }],
    mouse: "click the search field",
    cli: ["search"],
    description: "Search songs, albums and artists.",
    run: async (ctx, a) => {
      if (ctx.ui && (await ctx.ui.local("search", a))) return { ok: true }
      const query = String(a.query ?? "").trim()
      if (!query) return ctx.call("ui.do", { action: "search", args: a })
      return ctx.call("search", { query, limit: 10, groups: true })
    },
    format: (r, a) => {
      const songs: Track[] = Array.isArray(r) ? r : (r.songs ?? [])
      const out: string[] = []
      if (r.artists?.length) out.push(`Artists: ${r.artists.map((x: any) => x.name).join(", ")}`)
      if (r.albums?.length) out.push(`Albums: ${r.albums.map((x: any) => `${x.title} (${x.artist})`).join(", ")}`)
      out.push(...songs.map((t, i) => `${String(i + 1).padStart(2)}. ${line(t)}  [${t.id}]`))
      return out.length ? out.join("\n") : `No results for "${a.query}"`
    },
  },
  {
    id: "open.artist",
    cls: "read",
    label: "action.openArtist",
    group: "browse",
    args: [{ name: "name", type: "string", optional: true, positional: true, rest: true, description: "An artist's name; the selected or playing song's artist when absent." }, { name: "artistId", type: "string", optional: true, flags: { "--id": "" }, description: "A channel id (UC…)." }, SHOW, USER_ASKED],
    keys: [{ key: "G" }],
    mouse: "click an artist's name",
    cli: ["artist"],
    description: "An artist's page: top songs, albums and related artists. show: true also opens it in the player, as G does.",
    run: async (ctx, a) => {
      if (ctx.ui && (await ctx.ui.local("open.artist", a))) return { ok: true }
      const t = a.name || a.artistId ? undefined : (await target(ctx, a)).track
      if (!a.name && !a.artistId && !t) throw new Error("nothing plays: name an artist")
      const page = await ctx.call("artist", { id: a.artistId ?? t?.artistId, name: a.name ?? t?.artists?.split(",")[0] })
      // QA r2 M5: the same result as the UI action: the page opens in the player.
      if (a.show === true) await ctx.call("ui.do", { action: "open.artist", args: { artistId: page.id, name: page.name } })
      return page
    },
    format: (r) => [`${r.name}`, ...r.songs.slice(0, 10).map((t: Track, i: number) => `${String(i + 1).padStart(2)}. ${line(t)}`), r.albums?.length ? `Albums: ${r.albums.map((x: any) => x.title).join(", ")}` : ""].filter(Boolean).join("\n"),
  },
  {
    id: "open.album",
    cls: "read",
    label: "action.openAlbum",
    group: "browse",
    args: [{ name: "query", type: "string", optional: true, positional: true, rest: true, description: "An album id (MPRE…) or a search; the selected or playing song's album when absent." }, SHOW, USER_ASKED],
    keys: [{ key: "B" }],
    mouse: "click an album's name",
    cli: ["album"],
    description: "An album's page: its songs. show: true also opens it in the player, as B does.",
    run: async (ctx, a) => {
      if (ctx.ui && (await ctx.ui.local("open.album", a))) return { ok: true }
      const q = String(a.query ?? "")
      const t = q ? undefined : (await target(ctx, a)).track
      if (!q && !t?.album) throw new Error("nothing plays: name an album")
      const page = await ctx.call("album", /^MPRE/.test(q) ? { id: q } : q ? { query: q } : { id: t?.albumId, query: `${t!.album} ${t!.artists.split(",")[0]}` })
      // QA r2 M5: the same result as the UI action: the page opens in the player.
      if (a.show === true) await ctx.call("ui.do", { action: "open.album", args: { query: page.id } })
      return page
    },
    format: (r) => [`${r.name}${r.owner ? ` · ${r.owner}` : ""}`, ...r.tracks.map((t: Track, i: number) => `${String(i + 1).padStart(2)}. ${line(t)}`)].join("\n"),
  },
  {
    id: "view",
    cls: "settings",
    label: "action.view",
    group: "browse",
    args: [{ name: "name", type: "enum", values: VIEWS, positional: true, description: "The view to show." }, USER_ASKED],
    keys: [],
    mouse: "click a nav item or tab",
    cli: ["view"],
    description: "Show a view in the open TUI.",
    run: (ctx, a) => uiOnly(ctx, "view", a),
  },
  {
    id: "mood.set",
    cls: "mood",
    label: "action.moodSet",
    group: "browse",
    args: [
      { name: "mood", type: "string", positional: true, description: "A mood (ytm moods lists them)." },
      { name: "reason", type: "string", optional: true, flags: { "--reason": "" }, description: "Why, in a few words." },
      { name: "when", type: "enum", values: ["next", "now"], optional: true, flags: { "--now": "now" }, description: "next (default) replaces the upcoming songs; now also skips." },
      USER_ASKED,
    ],
    keys: [],
    mouse: "click a mood in the sidebar",
    cli: ["mood"],
    mcp: "ytm_set_mood",
    description: "Set a mood: ytm builds 12 songs from the user's taste after the current one; the user's own picks stay.",
    // §18: the user's mood plays at once (a fitting song in ~1.5 s); an agent's waits for the song.
    run: (ctx, a) => ctx.call("mood.set", { mood: a.mood, reason: a.reason ?? "", when: a.when ?? (ctx.source === "user" ? "now" : "next"), ...statusArgs(a) }),
    // A user's mood (`when: now`) answers with the song it plays at once and refines the rest in
    // the background; an agent's answers with the songs it queued.
    format: (r) =>
      r.when === "now" && !r.tracks
        ? [`Mood ${r.mood}: playing ${line(r.current)}${r.current?.reason ? `   ← ${r.current.reason}` : ""}${r.reason ? ` (${r.reason})` : ""}`, r.refining ? "  more songs on the way" : `  ${r.added} track${r.added === 1 ? "" : "s"} in the mood`].join("\n")
        : [`Mood ${r.mood}: ${r.added} track${r.added === 1 ? "" : "s"} up next${r.reason ? ` (${r.reason})` : ""}`, ...(r.tracks ?? []).map((t: Track) => `  ${line(t)}${t.reason ? `   ← ${t.reason}` : ""}`)].join("\n"),
  },
  {
    id: "moods",
    cls: "read",
    label: "action.moods",
    group: "browse",
    args: [],
    keys: [{ key: "M" }],
    mouse: "the sidebar's moods",
    cli: ["moods"],
    description: "The moods ytm knows (energy, vocals, seeds) and YouTube Music's moods & genres.",
    run: async (ctx) => {
      if (ctx.ui && (await ctx.ui.local("moods", {}))) return { ok: true }
      return ctx.call("moods")
    },
    format: (r) =>
      [...r.moods.map((m: any) => `${m.name.padEnd(11)} energy ${m.energy.toFixed(2)} · vocals ${m.vocals} · ${m.seeds.join(", ")}`), "", `YT Music: ${r.ytmusic.map((m: any) => m.title).join(", ")}`].join("\n"),
  },
  {
    id: "taste",
    cls: "read",
    label: "action.taste",
    group: "browse",
    args: [{ name: "refresh", type: "boolean", optional: true, flags: { "--refresh": true }, description: "Rebuild it from the library now." }],
    keys: [],
    mouse: "none",
    cli: ["taste"],
    description: "The user's taste (local only): top artists, disliked and recent songs.",
    run: (ctx, a) => ctx.call("taste", { refresh: a.refresh === true }),
    format: (r) => (r ? [`Top artists (updated ${r.updatedAt}):`, ...r.artists.map((x: any, i: number) => `${String(i + 1).padStart(2)}. ${x.name} (${x.weight})`), `Disliked: ${r.disliked.length} · recent: ${r.recent.length}`].join("\n") : "No taste yet"),
  },
  {
    id: "history",
    cls: "read",
    label: "action.history",
    group: "browse",
    args: [{ name: "limit", type: "number", optional: true, flags: { "--limit": "" }, description: "How many (50)." }],
    keys: [],
    mouse: "none",
    cli: ["history"],
    description: "What played lately, newest first.",
    run: (ctx, a) => ctx.call("history", { limit: a.limit ?? 50 }),
    format: (r) => (r.length ? r.map((e: any) => `${e.start.slice(0, 16).replace("T", " ")}  ${e.title} · ${e.artists}${e.skipped ? " (skipped)" : ""}${e.source === "agent" ? " [agent]" : ""}`).join("\n") : "No history yet"),
  },
  {
    id: "library",
    cls: "read",
    label: "action.library",
    group: "browse",
    args: [
      { name: "what", type: "enum", values: ["playlists", "likes", "playlist"], optional: true, positional: true, description: "playlists (default): your playlists; likes: your liked songs; playlist: one playlist's songs." },
      { name: "playlist", type: "string", optional: true, positional: true, rest: true, description: "With playlist: its id (from `ytm library`) or its name." },
      { name: "offset", type: "number", optional: true, flags: { "--offset": "" }, description: "Skip this many (0)." },
      { name: "limit", type: "number", optional: true, flags: { "--limit": "" }, description: "How many (50, at most 200)." },
    ],
    keys: [],
    mouse: "Biblioteca and Me gusta in the sidebar",
    cli: ["library"],
    cliAliases: [["playlists"]],
    description: "Read your library without playing anything: your playlists (id, name, count), your liked songs, or one playlist's songs. Paged: offset and limit; `next` is the offset of the next page (null at the end).",
    run: async (ctx, a) => {
      const offset = Math.max(0, Math.floor(Number(a.offset ?? 0)) || 0)
      const limit = Math.min(200, Math.max(1, Math.floor(Number(a.limit ?? 50)) || 50))
      const what = a.what ?? (a.playlist ? "playlist" : "playlists")
      // QA r3 flows M3: `next` is null once a page comes back short or empty (an agent following it
      // looped on an empty page at the same offset).
      const page = <T,>(all: T[], total = all.length) => {
        const items = all.slice(offset, offset + limit)
        return { offset, limit, total, next: items.length && offset + items.length < total ? offset + items.length : null, items }
      }
      if (what === "playlists") {
        const list = (await ctx.call("library")) as { id: string; name: string; count: string }[]
        return { what, ...page(list.map((p) => ({ id: p.id, name: p.name, count: Number(String(p.count).replace(/[^\d]/g, "")) || null }))) }
      }
      const id = what === "likes" ? "VLLM" : await playlistIdOf(ctx, String(a.playlist ?? ""))
      const view = await ctx.call("playlist", { id, kind: /^MPRE/.test(id) ? "album" : "playlist", limit: offset + limit })
      const tracks = (view.tracks as Track[]).map((t) => ({ id: t.id, title: t.title, artists: t.artists, album: t.album, duration: t.duration }))
      const stated = Number(String(view.count ?? "").replace(/[^\d]/g, ""))
      // YouTube's count ("200", "200+") can be more than it hands out: when fewer came back than
      // asked for, what came back is all there is.
      const total = tracks.length < offset + limit ? tracks.length : Math.max(tracks.length, stated || 0)
      return { what, id, name: view.name, ...page(tracks, total) }
    },
    format: (r) => {
      const head = r.what === "playlists" ? "Playlists" : `${r.name} [${r.id}]`
      const rows = r.items.map((x: any, i: number) => `${String(r.offset + i + 1).padStart(3)}. ${r.what === "playlists" ? `${x.name}${x.count ? ` · ${x.count} songs` : ""}  [${x.id}]` : `${line(x)}  [${x.id}]`}`)
      return [head, ...(rows.length ? rows : ["  (empty)"]), ...(r.next !== null ? [`  more: --offset ${r.next}`] : [])].join("\n")
    },
  },
  {
    id: "dj",
    cls: "settings",
    label: "action.dj",
    group: "browse",
    args: [{ name: "on", type: "boolean", optional: true, positional: true, description: "on / off; toggles when absent." }, USER_ASKED],
    keys: [{ key: "D" }],
    mouse: "click the DJ row",
    cli: ["dj"],
    description: "DJ mode on (agents may queue) or off (agents only read).",
    run: async (ctx, a) => ctx.call("dj", { on: typeof a.on === "boolean" ? a.on : !(await ctx.call("status")).dj }),
    format: (r) => `DJ mode ${r.dj ? "on" : "off"}`,
  },
  {
    id: "mediakeys",
    cls: "settings",
    label: "action.mediaKeys",
    group: "browse",
    args: [{ name: "on", type: "boolean", optional: true, positional: true, description: "on / off; toggles when absent." }, USER_ASKED],
    keys: [],
    mouse: "Settings › DJ › Media keys",
    cli: ["mediakeys"],
    description: "The keyboard's media keys (play/pause, stop, next, previous) control ytm: MPRIS on Linux, mpv's own on macOS and Windows.",
    run: async (ctx, a) => ctx.call("mediakeys", { on: typeof a.on === "boolean" ? a.on : !(await ctx.call("status")).mediaKeys }),
    format: (r) => `Media keys ${r.mediaKeys ? "on" : "off"}${r.via ? ` (${r.via})` : ""}`,
  },
  {
    id: "eq",
    cls: "settings",
    label: "action.eq",
    group: "view",
    args: [{ name: "preset", type: "string", optional: true, positional: true, description: "A preset (Flat, Rock, Pop, Electronic…)." },
      { name: "band", type: "number", optional: true, flags: { "--band": "" }, description: "A band 0 (preamp)–10." },
      { name: "delta", type: "number", optional: true, flags: { "--delta": "" }, description: "dB to add to that band." },
      { name: "on", type: "boolean", optional: true, flags: { "--on": true, "--off": false }, description: "The EQ on or off." }, USER_ASKED],
    keys: [],
    mouse: "drag a band in the EQ panel",
    cli: ["eq"],
    description: "The equalizer (mpv superequalizer): presets, bands, on/off.",
    run: (ctx, a) => {
      const p: Record<string, unknown> = {}
      if (a.preset) p.preset = a.preset
      if (typeof a.band === "number") p.band = a.band
      if (typeof a.delta === "number") p.delta = a.delta
      if (typeof a.on === "boolean") p.on = a.on
      return ctx.call(Object.keys(p).length ? "eq.set" : "eq.get", p)
    },
    format: (r) => `EQ ${r.on ? "on" : "off"} · ${r.preset} · ${r.gains.map((g: number) => (g > 0 ? `+${g}` : g)).join(" ")}`,
  },
  // ── View ──────────────────────────────────────────────────────────────
  {
    id: "settings",
    cls: "settings",
    label: "action.settings",
    group: "view",
    args: [USER_ASKED],
    keys: [{ key: "," }],
    mouse: "⚙ Ajustes in the sidebar or rail, Más, or ⚙ in the Mobile status bar",
    cli: ["settings"],
    description: "Open the Settings panel in the TUI (appearance, language, icons, images, visualizer, DJ, account).",
    run: (ctx, a) => uiOnly(ctx, "settings", a),
  },
  {
    id: "config.set",
    cls: "settings",
    label: "action.configSet",
    group: "view",
    args: [
      { name: "key", type: "enum", values: SETTING_KEYS, positional: true, description: "The setting: lang, bg, accent, icons, images, viz or frames." },
      { name: "value", type: "string", positional: true, description: "lang es|en; bg a preset or #RRGGBB; accent a preset, album or #RRGGBB; icons unicode|nerd; images auto|kitty|sextant|half|octant|off; viz terrain|spectrum|waves|scope; frames auto|light|heavy|pixel." },
      USER_ASKED,
    ],
    keys: [],
    mouse: "the Settings panel",
    cli: ["config", "set"],
    description: "Change a saved setting; open players apply it at once.",
    run: async (ctx, a) => {
      // The daemon judges the call first (agents need userAsked): a refusal writes nothing.
      const r = await ui(ctx, "config.set", a)
      const error = setSetting(String(a.key), String(a.value))
      if (error) throw new Error(error)
      return r
    },
    format: (_, a) => {
      const lines = [`${a.key} = ${a.value}`]
      // §16 #12 / M13: accepted for when the renderer supports them; until then, say what's drawn.
      if (a.key === "images" && a.value === "kitty" && process.env.TERM !== "xterm-kitty" && process.env.TERM !== "xterm-ghostty") lines.push("Note: kitty images are drawn in kitty and Ghostty (outside tmux/screen); elsewhere covers use sextants.")
      if (a.key === "images" && (a.value === "sixel" || a.value === "iterm")) lines.push(`Note: ${a.value === "sixel" ? "sixel" : "iTerm2"} images aren't drawn yet (the renderer doesn't send them): covers use sextants until it does.`)
      return lines.join("\n")
    },
  },
  {
    id: "theme",
    cls: "settings",
    label: "action.theme",
    group: "view",
    args: [{ name: "bg", type: "string", optional: true, flags: { "--bg": "" }, description: "midnight, black, deepBlue, plum, graphite, warm or #RRGGBB." },
      { name: "accent", type: "string", optional: true, positional: true, description: "amber (the default), neon, cyan, magenta, red, album or #RRGGBB." }, USER_ASKED],
    keys: [],
    mouse: "Windows menu › Theme",
    cli: ["theme"],
    description: "Change the background and/or accent (saved; open TUIs crossfade to it).",
    run: async (ctx, a) => {
      // The daemon judges the call first (agents need userAsked): a refusal writes nothing.
      const r = await ui(ctx, "theme", a)
      for (const [k, v] of [["bg", a.bg], ["accent", a.accent]] as const) {
        if (v === undefined || v === "") continue
        const error = setSetting(k, String(v))
        if (error) throw new Error(error)
      }
      return r
    },
    format: () => "Theme saved",
  },
  {
    id: "lang",
    cls: "settings",
    label: "action.lang",
    group: "view",
    args: [{ name: "lang", type: "enum", values: ["es", "en"], positional: true, description: "es or en." }, USER_ASKED],
    keys: [],
    mouse: "Windows menu › Theme › Language",
    cli: ["lang"],
    description: "The interface language (saved).",
    run: async (ctx, a) => {
      const r = await ui(ctx, "lang", a)
      const error = setSetting("lang", String(a.lang))
      if (error) throw new Error(error)
      return r
    },
    format: (_, a) => `Language: ${a.lang}`,
  },
  {
    id: "panel",
    cls: "settings",
    label: "action.panel",
    group: "view",
    args: [{ name: "name", type: "enum", values: PANELS, positional: true, description: "visualizer, queue, sidebar, hints or eq." },
      { name: "on", type: "boolean", optional: true, positional: true, description: "on / off; toggles when absent." }, USER_ASKED],
    keys: [
      { key: "M-v", args: { name: "visualizer" } },
      { key: "M-e", args: { name: "queue" } },
      { key: "M-b", args: { name: "sidebar" } },
      { key: "M-h", args: { name: "hints" } },
      { key: "M-g", args: { name: "eq" } },
      // macOS: Option+letter types a character (⌥V = √) unless Option is Meta: Ctrl+W, then the letter.
      { key: "C-w v", args: { name: "visualizer" } },
      { key: "C-w e", args: { name: "queue" } },
      { key: "C-w b", args: { name: "sidebar" } },
      { key: "C-w h", args: { name: "hints" } },
      { key: "C-w g", args: { name: "eq" } },
    ],
    mouse: "Windows menu (W)",
    cli: ["panel"],
    description: "Show or hide a panel in the open TUI (remembered per size class).",
    run: (ctx, a) => uiOnly(ctx, "panel", a),
  },
  {
    id: "windows",
    cls: "settings",
    label: "action.windows",
    group: "view",
    args: [USER_ASKED],
    keys: [{ key: "W" }],
    mouse: "Tablet's Más",
    cli: ["windows"],
    description: "Open the Windows menu in the TUI.",
    run: (ctx, a) => uiOnly(ctx, "windows", a),
  },
  {
    id: "fullscreen",
    cls: "settings",
    label: "action.fullscreen",
    group: "view",
    args: [USER_ASKED],
    keys: [{ key: "F" }],
    mouse: "double click a panel's title",
    cli: ["fullscreen"],
    description: "Make the focused panel fullscreen (again: back).",
    run: (ctx, a) => uiOnly(ctx, "fullscreen", a),
  },
  {
    id: "arcade",
    cls: "settings",
    label: "action.arcade",
    group: "view",
    args: [USER_ASKED],
    keys: [{ key: "J" }],
    mouse: "W menu → Arcade",
    cli: ["arcade"],
    description: "Open Arcade, the rhythm mode on the song that plays (the user plays; agents are refused).",
    run: (ctx, a) => {
      if (ctx.source === "agent") throw Object.assign(new Error("only the user plays Arcade; ytm_arcade_scores reads the bests"), { code: "user-only" })
      return uiOnly(ctx, "arcade", a)
    },
  },
  {
    id: "arcade.scores",
    cls: "read",
    label: "action.arcadeScores",
    group: "view",
    args: [],
    keys: [],
    mouse: "none",
    cli: ["arcade", "scores"],
    description: "Arcade's best result per song, highest score first: score, max combo, accuracy %, grade S/A/B/C, difficulty.",
    run: async () => {
      const { bestScores } = await import("../arcade/store.ts")
      return { scores: bestScores() }
    },
    format: (r) =>
      r.scores.length
        ? r.scores.map((b: any) => `${String(b.score).padStart(7)}  ${b.grade}  ${b.accuracy.toFixed(1).padStart(5)} %  ×${String(b.maxCombo).padEnd(4)} ${b.difficulty.padEnd(6)}  ${b.title} · ${b.artists}`).join("\n")
        : "No Arcade scores yet: press J in ytm while a song plays.",
  },
  {
    id: "arcade.keys",
    cls: "settings",
    label: "action.arcadeKeys",
    group: "view",
    args: [{ name: "keys", type: "string", optional: true, positional: true, description: "Four different keys for the lanes, low to high (default dfjk); absent: show them." }, USER_ASKED],
    keys: [],
    mouse: "none",
    cli: ["arcade", "keys"],
    description: "Arcade's lane keys, low to high (the arrows always work too).",
    run: async (ctx, a) => {
      const { loadArcade, saveArcadeSettings, validKeys } = await import("../arcade/store.ts")
      if (a.keys === undefined) return { keys: loadArcade().keys }
      // QA r3 Now Playing H3: the daemon judges the change first (a setting: agents need userAsked,
      // and nothing with DJ off); a refusal writes nothing.
      await ctx.call("arcade.keys", { keys: String(a.keys) })
      const keys = validKeys(String(a.keys))
      if (!keys) throw new Error("give four different keys, e.g. dfjk")
      saveArcadeSettings({ keys })
      return { keys }
    },
    format: (r) => `Arcade keys: ${r.keys.toUpperCase().split("").join(" ")} (and the arrows)`,
  },
  {
    id: "viz",
    cls: "settings",
    label: "action.viz",
    group: "view",
    args: [{ name: "mode", type: "enum", values: VIZ, optional: true, positional: true, description: "terrain, spectrum, waves, scope, mirror, radial, spectrogram or sun; the next one when absent." }, USER_ASKED],
    keys: [{ key: "V" }],
    mouse: "click a visualizer tab",
    cli: ["viz"],
    description: "Pick the visualizer.",
    run: (ctx, a) => uiOnly(ctx, "viz", a),
  },
  {
    id: "viz.overlay",
    cls: "settings",
    label: "action.vizOverlay",
    group: "view",
    args: [USER_ASKED],
    keys: [],
    mouse: "none",
    cli: ["viz-overlay"],
    description: "Show the visualizer over the screen (layouts without a visualizer frame).",
    run: (ctx, a) => uiOnly(ctx, "viz.overlay", a),
  },
  {
    id: "help",
    cls: "read",
    label: "action.help",
    group: "view",
    args: [],
    keys: [{ key: "?" }],
    mouse: "click ? Ayuda",
    cli: ["keys"],
    description: "The keys overlay in the TUI; on the CLI, the key table.",
    run: async (ctx, a) => {
      if (ctx.ui && (await ctx.ui.local("help", a))) return { ok: true }
      return { keys: ACTIONS.filter((x) => x.keys.length).map((x) => ({ id: x.id, keys: x.keys.map((k) => k.key) })) }
    },
    format: (r) => r.keys.map((k: any) => `${k.keys.join(" ").padEnd(24)} ${k.id}`).join("\n"),
  },
  {
    id: "retry",
    cls: "settings",
    label: "action.retry",
    group: "view",
    args: [USER_ASKED],
    keys: [{ key: "R" }],
    mouse: "click the fault's keycap",
    cli: ["retry"],
    description: "Retry after a fault: the playing song again (the daemon), and in an open player reconnect, reload Home, Library and the last search.",
    // The fault messages say "then ytm retry": with no player open it's the daemon's retry alone.
    run: async (ctx, a) => {
      if (ctx.ui) return ui(ctx, "retry", a)
      const s = await ctx.call("retry")
      await ctx.call("ui.do", { action: "retry", args: a }).catch(() => undefined)
      return s
    },
    format: playing,
  },
  {
    id: "login",
    cls: "account",
    label: "action.login",
    group: "view",
    args: [{ name: "browser", type: "string", optional: true, flags: { "--browser": "" }, description: "chrome (default; firefox on Windows), chrome:\"Profile 2\", firefox, safari…" }],
    keys: [{ key: "C-l" }],
    mouse: "click the Sin cuenta badge",
    cli: ["login"],
    description: "Sign in with the browser's YouTube session (the user only; agents are refused).",
    run: async (ctx, a) => {
      if (ctx.source === "agent") throw Object.assign(new Error("only the user signs in: ask them to run ytm login"), { code: "user-only" })
      if (ctx.ui && (await ctx.ui.local("login", a))) return { ok: true }
      // Without the player: `ytm login`, which lists the profiles and asks first.
      throw Object.assign(new Error("run ytm login in a terminal: it lists your browser profiles and asks before it reads one"), { code: "user-only" })
    },
    format: (r) => (r.name ? `Signed in as ${r.name}.` : "Not signed in"),
  },
  {
    id: "quit",
    cls: "settings",
    label: "action.quit",
    group: "view",
    args: [USER_ASKED],
    keys: [{ key: "q" }],
    mouse: "none",
    cli: ["quit"],
    description: "Minimize: close the TUI; the music keeps playing (ytm brings it back).",
    run: (ctx, a) => uiOnly(ctx, "quit", a),
  },
]

/** queue.add's target: a query, a videoId, a playlist, else the TUI's selection; and why (agents). */
function queueTarget(ctx: ActionCtx, a: Record<string, any>): Record<string, unknown> {
  const why = a.reason ? { reason: a.reason } : {}
  if (a.playlistId) return { playlistId: a.playlistId, ...why }
  if (a.videoId) return { videoId: a.videoId, single: true, ...why }
  if (a.query) return { query: a.query, ...why }
  const t = ctx.ui?.target()
  if (!t) throw new Error("name a query or videoId")
  return { track: t, ...why }
}

export const action = (id: string) => ACTIONS.find((a) => a.id === id)
