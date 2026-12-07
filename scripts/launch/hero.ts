/**
 * Asset 2, the hero (`node scripts/launch/hero.ts [a|b]`): the demo account in Ghostty at 120×33
 * (font 20, full screen 1920×1080), two live takes whose music the visualizers react to:
 *
 *   a. MEUTE - Reset from its first drop (29.80 s): Now Playing for 2 bars, then full screen and
 *      a visualizer per bar (terrain, spectrum, waves, scope, mirror); the edit leaves it at 42.82.
 *   b. Justice, Tame Impala - Flower In A Hurricane from its drop (49.54 s): full screen on mirror
 *      before it, then radial, spectrogram and sun a bar each, back, ES→EN, Ámbar→Neón (in that
 *      order: switching the language after a theme change repaints the old accent), to 64.78.
 *
 * Every change lands on a downbeat of the song playing (masters/songs/<key>.json, analyze.py),
 * sent over the daemon's socket at the song's clock (stage.ts songClock). The edit (edits.py)
 * joins the takes on a downbeat with an equal-power crossfade of their own live audio.
 * Masters: masters/hero-a.mkv, masters/hero-b.mkv, with their cue marks.
 */
import { writeFileSync } from "node:fs"
import { build, type Grid, LEAD_MS, MAIN, master, openStage, playSong, readJson, rpc, sleep, songClock, type SongKey, until } from "./stage.ts"

/** The take's song and its bars: [downbeat (song seconds), cue]. */
interface Take {
  song: SongKey
  /** The first downbeat heard (the edit fades in to it, or crossfades into it). */
  from: number
  /** The last downbeat (the edit's cut or end). */
  to: number
  /** Before recording: the state the take starts in. */
  setup: [string, Record<string, unknown>][]
  /** [bar from `from`, ui action, args]. */
  cues: [number, string, Record<string, unknown>][]
}


export const TAKES: Record<"a" | "b", Take> = {
  a: {
    song: "reset",
    from: 29.8,
    to: 42.82,
    setup: [],
    cues: [
      [2, "viz", { mode: "terrain" }],
      [2, "fullscreen", {}],
      [3, "viz", { mode: "spectrum" }],
      [4, "viz", { mode: "waves" }],
      [5, "viz", { mode: "scope" }],
      [6, "viz", { mode: "mirror" }],
    ],
  },
  b: {
    song: "flower",
    from: 49.54,
    to: 64.78,
    setup: [
      ["viz", { mode: "mirror" }],
      ["fullscreen", {}],
    ],
    cues: [
      [0, "viz", { mode: "radial" }],
      [1, "viz", { mode: "spectrogram" }],
      [2, "viz", { mode: "sun" }],
      [3, "fullscreen", {}],
      [4, "lang", { lang: "en" }],
      [6, "theme", { accent: "neon", bg: "midnight" }],
    ],
  },
}

const which = (process.argv[2] ?? "ab").split("") as ("a" | "b")[]
build()
for (const k of which) {
  const take = TAKES[k]
  const grid = readJson<Grid>(master(`songs/${take.song}.json`))
  const bars = grid.downbeats.filter((d) => d >= take.from - 0.01)
  // Take b switches the language live, then the theme: the theme change reloads the settings,
  // where YTM_LANG wins over the saved language. Spanish is saved instead.
  const s = await openStage(`hero-${k}`, { demo: true, tier: "premium", volume: 70, lang: k === "b" ? null : "es" })
  const marks: Record<string, number | string> = { song: take.song, from: take.from, to: take.to, leadMs: LEAD_MS }
  try {
    if (k === "b") s.ytm("lang", "es")
    s.ytm("daemon", "--detach")
    // 16 s before the first downbeat: the TUI opens, the pre-roll runs, the song plays on.
    await playSong(s, take.song, take.from - 16)
    // Ghostty runs with XDG_CONFIG_HOME on its own config dir: the TUI gets the stage's back, or
    // a theme change reloads settings the CLI never wrote (the language fell back to Spanish).
    await s.ghostty(["env", `XDG_CONFIG_HOME=${s.env.XDG_CONFIG_HOME}`, process.execPath, MAIN], { cols: 120, rows: 33 })
    const r = await rpc(s)
    await sleep(3000)
    for (const [a, args] of take.setup) {
      await r.ui(a, args)
      await sleep(300)
    }
    const at = await songClock(r)
    // Recording starts 8 s before the first downbeat (x11grab's first seconds drop frames).
    await until(at(take.from - 8))
    const rec = s.record(master(`hero-${k}.mkv`))
    const t0 = Date.now()
    marks.recStartWall = t0
    for (const [bar, action, args] of take.cues) {
      const pos = bars[bar]!
      await until(at(pos) - LEAD_MS)
      const sent = Date.now()
      await r.ui(action, args)
      // The socket only repaints: the CLI also saves lang and theme (a theme change reloads the
      // settings, and an unsaved language went back to Spanish on the first take b).
      if (action === "lang") s.ytm("lang", String(args.lang))
      if (action === "theme") s.ytm("theme", String(args.accent), "--bg", String(args.bg))
      marks[`${bar}.${action}`] = `${pos} sent ${((sent - t0) / 1000).toFixed(3)} acked ${((Date.now() - t0) / 1000).toFixed(3)}`
    }
    await until(at(take.to + 2))
    await rec.stop()
    r.close()
    writeFileSync(master(`hero-${k}-marks.json`), JSON.stringify(marks, null, 2))
    console.log(k, marks)
  } finally {
    await s.close()
  }
}
