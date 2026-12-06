/**
 * `npm run shots:ghostty [out-dir] [name…]`: demo-mode screens in a real Ghostty (headless Xvfb,
 * software GL), the way the owner's terminal draws them: kitty images (covers, thumbnails, icons),
 * box drawing. One isolated daemon (temp XDG dirs, volume 0, audio from a local HTTP server so no
 * YouTube stream is needed); one Ghostty window per shot. Every process it starts is killed.
 */
import { execFileSync, spawnSync } from "node:child_process"
import { createReadStream, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { ghosttyShot } from "./ghostty.ts"

const ROOT = resolve(import.meta.dirname, "..")
const out = resolve(process.argv[2] ?? join(ROOT, "docs", "screens", "ghostty"))
const only = process.argv.slice(3)
mkdirSync(out, { recursive: true })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const audio = mkdtempSync(join(tmpdir(), "ytm-gh-audio-"))
const song = join(audio, "song.webm")
execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "anoisesrc=color=pink:amplitude=0.25:duration=600", "-c:a", "libopus", "-b:a", "128k", song])
const size = statSync(song).size
const server = createServer((req, res) => {
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "")
  const start = m ? Number(m[1]) : 0
  const end = m && m[2] ? Number(m[2]) : size - 1
  res.writeHead(m ? 206 : 200, { "Content-Type": "audio/webm", "Content-Length": end - start + 1, "Accept-Ranges": "bytes", ...(m ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}) })
  createReadStream(song, { start, end }).pipe(res)
})
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
const port = (server.address() as { port: number }).port

const dirs = ["runtime", "state", "config", "cache"].map((n) => mkdtempSync(join(n === "runtime" ? process.env.XDG_RUNTIME_DIR || tmpdir() : tmpdir(), `ytm-gh-${n}-`)))
const [runtime, state, config, cache] = dirs as [string, string, string, string]
const env = {
  ...process.env,
  YTM_RUNTIME_DIR: runtime,
  XDG_STATE_HOME: state,
  XDG_CONFIG_HOME: config,
  XDG_CACHE_HOME: cache,
  YTM_VOLUME: "0",
  YTM_TEST_CLOCK: "1",
  YTM_DEMO: "1",
  YTM_LANG: process.env.YTM_LANG ?? "es",
  YTM_TEST_STREAM_URL: `http://127.0.0.1:${port}/song.webm`,
  COLORTERM: "truecolor",
}
const main = join(ROOT, "dist", "main.js")
const ytm = (...args: string[]) => spawnSync(process.execPath, [main, ...args], { env, stdio: "ignore", timeout: 60_000 })

interface Shot {
  terminal?: "ghostty" | "xterm"
  name: string
  cols: number
  rows: number
  cmd?: string[]
  before?: string[][]
  lang?: "es" | "en"
  /** A reference crop to compose beside it (docs/fidelity). */
  ref?: Ref
}

// The reference sheets (pixel truth, DESIGN goal 38): crops of the responsive sheet, and the Desktop detail.
const REF_DIR = join(process.env.HOME ?? "", ".orca", "bots", "jesus", "mockups", "ytm", "ref")
interface Ref {
  file: string
  crop?: [number, number, number, number]
}
const REFS: Record<string, Ref> = {
  desktop: { file: "ref-desktop.png" },
  laptop: { file: "ref-responsive.png", crop: [1080, 8, 682, 410] },
  tablet: { file: "ref-responsive.png", crop: [60, 442, 496, 312] },
  mobile: { file: "ref-responsive.png", crop: [616, 442, 268, 312] },
}
const THEMES: [string, string, string][] = [
  ["neon", "midnight", "neon-midnight"],
  ["cyan", "deepBlue", "cyan-deepblue"],
  ["magenta", "plum", "magenta-plum"],
  ["amber", "graphite", "amber-graphite"],
]
const SIZES: [number, number, string][] = [
  [160, 48, "desktop"],
  [128, 40, "laptop"],
  [96, 30, "tablet"],
  [56, 28, "mobile"],
  [250, 80, "desktop"],
]
const SHOTS: Shot[] = []
// The fidelity matrix (FIDELITY-SPEC §5): every size in ES and EN; Desktop and Mobile in the 4 themes.
for (const lang of ["es", "en"] as const) for (const [cols, rows, ref] of SIZES) SHOTS.push({ name: `np-${cols}x${rows}-${lang}`, cols, rows, lang, ref: REFS[ref] })
for (const [accent, bg, id] of THEMES.slice(1)) {
  for (const [cols, rows, ref] of [SIZES[0]!, SIZES[3]!]) SHOTS.push({ name: `np-${cols}x${rows}-es-${id}`, cols, rows, lang: "es", ref: REFS[ref], before: [["theme", accent, "--bg", bg]] })
}
SHOTS.push(
  { name: "settings-160x48", cols: 160, rows: 48, before: [["settings"]] },
  { name: "settings-81x22", cols: 81, rows: 22, before: [["settings"]] },
  { name: "gallery-160x60", cols: 160, rows: 60, cmd: [process.execPath, main, "dev", "components"] },
  // Level 2: the same screen through sixel (xterm as a VT340).
  { name: "xterm-sixel-160x48", cols: 160, rows: 48, terminal: "xterm" },
)

/** ref | ytm, the ref scaled to the capture's height, into docs/fidelity. */
function compose(shot: Shot, png: string): void {
  if (!shot.ref) return
  const dir = join(ROOT, "docs", "fidelity")
  mkdirSync(dir, { recursive: true })
  const h = Number(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "stream=height", "-of", "csv=p=0", png]).toString().trim())
  const crop = shot.ref.crop ? `crop=${shot.ref.crop[2]}:${shot.ref.crop[3]}:${shot.ref.crop[0]}:${shot.ref.crop[1]},` : ""
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", join(REF_DIR, shot.ref.file), "-i", png, "-filter_complex", `[0]${crop}scale=-2:${h}:flags=lanczos[r];[r]pad=iw+16:ih:0:0:color=0x000000[p];[p][1]hstack`, join(dir, `${shot.name}.png`)])
}

try {
  execFileSync(join(ROOT, "node_modules", ".bin", "tsc"), ["-p", join(ROOT, "tsconfig.build.json")], { stdio: "inherit" })
  ytm("daemon", "--detach")
  ytm("play", "daft punk get lucky")
  await sleep(3000)
  for (const s of SHOTS) {
    if (only.length && !only.includes(s.name)) continue
    await ghosttyShot({
      cmd: s.cmd ?? [process.execPath, main],
      terminal: s.terminal,
      cols: s.cols,
      rows: s.rows,
      env: s.lang ? { ...env, YTM_LANG: s.lang } : env,
      out: join(out, `${s.name}.png`),
      waitMs: s.name.startsWith("gallery") ? 60_000 : 8000,
      before: s.before ? async () => void s.before!.forEach((a) => ytm(...a)) : undefined,
    })
    compose(s, join(out, `${s.name}.png`))
    console.log("captured", s.name)
  }
} finally {
  ytm("stop")
  await sleep(500)
  for (const d of [...dirs, audio]) rmSync(d, { recursive: true, force: true })
  server.close()
}
process.exit(0)
