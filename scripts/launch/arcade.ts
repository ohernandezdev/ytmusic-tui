/**
 * Asset 7, Arcade (`node scripts/launch/arcade.ts`): the demo account in Ghostty at 120×33, MEUTE -
 * Reset playing from its main drop (119.10 s), `ytm arcade` open on it, recorded live (the notes
 * fall on the beats of what plays). The notes are pressed by ytm's demo-only autoplayer
 * (YTM_ARCADE_AUTOPLAY, the one the docs' Arcade captures use: it presses each note about when
 * it's due). Seven bars on, right after the downbeat at 132.12 s, `ytm next` ends the round and the
 * results card shows the final score; the edit (edits.py) crossfades there, on that downbeat, into
 * Otra Noche en Miami's chorus (the card has no notes or visualizer). Master: masters/arcade.mkv.
 */
import { writeFileSync } from "node:fs"
import { build, LEAD_MS, MAIN, master, openStage, playSong, rpc, sleep, songClock, until } from "./stage.ts"

export const ARCADE = { song: "reset", from: 119.1, to: 132.12, then: { song: "miami", from: 82.68, to: 88.0 } } as const

build()
const s = await openStage("arcade", { demo: true, tier: "premium", volume: 70, lang: "es", extra: { YTM_ARCADE_AUTOPLAY: "1" } })
const marks: Record<string, number | string> = { ...ARCADE, then: JSON.stringify(ARCADE.then) }
try {
  s.ytm("daemon", "--detach")
  // The arcade reads the song first ("Leyendo la canción…"): it opens ~25 s before the drop.
  await playSong(s, ARCADE.song, ARCADE.from - 30)
  await s.ghostty([process.execPath, MAIN, "arcade"], { cols: 120, rows: 33 })
  const r = await rpc(s)
  await sleep(2000)
  const at = await songClock(r)
  await until(at(ARCADE.from - 8))
  const rec = s.record(master("arcade.mkv"))
  const t0 = Date.now()
  // The round ends just after the downbeat: the recorded audio (which runs ~175 ms behind the
  // clock, stage.ts LEAD_MS) keeps the crossfade's whole window before it.
  await until(at(ARCADE.to) - LEAD_MS + 250)
  const sent = Date.now()
  await r.call("next")
  marks.next = `sent ${((sent - t0) / 1000).toFixed(3)}`
  await sleep(7000)
  await rec.stop()
  r.close()
  writeFileSync(master("arcade-marks.json"), JSON.stringify(marks, null, 2))
  console.log(marks)
} finally {
  await s.close()
}
