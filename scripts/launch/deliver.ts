/**
 * `node scripts/launch/deliver.ts <asset…>`: encodes the takes' masters into the deliverables in
 * ~/Videos/ytm-launch: hero, arcade, agent-dj, chat (the parts from edits.py, the music from
 * audio.py).
 */
import { existsSync } from "node:fs"
import { deliver, type Part } from "./encode.ts"
import { master, out, readJson } from "./stage.ts"

/** Each asset: its parts (masters/<asset>-cut.json, edits.py) and its music (<name>.wav, audio.py). */
const NAMES: Record<string, [name: string, mb: number]> = { hero: ["02-hero", 32], "agent-dj": ["05-agent-dj", 36], chat: ["06-chat-control", 24], arcade: ["07-arcade", 26] }
const ASSETS: Record<string, () => void> = Object.fromEntries(
  Object.entries(NAMES).map(([asset, [name, mb]]) => [
    asset,
    () => {
      const cut = readJson<{ parts: Part[] }>(master(`${asset}-cut.json`))
      deliver(cut.parts.map((p) => ({ ...p, file: master(p.file) })), out(`${name}.mp4`), { targetMB: mb, audioFile: out(`${name}.wav`) })
    },
  ]),
)

for (const a of process.argv.slice(2)) {
  if (!ASSETS[a]) throw new Error(`unknown asset ${a}: ${Object.keys(ASSETS).join(", ")}`)
  if (!existsSync(master(`${a}-cut.json`)) || !existsSync(out(`${NAMES[a]![0]}.wav`))) throw new Error(`no edit for ${a}: run edits.py and audio.py first`)
  ASSETS[a]!()
  console.log("delivered", a)
}
