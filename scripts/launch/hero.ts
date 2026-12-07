/**
 * Asset 2, the hero take (`node scripts/launch/hero.ts`): the demo account in Ghostty at 120×33
 * (font 20, full screen 1920×1080), an NCS release playing through the stage's null sink. Now
 * Playing, then the 8 visualizers full screen (~2 s each), back, the ES→EN toggle, then a live
 * theme change (Ámbar → Neón; in that order: switching the language after a theme change repaints
 * the old accent, a bug reported with these assets). The lossless master goes to masters/hero.mkv
 * with its timeline; encode.ts makes 02-hero.mp4.
 */
import { writeFileSync } from "node:fs"
import { build, MAIN, master, openStage, playNcs, sleep } from "./stage.ts"

export const HERO_TRACK = ["DY7XljLkjJ4", "Elektronomia - Sky High"]
const VIZ = ["terrain", "spectrum", "waves", "scope", "mirror", "radial", "spectrogram", "sun"]

build()
const s = await openStage("hero", { demo: true, tier: "premium", volume: 70, lang: "es" })
const marks: [string, number][] = []
try {
  s.ytm("daemon", "--detach")
  // Past the intro: the drop. Only NCS releases queued after it.
  await playNcs(s, HERO_TRACK[0]!, 56)
  const win = await s.ghostty([process.execPath, MAIN], { cols: 120, rows: 33 })
  void win
  await sleep(9000)
  const rec = s.record(master("hero.mkv"))
  const t0 = Date.now()
  const at = (k: string) => marks.push([k, (Date.now() - t0) / 1000])
  // x11grab stalls for its first few seconds (frames missing up to ~4 s in): a pre-roll.
  await sleep(5000)
  at("start")
  await sleep(3500)
  for (const [i, v] of VIZ.entries()) {
    s.ytm("viz", v)
    if (i === 0) s.ytm("fullscreen")
    at(`viz.${v}`)
    await sleep(2000)
  }
  s.ytm("fullscreen")
  at("back")
  await sleep(1800)
  s.ytm("lang", "en")
  at("lang.en")
  await sleep(3200)
  s.ytm("theme", "neon", "--bg", "midnight")
  at("theme.neon")
  await sleep(4000)
  at("end")
  await sleep(1000)
  await rec.stop()
  writeFileSync(master("hero-marks.json"), JSON.stringify({ track: HERO_TRACK, marks }, null, 2))
  console.log(marks)
} finally {
  await s.close()
}
