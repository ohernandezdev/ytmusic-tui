/**
 * `node scripts/hover-xtermjs.ts [out-dir]`: ytm in a live xterm.js + addon-image (Orca's / VS
 * Code's terminal engine) at 160×48, demo mode; hovers every sidebar item and tab, moves away and
 * checks each icon is drawn again exactly as before (no image lost on a hover redraw).
 * Exits 1 on a lost icon. Leaves no browser, daemon or player running.
 */
import { execFileSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { build, demoEnv, MAIN, ROOT } from "./demo-env.ts"
import { XtermJs } from "./xtermjs.ts"

const out = resolve(process.argv[2] ?? join(ROOT, "docs", "screens", "xtermjs"))
mkdirSync(out, { recursive: true })
const { env, ytm, cleanup } = await demoEnv()
let term: XtermJs | null = null
let failed = false
try {
  build()
  ytm("daemon", "--detach")
  ytm("play", "daft punk get lucky")
  await new Promise((r) => setTimeout(r, 3000))
  const ttyEnv = { ...env, TERM: "xterm-256color", TERM_PROGRAM: "Orca", TERM_PROGRAM_VERSION: "1.4.282", COLORTERM: "truecolor" }
  term = await XtermJs.start({ cmd: [process.execPath, MAIN], cols: 160, rows: 48, env: ttyEnv })
  await term.idle(9000)
  const before = join(out, "hover-before.png")
  await term.shot(before)
  // Over every sidebar row (x 6, rows 3–30) and the queue tabs' row, then away.
  for (let y = 3; y <= 30; y++) {
    term.hover(6, y)
    await new Promise((r) => setTimeout(r, 120))
  }
  for (let x = 80; x < 156; x += 4) {
    term.hover(x, 5)
    await new Promise((r) => setTimeout(r, 80))
  }
  term.hover(70, 44)
  await term.idle(1500)
  const after = join(out, "hover-after.png")
  await term.shot(after)
  // The sidebar (minus its live mini waveform) and the tab row must be pixel-identical.
  const w = term.cell.w
  const h = term.cell.h
  for (const [name, crop] of [
    ["sidebar", [Math.round(2 * w), Math.round(3 * h), Math.round(22 * w), Math.round(30 * h)]],
    ["tabs", [Math.round(80 * w), Math.round(4 * h), Math.round(76 * w), Math.round(3 * h)]],
  ] as const) {
    const diff = (file: string) => execFileSync("ffmpeg", ["-loglevel", "error", "-i", file, "-vf", `crop=${crop[2]}:${crop[3]}:${crop[0]}:${crop[1]}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 28 })
    const a = diff(before)
    const b = diff(after)
    let changed = 0
    for (let i = 0; i < a.length; i += 3) if (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!) > 60) changed++
    const pct = (100 * changed) / (a.length / 3)
    console.log(`${name}: ${changed} px changed (${pct.toFixed(2)} %)`)
    if (pct > 0.5) failed = true
  }
} finally {
  await term?.close()
  await cleanup()
}
process.exit(failed ? 1 : 0)
