/**
 * `npm run shots:ghostty [out-dir] [name…]`: demo-mode screens in a real Ghostty (headless Xvfb,
 * software GL), the way the owner's terminal draws them: kitty images (covers, thumbnails, icons),
 * box drawing. One isolated daemon (temp XDG dirs, volume 0, audio from a local HTTP server so no
 * YouTube stream is needed); one Ghostty window per shot. Every process it starts is killed.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process"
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
  /** UI actions relayed to the open player after `before` (the `?` overlay has no CLI of its own). */
  ui?: string[]
  /**
   * Commands run without blocking this process (the local audio server lives here): a mood
   * measures its songs from it, and `before`'s synchronous runs would stall those measurements.
   */
  live?: string[][]
  /** Keys pressed in the window after the rest (xdotool names). */
  keys?: string[]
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
// The first is the default (Ámbar on Midnight since 2026-12-07): the plain np-* shots.
const THEMES: [string, string, string][] = [
  ["amber", "midnight", "amber-midnight"],
  ["neon", "midnight", "neon-midnight"],
  ["cyan", "deepBlue", "cyan-deepblue"],
  ["magenta", "plum", "magenta-plum"],
  ["amber", "graphite", "amber-graphite"],
  ["red", "black", "red-black"],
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
  { name: "gallery-2-160x60", cols: 160, rows: 60, cmd: [process.execPath, main, "dev", "components", "--page", "2"] },
  { name: "gallery-3-160x60", cols: 160, rows: 60, cmd: [process.execPath, main, "dev", "components", "--page", "3"] },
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
  // QA round 2 fixes that show (docs/qa-round/known-bugs.md). The toasts come from panel toggles
  // (a CLI queue add shows none in the player).
  { name: "kb-eq-160x48", cols: 160, rows: 48, before: [["panel", "eq", "on"], ["eq", "Dance"]] },
  { name: "kb-album-page-160x48", cols: 160, rows: 48, before: [["album", "random access memories", "--show"]] },
  { name: "kb-artist-page-160x48", cols: 160, rows: 48, before: [["artist", "Daft Punk", "--show"]] },
  { name: "kb-mobile-queue-56x28", cols: 56, rows: 28, before: [["panel", "queue", "on"]] },
  { name: "kb-toast-128x40", cols: 128, rows: 40, before: [["panel", "eq", "on"]] },
  { name: "kb-toast-96x30", cols: 96, rows: 30, before: [["panel", "sidebar", "on"]] },
  { name: "kb-toast-56x28", cols: 56, rows: 28, before: [["panel", "hints", "on"]] },
  { name: "kb-keys-160x48", cols: 160, rows: 48, ui: ["help"] },
  { name: "kb-agent-refused-160x48", cols: 160, rows: 48, before: [["next", "--agent"]] },
  // The DJ row shows once an agent acted; the mood (with its reason) plays at once.
  { name: "kb-mood-reason-160x48", cols: 160, rows: 48, live: [["mood", "workout", "--agent", "--user-asked", "--reason", "a long refactor, keep the energy up"]] },
  { name: "kb-cover-ptyxis-96x30", cols: 96, rows: 30, terminal: "ptyxis" },
  // QA round 3 UI fixes (docs/qa-round/r3-fix-ui.md).
  { name: "r3-settings-160x48", cols: 160, rows: 48, before: [["settings"]], keys: ["Right", "End"] },
  { name: "r3-settings-81x22", cols: 81, rows: 22, before: [["settings"]], keys: ["Right", "End"] },
  { name: "r3-settings-en-56x28", cols: 56, rows: 28, lang: "en", before: [["settings"]] },
  { name: "r3-mini-40x10", cols: 40, rows: 10 },
  { name: "r3-windows-menu-160x48", cols: 160, rows: 48, ui: ["windows"], keys: ["Down"] },
  { name: "r3-help-160x48", cols: 160, rows: 48, ui: ["help"] },
  { name: "r3-toast-terrain-160x48", cols: 160, rows: 48, before: [["panel", "queue", "off"]] },
  { name: "r3-tablet-81x22", cols: 81, rows: 22 },
  { name: "r3-tablet-80x20", cols: 80, rows: 20 },
  { name: "r3-tablet-ptyxis-81x22", cols: 81, rows: 22, terminal: "ptyxis" },
  { name: "r3-mobile-56x18", cols: 56, rows: 18 },
  { name: "r3-mobile-56x14", cols: 56, rows: 14 },
  { name: "r3-laptop-128x40", cols: 128, rows: 40 },
  { name: "r3-desktop-250x80", cols: 250, rows: 80 },
  { name: "r3-new-playlist-160x48", cols: 160, rows: 48, ui: ["playlist.new"], keys: ["R", "o", "a", "d", "space", "t", "r", "i", "p"] },
  { name: "r3-playlist-picker-160x48", cols: 160, rows: 48, keys: ["P"] },
  { name: "r3-quit-menu-160x48", cols: 160, rows: 48, keys: ["q"] },
  { name: "r3-new-playlist-56x28", cols: 56, rows: 28, ui: ["playlist.new"], keys: ["R", "o", "a", "d"] },
  { name: "r3-new-playlist-81x22", cols: 81, rows: 22, ui: ["playlist.new"] },
  { name: "r3-arcade-56x28", cols: 56, rows: 28, ui: ["arcade"], extra: { YTM_ARCADE_AUTOPLAY: "1" } },
  { name: "r3-arcade-160x48", cols: 160, rows: 48, ui: ["arcade"], extra: { YTM_ARCADE_AUTOPLAY: "1" } },
  // Arcade's big digits 0–9 in each look (odd/tasks/arcade-digits.md): kitty images, then cells.
  { name: "arcade-digits-ghostty-120x33", cols: 120, rows: 33, cmd: [process.execPath, main, "dev", "arcade-digits"] },
  { name: "arcade-digits-ptyxis-120x33", cols: 120, rows: 33, terminal: "ptyxis", cmd: [process.execPath, main, "dev", "arcade-digits"] },
  { name: "r3-viz-tabs-160x48", cols: 160, rows: 48, before: [["viz", "waves"]] },
  { name: "r3-viz-terrain-250x80", cols: 250, rows: 80, before: [["viz", "terrain"], ["fullscreen"]] },
  { name: "r3-viz-spectrogram-160x48", cols: 160, rows: 48, before: [["viz", "spectrogram"], ["fullscreen"]] },
  { name: "r3-viz-waves-160x48", cols: 160, rows: 48, before: [["viz", "waves"], ["fullscreen"]] },
  // QA r3 Now Playing M7: the next player opens on paused music (the shots after it stay paused).
  { name: "r3-pause-40x10", cols: 40, rows: 10, before: [["pause"]] },
  { name: "r3-paused-open-160x48", cols: 160, rows: 48 },
  // QA round 3 core fixes (docs/qa-round/r3-fix-core.md): one queue numbering (▶ 1, then 2), the
  // remove-playing toast's key, Settings › DJ's agent undo (off with no agent change).
  { name: "r3c-queue-160x48", cols: 160, rows: 48, before: [["queue", "add", "tycho awake"], ["view", "queue"]] },
  { name: "r3c-search-q-160x48", cols: 160, rows: 48, before: [["queue", "add", "tycho awake"], ["view", "search"]], keys: ["t", "y", "c", "h", "o", "space", "a", "w", "a", "k", "e", "Return"] },
  { name: "r3c-mini-40x10", cols: 40, rows: 10 },
  { name: "r3c-remove-again-160x48", cols: 160, rows: 48, before: [["view", "queue"]], keys: ["Tab", "Up", "Delete"] },
  { name: "r3c-settings-dj-160x48", cols: 160, rows: 48, before: [["settings"]], keys: ["Down", "Down", "Down", "Down", "Down", "Right"] },
  { name: "r3c-settings-dj-agent-160x48", cols: 160, rows: 48, before: [["queue", "add", "kerala", "--agent", "--user-asked", "--reason", "calm"], ["settings"]], keys: ["Down", "Down", "Down", "Down", "Down", "Right"] },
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
      keys: s.keys,
      before:
        s.before || s.ui || s.live
          ? async () => {
              for (const a of s.before ?? []) ytm(...a)
              for (const a of s.live ?? []) await new Promise((done) => spawn(process.execPath, [main, ...a], { env, stdio: "ignore" }).on("close", done))
              if (s.ui?.length) {
                // The shot's daemon, by its runtime dir (this process doesn't run in the demo env).
                process.env.YTM_RUNTIME_DIR = env.YTM_RUNTIME_DIR
                const { Client } = await import("../src/client.ts")
                const c = await Client.connect(false)
                for (const action of s.ui) await c.call("ui.do", { action, args: {} })
                c.close()
              }
            }
          : undefined,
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
