/**
 * `node scripts/buttons-sheet.ts`: docs/screens/ghostty/buttons-sheet.png, the owner's button spec
 * checked on real terminals. The reference's action buttons beside ytm's at 4× (nearest-neighbour,
 * so every pixel shows): in the player (♡ + ⋯ and the transport) in Ghostty at 160×48 and
 * 250×80, Ptyxis (no images: the "tall" and "chip" glyph forms), xterm.js + addon-image at 160×48
 * and 250×80; and the four states (Normal, Hover, Activo, Desactivado) from the gallery.
 * Every terminal and browser it starts is closed.
 */
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { build, demoEnv, MAIN, ROOT } from "./demo-env.ts"
import { ghosttyShot } from "./ghostty.ts"
import { XtermJs } from "./xtermjs.ts"

type Rect = { x: number; y: number; w: number; h: number }
const OUT = join(ROOT, "docs", "screens", "ghostty")
const REF = join(process.env.HOME ?? "", ".orca", "bots", "jesus", "mockups", "ytm", "ref", "ref-action-buttons-6x.png")
const FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
const work = mkdtempSync(join(tmpdir(), "ytm-sheet-"))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const size = (f: string) => execFileSync("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", f]).toString().trim().split(",").map(Number) as [number, number]

/** The first row from the top where the terminal's background starts (Ptyxis's header bar above). */
function topOffset(file: string): number {
  const [w, h] = size(file)
  const raw = execFileSync("ffmpeg", ["-loglevel", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 28 })
  for (let y = 0; y < Math.min(h, 200); y++) {
    let dark = 0
    for (let x = 0; x < w; x += 8) {
      const i = (y * w + x) * 3
      if (raw[i]! < 20 && raw[i + 1]! < 24 && raw[i + 2]! < 20) dark++
    }
    if (dark > (w / 8) * 0.6) return y
  }
  return 0
}

/** Crops the cell rect `r` (plus a cell of margin) from a capture of cols×rows cells, scaled 4×. */
function crop(file: string, marks: { cols: number; rows: number }, r: Rect, out: string, offsetY = 0): string {
  const [w, h] = size(file)
  const cw = w / marks.cols
  const ch = (h - offsetY) / marks.rows
  const x = Math.max(0, Math.round((r.x - 1) * cw))
  const y = Math.max(0, Math.round(offsetY + (r.y - 0.5) * ch))
  const cwid = Math.min(w - x, Math.round((r.w + 2) * cw))
  const chei = Math.min(h - y, Math.round((r.h + 1) * ch))
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", file, "-vf", `crop=${cwid}:${chei}:${x}:${y},scale=iw*4:ih*4:flags=neighbor`, out])
  return out
}

/** A labelled strip: the label on a band above the image. */
function labelled(img: string, text: string, out: string): string {
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", img, "-vf", `pad=iw:ih+44:0:44:color=0x101010,drawtext=fontfile=${FONT}:text='${text.replace(/['\\:%]/g, "")}':x=8:y=10:fontsize=24:fontcolor=0xd8f0e0`, out])
  return out
}

