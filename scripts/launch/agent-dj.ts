/**
 * Asset 5, the agent DJ take (`node scripts/launch/agent-dj.ts`): a real Claude Code session on
 * the left (Sonnet, the project's ytm-dj skill, .mcp.json and CLAUDE.md), the isolated ytm on the
 * right (signed out, Now Playing). The project's CLAUDE.md is the user's music: MEUTE - Reset when
 * tests fail, Bad Bunny - Otra Noche en Miami when they go green, Justice & Tame Impala - Flower In
 * A Hurricane for deep work (agent-project.ts). Nothing is scripted on Claude's side: only the
 * two prompts are typed; Claude picks and queues the songs through ytm's MCP tools.
 *
 *   0. Flower In A Hurricane plays (the user put it on: deep work), ~90 s from its end, nothing
 *      queued after it; DJ mode on (that invites the agent).
 *   1. "Run the tests": 3 of 5 fail; Claude queues Reset next. Flower ends, Reset starts.
 *   2. The daemon allows one agent change per 10 min: the take waits it out for real. Reset plays
 *      on and is paused ~80 s before its end (a pause never locks the agent out), resumed as the
 *      second segment starts. "Fix it": the tests go green, Claude queues Otra Noche en Miami;
 *      Reset ends and it starts, recorded through its chorus (82.68–93.34).
 * Masters: masters/agent-dj-1.mkv, masters/agent-dj-2.mkv, with an events file for the edit.
 */
import { writeFileSync } from "node:fs"
import { agentProject } from "./agent-project.ts"
import { build, claudeCmd, MAIN, master, now, openStage, SONGS, sleep } from "./stage.ts"

const P1 = "Pasa los tests y dime qué falla, sin arreglar nada todavía. Tengo el DJ de ytm activado: la música la pones tú."
// Claude can't see the clock: the second prompt says the time that passed (true: the take waits).
const P2 = "Ya han pasado más de 10 minutos. Arréglalo y vuelve a pasar los tests."
const DIR = "/tmp/ytm-dj-demo"
/** Flower's position when the first segment starts recording: ~90 s before its end (225 s). */
const FLOWER_AT = 135
/** Reset (384 s) pauses here during the wait: ~80 s of it left for the second segment. */
const RESET_PAUSE = 304

build()
const s = await openStage("agentdj", { volume: 70, lang: "es" })
const events: Record<string, unknown> = { p1: P1, p2: P2, songs: SONGS }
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
    await sleep(250)
  }
  return false
}
const queue = () => s.ytm("queue", "list")
const playing = (key: keyof typeof SONGS) => (n: NonNullable<ReturnType<typeof now>>) => n.track?.id === SONGS[key].id

try {
  s.ytm("daemon", "--detach")
  // The user's own pick, then nothing after it (no autoplay radio queued).
  s.ytm("play", "--id", SONGS.flower.id)
  await until((n) => playing("flower")(n) && (n.position ?? 0) > 0, 40_000)
  s.ytm("queue", "clear")
  // DJ mode on invites the agent (the user's own picks don't lock it out).
  s.ytm("dj", "off")
  s.ytm("dj", "on")
  s.ytm("seek", String(FLOWER_AT - 25))

  const dir = agentProject(DIR, s.env)
  const claude = claudeCmd(".mcp.json")
  const left = await s.ghostty(claude.cmd, { cols: 60, rows: 33, x: 0, cwd: dir, env: claude.env, title: "claude" })
  await s.ghostty(["env", `XDG_CONFIG_HOME=${s.env.XDG_CONFIG_HOME}`, process.execPath, MAIN], { cols: 60, rows: 33, x: 960 })
  await sleep(7000)
  s.shot(master("agent-dj-start.png"))
  // The folder-trust question (first run for this path): "Yes, I trust this folder".
  await s.keys(left, "Down")
  await s.keys(left, "Return")
  await sleep(6000)
  s.ytm("seek", String(FLOWER_AT))
  await sleep(500)

  // Segment 1: the failing tests; Claude queues Reset; Flower ends and Reset starts.
  let rec = s.record(master("agent-dj-1.mkv"))
  const r1 = Date.now()
  // x11grab stalls for its first few seconds (frames missing up to ~4 s in): a pre-roll.
  await sleep(5000)
  mark("seg1.p1", (Date.now() - r1) / 1000)
  await s.type(left, P1)
  await sleep(500)
  await s.keys(left, "Return")
  mark("seg1.sent", (Date.now() - r1) / 1000)
  // The agent's change: Reset in the queue.
  const queued1 = await (async () => {
    const end = Date.now() + 150_000
    while (Date.now() < end) {
      if (queue().includes("Reset")) return true
      await sleep(500)
    }
    return false
  })()
  const agent1 = Date.now()
  mark("seg1.queued", queued1 ? (agent1 - r1) / 1000 : "never")
  mark("queue1", queue())
  if (!queued1) throw new Error("Claude didn't queue Reset")
  const started = await until(playing("reset"), 150_000)
  mark("seg1.reset", started ? (Date.now() - r1) / 1000 : "never")
  if (!started) throw new Error(`Reset didn't start: ${now(s)?.track?.title}`)
  await sleep(14_000)
  await rec.stop()
  mark("seg1.end", (Date.now() - r1) / 1000)

  // The daemon's 10 minutes between agent changes, for real: Reset plays on, then pauses with
  // ~80 s left until the second segment.
  const gapEnd = agent1 + 10 * 60_000 + 30_000
  await until((n) => (n.position ?? 0) >= RESET_PAUSE || !playing("reset")(n), gapEnd - Date.now() - 20_000)
  s.ytm("pause")
  mark("gap.paused", `${now(s)?.track?.title} @ ${now(s)?.position}`)
  while (Date.now() < gapEnd - 6000) await sleep(2000)

  // Segment 2: the fix, the green tests, Claude queues Otra Noche en Miami; Reset ends into it.
  rec = s.record(master("agent-dj-2.mkv"))
  const r2 = Date.now()
  await sleep(1000)
  s.ytm("resume")
  mark("seg2.resumed", (Date.now() - r2) / 1000)
  await sleep(4000)
  mark("seg2.p2", (Date.now() - r2) / 1000)
  await s.type(left, P2)
  await sleep(500)
  await s.keys(left, "Return")
  mark("seg2.sent", (Date.now() - r2) / 1000)
  const queued2 = await (async () => {
    const end = Date.now() + 150_000
    while (Date.now() < end) {
      if (queue().includes("Otra Noche")) return true
      await sleep(500)
    }
    return false
  })()
  mark("seg2.queued", queued2 ? (Date.now() - r2) / 1000 : "never")
  mark("queue2", queue())
  const miami = await until(playing("miami"), 180_000)
  mark("seg2.miami", miami ? (Date.now() - r2) / 1000 : "never")
  // Through the chorus (82.68–93.34 s of the song).
  if (miami) await until((n) => (n.position ?? 0) >= 95, 140_000)
  await rec.stop()
  mark("seg2.end", (Date.now() - r2) / 1000)
  s.shot(master("agent-dj-end.png"))
  writeFileSync(master("agent-dj-history.txt"), s.ytm("history", "--limit", "10"))
} finally {
  await s.close()
}
