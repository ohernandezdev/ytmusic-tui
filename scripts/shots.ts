/**
 * Screenshots of the real TUI in demo mode (YTM_DEMO=1, its own daemon, volume 0), at the §8 sizes,
 * rendered with xterm.js in chrome-headless-shell. Usage:
 *   node scripts/shots.ts <out-dir> [name ...]     (names: see SHOTS below; none = all)
 * Also writes <name>.txt (the screen as text) for review without images.
 */
import { EventEmitter } from "node:events"
import { mkdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { runApp } from "tui"
import { isolate, sleep, waitFor } from "../test/helpers.ts"
import { renderPngs, type Shot } from "./ansi-png.ts"

process.env.YTM_DEMO = "1"
process.env.YTM_LANG = "es"
const out = resolve(process.argv[2] ?? "shots")
const only = process.argv.slice(3)
mkdirSync(out, { recursive: true })
const env = isolate("shots")
process.env.YTM_LANG = "es"
const { createYtm } = await import("../src/tui/app.ts")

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
  setRawMode(): void {}
}

const output = new FakeOutput()
const input = new FakeInput()
const ytm = createYtm()
const app = runApp({ ...ytm.options, output: output as never, input: input as never, colors: "truecolor" })
const shots: Shot[] = []

async function size(columns: number, rows: number): Promise<void> {
  output.columns = columns
  output.rows = rows
  output.emit("resize")
  await sleep(250)
}

async function capture(name: string): Promise<void> {
  if (only.length && !only.includes(name)) return
  const mark = output.chunks.length
  output.emit("resize")
  await sleep(200)
  const ansi = Buffer.concat(output.chunks.slice(mark))
  writeFileSync(join(out, `${name}.ans`), ansi)
  const cv = ytm.debug.canvas
  const lines: string[] = []
  for (let y = 0; y < cv.rows; y++) {
    let l = ""
    for (let x = 0; x < cv.cols; x++) {
      const c = cv.ch[y * cv.cols + x]!
      l += c === -2 ? "" : c === -1 ? (cv.clusters.get(y * cv.cols + x) ?? " ") : c <= 0 ? " " : String.fromCodePoint(c)
    }
    lines.push(l.trimEnd())
  }
  writeFileSync(join(out, `${name}.txt`), lines.join("\n") + "\n")
  shots.push({ ansi, cols: output.columns, rows: output.rows, out: join(out, `${name}.png`) })
  console.log("captured", name, `${output.columns}×${output.rows}`)
}

const key = (k: string) => app.press(k)

try {
  await waitFor(() => ytm.state.connected && !ytm.state.home.loading, 30_000, "home")
  await ytm.run("play", { query: "daft punk get lucky" })
  await waitFor(() => ytm.state.remote.playing, 30_000, "playing")
  await waitFor(() => ytm.state.queue.length > 5, 30_000, "the automix")
  await ytm.run("queue.add", { query: "tycho awake" })
  await ytm.run("view", { name: "home" })
  key("escape")
  await sleep(4000)
  await size(160, 48)
  await capture("desktop-home-160x48")
  await ytm.run("viz", { mode: "spectrum" })
  await sleep(800)
  await capture("desktop-spectrum-160x48")
  await ytm.run("viz", { mode: "scope" })
  await sleep(800)
  await capture("desktop-scope-160x48")
  await ytm.run("viz", { mode: "waves" })
  await sleep(800)
  await capture("desktop-waves-160x48")
  await ytm.run("viz", { mode: "terrain" })
  await ytm.run("search", { query: "daft punk" })
  await waitFor(() => ytm.state.search.songs.length > 0, 20_000, "results")
  await sleep(1500)
  await capture("desktop-search-160x48")
  await ytm.run("view", { name: "library" })
  await sleep(2000)
  await capture("desktop-library-160x48")
  await ytm.run("open.artist", { name: "Daft Punk" })
  await waitFor(() => ytm.state.page && !ytm.state.page.loading, 20_000, "artist page")
  await sleep(1500)
  await capture("desktop-artist-160x48")
  await ytm.run("view", { name: "home" })
  key("?")
  await capture("desktop-help-160x48")
  key("escape")
  // The playing song's menu (Shift+F10 on the player).
  ytm.state.focus = "player"
  key("shift+f10")
  await sleep(200)
  await capture("desktop-menu-160x48")
  key("escape")
  await ytm.run("fullscreen", {})
  await sleep(600)
  await capture("desktop-fullscreen-160x48")
  await ytm.run("fullscreen", {})
  await size(150, 40)
  await capture("desktop-home-150x40")
  // §18 Settings, ES.
  await size(160, 48)
  await ytm.run("settings", {})
  await sleep(200)
  await capture("desktop-settings-160x48")
  await size(81, 22)
  await capture("tablet-settings-81x22")
  await ytm.run("settings", {})
  // §18 wide terminal.
  await size(250, 80)
  await sleep(600)
  await capture("desktop-home-250x80")
  await size(128, 40)
  await capture("laptop-home-128x40")
  await size(96, 30)
  await capture("tablet-now-96x30")
  await size(81, 22)
  await capture("tablet-now-81x22")
  await size(80, 20)
  await capture("tablet-now-80x20")
  await ytm.run("view", { name: "queue" })
  await size(96, 30)
  await capture("tablet-queue-96x30")
  await ytm.run("view", { name: "now" })
  await size(56, 28)
  await capture("mobile-now-56x28")
  await size(60, 10)
  await capture("mini-60x10")
  await size(50, 3)
  await capture("micro-50x3")
  await size(16, 1)
  await capture("nano-16x1")
  await size(160, 48)
  await ytm.run("lang", { lang: "en" })
  await sleep(500)
  await capture("desktop-home-en-160x48")
  await ytm.run("lang", { lang: "es" })
} finally {
  ytm.dispose()
  app.stop()
  await env.cleanup()
}
// §17 / §18 the icon gallery (`ytm dev components`), 160 wide.
{
  const { drawGallery, toAnsi } = await import("../src/ui/gallery.ts")
  const { Canvas } = await import("../src/ui/canvas.ts")
  const { derive, DEFAULT_ACCENT, MIDNIGHT } = await import("../src/ui/tokens.ts")
  const cv = new Canvas()
  const tk = derive(MIDNIGHT, DEFAULT_ACCENT)
  const h = drawGallery(cv, tk, "unicode", 160, 400, 0)
  const rows = Math.min(h + 3, 64)
  drawGallery(cv, tk, "unicode", 160, rows, 0)
  // Each line placed by the cursor, autowrap off: a line can't scroll the screen.
  const ansi = "\x1b[?7l" + toAnsi(cv).split("\n").map((l, i) => `\x1b[${i + 1};1H${l}`).join("")
  shots.push({ ansi, cols: 160, rows, out: join(out, "gallery-icons-160.png") })
}
await renderPngs(shots)
console.log("pngs", shots.length)
process.exit(0)
