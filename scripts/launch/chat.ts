/**
 * Asset 6, chat control (`node scripts/launch/chat.ts`): the demo account at volume 70, MEUTE -
 * Reset playing from its first drop (29.80 s); a real Claude Code session on the left (same
 * project setup as the agent DJ take), ytm on the right. Two prompts typed as a user would:
 * "ponme Otra Noche en Miami de Bad Bunny desde el 1:22" (Claude plays it through ytm's MCP
 * server and seeks: the chorus, "Otra noche en Miami" twice, from 82.68 to 93.34 s) and
 * "baja a 35" (the volume, 70 → 35), both inside those four bars.
 *
 * The edit (edits.py) keeps it in one piece: Reset's drop from its clean source, a whole number of
 * bars long, crossfades into the chorus on its first downbeat after the seek, which plays live
 * (the volume drop is heard where it happens). Master: masters/chat.mkv with its marks.
 */
import { writeFileSync } from "node:fs"
import { agentProject } from "./agent-project.ts"
import { build, claudeCmd, MAIN, master, now, openStage, playSong, rpc, SONGS, sleep, songClock, until } from "./stage.ts"

const P1 = "ponme Otra Noche en Miami de Bad Bunny desde el 1:22"
const P2 = "baja a 35"
const DIR = "/tmp/ytm-chat-demo"
export const CHAT = { first: { song: "reset", from: 29.8 }, then: { song: "miami", from: 82.68, to: 93.34 } } as const

build()
const s = await openStage("chat", { demo: true, tier: "premium", volume: 70, lang: "es" })
const marks: [string, number | string][] = []
try {
  s.ytm("daemon", "--detach")
  // Something plays before the player opens (with nothing playing it opens on Search).
  await playSong(s, "reset", 0)
  const dir = agentProject(DIR, s.env)
  const claude = claudeCmd(".mcp.json")
  const left = await s.ghostty(claude.cmd, { cols: 60, rows: 33, x: 0, cwd: dir, env: claude.env, title: "claude" })
  await s.ghostty([process.execPath, MAIN], { cols: 60, rows: 33, x: 960 })
  await sleep(7000)
  // The folder-trust question (first run for this path).
  await s.keys(left, "Down")
  await s.keys(left, "Return")
  await sleep(5000)
  const r = await rpc(s)
  s.ytm("seek", String(CHAT.first.from - 10))
  await sleep(1000)
  const at = await songClock(r)
  await until(at(CHAT.first.from - 6.5))
  const rec = s.record(master("chat.mkv"))
  const t0 = Date.now()
  const mark = (k: string, v?: string) => {
    marks.push([k, v ?? (Date.now() - t0) / 1000])
    console.log(k, v ?? (Date.now() - t0) / 1000)
  }
  await until(at(CHAT.first.from + 0.6))
  mark("p1")
  await s.type(left, P1, 35)
  await s.keys(left, "Return")
  mark("p1.sent")
  // Claude plays it, then seeks: wait for the chorus.
  for (let i = 0; i < 200; i++) {
    const n = now(s)
    if (n?.track?.id === SONGS.miami.id && (n.position ?? 0) > 80) break
    await sleep(100)
  }
  mark("playing", `${now(s)?.track?.title} @ ${now(s)?.position}`)
  mark("playing.t")
  // Claude's short answer, then the second prompt (the volume drops inside the four bars).
  await sleep(3500)
  mark("p2")
  await s.type(left, P2, 35)
  await s.keys(left, "Return")
  mark("p2.sent")
  for (let i = 0; i < 120 && now(s)?.volume !== 35; i++) await sleep(100)
  mark("volume35", String(now(s)?.volume))
  mark("volume35.t")
  const pos = now(s)?.position ?? 0
  // Past the chorus's last downbeat, so the edit has it all.
  await sleep(Math.max(1000, (CHAT.then.to + 1.5 - pos) * 1000))
  mark("end", `${now(s)?.position}`)
  await rec.stop()
  r.close()
  writeFileSync(master("chat-marks.json"), JSON.stringify({ p1: P1, p2: P2, ...CHAT, marks }, null, 2))
} finally {
  await s.close()
}
