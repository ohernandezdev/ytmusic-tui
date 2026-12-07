/**
 * `node scripts/launch/deliver.ts <asset…>`: encodes the takes' masters (masters/*.mkv and their
 * marks) into the deliverables in ~/Videos/ytm-launch: hero, arcade, agent-dj, chat.
 */
import { existsSync } from "node:fs"
import { deliver, type Part } from "./encode.ts"
import { master, out, readJson } from "./stage.ts"

type Marks = { marks: [string, number][] }
const markOf = (m: Marks, k: string) => m.marks.find(([n]) => n === k)?.[1] ?? NaN

const ASSETS: Record<string, () => void> = {
  hero: () => {
    const m = readJson<Marks>(master("hero-marks.json"))
    deliver([{ file: master("hero.mkv"), start: markOf(m, "start") - 0.4, end: markOf(m, "end") - 0.4 }], out("02-hero.mp4"), { targetMB: 32, fadeOut: 1.2 })
  },
  arcade: () => {
    const m = readJson<Marks>(master("arcade-marks.json"))
    const start = Number(process.env.ARCADE_CUT_START ?? markOf(m, "start") + 0.5)
    deliver([{ file: master("arcade.mkv"), start, end: markOf(m, "end") }], out("07-arcade.mp4"), { targetMB: 26, fadeOut: 1 })
  },
  "agent-dj": () => {
    // Cut points (seconds in each segment) are read from agent-dj-cut.json, written after looking at the takes.
    const cut = readJson<{ parts: Part[] }>(master("agent-dj-cut.json"))
    deliver(cut.parts.map((p) => ({ ...p, file: master(p.file) })), out("05-agent-dj.mp4"), { targetMB: 36, fadeOut: 1.2 })
  },
  chat: () => {
    const cut = readJson<{ parts: Part[] }>(master("chat-cut.json"))
    deliver(cut.parts.map((p) => ({ ...p, file: master(p.file) })), out("06-chat-control.mp4"), { targetMB: 24, fadeOut: 0.8 })
  },
}

for (const a of process.argv.slice(2)) {
  if (!ASSETS[a]) throw new Error(`unknown asset ${a}: ${Object.keys(ASSETS).join(", ")}`)
  if (!existsSync(master(`${a}.mkv`)) && !existsSync(master(`${a}-cut.json`))) throw new Error(`no master for ${a}`)
  ASSETS[a]!()
  console.log("delivered", a)
}
