/**
 * Visual QA: runs the real app (its own daemon, volume 0) on a fake 24-bit terminal, captures its
 * ANSI output at each screen, then renders each capture in xterm.js under Playwright's
 * chrome-headless-shell and saves a PNG. Usage: node scripts/screens.ts <out-dir>
 */
import { EventEmitter } from "node:events"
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
  console.log("captured", name)
}

const press = (key: string) => {
  app.press(key)
}

/** Picks a palette by index with `c` (Album 0, Synthwave 2). */
async function palette(index: number): Promise<void> {
  while (ytm.state.palette !== index) press("c")
  await sleep(900)
}

try {
  await waitFor(() => ytm.state.connected && !ytm.state.home.loading, 20_000, "home")
  // Auto off: the palette must stay the one each capture is named after.
  press("A")
  await sleep(5000)
  await capture("home-160x48")
  press("/")
  app.type("Daft Punk Get Lucky")
  press("enter")
  await waitFor(() => ytm.state.search.results.length > 0, 15_000, "results")
  await sleep(500)
  await capture("search-160x48")
  press("3")
  await waitFor(() => ytm.state.library.loaded, 20_000, "library")
  await sleep(4000)
  await capture("library-160x48")
  press("right")
  press("enter")
  await waitFor(() => ytm.state.playlist?.data, 20_000, "playlist")
  await sleep(3000)
  await capture("playlist-160x48")
  press("escape")
  press("2")
  press("enter")
  await waitFor(() => ytm.state.remote.playing, 20_000, "playing")
  await sleep(4000)
  press("4")
  await sleep(500)
  await capture("queue-160x48")
  press("5")
  await sleep(2500)
  await capture("now-160x48")

  // Visualizers: each mode in Album and Synthwave, in Now Playing and fullscreen.
  for (const paletteName of ["album", "synthwave"]) {
    await palette(paletteName === "album" ? 0 : 2)
    for (let m = 0; m < 3; m++) {
      while (ytm.state.mode !== m) press("v")
      const mode = ["bars", "scope", "plasma"][m]
      await sleep(1200)
      await capture(`vis-${mode}-${paletteName}-now-160x48`)
      press("f")
      await sleep(1200)
      await capture(`vis-${mode}-${paletteName}-full-160x48`)
      await sleep(4200)
      await capture(`vis-${mode}-${paletteName}-full-noverlay-160x48`)
      press("f")
    }
  }
  while (ytm.state.mode !== 0) press("v")
  await palette(0)

  await size(80, 24)
  for (const [key, name] of [["1", "home"], ["2", "search"], ["3", "library"]] as const) {
    press(key)
    await sleep(1500)
    await capture(`${name}-80x24`)
  }
  press("right")
  press("enter")
  await waitFor(() => ytm.state.playlist?.data, 20_000, "playlist")
  await sleep(2500)
  await capture("playlist-80x24")
  press("escape")
  press("4")
  await sleep(500)
  await capture("queue-80x24")
  press("5")
  await sleep(1500)
  await capture("now-80x24")
  await size(60, 20)
  await capture("too-small-60x20")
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
          customGlyphs: true,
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
process.exit(0)
