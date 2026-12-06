/**
 * `node scripts/buttons-sheet.ts`: the component sheets (buttons, tabs, nav, rows, progress,
 * keycaps) in docs/screens/ghostty/<set>-sheet.png, the owner's specs checked on real terminals. The reference's action buttons beside ytm's at 4× (nearest-neighbour,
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

// Each sheet: the element marks to crop in the player, the reference rect (ref-desktop.png px),
// and the gallery entries whose four states it shows.
const REF_DESKTOP = join(process.env.HOME ?? "", ".orca", "bots", "jesus", "mockups", "ytm", "ref", "ref-desktop.png")
const SETS: Record<string, { marks: string[]; ref?: [number, number, number, number]; gallery: string[] }> = {
  buttons: { marks: ["E7", "E11"], gallery: ["likeButton", "iconButton.big", "primaryButton.big"] },
  tabs: { marks: ["E12"], ref: [820, 85, 945, 60], gallery: ["tabs.tall", "tabs.compact"] },
  nav: { marks: ["E2"], ref: [10, 85, 232, 300], gallery: ["navItem"] },
  rows: { marks: ["E15", "E14"], ref: [826, 205, 928, 180], gallery: ["trackRow"] },
  progress: { marks: ["E9", "E10"], ref: [280, 445, 500, 55], gallery: ["progress"] },
  keycaps: { marks: ["E17"], ref: [0, 810, 1774, 77], gallery: ["keycap", "hintBar"] },
}
const tilesBy: Record<string, string[]> = Object.fromEntries(Object.keys(SETS).map((k) => [k, []]))
const tiles = tilesBy.buttons!
const { env, ytm, cleanup } = await demoEnv()
let term: XtermJs | null = null
try {
  build()
  ytm("daemon", "--detach")
  ytm("play", "daft punk get lucky")
  await sleep(3000)
  if (existsSync(REF)) tiles.push(labelled(REF, "Reference (6x)", join(work, "ref.png")))
  for (const [name, set] of Object.entries(SETS)) {
    if (!set.ref || !existsSync(REF_DESKTOP)) continue
    const o = join(work, `ref-${name}.png`)
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", REF_DESKTOP, "-vf", `crop=${set.ref[2]}:${set.ref[3]}:${set.ref[0]}:${set.ref[1]},scale=iw*2:ih*2:flags=neighbor`, o])
    tilesBy[name]!.push(labelled(o, "Reference (2x)", join(work, `ref-${name}-l.png`)))
  }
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
    for (const [setName, set] of Object.entries(SETS)) {
      for (const id of set.marks) {
        const r = m.marks[id]
        if (r) tilesBy[setName]!.push(labelled(crop(png, m, r, join(work, `${run.name}-${id}.png`), off), `${run.label} · ${id}`, join(work, `${run.name}-${id}-l.png`)))
      }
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
    for (const [setName, set] of Object.entries(SETS)) {
      for (const id of set.marks) {
        const r = m.marks[id]
        if (r) tilesBy[setName]!.push(labelled(crop(png, m, r, join(work, `xtermjs-${cols}-${id}.png`)), `xterm.js ${cols}x${rows} (sixel) · ${id}`, join(work, `xtermjs-${cols}-${id}-l.png`)))
      }
    }
  }
  // The four states, from the gallery (Ghostty), page by page: each entry from the page where it
  // shows whole.
  const done = new Set<string>()
  for (const top of [0, 50, 100, 150, 200]) {
    const gMarks = join(work, `gallery-${top}.marks.json`)
    const gPng = join(work, `gallery-${top}.png`)
    await ghosttyShot({ cmd: [process.execPath, MAIN, "dev", "components", "--top", String(top)], cols: 160, rows: 60, out: gPng, env: { ...env, YTM_MARKS: gMarks }, waitMs: top ? 8000 : 20_000 })
    const gm = JSON.parse(readFileSync(gMarks, "utf8")) as { cols: number; rows: number; marks: Record<string, Rect> }
    for (const [setName, set] of Object.entries(SETS)) for (const id of set.gallery) {
      if (done.has(id)) continue
      const states = ["normal", "hover", "active", "disabled"].map((s) => gm.marks[`${id}:${s}`]).filter(Boolean) as Rect[]
      if (states.length < 4 || states.some((r) => r.y < 1 || r.y + r.h > gm.rows - 2)) continue
      done.add(id)
      const x0 = Math.min(...states.map((r) => r.x))
      const x1 = Math.max(...states.map((r) => r.x + r.w))
      const y0 = Math.min(...states.map((r) => r.y))
      const y1 = Math.max(...states.map((r) => r.y + r.h))
      const r = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
      tilesBy[setName]!.push(labelled(crop(gPng, gm, r, join(work, `states-${id}.png`)), `States (Normal · Hover · Activo · Desactivado) · ${id}`, join(work, `states-${id}-l.png`)))
    }
  }
  // The sheets: every tile on its own row, left-aligned, at most 2600 px wide.
  mkdirSync(OUT, { recursive: true })
  for (const [name, list] of Object.entries(tilesBy)) {
    if (!list.length) continue
    const width = Math.min(2600, Math.max(...list.map((t) => size(t)[0])))
    const padded = list.map((t, i) => {
      const o = join(work, `pad-${name}-${i}.png`)
      execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", t, "-vf", `scale='min(iw,${width})':-2,pad=${width}:ih+16:0:8:color=0x101010`, o])
      return o
    })
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...padded.flatMap((f) => ["-i", f]), "-filter_complex", `${padded.map((_, i) => `[${i}]`).join("")}vstack=inputs=${padded.length}`, join(OUT, `${name}-sheet.png`)])
    console.log(`${name}-sheet.png: ${list.length} tiles`)
  }
} finally {
  await term?.close()
  await cleanup()
  rmSync(work, { recursive: true, force: true })
}
process.exit(0)
