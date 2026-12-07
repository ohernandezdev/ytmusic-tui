/**
 * A live xterm.js terminal (the engine of Orca's and VS Code's terminals) with addon-image (sixel)
 * in Playwright's chrome-headless-shell, running a command in a real PTY: for screenshots the way
 * those terminals draw ytm, and for input (keys, mouse motion) sent as the terminal would send it.
 *
 *   const t = await XtermJs.start({ cmd: ["node", "dist/main.js"], cols: 160, rows: 48, env })
 *   await t.idle(8000); await t.shot("a.png"); t.send("\x1b[<35;10;5M"); await t.close()
 *
 * The browser is always closed (0 processes left), the PTY's child killed.
 */
import { type ChildProcess, spawn } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import type { Browser, Page } from "playwright-core"

const RELAY = `
import os, pty, sys, select, struct, fcntl, termios, signal
cols, rows, cw, ch = (int(v) for v in sys.argv[1:5])
pid, fd = pty.fork()
if pid == 0:
    os.execvp(sys.argv[5], sys.argv[5:])
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, cols * cw, rows * ch))
os.kill(pid, signal.SIGWINCH)
stdin = sys.stdin.fileno()
try:
    while True:
        r, _, _ = select.select([fd, stdin], [], [])
        if fd in r:
            try:
                data = os.read(fd, 65536)
            except OSError:
                break
            if not data:
                break
            os.write(1, data)
        if stdin in r:
            data = os.read(stdin, 65536)
            if not data:
                break
            os.write(fd, data)
finally:
    try:
        os.kill(pid, signal.SIGTERM)
    except ProcessLookupError:
        pass
`

export interface XtermJsOptions {
  cmd: string[]
  cols: number
  rows: number
  env: Record<string, string | undefined>
  fontSize?: number
  /** CSS font-family (default DejaVu Sans Mono, Linux Orca's). */
  fontFamily?: string
  /** A font file loaded as that family first (e.g. SF Mono, macOS Orca's default). */
  fontFile?: string
  /** More fonts loaded, after fontFamily in the stack (Menlo behind SF Mono, as macOS falls back). */
  fallbacks?: { family: string; file: string }[]
  /** xterm.js draws box and block glyphs itself (default); false draws them from the font, as Terminal.app does. */
  customGlyphs?: boolean
  /** devicePixelRatio (2: a Retina Mac). */
  dpr?: number
}

export class XtermJs {
  private browser!: Browser
  private page!: Page
  private relay!: ChildProcess
  private dir = mkdtempSync(join(tmpdir(), "ytm-xtermjs-"))
  private queue: Buffer[] = []
  private writing = false
  private lastOutput = Date.now()
  /** Output held back from the reference terminal: an image block not closed yet. */
  private refHeld = ""
  /** Cell size in px, as xterm.js measured it. */
  cell = { w: 0, h: 0 }

  static async start(o: XtermJsOptions): Promise<XtermJs> {
    const t = new XtermJs()
    try {
      await t.open(o)
    } catch (error) {
      await t.close()
      throw error
    }
    return t
  }

