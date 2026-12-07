/**
 * The songs' clean sources (`node scripts/launch/sources.ts [reset|miami|flower…]`): each song played
 * whole by an isolated, signed-out ytm at volume 100 into the stage's null sink, recorded from the
 * sink's monitor to masters/songs/<key>.wav. The same stream and decoder as the takes, so the
 * takes' audio aligns with it sample for sample (analyze.py finds the beats, downbeats and vocals
 * on it; audio.py cuts excerpts from it where the edit lays music under a video).
 */
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { build, master, now, openStage, playSong, SONGS, sleep, type SongKey } from "./stage.ts"

const keys = (process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SONGS)) as SongKey[]
if (!process.argv.includes("--no-build")) build()
const dir = master("songs")
mkdirSync(dir, { recursive: true })
for (const key of keys.filter((k) => k in SONGS)) {
  const s = await openStage(`src-${key}`, { demo: true, volume: 100, lang: "es" })
  try {
    s.ytm("daemon", "--detach")
    await playSong(s, key)
    // From the top: paused at 0, recorded from silence (analyze.py trims it), then resumed.
    s.ytm("pause")
    s.ytm("seek", "0")
    await sleep(1500)
    const rec = s.recordAudio(join(dir, `${key}.raw.wav`))
    await sleep(1500)
    s.ytm("resume")
    const id = SONGS[key].id
    let duration = 0
    // Until the song ends (the next one in the queue starts) or its duration passes.
    for (let i = 0; i < 900; i++) {
      const n = now(s)
      duration = n?.duration || duration
      if (n?.track && n.track.id !== id) break
      if (duration && (n?.position ?? 0) >= duration - 0.3) {
        await sleep(1500)
        break
      }
      await sleep(500)
    }
    s.ytm("pause")
    await sleep(500)
    await rec.stop()
    console.log(key, SONGS[key].name, `${duration} s`)
  } finally {
    await s.close()
  }
}
