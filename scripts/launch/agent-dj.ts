/**
 * Asset 5, the agent DJ take (`node scripts/launch/agent-dj.ts`): a real Claude Code session on
 * the left (Sonnet, the project's ytm-dj skill and .mcp.json), the isolated ytm on the right
 * (signed out, Explorar, where the DJ row and the mood's reason show at 60 columns).
 *
 * The scene: ytm signed out first plays a few NCS releases for real (35 s each) so its local taste
 * is NCS artists, then an NCS song plays and DJ mode is switched on (that invites the agent).
 *   1. "Run the tests": 3 of 5 fail; per the skill Claude sets `debugging` with its reason.
 *   2. The daemon allows one agent change per 10 min: the take waits it out for real (the edit
 *      says "+10 min"), then "Fix it": Claude fixes the discount, the tests go green, it sets
 *      `celebrate`, which plays after the current song (the edit cuts to that boundary).
 * Nothing is scripted on Claude's side: only the two prompts are typed. The recording is split in
 * segments (masters/agent-dj-*.mkv) with an events file for the edit (edit-agent-dj.ts).
 */
import { writeFileSync } from "node:fs"
import { agentProject } from "./agent-project.ts"
import { build, claudeCmd, MAIN, master, now, openStage, sleep } from "./stage.ts"

// NCS releases (YouTube Music ids, signed-out search): the warm-up and the song that opens the take.
const WARM = [
  ["DY7XljLkjJ4", "Elektronomia - Sky High"],
  ["BmrSzhw3rGE", "Tobu - Hope"],
  ["aRC29sr2P1s", "Tobu & Itro - Cloud 9"],
  ["t5ocorAnGV8", "Disfigure - Blank"],
  ["-d7yUp03nX0", "Jim Yosef - Firefly"],
  ["ied_4BlW9vA", "Lost Sky - Dreams"],
  ["3guL5bGJ_zY", "Different Heaven - Nekozilla"],
]
// A first take had "Cartoon, Jéja - On & On (feat. Daniel Levi)" here: the taste then held "Daniel
// Levi", whose YouTube Music page is a French singer's, and his commercial song played.
/** NCS artists: while waiting out the rate limit, the music pauses on one of theirs (below). */
const NCS_ARTISTS = ["Elektronomia", "Tobu", "Itro", "Disfigure", "Jim Yosef", "Lost Sky", "Different Heaven", "Janji"]
const OPEN = ["yP32JFCwxB0", "Janji - Heroes Tonight (feat. Johnning)"]
const P1 = "Pasa los tests y dime qué falla, sin arreglar nada todavía. Tengo el DJ de ytm activado: la música la pones tú."
// A first take said only "fix it": Claude fixed it and, by the skill's "once per 10 minutes",
// didn't change the music (it can't see the clock). Telling it the time that passed is true.
const P2 = "Ya han pasado más de 10 minutos. Arréglalo y vuelve a pasar los tests."
const DIR = "/tmp/ytm-dj-demo"
const skipWarm = process.argv.includes("--no-warm")

build()
const s = await openStage("agentdj", { volume: 70, lang: "es" })
const events: Record<string, unknown> = { warm: WARM, open: OPEN, p1: P1, p2: P2 }
const t0 = Date.now()
const mark = (k: string, v: unknown = (Date.now() - t0) / 1000) => {
  events[k] = v
  console.log(k, JSON.stringify(v))
  writeFileSync(master("agent-dj-events.json"), JSON.stringify(events, null, 2))
}
/** Waits until `ok(now)` (polling the daemon), up to `ms`. */
async function until(ok: (n: NonNullable<ReturnType<typeof now>>) => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const n = now(s)
    if (n && ok(n)) return true
    await sleep(500)
  }
  return false
}