  private async open(o: XtermJsOptions): Promise<void> {
    const require = createRequire(import.meta.url)
    const { chromium } = await import("playwright-core")
    const root = join(homedir(), ".cache", "ms-playwright")
    const shells = readdirSync(root).filter((d) => d.startsWith("chromium_headless_shell")).sort()
    const shell = join(root, shells[shells.length - 1]!, "chrome-headless-shell-linux64", "chrome-headless-shell")
    const xtermJs = readFileSync(require.resolve("@xterm/xterm/lib/xterm.js"), "utf8")
    const xtermCss = readFileSync(require.resolve("@xterm/xterm/css/xterm.css"), "utf8")
    const imageJs = readFileSync(require.resolve("@xterm/addon-image/lib/addon-image.js"), "utf8")
    this.browser = await chromium.launch({ executablePath: shell, args: ["--font-render-hinting=none"] })
    this.page = await this.browser.newPage({ deviceScaleFactor: o.dpr ?? 1, viewport: { width: 2600, height: 1600 } })
    await this.page.exposeFunction("ptyWrite", (data: string) => this.relay?.stdin?.write(Buffer.from(data, "binary")))
    const faces = [...(o.fontFile ? [{ family: o.fontFamily!, file: o.fontFile }] : []), ...(o.fallbacks ?? [])]
    const face = faces.map((f) => `@font-face{font-family:'${f.family}';src:url(data:font/otf;base64,${readFileSync(f.file).toString("base64")})}`).join("")
    await this.page.setContent(`<!doctype html><html><head><style>${face}${xtermCss} body{margin:0;background:#000} #t{display:inline-block}</style></head><body><div id="t"></div><script>${xtermJs}</script><script>${imageJs}</script></body></html>`)
    for (const f of faces) await this.page.evaluate((fam) => (document as any).fonts.load(`14px '${fam}'`), f.family)
    this.cell = await this.page.evaluate(
      ({ cols, rows, fontSize, fontFamily, customGlyphs }) => {
        const w = window as any
        const term = new w.Terminal({ cols, rows, fontFamily, fontSize, lineHeight: 1, customGlyphs, allowProposedApi: true, windowOptions: { getCellSizePixels: true, getWinSizePixels: true }, theme: { background: "#000000", cursor: "#000000" } })
        term.loadAddon(new w.ImageAddon.ImageAddon({ sixelSupport: true, iipSupport: true }))
        term.open(document.getElementById("t"))
        term.onData((d: string) => w.ptyWrite(d))
        term.onBinary((d: string) => w.ptyWrite(d))
        w.term = term
        // The reference: the same output without ytm's image blocks (ESC 7 … ESC 8 around sixel and
        // its erases), never shown: its text is what tui wrote, whatever the images did to it.
        w.ref = new w.Terminal({ cols, rows, allowProposedApi: true })
        const dims = term._core._renderService.dimensions.css.cell
        return { w: dims.width, h: dims.height }
      },
      { cols: o.cols, rows: o.rows, fontSize: o.fontSize ?? 14, fontFamily: o.fontFamily ? [o.fontFamily, ...(o.fallbacks ?? []).map((f) => f.family)].map((f) => `'${f}'`).join(", ") + ", monospace" : "'DejaVu Sans Mono', monospace", customGlyphs: o.customGlyphs ?? true },
    )
    const relay = join(this.dir, "relay.py")
    writeFileSync(relay, RELAY)
    this.relay = spawn("python3", [relay, String(o.cols), String(o.rows), String(Math.round(this.cell.w)), String(Math.round(this.cell.h)), ...o.cmd], { env: o.env as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "ignore"] })
    this.relay.stdout!.on("data", (b: Buffer) => {
      this.lastOutput = Date.now()
      this.queue.push(b)
      void this.pump()
    })
  }

  private async pump(): Promise<void> {
    if (this.writing) return
    this.writing = true
    try {
      while (this.queue.length) {
        const chunk = Buffer.concat(this.queue.splice(0))
        const data = chunk.toString("base64")
        const ref = Buffer.from(this.textOnly(chunk.toString("latin1")), "latin1").toString("base64")
        await this.page.evaluate(
          ([d, t]) =>
            Promise.all([
              new Promise<void>((r) => (window as any).term.write(Uint8Array.from(atob(d!), (c) => c.charCodeAt(0)), () => r())),
              new Promise<void>((r) => (window as any).ref.write(Uint8Array.from(atob(t!), (c) => c.charCodeAt(0)), () => r())),
            ]),
          [data, ref],
        )
      }
    } catch {
      // The page closed.
    } finally {
      this.writing = false
    }
  }

  /** The output minus ytm's image blocks (ESC 7 … ESC 8); an unfinished block waits for its end. */
  private textOnly(text: string): string {
    let s = this.refHeld + text
    this.refHeld = ""
    let out = ""
    for (;;) {
      const a = s.indexOf("\x1b7")
      if (a < 0) break
      const b = s.indexOf("\x1b8", a)
      if (b < 0) {
        this.refHeld = s.slice(a)
        s = s.slice(0, a)
        break
      }
      out += s.slice(0, a)
      s = s.slice(b + 2)
    }
    return out + s
  }

  /** What tui wrote, row by row (the reference terminal: no image or image erase touched it). */
  async intended(): Promise<string[]> {
    return this.page.evaluate(() => {
      const term = (window as any).ref
      const b = term.buffer.active
      const lines: string[] = []
      for (let y = 0; y < term.rows; y++) lines.push(b.getLine(b.viewportY + y)?.translateToString(true) ?? "")
      return lines
    })
  }

  /** Waits `ms`, then until the output has been quiet for `quiet` ms (at most `ms` more). */
  async idle(ms: number, quiet = 300): Promise<void> {
    await new Promise((r) => setTimeout(r, ms))
    const until = Date.now() + ms
    while (Date.now() < until && (Date.now() - this.lastOutput < quiet || this.queue.length || this.writing)) await new Promise((r) => setTimeout(r, 50))
  }

  /** Bytes to the program, as typed (keys, mouse reports). */
  send(data: string): void {
    this.relay.stdin!.write(data)
  }

  /** SGR mouse motion (no button) over cell x, y (0-based): what a hover sends. */
  hover(x: number, y: number): void {
    this.send(`\x1b[<35;${x + 1};${y + 1}M`)
  }

  async shot(out: string): Promise<void> {
    await this.pump()
    await new Promise((r) => setTimeout(r, 150))
    await (await this.page.$("#t .xterm-screen"))!.screenshot({ path: out })
  }

  /** The terminal's text, row by row. */
  async screen(): Promise<string[]> {
    return this.page.evaluate(() => {
      const term = (window as any).term
      const b = term.buffer.active
      const lines: string[] = []
      for (let y = 0; y < term.rows; y++) lines.push(b.getLine(b.viewportY + y)?.translateToString(true) ?? "")
      return lines
    })
  }

  async close(): Promise<void> {
    try {
      this.relay?.stdin?.end()
      this.relay?.kill("SIGTERM")
    } catch {
      // Gone.
    }
    await this.browser?.close().catch(() => undefined)
    rmSync(this.dir, { recursive: true, force: true })
  }
}
