/**
 * `node scripts/launch/gifs.ts [name…]`: the README's GIFs (docs/media/*.gif) from the delivered
 * videos in ~/Videos/ytm-launch: a few seconds each, 960–1280 px wide, a palette of their own
 * (palettegen/paletteuse), under 5 MB (fps and width step down until they fit).
 */
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { OUT, ROOT } from "./stage.ts"

const MEDIA = join(ROOT, "docs", "media")
const LIMIT = 4.9 * 1024 * 1024

interface Gif {
  name: string
  src: string
  /** [start, end] seconds of the source, played in order. */
  parts: [number, number][]
  width: number
  fps: number
}

const HERO_VIZ = [4.1, 6.3, 8.4, 10.5, 12.6, 14.7, 16.8, 18.9] // each visualizer's start in 02-hero.mp4 (hero-marks.json)
const GIFS: Gif[] = [
  // Now Playing, then terrain and spectrum (full-screen visualizers change every frame: GIFs of them
  // are big, so it stays short and 960 px wide, about the README column).
  { name: "hero", src: "02-hero.mp4", parts: [[0.6, 3.8], [4.3, 8.0]], width: 960, fps: 12 },
  // The 8 visualizers, a second each.
  { name: "visualizers", src: "02-hero.mp4", parts: HERO_VIZ.map((t) => [t + 0.5, t + 1.5] as [number, number]), width: 960, fps: 10 },
  // Notes, the combo rising, then the results card.
  { name: "arcade", src: "07-arcade.mp4", parts: [[2, 9], [14.5, 17.5]], width: 1280, fps: 15 },
  { name: "agent-dj", src: "05-agent-dj.mp4", parts: [], width: 1280, fps: 12 },
  { name: "chat-control", src: "06-chat-control.mp4", parts: [[1.5, 8.9], [10.2, 14.9]], width: 1280, fps: 12 },
]

export function makeGif(g: Gif): string {
  const tmp = mkdtempSync(join(tmpdir(), "ytm-launch-gif-"))
  const out = join(MEDIA, `${g.name}.gif`)
  try {
    const inputs = g.parts.flatMap(([a, b]) => ["-ss", String(a), "-t", String(b - a), "-i", join(OUT, g.src)])
    let { width, fps } = g
    for (let i = 0; i < 6; i++) {
      const scale = `fps=${fps},scale=${width}:-2:flags=lanczos`
      const concat = g.parts.map((_, k) => `[${k}:v]`).join("") + `concat=n=${g.parts.length}:v=1:a=0,${scale},split[a][b]`
      const graph = `${concat};[a]palettegen=max_colors=160:stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a:diff_mode=rectangle`
      execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...inputs, "-filter_complex", graph, "-loop", "0", out], { stdio: "inherit" })
      const size = statSync(out).size
      console.log(`${g.name}: ${width} px, ${fps} fps → ${(size / 1048576).toFixed(2)} MB`)
      if (size <= LIMIT) break
      if (fps > 10) fps -= 2
      else width = Math.max(960, width - 160)
    }
    return out
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

mkdirSync(MEDIA, { recursive: true })
const only = process.argv.slice(2)
// The agent DJ's parts come from its cut (agent-dj-gif.json next to the masters, written after
// looking at the delivered video).
for (const g of GIFS) {
  if (only.length && !only.includes(g.name)) continue
  if (g.name === "agent-dj") {
    const { readJson, master } = await import("./stage.ts")
    g.parts = readJson<{ parts: [number, number][] }>(master("agent-dj-gif.json")).parts
  }
  makeGif(g)
}