try {
  s.ytm("daemon", "--detach")
  if (!skipWarm) {
    for (const [id, name] of WARM) {
      s.ytm("play", "--id", id!)
      console.log("warm-up", name)
      await sleep(36_000)
    }
  }
  s.ytm("play", "--id", OPEN[0]!)
  await sleep(2000)
  console.log(s.ytm("taste", "--refresh").split("\n").slice(0, 8).join("\n"))
  // DJ mode on: the agent is invited (the user's own picks don't lock it out).
  s.ytm("dj", "off")
  s.ytm("dj", "on")
  s.ytm("view", "explore")

  const dir = agentProject(DIR, s.env)
  const claude = claudeCmd(".mcp.json")
  const left = await s.ghostty(claude.cmd, { cols: 60, rows: 33, x: 0, cwd: dir, env: claude.env, title: "claude" })
  const right = await s.ghostty([process.execPath, MAIN], { cols: 60, rows: 33, x: 960 })
  await sleep(7000)
  // The folder-trust question (first run for this path): "Yes, I trust this folder".
  s.shot(master("agent-dj-start.png"))
  await s.keys(left, "Down")
  await s.keys(left, "Return")
  await sleep(6000)
  s.ytm("view", "explore")
  await sleep(1500)

  // Segment 1: the failing tests and the debugging mood.
  let rec = s.record(master("agent-dj-1.mkv"))
  // x11grab stalls for its first few seconds (frames missing up to ~4 s in): a pre-roll.
  await sleep(5000)
  mark("seg1.p1")
  await s.type(left, P1)
  await sleep(500)
  await s.keys(left, "Return")
  mark("seg1.sent")
  const m1 = await until((n) => n.mood === "debugging", 180_000)
  mark("seg1.mood", m1 ? (Date.now() - t0) / 1000 : "never")
  await sleep(20_000)
  await rec.stop()
  mark("seg1.end")
  const after1 = now(s)
  mark("mood1", { mood: after1?.mood, reason: after1?.moodReason, track: after1?.track?.title })
  writeFileSync(master("agent-dj-queue1.txt"), s.ytm("queue", "list"))

  // The daemon's 10 minutes between agent changes, for real. Meanwhile the debugging songs play;
  // the first one by an NCS artist is paused (a pause never locks the agent out, src/policy.ts) so
  // what plays in segment 2 is royalty-free, and resumed just before the prompt.
  const wait = 10 * 60_000 + 20_000
  const gapEnd = Date.now() + wait
  console.log(`waiting ${wait / 1000} s for the agent's rate limit`)
  let paused: string | null = null
  let lastLog = 0
  while (Date.now() < gapEnd - 15_000) {
    await sleep(2000)
    const n = now(s)
    const t = n?.track
    if (!paused && t && t.id !== OPEN[0] && NCS_ARTISTS.includes(t.artists.split(",")[0]!.trim()) && (n?.position ?? 0) < 30) {
      s.ytm("pause")
      paused = `${t.title} · ${t.artists} (${t.id})`
      mark("gap.paused", paused)
    }
    if (Date.now() - lastLog > 60_000) {
      lastLog = Date.now()
      mark(`gap.${Math.round((Date.now() - t0) / 1000)}`, t ? `${t.title} · ${t.artists}` : null)
    }
  }
  if (paused) s.ytm("resume")
  mark("gap.resumed", paused)
  await sleep(Math.max(0, gapEnd - Date.now()))

  // Segment 2: the fix, the green tests and the celebrate mood.
  s.ytm("view", "explore")
  rec = s.record(master("agent-dj-2.mkv"))
  await sleep(5000)
  mark("seg2.p2")
  await s.type(left, P2)
  await sleep(500)
  await s.keys(left, "Return")
  mark("seg2.sent")
  const m2 = await until((n) => n.mood === "celebrate", 240_000)
  mark("seg2.mood", m2 ? (Date.now() - t0) / 1000 : "never")
  await sleep(20_000)
  await rec.stop()
  mark("seg2.end")
  const before = now(s)
  mark("mood2", { mood: before?.mood, reason: before?.moodReason, track: before?.track?.title, position: before?.position })
  writeFileSync(master("agent-dj-queue2.txt"), s.ytm("queue", "list"))

  // Segment 3: the song boundary where celebrate's song starts.
  if (m2 && before?.track) {
    // The status's duration (a queue row from a mood can lack its own).
    const remaining = Math.max(0, (before.duration || 0) - (before.position ?? 0))
    await sleep(Math.max(0, remaining * 1000 - 8000))
    rec = s.record(master("agent-dj-3.mkv"))
    mark("seg3.start")
    await until((n) => n.track?.id !== before.track!.id, 90_000)
    mark("seg3.change")
    await sleep(8000)
    await rec.stop()
    const n = now(s)
    mark("seg3.track", n?.track ? `${n.track.title} · ${n.track.artists} (${n.track.id})` : null)
  }
  s.shot(master("agent-dj-end.png"))
  writeFileSync(master("agent-dj-history.txt"), s.ytm("history", "--limit", "30"))
} finally {
  await s.close()
}
