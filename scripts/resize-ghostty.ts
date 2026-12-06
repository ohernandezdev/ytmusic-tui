/**
 * `node scripts/resize-ghostty.ts [out-dir]`: images survive resizes and theme changes in a real
 * Ghostty (the owner's bug: after a resize to a small window and the Amber theme, every icon was an
 * empty square). The player starts at 160×48, the window goes to 56×28, 96×30, back to 160×48,
 * then the theme turns Amber; after each step every image's cells (from the TUI's marks) must hold
 * ink: pixels that differ from the cells' background. Exit 1 when one is empty.
 */
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { build, demoEnv, MAIN as main, ROOT } from "./demo-env.ts"
import { ghosttyShot } from "./ghostty.ts"

const out = resolve(process.argv[2] ?? join(ROOT, "docs", "screens", "ghostty", "resize"))
mkdirSync(out, { recursive: true })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const { env, ytm, cleanup } = await demoEnv()
const marks = join(out, "marks.json")
const results: { step: string; images: number; empty: string[] }[] = []

/** The capture's pixels (RGB) and size. */
function pixels(png: string): { w: number; h: number; px: Buffer } {
  const [w, h] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", png]).toString().trim().split(",").map(Number) as [number, number]
  const px = execFileSync("ffmpeg", ["-loglevel", "error", "-i", png, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 28 })
  return { w, h, px }
}

/** Every image rect in the marks with no ink: its pixels all within a few levels of its corner's. */
function check(step: string, png: string): void {
  const m = JSON.parse(readFileSync(marks, "utf8")) as { cols: number; rows: number; images: { x: number; y: number; w: number; h: number }[] }
  const { w, h, px } = pixels(png)
  const cw = w / m.cols
  const ch = h / m.rows
  const empty: string[] = []
  for (const r of m.images) {
    const x0 = Math.round(r.x * cw)
    const y0 = Math.round(r.y * ch)
    const x1 = Math.round((r.x + r.w) * cw)
    const y1 = Math.round((r.y + r.h) * ch)
    const at = (x: number, y: number) => (y * w + x) * 3
    const b = at(x0 + 1, y0 + 1)
    let ink = 0
    for (let y = y0 + 1; y < y1 - 1; y++) for (let x = x0 + 1; x < x1 - 1; x++) {
      const i = at(x, y)
      if (Math.abs(px[i]! - px[b]!) + Math.abs(px[i + 1]! - px[b + 1]!) + Math.abs(px[i + 2]! - px[b + 2]!) > 60) ink++
    }
    if (ink < 4) empty.push(`${r.w}×${r.h}@${r.x},${r.y}`)
  }
  results.push({ step, images: m.images.length, empty })
  console.log(`${step}: ${m.images.length} images, ${empty.length} empty${empty.length ? `: ${empty.join(" ")}` : ""}`)
}

try {
  build()
  ytm("daemon", "--detach")
  ytm("play", "daft punk get lucky")
  await sleep(3000)
  const png = join(out, "resize.png")
  await ghosttyShot({
    cmd: [process.execPath, main],
    cols: 160,
    rows: 48,
    env: { ...env, YTM_MARKS: marks },
    out: png,
    waitMs: 8000,
    onCapture: (file) => check(file.replace(/.*resize-?|\.png$/g, "") || "160x48", file),
    steps: [
      { name: "56x28", cols: 56, rows: 28 },
      { name: "96x30", cols: 96, rows: 30 },
      { name: "160x48-back", cols: 160, rows: 48 },
      { name: "amber-56x28", cols: 56, rows: 28, run: () => ytm("theme", "amber", "--bg", "graphite") },
    ],
  })
  // A long session in minutes: Ghostty's image storage limited to 3 MB (its default is 320 MB) and
  // the progress bar making a new image every half cell; ytm's budget (YTM_KITTY_BUDGET) keeps
  // under it, so Ghostty never evicts an image still on screen. `--no-budget` shows the bug.
  const long = join(out, "long.png")
  const budget = process.argv.includes("--no-budget") ? "1000" : "2"
  await ghosttyShot({
    cmd: [process.execPath, main],
    cols: 56,
    rows: 28,
    env: { ...env, YTM_MARKS: marks, YTM_KITTY_BUDGET: budget },
    config: ["image-storage-limit = 3000000"],
    out: long,
    waitMs: 8000,
    before: async () => {
      // Seek through the song: the progress bar's image changes at each step.
      for (let k = 0; k < 40; k++) {
        ytm("seek", String(5 + k * 8))
        await sleep(400)
      }
    },
    onCapture: (file) => check(`long session (budget ${budget} MB)`, file),
  })
} finally {
  await cleanup()
}
process.exit(results.some((r) => r.empty.length) ? 1 : 0)
