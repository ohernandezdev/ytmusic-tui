/**
 * `npm run shots:ghostty [out-dir] [name…]`: demo-mode screens in a real Ghostty (headless Xvfb,
 * software GL), the way the owner's terminal draws them: kitty images (covers, thumbnails, icons),
 * box drawing. One isolated daemon (temp XDG dirs, volume 0, audio from a local HTTP server so no
 * YouTube stream is needed); one Ghostty window per shot. Every process it starts is killed.
 */
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { build, demoEnv, MAIN as main, ROOT } from "./demo-env.ts"
import { ghosttyShot } from "./ghostty.ts"

const out = resolve(process.argv[2] ?? join(ROOT, "docs", "screens", "ghostty"))
const only = process.argv.slice(3)
mkdirSync(out, { recursive: true })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const { env, ytm, cleanup } = await demoEnv()

interface Shot {
  terminal?: "ghostty" | "xterm" | "ptyxis"
  /** xterm's TERM (its color depth). */
  termName?: string
  /** Extra environment (a forced color depth, an emulated terminal). */
  extra?: Record<string, string>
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
  { name: "gallery-2-160x60", cols: 160, rows: 60, cmd: [process.execPath, main, "dev", "components", "--top", "56"] },
  { name: "gallery-3-160x60", cols: 160, rows: 60, cmd: [process.execPath, main, "dev", "components", "--top", "112"] },
  // Level 2: the same screen through sixel (xterm as a VT340).
  { name: "xterm-sixel-160x48", cols: 160, rows: 48, terminal: "xterm" },
  // Every visualizer, full screen (F) at 160×48, on a playing track.
  ...["terrain", "spectrum", "waves", "scope", "mirror", "radial", "spectrogram", "sun"].map((v) => ({ name: `viz-${v}-160x48`, cols: 160, rows: 48, before: [["viz", v], ["fullscreen"]] })),
  ...["waves", "mirror", "sun"].map((v) => ({ name: `viz-${v}-panel-160x48`, cols: 160, rows: 48, before: [["viz", v]] })),
  // Terminal profiles and color depths (odd/tasks/terminal-profiles.md).
  { name: "xterm-16-160x48", cols: 160, rows: 48, terminal: "xterm", termName: "xterm", extra: { COLORTERM: "" } },
  { name: "xterm-256-160x48", cols: 160, rows: 48, terminal: "xterm", termName: "xterm-256color", extra: { COLORTERM: "" } },
  { name: "apple-256-160x48", cols: 160, rows: 48, terminal: "xterm", termName: "xterm-256color", extra: { COLORTERM: "", YTM_TERMINAL: "apple" } },
  { name: "ptyxis-160x48", cols: 160, rows: 48, terminal: "ptyxis" },
  // Nerd glyphs: every frame's right border must stay in its column (the 2-cell glyph shift).
  { name: "nerd-ghostty-160x48", cols: 160, rows: 48, before: [["config", "set", "icons", "nerd"]] },
  { name: "nerd-ptyxis-160x48", cols: 160, rows: 48, terminal: "ptyxis", before: [["config", "set", "icons", "nerd"]] },
  { name: "ptyxis-56x28", cols: 56, rows: 28, terminal: "ptyxis" },
  { name: "ptyxis-256-160x48", cols: 160, rows: 48, terminal: "ptyxis", extra: { YTM_COLORS: "256" } },
  { name: "ptyxis-16-160x48", cols: 160, rows: 48, terminal: "ptyxis", extra: { YTM_COLORS: "16" } },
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
  build()
  ytm("daemon", "--detach")
  ytm("play", "daft punk get lucky")
  await sleep(3000)
  for (const s of SHOTS) {
    if (only.length && !only.includes(s.name)) continue
    await ghosttyShot({
      cmd: s.cmd ?? [process.execPath, main],
      terminal: s.terminal,
      termName: s.termName,
      cols: s.cols,
      rows: s.rows,
      env: { ...env, ...(s.lang ? { YTM_LANG: s.lang } : {}), ...s.extra, YTM_MARKS: join(out, `${s.name}.marks.json`) },
      out: join(out, `${s.name}.png`),
      waitMs: s.name.startsWith("gallery") ? 60_000 : 8000,
      before: s.before ? async () => void s.before!.forEach((a) => ytm(...a)) : undefined,
    })
    compose(s, join(out, `${s.name}.png`))
    console.log("captured", s.name)
  }
} finally {
  await cleanup()
}
// Images survive resizes, theme changes and a long session (the owner's empty squares).
if (!only.length || only.includes("images")) {
  const check = spawnSync(process.execPath, [join(ROOT, "scripts", "resize-ghostty.ts"), join(out, "resize")], { stdio: "inherit" })
  if (check.status !== 0) process.exit(1)
}
process.exit(0)
