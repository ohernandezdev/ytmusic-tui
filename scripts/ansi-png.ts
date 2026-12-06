/**
 * Renders ANSI captures to PNGs with xterm.js in Playwright's chrome-headless-shell (closed after).
 * Usage: node scripts/ansi-png.ts <file.ans> <cols> <rows> [out.png]
 * As a module: renderPngs([{ ansi, cols, rows, out }]).
 */
import { readdirSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { homedir } from "node:os"
import { join } from "node:path"

export interface Shot {
  ansi: Buffer | string
  cols: number
  rows: number
  out: string
}

export async function renderPngs(shots: Shot[], font = "'DejaVu Sans Mono', 'Noto Sans Symbols 2', monospace"): Promise<void> {
  const require = createRequire(import.meta.url)
  const { chromium } = await import("playwright-core")
  const root = join(homedir(), ".cache", "ms-playwright")
  const shells = readdirSync(root).filter((d) => d.startsWith("chromium_headless_shell")).sort()
  const shell = join(root, shells[shells.length - 1]!, "chrome-headless-shell-linux64", "chrome-headless-shell")
  const xtermJs = readFileSync(require.resolve("@xterm/xterm/lib/xterm.js"), "utf8")
  const xtermCss = readFileSync(require.resolve("@xterm/xterm/css/xterm.css"), "utf8")
  const browser = await chromium.launch({ executablePath: shell, args: ["--font-render-hinting=none"] })
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 })
    for (const s of shots) {
      const data = Buffer.from(s.ansi).toString("base64")
      await page.setContent(`<!doctype html><html><head><style>${xtermCss} body{margin:0;background:#000} #t{display:inline-block}</style></head><body><div id="t"></div><script>${xtermJs}</script></body></html>`)
      await page.evaluate(
        async ({ data, cols, rows, font }) => {
          const T = (window as any).Terminal
          const term = new T({ cols, rows, fontFamily: font, fontSize: 14, lineHeight: 1, customGlyphs: true, allowProposedApi: true, theme: { background: "#000000", cursor: "#000000" } })
          term.open(document.getElementById("t"))
          const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
          await new Promise<void>((r) => term.write("\x1b[?25l\x1b[0m\x1b[H\x1b[2J", () => term.write(bytes, () => r())))
        },
        { data, cols: s.cols, rows: s.rows, font },
      )
      await new Promise((r) => setTimeout(r, 150))
      await (await page.$("#t"))!.screenshot({ path: s.out })
    }
  } finally {
    await browser.close()
  }
}

if (import.meta.main) {
  const [file, cols, rows, out] = process.argv.slice(2)
  const ansi = readFileSync(file!).toString().replace(/\n/g, "\r\n")
  await renderPngs([{ ansi, cols: Number(cols), rows: Number(rows), out: out ?? file!.replace(/\.\w+$/, ".png") }])
}
