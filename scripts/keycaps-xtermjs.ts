/**
 * `npm run check:keycaps [-- out-dir]` (odd/tasks/macos-terminals.md): ytm in a live xterm.js +
 * addon-image (Orca's terminal) with macOS's cell metric (SF Mono 14 when YTM_SFMONO points at its
 * .otf, else DejaVu Sans Mono at 14.4 px: a cell of 8.65 css px that CSI 16t rounds up to 9, as SF
 * Mono 14's; FONT_SIZE=14 for Linux Orca's 8.43) at DPR 1 and 2, the focus moved 4 times (each
 * move swaps the hints and their keycaps). After each move: every letter tui wrote on the hint row
 * (a reference terminal without the images says which) shows ink in its cell, no blank cell of the
 * row away from a keycap shows any (a sliver of an image that overran its cells), and the
 * transport's four secondary icons are images of one size, each with ink.
 * Exits 1 on any of them. Leaves no browser, daemon or player running.
 */
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { build, demoEnv, MAIN, ROOT } from "./demo-env.ts"
import { XtermJs } from "./xtermjs.ts"

const out = resolve(process.argv[2] ?? join(ROOT, "docs", "screens", "xtermjs"))
mkdirSync(out, { recursive: true })
const { env, ytm, cleanup } = await demoEnv()
let failed = false
try {
  build()
  ytm("daemon", "--detach")
  ytm("play", "daft punk get lucky")
  await new Promise((r) => setTimeout(r, 3000))
  const marks = join(out, "keycaps.marks.json")
  const ttyEnv = { ...env, TERM: "xterm-256color", TERM_PROGRAM: "Orca", COLORTERM: "truecolor", YTM_DEMO_TIER: "free", YTM_MARKS: marks }
  const sf = process.env.YTM_SFMONO
  for (const dpr of [1, 2]) {
    const term = await XtermJs.start({ cmd: [process.execPath, MAIN], cols: Number(process.env.COLS ?? 160), rows: Number(process.env.ROWS ?? 48), env: ttyEnv, dpr, fontFamily: sf ? "SF Mono" : "DejaVu Sans Mono", fontFile: sf, fontSize: Number(process.env.FONT_SIZE ?? (sf ? 14 : 14.4)) })
    try {
      await term.idle(9000)
      // Each focus move changes the hints (and their keycaps) over the old ones: checked after each.
      for (let step = 0; step < 5; step++) {
        if (step) {
          term.send("\t")
          await term.idle(1500)
        }
        const file = join(out, `keycaps-dpr${dpr}-${step}.png`)
        await term.shot(file)
        const lost = [...check(file, await term.intended(), term.cell, dpr), ...icons(file, marks, term.cell, dpr)]
        console.log(`dpr ${dpr} focus ${step}: cell ${term.cell.w.toFixed(3)}×${term.cell.h} css px → ${file}: ${lost.length ? `FAIL ${lost.join(", ")}` : "every hint letter drawn, no stray ink, the 4 transport icons are images of one size"}`)
        if (lost.length) failed = true
      }
    } finally {
      await term.close()
    }
  }
} finally {
  await cleanup()
}
process.exit(failed ? 1 : 0)

/** The transport row (mark E11): its 4 secondary icons are images of one size, each with ink. */
function icons(png: string, marksFile: string, cell: { w: number; h: number }, dpr: number): string[] {
  const m = JSON.parse(readFileSync(marksFile, "utf8")) as { marks: Record<string, { x: number; y: number; w: number; h: number }>; images: { x: number; y: number; w: number; h: number }[] }
  const row = m.marks.E11
  if (!row) return ["no transport row"]
  const inside = m.images.filter((im) => im.y >= row.y && im.y + im.h <= row.y + row.h && im.x >= row.x && im.x + im.w <= row.x + row.w)
  // The primary is the largest; the rest are shuffle, prev, next, repeat.
  const primary = inside.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a), inside[0] ?? { x: 0, y: 0, w: 0, h: 0 })
  const rest = inside.filter((im) => im !== primary)
  if (rest.length !== 4) return [`transport: ${rest.length} icon images, not 4 (glyph fallbacks?)`]
  const sizes = new Set(rest.map((im) => `${im.w}×${im.h}`))
  if (sizes.size !== 1) return [`transport icon boxes differ: ${[...sizes].join(", ")}`]
  const out: string[] = []
  for (const im of rest) {
    const x = Math.round(im.x * cell.w * dpr)
    const y = Math.round(im.y * cell.h * dpr)
    const w = Math.round(im.w * cell.w * dpr)
    const h = Math.round(im.h * cell.h * dpr)
    const raw = execFileSync("ffmpeg", ["-loglevel", "error", "-i", png, "-vf", `crop=${w}:${h}:${x}:${y}`, "-f", "rawvideo", "-pix_fmt", "gray", "-"], { maxBuffer: 1 << 26 })
    let ink = 0
    for (const v of raw) if (v > 90) ink++
    if (ink < (w * h) / 30) out.push(`transport icon at ${im.x},${im.y} has no ink`)
  }
  return out
}

/**
 * The hint panel's row (the one ending in "Ayuda"/"Help"): every non-space cell must hold ink (a
 * letter's pixels, brighter than the panel), every space cell away from a keycap none (a sliver of
 * an image that overran its cells).
 */
function check(png: string, screen: string[], cell: { w: number; h: number }, dpr: number): string[] {
  const y = screen.findLastIndex((l) => /\b(Ayuda|Help)\b/.test(l))
  if (y < 0) return ["no hint row"]
  const size = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", png], { encoding: "utf8" }).trim().split(",").map(Number)
  const [W] = size as [number, number]
  const top = Math.round(y * cell.h * dpr)
  const rowH = Math.round(cell.h * dpr)
  const raw = execFileSync("ffmpeg", ["-loglevel", "error", "-i", png, "-vf", `crop=${W}:${rowH}:0:${top}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 28 })
  const lum = (x: number, yy: number) => {
    const i = (yy * W + x) * 3
    return 0.2126 * raw[i]! + 0.7152 * raw[i + 1]! + 0.0722 * raw[i + 2]!
  }
  // The panel's own shade: the darkest of the row.
  let bg = 255
  for (let x = 0; x < W; x += 3) for (let yy = 0; yy < rowH; yy += 3) bg = Math.min(bg, lum(x, yy))
  const line = [...screen[y]!]
  const lost: string[] = []
  // The keycaps (image outlines around blank cells): groups 3+ spaces apart, each "key  desc" (two
  // spaces; a key may hold one, "← →"); a cap spans its key and a cell more each side.
  const capCell = new Set<number>()
  for (const m of screen[y]!.matchAll(/(?<=\s{3}|^[│ ]*)(\S+(?: \S+)*?) {2}(?=\S)/g)) {
    const start = [...screen[y]!.slice(0, m.index)].length
    for (let x = start - 1; x <= start + [...m[1]!].length; x++) capCell.add(x)
  }
  line.forEach((c, x) => {
    // The panel's frame: two cells each side.
    if (x < 3 || x > line.length - 4) return
    const x0 = Math.ceil(x * cell.w * dpr) + 1
    const x1 = Math.floor((x + 1) * cell.w * dpr) - 1
    let ink = 0
    for (let px = x0; px < x1; px++) for (let yy = 2; yy < rowH - 2; yy++) if (lum(px, yy) > bg + 70) ink++
    if (c !== " " && ink < 4) lost.push(`'${c}' at ${x}`)
    if (c === " " && !capCell.has(x) && ink > 6) lost.push(`stray ink at ${x}`)
  })
  return lost
}
