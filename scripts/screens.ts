/**
 * Visual QA: runs the real app (its own daemon, volume 0) on a fake 24-bit terminal, captures its
 * ANSI output at each screen, then renders each capture in xterm.js under Playwright's
 * chrome-headless-shell and saves a PNG. Usage: node scripts/screens.ts <out-dir>
 */
import { EventEmitter } from "node:events"
import { spawn, spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { runApp } from "tui"
import { createYtm } from "../src/app.ts"
import { isolate, sleep, waitFor } from "../test/helpers.ts"

const out = resolve(process.argv[2] ?? "screens")
mkdirSync(out, { recursive: true })
const env = isolate("screens")

class FakeOutput extends EventEmitter {
  isTTY = true
  columns = 160
  rows = 48
  chunks: Buffer[] = []
  write(bytes: Uint8Array | string): boolean {
    this.chunks.push(Buffer.from(bytes))
    return true
  }
}
class FakeInput extends EventEmitter {
  isTTY = false
  resume(): void {}
  pause(): void {}
}

const output = new FakeOutput()
const input = new FakeInput()
const ytm = createYtm()
const app = runApp({ ...ytm.options, output, input, colors: "truecolor" })
const sizes: Record<string, [number, number]> = {}
const regionsOf: Record<string, { id: string; x: number; y: number; w: number; h: number; open?: boolean }[]> = {}

async function size(columns: number, rows: number): Promise<void> {
  output.columns = columns
  output.rows = rows
  output.emit("resize")
  await sleep(300)
}

/** A full repaint (a resize to the same size), saved as the screen's ANSI. */
async function capture(name: string): Promise<void> {
  const mark = output.chunks.length
  output.emit("resize")
  app.settle()
  await sleep(150)
  writeFileSync(join(out, `${name}.ans`), Buffer.concat(output.chunks.slice(mark)))
  sizes[name] = [output.columns, output.rows]
  regionsOf[name] = ytm.debug.regions().filter((r) => r.framed)
  console.log("captured", name)
}

const press = (key: string) => {
  app.press(key)
}

/** The screen row of the search result `i` (its title), from what the app drew last. */
async function rowOfResult(i: number): Promise<number | null> {
  const t = ytm.state.search.results[i]
  if (!t) return null
  const lines = app.screen?.() as string[] | undefined
  if (!lines) return null
  const k = lines.findIndex((l, y) => y > 0 && l.includes(t.title.slice(0, 12)))
  return k >= 0 ? k : null
}

const ready = () => waitFor(() => ytm.state.connected && !ytm.state.home.loading, 20_000, "home")

try {
  await ready()
  const client = await ytm.client()
  // The EQ curve of the mockup (this daemon's state is read-only: nothing is saved).
  await client.call("eq.set", { preset: "Electronic" })
  // Auto palette off: each capture keeps the palette it's named after.
  press("A")
  press("/")
  app.type("daft punk get lucky")
  press("enter")
  await waitFor(() => ytm.state.search.results.length > 0, 15_000, "results")
  press("down")
  press("enter")
  await waitFor(() => ytm.state.remote.playing, 20_000, "playing")
  await waitFor(() => ytm.state.queue.length > 1 && ytm.state.library.loaded, 20_000, "queue and library")
  press("up")
  await sleep(6000)
  await capture("search-classic-160x48")
  press("1")
  await sleep(1500)
  press("down")
  press("down")
  await capture("home-classic-160x48")
  press("3")
  await sleep(800)
  press("down")
  await capture("library-classic-160x48")
  press("4")
  await sleep(800)
  await capture("queue-classic-160x48")
  // Now Playing with Plasma, as in the mockup.
  ytm.state.mode = 2
  press("5")
  await sleep(2500)
  await capture("now-classic-160x48")
  for (const name of ["amber", "ice", "album"]) {
    press("s")
    await sleep(name === "album" ? 3500 : 2000)
    await capture(`now-${name}-160x48`)
  }
  // An agent's mood (past the manual lock with the test clock): its indicators, here in lit-white.
  await client.call("debug.advance", { ms: 21 * 60_000 })
  await client.call("mood.set", { mood: "debugging", reason: "tests failing", source: "agent" })
  await sleep(2500)
  await capture("now-album-agent-160x48")
  press("s")
  ytm.state.mode = 0
  await sleep(1800)

  // ── Responsive (docs/screens/responsive/): every size class, playing, Classic ──
  mkdirSync(join(out, "responsive"), { recursive: true })
  press("2")
  const R: [number, number, string][] = [
    [160, 48, "large"],
    [150, 30, "medium"],
    [120, 30, "medium"],
    [120, 24, "medium"],
    [89, 24, "medium"],
    [81, 22, "small"],
    [60, 20, "small"],
    [50, 12, "small"],
    [49, 8, "mini"],
    [36, 5, "mini"],
    [35, 4, "micro"],
    [40, 2, "micro"],
    [30, 1, "micro"],
    [20, 1, "micro"],
    [19, 1, "nano"],
    [12, 1, "nano"],
    [11, 1, "too-small"],
  ]
  for (const [w, h, name] of R) {
    await size(w, h)
    await sleep(900)
    await capture(`responsive/${name}-${w}x${h}`)
  }
  // The window manager: Browser + Visualization at 81×22, the Visualization maximized, Main + EQ +
  // Browser at 120×30, all on at 160×48.
  await size(81, 22)
  press("alt+v")
  await sleep(1200)
  await capture("responsive/wm-browser-vis-81x22")
  press("f")
  await sleep(1200)
  await capture("responsive/wm-vis-full-81x22")
  press("f")
  press("alt+v")
  await size(120, 30)
  press("alt+g")
  press("alt+v")
  await sleep(1200)
  await capture("responsive/wm-main-eq-browser-120x30")
  press("alt+g")
  press("alt+v")
  await size(160, 48)
  await sleep(1200)
  await capture("responsive/wm-all-160x48")
  // The context menu over a song row, at 160×48 and 81×22.
  for (const [w, h] of [[160, 48], [81, 22]] as const) {
    await size(w, h)
    press("2")
    await sleep(600)
    const rows = ytm.debug.regions()
    void rows
    const y = (await rowOfResult(2)) ?? 10
    const x = w > 100 ? 90 : 20
    input.emit("data", Buffer.from(`\x1b[<2;${x + 1};${y + 1}M\x1b[<2;${x + 1};${y + 1}m`))
    await sleep(400)
    await capture(`responsive/menu-${w}x${h}`)
    press("escape")
  }
  // A toast after queueing (the Q-marker and the flash's end state) at 81×22.
  await size(81, 22)
  press("down")
  press("down")
  press("a")
  await sleep(300)
  await capture("responsive/queued-81x22")
  writeFileSync(join(out, "sizes.json"), JSON.stringify(sizes, null, 2))
} finally {
  ytm.dispose()
  app.stop()
  await env.cleanup()
}

// ── Render each capture with xterm.js in chrome-headless-shell ────────────────
const require = createRequire(import.meta.url)
const { chromium } = await import("playwright-core")
const shells = readdirSync(join(homedir(), ".cache", "ms-playwright")).filter((d) => d.startsWith("chromium_headless_shell")).sort()
const shell = join(homedir(), ".cache", "ms-playwright", shells[shells.length - 1]!, "chrome-headless-shell-linux64", "chrome-headless-shell")
const xtermJs = readFileSync(require.resolve("@xterm/xterm/lib/xterm.js"), "utf8")
const xtermCss = readFileSync(require.resolve("@xterm/xterm/css/xterm.css"), "utf8")
const browser = await chromium.launch({ executablePath: shell, args: ["--font-render-hinting=none"] })
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 })
  for (const [name, [columns, rows]] of Object.entries(sizes)) {
    const data = readFileSync(join(out, `${name}.ans`)).toString("base64")
    await page.setContent(`<!doctype html><html><head><style>${xtermCss} body{margin:0;background:#0E0E10} #t{display:inline-block;padding:8px}</style></head><body><div id="t"></div><script>${xtermJs}</script></body></html>`)
    await page.evaluate(
      async ({ data, columns, rows }) => {
        const T = (window as any).Terminal
        const term = new T({
          cols: columns,
          rows,
          fontFamily: "'DejaVu Sans Mono', monospace",
          fontSize: 14,
          lineHeight: 1,
          // Box drawing from the font, as in a real terminal (the owner's), not xterm.js's own glyphs.
          customGlyphs: false,
          allowProposedApi: true,
          theme: { background: "#0E0E10", foreground: "#EDEDF0", cursor: "#0E0E10" },
        })
        term.open(document.getElementById("t"))
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
        await new Promise<void>((r) => term.write("\x1b[?1049h\x1b[0m\x1b[H\x1b[2J", () => term.write(bytes, () => r())))
      },
      { data, columns, rows },
    )
    await sleep(200)
    await (await page.$("#t"))!.screenshot({ path: join(out, `${name}.png`) })
    console.log("png", name)
  }
} finally {
  await browser.close()
}

