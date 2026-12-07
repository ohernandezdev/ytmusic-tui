/**
 * What an agent may do (enforced by the daemon, for every RPC). Each method has a class:
 * - read: never changes anything;
 * - safe-queue: adds songs after the user's own picks (agents must say why);
 * - mood: an agent mood (replaces only autoplay and the DJ's own upcoming songs);
 * - user-queue: reorders, removes, clears or undoes the user's queue;
 * - now-playing: changes what plays now (skip, stop, pause, seek, volume, remove the playing row);
 * - account: writes to the user's YouTube account (like, unlike, sign-in);
 * - settings: the user's player settings (EQ, DJ switch, theme, panels, views).
 * Agents may do read, safe-queue and mood on their own; everything else needs `userAsked: true`.
 * Without `userAsked`, every agent change also waits 20 min after the user's own last change
 * (`user-picked`) and comes at most once every 10 min (`rate-limited`). With DJ mode off, agents
 * only read.
 */
export type ActionClass = "read" | "safe-queue" | "mood" | "user-queue" | "now-playing" | "account" | "settings"

export const LOCK_MS = 20 * 60_000
export const RATE_MS = 10 * 60_000

type Params = Record<string, unknown>

const READ = new Set([
  "subscribe",
  "status",
  "search",
  "queue.list",
  "moods",
  "taste",
  "history",
  "eq.get",
  "account",
  "home",
  "library",
  "playlist",
  "suggestions",
  "artist",
  "album",
  "vis.frame",
  "vis.loudness",
  "prefetch",
  "debug.mpv",
  "debug.memory",
  "liked",
  "debug.advance",
])

/** The class of an RPC call. `current` is the playing row (removing it changes what plays). */
export function classify(method: string, params: Params, current = -1): ActionClass {
  if (READ.has(method)) return "read"
  switch (method) {
    case "queue.add":
      return "safe-queue"
    case "play":
      return params.when === "next" || params.when === "queue" ? "safe-queue" : "now-playing"
    case "radio":
      return params.userAsked === true ? "now-playing" : "safe-queue"
    case "mood.set":
      return params.when === "now" ? "now-playing" : "mood"
    case "queue.remove":
      return Number(params.index) === current ? "now-playing" : "user-queue"
    case "queue.move":
    case "queue.clear":
    case "queue.undo":
    case "shuffle":
      return "user-queue"
    case "next":
    case "prev":
    case "queue.jump":
    case "pause":
    case "resume":
    case "toggle":
    case "seek":
    case "volume":
    case "stop":
    case "repeat":
      return "now-playing"
    case "like":
    case "playlist.add":
    case "playlist.create":
    case "playlist.delete":
    case "auth.reload":
      return "account"
    default:
      // eq.set, dj, ui.do (theme, lang, panels, views…), and anything new until it's classified.
      return "settings"
  }
}

export interface AgentState {
  dj: boolean
  now: number
  lastUserAction: number
  lastAgentChange: number
  current: number
}

export type Decision = { ok: true; cls: ActionClass } | { ok: false; cls: ActionClass; error: string; message: string; data?: Params }

/**
 * QA r2 M2: whether a user's call locks the agents out for 20 min: only changing the music does
 * (what plays, the queue, a mood). Volume, seek, pause, settings (theme, panels, EQ, the DJ switch)
 * and the account don't: turning DJ on invites the agent, it doesn't lock it out.
 */
export function locksAgents(method: string, cls: ActionClass): boolean {
  if (cls === "safe-queue" || cls === "mood" || cls === "user-queue") return true
  return cls === "now-playing" && ["play", "next", "prev", "queue.jump", "queue.remove", "radio", "mood.set"].includes(method)
}

/** Whether an agent's call goes through. Users always do. */
export function decide(method: string, params: Params, s: AgentState): Decision {
  const cls = classify(method, params, s.current)
  const userAsked = params.userAsked === true
  if (cls === "read") return { ok: true, cls }
  if (!s.dj) return { ok: false, cls, error: "dj-off", message: "DJ mode is off: agents may only read" }
  if (!userAsked && cls !== "safe-queue" && cls !== "mood") {
    return { ok: false, cls, error: "user-asked-required", message: `agents do this (${cls}) only when the user asked (userAsked: true)` }
  }
  if (!userAsked) {
    if (s.now - s.lastUserAction < LOCK_MS) {
      return { ok: false, cls, error: "user-picked", message: "the user picked the music: tell them, don't retry", data: { until: new Date(s.lastUserAction + LOCK_MS).toISOString() } }
    }
    if (s.now - s.lastAgentChange < RATE_MS) {
      return { ok: false, cls, error: "rate-limited", message: "one agent change per 10 minutes", data: { retryAfter: Math.ceil((s.lastAgentChange + RATE_MS - s.now) / 1000) } }
    }
    // QA r2 M3: a mood says why too (the player shows the reason under the DJ row).
    if ((cls === "safe-queue" || cls === "mood") && !String(params.reason ?? "").trim()) {
      return { ok: false, cls, error: "reason-required", message: "say why in a few words (reason), e.g. \"calm music for debugging\"" }
    }
  }
  return { ok: true, cls }
}

/** What agents may do, for docs and tool descriptions. */
export const AGENT_RULES =
  "Agent permissions (enforced by the daemon): reads always work; adding songs after the user's own picks (queue add/next, play with when=queue|next, radio) and set_mood work on their own " +
  "but need a short reason, and wait 20 min after the user's last change (user-picked) and come at most once per 10 min (rate-limited); " +
  "everything else (skip, pause, seek, volume, stop, remove/move/clear/undo, shuffle, repeat, like/unlike, EQ, theme, panels, views, DJ switch) " +
  "needs userAsked: true, which you pass only when the user asked for that change; with DJ mode off agents only read."
