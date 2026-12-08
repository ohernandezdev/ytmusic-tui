/**
 * The stills' raw captures (`node scripts/launch/stills.ts [name…]`), into masters/stills/:
 * - badge-{premium,free,signedout}: Desktop (160×48, font 20) where the sidebar's footer shows the
 *   account badge: the demo account as Premium and as Free, and signed out (no demo);
 * - images: Desktop at 160×48 with the terrain visualizer (covers, thumbnails, icons: kitty images);
 * - cover-np, cover-viz: Now Playing and the visualizer at 120×33 (the 1500×600 cover's frames);
 * - cover-card: Now Playing at 120×33 with MEUTE - Reset (the 3000×1200 cover's card, at 1:1);
 * - term-{ghostty,ptyxis,xterm,xtermjs}: ytm at 120×36 in each terminal (the grid uses cover-np
 *   and term-ptyxis; its Windows tiles come from the win11-lab VM, scripts/launch/README.md).
 * Every capture plays an NCS release (cover-card: Reset) at volume 0 (no audio here). compose.py makes the PNGs.
 */
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { ghosttyShot } from "../ghostty.ts"
import { build, MAIN, master, now, openStage, playNcs, playSong, sleep, type SongKey, type StageOptions } from "./stage.ts"

const DIR = master("stills")
mkdirSync(DIR, { recursive: true })
const only = process.argv.slice(2)
const want = (n: string) => !only.length || only.some((o) => n.startsWith(o))
const TRACK = "DY7XljLkjJ4" // Elektronomia - Sky High (NCS)

async function shot(name: string, o: StageOptions, cols: number, rows: number, before: string[][] = [], screen: [number, number] = [2560, 1600], fontSize = 20, seek = 70, after: string[][] = [], song?: SongKey): Promise<void> {
  const s = await openStage(`still-${name}`, { ...o, screen })
  try {
    s.ytm("daemon", "--detach")
    if (song) await playSong(s, song, seek)
    else await playNcs(s, TRACK, seek)
    for (const b of before) s.ytm(...b)
    await s.ghostty([process.execPath, MAIN], { cols, rows, fontSize })
    await sleep(10_000)
    // Run with the player open (a theme set before it opened didn't apply).
    for (const a of after) s.ytm(...a)
    if (after.length) await sleep(2500)
    s.shot(join(DIR, `${name}.png`))
    console.log("captured", name)
  } finally {
    await s.close()
  }
}

build()
if (want("badge-premium")) await shot("badge-premium", { demo: true, tier: "premium" }, 160, 48, [], [3840, 2400], 30)
if (want("badge-free")) await shot("badge-free", { demo: true, tier: "free" }, 160, 48, [], [3840, 2400], 30)
if (want("badge-signedout")) await shot("badge-signedout", {}, 160, 48, [], [3840, 2400], 30)
if (want("images")) await shot("images", { demo: true, tier: "premium" }, 160, 48, [["viz", "terrain"]])
if (want("cover-np")) await shot("cover-np", { demo: true, tier: "premium" }, 120, 33, [], [1920, 1080])
// The 3000×1200 cover's card: MEUTE - Reset (the videos' song and art), at 1:1 on the cover (compose.py).
if (want("cover-card")) await shot("cover-card", { demo: true, tier: "premium" }, 120, 33, [], [1920, 1080], 20, 70, [], "reset")
if (want("cover-viz")) await shot("cover-viz", { demo: true, tier: "premium" }, 120, 33, [["viz", "terrain"]], [1920, 1080])
// The README's row: Mobile (56×28) and two other themes at 120×33.
if (want("readme-mobile")) await shot("readme-mobile", { demo: true, tier: "premium" }, 56, 28, [], [1920, 1080])
if (want("readme-neon")) await shot("readme-neon", { demo: true, tier: "premium" }, 120, 33, [], [1920, 1080], 20, 70, [["theme", "neon", "--bg", "midnight"]])
if (want("readme-magenta")) await shot("readme-magenta", { demo: true, tier: "premium" }, 120, 33, [], [1920, 1080], 20, 70, [["theme", "magenta", "--bg", "plum"]])
if (want("term-ghostty")) await shot("term-ghostty", { demo: true, tier: "premium" }, 120, 36, [], [1920, 1080], 18)

// Ptyxis and xterm through scripts/ghostty.ts (its own Xvfb, Ptyxis on a private D-Bus session).
for (const terminal of ["ptyxis", "xterm"] as const) {
  if (!want(`term-${terminal}`)) continue
  const s = await openStage(`still-${terminal}`, { demo: true, tier: "premium" })
  try {
    s.ytm("daemon", "--detach")
    await playNcs(s, TRACK, 70)
    const env = { ...s.env }
    delete env.DISPLAY
    // Ptyxis at 120×33 like Ghostty and the Windows console (09-terminals' grid), Monospace 16.
    const [rows, fontSize] = terminal === "xterm" ? [36, 13] : [33, 16]
    await ghosttyShot({ cmd: [process.execPath, MAIN], cols: 120, rows, env, out: join(DIR, `term-${terminal}.png`), waitMs: 10_000, terminal, fontSize, termName: terminal === "xterm" ? "xterm-256color" : undefined })
    console.log("captured", `term-${terminal}`)
  } finally {
    await s.close()
  }
}

// xterm.js (Orca's and VS Code's terminal engine) in chrome-headless-shell, through scripts/xtermjs.ts.
if (want("term-xtermjs")) {
  const { XtermJs } = await import("../xtermjs.ts")
  const s = await openStage("still-xtermjs", { demo: true, tier: "premium" })
  try {
    s.ytm("daemon", "--detach")
    await playNcs(s, TRACK, 70)
    const env = { ...s.env }
    delete env.DISPLAY
    const t = await XtermJs.start({ cmd: [process.execPath, MAIN], cols: 120, rows: 36, env, fontSize: 15 })
    try {
      await t.idle(10_000)
      await t.shot(join(DIR, "term-xtermjs.png"))
      console.log("captured", "term-xtermjs")
    } finally {
      await t.close()
    }
  } finally {
    await s.close()
  }
}
