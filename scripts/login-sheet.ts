/**
 * `node scripts/login-sheet.ts [out-dir] [name…]`: the sign-in picker's sheet
 * (docs/qa-round/login-picker.md): every state of the TUI modal over the demo player in a real
 * Ghostty (and Ptyxis, without images), cropped to the panel and scaled 4× (nearest neighbour, so
 * every pixel shows); and `ytm login`'s plain-terminal output for made-up computers. Contact sheets
 * of both at 1×. Made-up profiles only (src/login/fixtures.ts): no browser is read. Every terminal
 * and X server it starts is closed.
 */
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import { join, resolve } from "node:path"
import { build, demoEnv, MAIN, ROOT } from "./demo-env.ts"
import { ghosttyShot } from "./ghostty.ts"

const out = resolve(process.argv[2] ?? join(ROOT, "docs", "qa-round", "login-picker"))
const only = process.argv.slice(3)
mkdirSync(out, { recursive: true })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"

interface Shot {
  name: string
  state?: string
  cli?: string
  lang: "en" | "es"
  cols: number
  rows: number
  terminal?: "ghostty" | "ptyxis"
  /** A caption for the contact sheet. */
  caption: string
}

const TUI: Shot[] = [
  ["detecting", "Detecting (only past 150 ms)"],
  ["list", "List: 3 profiles, one not signed in"],
  ["list-second", "List: ↓ on the second row"],
  ["list-file", "List: From file… selected"],
  ["list-many", "10 profiles: search field, scroll"],
  ["list-search", "Search: \"work\""],
  ["list-nomatch", "Search: no matches"],
  ["list-windows", "Windows: Chrome and Edge locked"],
  ["list-busy", "Firefox open: can't check now"],
  ["list-empty", "Nothing found"],
  ["confirm", "Confirm (Linux)"],
  ["confirm-mac", "Confirm (macOS): the Keychain line"],
  ["confirm-keyring", "Confirm (Linux, keyring locked)"],
  ["confirm-windows", "Confirm (Windows, Firefox)"],
  ["confirm-busy", "Confirm, Firefox open: the copy line"],
  ["reading", "Reading (the OS prompt shows now)"],
  ["window", "New sign-in window: confirm"],
  ["window-waiting", "New sign-in window: waiting"],
  ["not-signed-in", "Read, but no YouTube sign-in"],
  ["error", "Error"],
  ["file", "From file…: the path"],
  ["window-error", "The window closed without a sign-in"],
].map(([state, caption]) => ({ name: `tui-${state}-en`, state, lang: "en", cols: 160, rows: 48, caption: caption! }))
TUI.push(
  ...["list", "list-windows", "confirm-mac", "window", "list-many"].map((state) => ({ name: `tui-${state}-es`, state, lang: "es" as const, cols: 160, rows: 48, caption: `${state} (ES)` })),
  { name: "tui-list-mobile-en", state: "list", lang: "en", cols: 56, rows: 28, caption: "Mobile 56×28: the whole screen" },
  { name: "tui-list-busy-es", state: "list-busy", lang: "es", cols: 160, rows: 48, caption: "Firefox open (ES)" },
  { name: "tui-list-busy-mobile-en", state: "list-busy", lang: "en", cols: 56, rows: 28, caption: "Firefox open, Mobile 56×28" },
  { name: "tui-list-busy-mobile-es", state: "list-busy", lang: "es", cols: 56, rows: 28, caption: "Firefox open, Mobile 56×28 (ES)" },
  { name: "tui-list-busy-ptyxis-en", state: "list-busy", lang: "en", cols: 160, rows: 48, terminal: "ptyxis", caption: "Firefox open, Ptyxis" },
  { name: "tui-list-busy-ptyxis-es", state: "list-busy", lang: "es", cols: 160, rows: 48, terminal: "ptyxis", caption: "Firefox open, Ptyxis (ES)" },
  { name: "tui-confirm-busy-es", state: "confirm-busy", lang: "es", cols: 160, rows: 48, caption: "Confirm, Firefox open (ES)" },
  { name: "tui-confirm-busy-mobile-en", state: "confirm-busy", lang: "en", cols: 56, rows: 28, caption: "Confirm, Firefox open, Mobile 56×28" },
  { name: "tui-confirm-busy-mobile-es", state: "confirm-busy", lang: "es", cols: 56, rows: 28, caption: "Confirm, Firefox open, Mobile 56×28 (ES)" },
  { name: "tui-confirm-busy-ptyxis-es", state: "confirm-busy", lang: "es", cols: 160, rows: 48, terminal: "ptyxis", caption: "Confirm, Firefox open, Ptyxis (ES)" },
  { name: "tui-confirm-mobile-es", state: "confirm", lang: "es", cols: 56, rows: 28, caption: "Mobile 56×28 (ES)" },
  { name: "tui-list-tablet-en", state: "list-many", lang: "en", cols: 81, rows: 22, caption: "Tablet 81×22: 10 profiles" },
  { name: "tui-list-ptyxis-en", state: "list", lang: "en", cols: 160, rows: 48, terminal: "ptyxis", caption: "Ptyxis (no images)" },
  { name: "tui-confirm-ptyxis-es", state: "confirm-mac", lang: "es", cols: 160, rows: 48, terminal: "ptyxis", caption: "Ptyxis (ES)" },
)
const CLI: Shot[] = [
  ["linux", "en", "ytm login: list, confirm, done"],
  ["linux", "es", "ytm login (ES)"],
  ["one", "en", "One profile (macOS): no list"],
  ["windows", "en", "Windows: locked rows"],
  ["windows", "es", "Windows (ES)"],
  ["busy", "en", "Firefox open: can't check now, the copy line"],
  ["busy", "es", "Firefox open (ES)"],
  ["no", "en", "Answer no: the other ways"],
  ["none", "en", "Nothing found"],
  ["pipe", "en", "Not a terminal: exit 2"],
  ["json", "en", "--json for agents"],
].map(([cli, lang, caption]) => ({ name: `cli-${cli}-${lang}`, cli, lang: lang as "en" | "es", cols: 124, rows: 28, caption: caption! }))

