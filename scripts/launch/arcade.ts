/**
 * Asset 7, Arcade (`node scripts/launch/arcade.ts`): the demo account in Ghostty at 120×33, an NCS
 * release playing, `ytm arcade` open on it. The notes are pressed by ytm's demo-only autoplayer
 * (YTM_ARCADE_AUTOPLAY, the one the docs' Arcade captures use: it presses each note about when
 * it's due). A user's `ytm next` ends the round (the song changes), and the results card shows the
 * final score while the next NCS song plays. Master: masters/arcade.mkv.
 */
import { writeFileSync } from "node:fs"
import { build, MAIN, master, openStage, playNcs, sleep } from "./stage.ts"

// Both in ncs.io's catalog today (Tobu's "Cloud 9" and "Hope", NCS releases once, aren't any more).
export const ARCADE_TRACKS = [
  ["DY7XljLkjJ4", "Elektronomia - Sky High"],
  ["yP32JFCwxB0", "Janji - Heroes Tonight (feat. Johnning)"],
]

build()
const s = await openStage("arcade", { demo: true, tier: "premium", volume: 70, lang: "es", extra: { YTM_ARCADE_AUTOPLAY: "1" } })
const marks: [string, number][] = []
try {
  s.ytm("daemon", "--detach")
  await playNcs(s, ARCADE_TRACKS[0]![0]!, Number(process.env.ARCADE_SEEK ?? 58))
  // The song after it (the results card plays over it).
  s.ytm("play", "--id", ARCADE_TRACKS[1]![0]!, "--next")
  await s.ghostty([process.execPath, MAIN, "arcade"], { cols: 120, rows: 33 })
  await sleep(Number(process.env.ARCADE_LEAD ?? 9000))
  const rec = s.record(master("arcade.mkv"))
  const t0 = Date.now()
  const at = (k: string) => marks.push([k, (Date.now() - t0) / 1000])
  // x11grab stalls for its first few seconds (frames missing up to ~4 s in): a pre-roll.
  await sleep(5000)
  at("start")
  await sleep(14_000)
  s.ytm("next")
  at("next")
  await sleep(6000)
  at("end")
  await rec.stop()
  writeFileSync(master("arcade-marks.json"), JSON.stringify({ tracks: ARCADE_TRACKS, marks }, null, 2))
  console.log(marks)
} finally {
  await s.close()
}
