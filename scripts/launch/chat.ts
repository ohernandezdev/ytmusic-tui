/**
 * Asset 6, chat control (`node scripts/launch/chat.ts`): the demo account at volume 70, an NCS
 * release playing (with nothing playing the player opens on Search, whose mixes are other
 * people's music, and stays there); a real Claude Code session on the left (same project setup as the agent DJ take), ytm
 * on the right. Two prompts typed as a user would: "ponme Heroes Tonight de Janji" (an NCS
 * release; Claude plays it through ytm's MCP server) and "baja a 35" (the volume, 70 → 35).
 * Master: masters/chat.mkv with its marks; the edit is in masters/chat-cut.json.
 */
import { writeFileSync } from "node:fs"
import { agentProject } from "./agent-project.ts"
import { build, claudeCmd, MAIN, master, NCS, now, openStage, playNcs, sleep } from "./stage.ts"

const P1 = "ponme Heroes Tonight de Janji"
const P2 = "baja a 35"
const DIR = "/tmp/ytm-chat-demo"

build()
const s = await openStage("chat", { demo: true, tier: "premium", volume: 70, lang: "es" })
const marks: [string, number | string][] = []
try {
  s.ytm("daemon", "--detach")
  await playNcs(s, NCS[0]![0], 60)
  const dir = agentProject(DIR, s.env)
  const claude = claudeCmd(".mcp.json")
  const left = await s.ghostty(claude.cmd, { cols: 60, rows: 33, x: 0, cwd: dir, env: claude.env, title: "claude" })
  await s.ghostty([process.execPath, MAIN], { cols: 60, rows: 33, x: 960 })
  await sleep(7000)
  // The folder-trust question (first run for this path).
  await s.keys(left, "Down")
  await s.keys(left, "Return")
  await sleep(7000)
  const rec = s.record(master("chat.mkv"))
  const t0 = Date.now()
  const at = (k: string, v?: string) => {
    marks.push([k, v ?? (Date.now() - t0) / 1000])
    console.log(k, v ?? (Date.now() - t0) / 1000)
  }
  // x11grab stalls for its first few seconds (frames missing up to ~4 s in): a pre-roll.
  await sleep(5000)
  at("p1")
  await s.type(left, P1, 35)
  await s.keys(left, "Return")
  at("p1.sent")
  for (let i = 0; i < 120 && now(s)?.track?.id === NCS[0]![0]; i++) await sleep(250)
  at("playing", now(s)?.track?.title ?? "none")
  at("playing.t")
  // Claude finishes its answer before the next prompt (the prompt would queue otherwise).
  await sleep(9000)
  at("p2")
  await s.type(left, P2, 35)
  await s.keys(left, "Return")
  at("p2.sent")
  for (let i = 0; i < 120 && now(s)?.volume !== 35; i++) await sleep(250)
  at("volume35", String(now(s)?.volume))
  at("volume35.t")
  await sleep(6000)
  at("end")
  await rec.stop()
  writeFileSync(master("chat-marks.json"), JSON.stringify({ p1: P1, p2: P2, marks }, null, 2))
} finally {
  await s.close()
}
