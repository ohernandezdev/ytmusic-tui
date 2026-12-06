/**
 * `ytm fonts install` (DESIGN.md §18, Settings › Icons): the Nerd Font *symbols* (icons only,
 * about 1 MB), which fontconfig uses as a fallback for the icons in any monospace font. Installed
 * under $XDG_DATA_HOME/fonts/ytm-nerd-symbols, then `fc-cache`.
 */
import { execFile } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"

const run = promisify(execFile)
export const NERD_SYMBOLS_URL = "https://github.com/ryanoasis/nerd-fonts/releases/latest/download/NerdFontsSymbolsOnly.tar.xz"

export function fontsDir(): string {
  return join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "fonts", "ytm-nerd-symbols")
}

/** Downloads, extracts and registers the symbols font; the directory it went to. */
export async function installNerdSymbols(url = NERD_SYMBOLS_URL): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) })
  if (!response.ok) throw new Error(`download failed: HTTP ${response.status}`)
  const work = mkdtempSync(join(tmpdir(), "ytm-fonts-"))
  try {
    const archive = join(work, "symbols.tar.xz")
    writeFileSync(archive, Buffer.from(await response.arrayBuffer()))
    await run("tar", ["-xJf", archive, "-C", work])
    const fonts = readdirSync(work).filter((f) => /\.(ttf|otf)$/i.test(f))
    if (!fonts.length) throw new Error("no font in the archive")
    const dir = fontsDir()
    mkdirSync(dir, { recursive: true })
    for (const f of fonts) renameSync(join(work, f), join(dir, f))
    await run("fc-cache", ["-f", dir]).catch(() => undefined)
    return dir
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
