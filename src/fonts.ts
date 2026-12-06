/**
 * `ytm fonts install` (DESIGN.md §18, Settings › Icons): the Nerd Font *symbols* (icons only,
 * about 1 MB), which fontconfig uses as a fallback for the icons in any monospace font. Installed
 * under $XDG_DATA_HOME/fonts/ytm-nerd-symbols, then `fc-cache`.
 */
import { execFile, execFileSync } from "node:child_process"
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { promisify } from "node:util"

const run = promisify(execFile)
export const NERD_SYMBOLS_URL = "https://github.com/ryanoasis/nerd-fonts/releases/latest/download/NerdFontsSymbolsOnly.tar.xz"

export function fontsDir(): string {
  return join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "fonts", "ytm-nerd-symbols")
}

/** The family fontconfig reports for the symbols font. */
export const NERD_FAMILY = "Symbols Nerd Font"

/** Whether fontconfig has a Nerd symbols font (installed by ytm or by the user). */
export function nerdFontInstalled(env: NodeJS.ProcessEnv = process.env): boolean {
  // Tests pin the answer (the machine's fonts must not decide them).
  if (env.YTM_NERD_FONT === "0" || env.YTM_NERD_FONT === "1") return env.YTM_NERD_FONT === "1"
  try {
    return execFileSync("fc-list", [":", "family"], { env, encoding: "utf8", timeout: 5000 }).includes(NERD_FAMILY)
  } catch {
    return false
  }
}

/** Moves a file, copying when the two paths are on different filesystems (EXDEV). */
function move(from: string, to: string): void {
  try {
    renameSync(from, to)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error
    copyFileSync(from, to)
    rmSync(from, { force: true })
  }
}

/** Downloads, extracts and registers the symbols font; the directory it went to. */
export async function installNerdSymbols(url = process.env.YTM_NERD_URL || NERD_SYMBOLS_URL): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) })
  if (!response.ok) throw new Error(`download failed: HTTP ${response.status}`)
  const dir = fontsDir()
  // The work dir beside the destination (the same filesystem: /tmp is often tmpfs).
  mkdirSync(dirname(dir), { recursive: true })
  const work = mkdtempSync(join(dirname(dir), ".ytm-fonts-"))
  try {
    const archive = join(work, "symbols.tar.xz")
    writeFileSync(archive, Buffer.from(await response.arrayBuffer()))
    await run("tar", ["-xJf", archive, "-C", work])
    const fonts = readdirSync(work).filter((f) => /\.(ttf|otf)$/i.test(f))
    if (!fonts.length) throw new Error("no font in the archive")
    mkdirSync(dir, { recursive: true })
    for (const f of fonts) move(join(work, f), join(dir, f))
    await run("fc-cache", ["-f", dir]).catch(() => undefined)
    if (!nerdFontInstalled()) throw new Error(`fontconfig doesn't list ${NERD_FAMILY} after installing it in ${dir}`)
    return dir
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