// ── A real terminal: xterm under Xvfb, its own font glyphs; every window corner cropped and zoomed ──
const REAL = ["responsive/large-160x48", "responsive/medium-120x30", "responsive/small-81x22"]
if (spawnSync("which", ["Xvfb", "xterm", "xwininfo", "ffmpeg"]).status === 0) {
  const display = ":77"
  const xvfb = spawn("Xvfb", [display, "-screen", "0", "2560x1440x24", "-nolisten", "tcp"], { stdio: "ignore" })
  try {
    await sleep(800)
    for (const name of REAL) {
      if (!sizes[name]) continue
      const [cols, rows] = sizes[name]!
      const ans = join(out, `${name}.ans`)
      const title = `ytm-${cols}x${rows}`
      const term = spawn(
        "xterm",
        ["-display", display, "-T", title, "-geometry", `${cols}x${rows}+0+0`, "-fa", "DejaVu Sans Mono", "-fs", "10", "-bg", "#0E0E10", "-fg", "#EDEDF0", "-b", "0", "-bw", "0", "-xrm", "XTerm*directColor: true", "-xrm", "XTerm*cursorColor: #0E0E10", "-e", "sh", "-c", `printf '\\033[?1049h\\033[?25l\\033[H\\033[2J'; cat '${ans}'; sleep 6`],
        { stdio: "ignore" },
      )
      await sleep(2500)
      const info = spawnSync("xwininfo", ["-display", display, "-name", title], { encoding: "utf8" }).stdout
      const num = (k: string) => Number(info.match(new RegExp(`${k}:\\s+(-?\\d+)`))?.[1] ?? 0)
      const [X, Y, W, H] = [num("Absolute upper-left X"), num("Absolute upper-left Y"), num("Width"), num("Height")]
      const png = join(out, `${name}-xterm.png`)
      spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "x11grab", "-video_size", `${W}x${H}`, "-i", `${display}+${X},${Y}`, "-frames:v", "1", png])
      term.kill()
      // Each framed window's four corners, 3×2 cells around each, zoomed 6×, a row per window.
      const cw = W / cols
      const ch = H / rows
      const crops: string[] = []
      const rowsOut: string[] = []
      let k = 0
      for (const r of regionsOf[name] ?? []) {
        const corners = [
          [r.x, r.y],
          [r.x + r.w - 1, r.y],
          [r.x, r.y + r.h - 1],
          [r.x + r.w - 1, r.y + r.h - 1],
        ]
        const labels: string[] = []
        for (const [cx, cy] of corners) {
          const x0 = Math.max(0, Math.round((cx! - 1) * cw))
          const y0 = Math.max(0, Math.round((cy! - 1) * ch))
          const label = `c${k++}`
          crops.push(`[0:v]crop=${Math.round(3 * cw)}:${Math.round(3 * ch)}:${x0}:${y0},scale=iw*6:ih*6:flags=neighbor,pad=iw+8:ih+8:4:4:color=0x444444[${label}]`)
          labels.push(`[${label}]`)
        }
        const row = `r${rowsOut.length}`
        crops.push(`${labels.join("")}hstack=inputs=4[${row}]`)
        rowsOut.push(`[${row}]`)
      }
      if (rowsOut.length) {
        const graph = [...crops, rowsOut.length > 1 ? `${rowsOut.join("")}vstack=inputs=${rowsOut.length}[out]` : `${rowsOut[0]}copy[out]`].join(";")
        spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-i", png, "-filter_complex", graph, "-map", "[out]", "-frames:v", "1", join(out, `${name}-xterm-corners.png`)])
      }
      console.log("xterm", name, `${W}x${H}`, (regionsOf[name] ?? []).map((r) => r.id).join(","))
    }
  } finally {
    xvfb.kill()
  }
}
process.exit(0)