const size = (f: string) => execFileSync("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", f]).toString().trim().split(",").map(Number) as [number, number]

/** The first row where the terminal's background starts (Ptyxis's header bar above it). */
function topOffset(file: string): number {
  const [w, h] = size(file)
  const raw = execFileSync("ffmpeg", ["-loglevel", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 28 })
  for (let y = 0; y < Math.min(h, 200); y++) {
    let dark = 0
    for (let x = 0; x < w; x += 8) {
      const i = (y * w + x) * 3
      if (raw[i]! < 40 && raw[i + 1]! < 40 && raw[i + 2]! < 40) dark++
    }
    if (dark > (w / 8) * 0.6) return y
  }
  return 0
}

/** The panel's pixels (the `login` mark, in cells) out of a capture, at 1× and 4×. */
function cropPanel(png: string, shot: Shot): string {
  const marks = JSON.parse(readFileSync(png.replace(/\.png$/, ".marks.json"), "utf8")) as { cols: number; rows: number; marks: Record<string, { x: number; y: number; w: number; h: number }> }
  const m = marks.marks.login
  if (!m) throw new Error(`${shot.name}: no login mark`)
  const [w, h] = size(png)
  const top = shot.terminal === "ptyxis" ? topOffset(png) : 0
  const cw = w / shot.cols
  const ch = (h - top) / shot.rows
  // A cell of the dimmed screen around it (the whole screen on Mobile: nothing around it).
  const x0 = Math.max(0, m.x - 1)
  const y0 = Math.max(0, m.y - 1)
  const x1 = Math.min(shot.cols, m.x + m.w + 1)
  const y1 = Math.min(shot.rows, m.y + m.h + 1)
  const crop = `${Math.round((x1 - x0) * cw)}:${Math.round((y1 - y0) * ch)}:${Math.round(x0 * cw)}:${Math.round(top + y0 * ch)}`
  const one = join(out, `${shot.name}.png`)
  // Ptyxis' window isn't a whole number of cells: the frame's own pixels (accent) set the crop there.
  const box = shot.terminal === "ptyxis" ? accentBox(png) : null
  const pad = Math.round(cw)
  const fine = box ? `${box.x1 - box.x0 + 1 + 2 * pad}:${box.y1 - box.y0 + 1 + 2 * pad}:${box.x0 - pad}:${box.y0 - pad}` : crop
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", png, "-vf", `crop=${fine}`, one])
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", one, "-vf", "scale=iw*4:ih*4:flags=neighbor", join(out, `${shot.name}-4x.png`)])
  return one
}

/** The bounding box of the panel's accent frame (the default Ámbar: R > 200, 130 < G < 210, B < 110), past the header bar. */
function accentBox(file: string): { x0: number; y0: number; x1: number; y1: number } | null {
  const [w, h] = size(file)
  const top = topOffset(file)
  const raw = execFileSync("ffmpeg", ["-loglevel", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 28 })
  // Columns with a long run of accent: the frame's sides (text is never that tall).
  const colHits = new Array<number>(w).fill(0)
  for (let y = top; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3
      if (raw[i]! > 200 && raw[i + 1]! > 130 && raw[i + 1]! < 210 && raw[i + 2]! < 110) {
        colHits[x]!++
      }
    }
  const cols = colHits.map((n, x) => (n > h * 0.15 ? x : -1)).filter((x) => x >= 0)
  if (!cols.length) return null
  // The frame's sides: their first and last accent pixel are its top and bottom.
  const x0 = cols[0]!
  let y0 = -1
  let y1 = -1
  for (let y = top; y < h; y++) {
    const i = (y * w + x0) * 3
    if (raw[i]! > 200 && raw[i + 1]! > 130 && raw[i + 1]! < 210 && raw[i + 2]! < 110) {
      if (y0 < 0) y0 = y
      y1 = y
    }
  }
  return y0 < 0 ? null : { x0, y0, x1: cols.at(-1)!, y1 }
}