const tiles: string[] = []
const { env, ytm, cleanup } = await demoEnv()
let term: XtermJs | null = null
try {
  build()
  ytm("daemon", "--detach")
  ytm("play", "daft punk get lucky")
  await sleep(3000)
  if (existsSync(REF)) tiles.push(labelled(REF, "Reference (6x)", join(work, "ref.png")))
  const runs: { name: string; cols: number; rows: number; terminal?: "ghostty" | "ptyxis"; extra?: Record<string, string>; label: string }[] = [
    { name: "ghostty-160", cols: 160, rows: 48, label: "Ghostty 160x48 (images)" },
    { name: "ghostty-250", cols: 250, rows: 80, label: "Ghostty 250x80 (images)" },
    { name: "ptyxis-tall", cols: 160, rows: 48, terminal: "ptyxis", label: "Ptyxis 160x48 (no images): tall frame" },
    { name: "ptyxis-chip", cols: 160, rows: 48, terminal: "ptyxis", extra: { YTM_CONTROLS: "chip" }, label: "Ptyxis 160x48 (no images): chip" },
  ]
  for (const run of runs) {
    const marksFile = join(work, `${run.name}.marks.json`)
    const png = join(work, `${run.name}.png`)
    await ghosttyShot({ cmd: [process.execPath, MAIN], cols: run.cols, rows: run.rows, terminal: run.terminal, out: png, env: { ...env, ...run.extra, YTM_MARKS: marksFile }, waitMs: run.terminal === "ptyxis" ? 10_000 : 8000 })
    const m = JSON.parse(readFileSync(marksFile, "utf8")) as { cols: number; rows: number; marks: Record<string, Rect> }
    const off = run.terminal === "ptyxis" ? topOffset(png) : 0
    for (const id of ["E7", "E11"] as const) {
      const r = m.marks[id]
      if (r) tiles.push(labelled(crop(png, m, r, join(work, `${run.name}-${id}.png`), off), `${run.label} · ${id === "E7" ? "actions" : "transport"}`, join(work, `${run.name}-${id}-l.png`)))
    }
  }
  // xterm.js + addon-image (Orca's and VS Code's engine).
  for (const [cols, rows] of [[160, 48], [250, 80]] as const) {
    const marksFile = join(work, `xtermjs-${cols}.marks.json`)
    term = await XtermJs.start({ cmd: [process.execPath, MAIN], cols, rows, env: { ...env, TERM: "xterm-256color", TERM_PROGRAM: "Orca", COLORTERM: "truecolor", YTM_MARKS: marksFile }, fontSize: cols > 200 ? 11 : 14 })
    await term.idle(9000)
    const png = join(work, `xtermjs-${cols}.png`)
    await term.shot(png)
    await term.close()
    term = null
    const m = JSON.parse(readFileSync(marksFile, "utf8")) as { cols: number; rows: number; marks: Record<string, Rect> }
    for (const id of ["E7", "E11"] as const) {
      const r = m.marks[id]
      if (r) tiles.push(labelled(crop(png, m, r, join(work, `xtermjs-${cols}-${id}.png`)), `xterm.js ${cols}x${rows} (sixel) · ${id === "E7" ? "actions" : "transport"}`, join(work, `xtermjs-${cols}-${id}-l.png`)))
    }
  }
  // The four states, from the gallery (Ghostty).
  const gMarks = join(work, "gallery.marks.json")
  const gPng = join(work, "gallery.png")
  await ghosttyShot({ cmd: [process.execPath, MAIN, "dev", "components"], cols: 160, rows: 60, out: gPng, env: { ...env, YTM_MARKS: gMarks }, waitMs: 20_000 })
  const gm = JSON.parse(readFileSync(gMarks, "utf8")) as { cols: number; rows: number; marks: Record<string, Rect> }
  for (const id of ["likeButton", "iconButton.big", "primaryButton.big"]) {
    const states = ["normal", "hover", "active", "disabled"].map((s) => gm.marks[`${id}:${s}`]).filter(Boolean) as Rect[]
    if (!states.length) continue
    const x0 = Math.min(...states.map((r) => r.x))
    const x1 = Math.max(...states.map((r) => r.x + r.w))
    const r = { x: x0, y: states[0]!.y, w: x1 - x0, h: states[0]!.h }
    tiles.push(labelled(crop(gPng, gm, r, join(work, `states-${id}.png`)), `States (Normal · Hover · Activo · Desactivado) · ${id}`, join(work, `states-${id}-l.png`)))
  }
  // The sheet: every tile on its own row, left-aligned, at most 2600 px wide.
  const width = Math.min(2600, Math.max(...tiles.map((t) => size(t)[0])))
  const padded = tiles.map((t, i) => {
    const o = join(work, `pad-${i}.png`)
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", t, "-vf", `scale='min(iw,${width})':-2,pad=${width}:ih+16:0:8:color=0x101010`, o])
    return o
  })
  mkdirSync(OUT, { recursive: true })
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...padded.flatMap((f) => ["-i", f]), "-filter_complex", `${padded.map((_, i) => `[${i}]`).join("")}vstack=inputs=${padded.length}`, join(OUT, "buttons-sheet.png")])
  console.log(`buttons-sheet.png: ${tiles.length} tiles`)
} finally {
  await term?.close()
  await cleanup()
  rmSync(work, { recursive: true, force: true })
}
process.exit(0)