/** The CLI window cut to its rows with text (the rest is the empty terminal). */
function cropCli(png: string, shot: Shot, lines: number): string {
  const [w, h] = size(png)
  const ch = h / shot.rows
  const one = join(out, `${shot.name}.png`)
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", png, "-vf", `crop=${w}:${Math.round(Math.min(shot.rows, lines + 1) * ch)}:0:0`, one])
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", one, "-vf", "scale=iw*4:ih*4:flags=neighbor", join(out, `${shot.name}-4x.png`)])
  return one
}

/** A contact sheet: each crop on a dark tile with its caption under it, `cols` tiles a row. */
function contact(files: { file: string; caption: string }[], cols: number, dest: string): void {
  if (!files.length) return
  const dims = files.map((f) => size(f.file))
  const tw = Math.max(...dims.map((d) => d[0])) + 24
  const th = Math.max(...dims.map((d) => d[1])) + 48
  const inputs = files.flatMap((f) => ["-i", f.file])
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "’").replace(/:/g, "\\:").replace(/%/g, "\\%")
  const tiles = files.map((f, i) => `[${i}]pad=${tw}:${th}:12:12:color=0x14181c,drawtext=fontfile=${FONT}:text='${esc(f.caption)}':x=12:y=h-30:fontsize=16:fontcolor=0xd8dee4[t${i}]`)
  const rows = Math.ceil(files.length / cols)
  const blanks: string[] = []
  for (let i = files.length; i < rows * cols; i++) blanks.push(`color=c=0x14181c:s=${tw}x${th}:d=1[t${i}]`)
  const layout = Array.from({ length: rows * cols }, (_, i) => `${(i % cols) * tw}_${Math.floor(i / cols) * th}`).join("|")
  const graph = [...tiles, ...blanks, `${Array.from({ length: rows * cols }, (_, i) => `[t${i}]`).join("")}xstack=inputs=${rows * cols}:layout=${layout}:fill=0x14181c[out]`].join(";")
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...inputs, "-filter_complex", graph, "-map", "[out]", "-frames:v", "1", dest])
}

const { env, ytm, cleanup } = await demoEnv()
const tmp = join(out, ".raw")
mkdirSync(tmp, { recursive: true })
const tuiDone: { file: string; caption: string }[] = []
const cliDone: { file: string; caption: string }[] = []
try {
  build()
  ytm("daemon", "--detach")
  ytm("play", "daft punk get lucky")
  await sleep(3000)
  for (const s of TUI) {
    if (only.length && !only.includes(s.name)) continue
    const raw = join(tmp, `${s.name}.png`)
    await ghosttyShot({ cmd: [process.execPath, MAIN], terminal: s.terminal, cols: s.cols, rows: s.rows, env: { ...env, YTM_LANG: s.lang, YTM_DEV_LOGIN: s.state, YTM_MARKS: raw.replace(/\.png$/, ".marks.json") }, out: raw, waitMs: 8000 })
    tuiDone.push({ file: cropPanel(raw, s), caption: s.caption })
    console.log("captured", s.name)
  }
  for (const s of CLI) {
    if (only.length && !only.includes(s.name)) continue
    const raw = join(tmp, `${s.name}.png`)
    const text = execFileSync(process.execPath, [MAIN, "dev", "login-cli", s.cli!], { env: { ...env, YTM_LANG: s.lang } }).toString()
    const lines = text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil([...l.replace(/\x1b\[[\d;]*m/g, "")].length / s.cols)), 0)
    await ghosttyShot({ cmd: ["sh", "-c", `printf '\\033[?25l'; "$0" "$1" dev login-cli "$2"; sleep 600`, process.execPath, MAIN, s.cli!], cols: s.cols, rows: s.rows, env: { ...env, YTM_LANG: s.lang }, out: raw, waitMs: 3000 })
    cliDone.push({ file: cropCli(raw, s, lines), caption: s.caption })
    console.log("captured", s.name)
  }
} finally {
  await cleanup()
  rmSync(tmp, { recursive: true, force: true })
}
// Every shot on disk (a partial run, `login-sheet.ts <dir> <names…>`, keeps the whole sheet).
const onDisk = (shots: Shot[]) => shots.filter((s) => existsSync(join(out, `${s.name}.png`))).map((s) => ({ file: join(out, `${s.name}.png`), caption: s.caption }))
contact(onDisk(TUI), 3, join(out, "sheet-tui.png"))
contact(onDisk(CLI), 2, join(out, "sheet-cli.png"))
process.exit(0)
