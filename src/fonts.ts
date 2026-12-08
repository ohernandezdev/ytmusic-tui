/**
 * `ytm fonts install` (DESIGN.md §18, Settings › Icons): the Nerd Font *symbols* (icons only,
 * about 1 MB), which the system uses as a fallback for the icons in any monospace font. Linux:
 * under $XDG_DATA_HOME/fonts/ytm-nerd-symbols, then `fc-cache`; macOS: straight into
 * ~/Library/Fonts, where CoreText finds it by itself (no fontconfig there, docs/PLATFORMS.md F1–F5).
 */
import { execFile, execFileSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { promisify } from "node:util"

const run = promisify(execFile)
export const NERD_SYMBOLS_URL = "https://github.com/ryanoasis/nerd-fonts/releases/latest/download/NerdFontsSymbolsOnly.tar.xz"

export function fontsDir(platform: string = process.platform): string {
  // macOS: the user's font folder itself (CoreText doesn't look in subfolders' names).
  if (platform === "darwin") return join(homedir(), "Library", "Fonts")
  return join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "fonts", "ytm-nerd-symbols")
}

/** The family fontconfig reports for the symbols font. */
export const NERD_FAMILY = "Symbols Nerd Font"

/** Terminals that ship the Nerd Font symbols built in (any OS): Ghostty, kitty, WezTerm. */
export function builtinNerd(env: NodeJS.ProcessEnv = process.env): boolean {
  const term = env.TERM ?? ""
  return term === "xterm-ghostty" || term === "xterm-kitty" || /^(ghostty|WezTerm)$/i.test(env.TERM_PROGRAM ?? "")
}

/**
 * Whether the Nerd glyphs keep to one cell here: built into the terminal (Ghostty, kitty, WezTerm
 * size them), or the *Mono* symbols font installed (the proportional one draws them 2 cells wide
 * and shifts everything after them on the row).
 */
export function nerdMonoAvailable(env: NodeJS.ProcessEnv = process.env, platform: string = process.platform): boolean {
  if (env.YTM_NERD_FONT === "0" || env.YTM_NERD_FONT === "1") return env.YTM_NERD_FONT === "1"
  if (builtinNerd(env)) return true
  if (platform === "darwin") return [fontsDir(platform), "/Library/Fonts"].some((d) => existsSync(d) && readdirSync(d).some((f) => /^SymbolsNerdFontMono/i.test(f)))
  if (platform === "win32") return false
  try {
    return execFileSync("fc-list", [":", "family"], { env, encoding: "utf8", timeout: 5000 }).includes(`${NERD_FAMILY} Mono`)
  } catch {
    return false
  }
}

/** Whether the icons can use the Nerd symbols here: built into the terminal, or installed. */
export function nerdFontInstalled(env: NodeJS.ProcessEnv = process.env, platform: string = process.platform): boolean {
  // Tests pin the answer (the machine's fonts must not decide them).
  if (env.YTM_NERD_FONT === "0" || env.YTM_NERD_FONT === "1") return env.YTM_NERD_FONT === "1"
  if (builtinNerd(env)) return true
  if (platform === "darwin") {
    // No fontconfig: the file in the user's or the system's font folder.
    return [fontsDir(platform), "/Library/Fonts"].some((d) => existsSync(d) && readdirSync(d).some((f) => /^SymbolsNerdFont/i.test(f)))
  }
  if (platform === "win32") return false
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
export async function installNerdSymbols(url = process.env.YTM_NERD_URL || NERD_SYMBOLS_URL, platform: string = process.platform): Promise<string> {
  // Windows: the console can't fall back to it (GDI, src/ui/glyphs.ts) and Windows Terminal 1.22+
  // draws the icons as images; ytm doesn't install fonts there.
  if (platform === "win32") throw new Error("not on Windows: the icons use Unicode symbols there, or images in Windows Terminal 1.22 and later")
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) })
  if (!response.ok) throw new Error(`download failed: HTTP ${response.status}`)
  const dir = fontsDir(platform)
  // The work dir beside the destination (the same filesystem: /tmp is often tmpfs).
  mkdirSync(dirname(dir), { recursive: true })
  const work = mkdtempSync(join(dirname(dir), ".ytm-fonts-"))
  try {
    const archive = join(work, "symbols.tar.xz")
    writeFileSync(archive, Buffer.from(await response.arrayBuffer()))
    await run("tar", ["-xJf", archive, "-C", work])
    // Only the Mono variant: its glyphs keep to one cell (the other draws them 2 cells wide).
    const all = readdirSync(work).filter((f) => /\.(ttf|otf)$/i.test(f))
    const fonts = all.some((f) => /Mono/i.test(f)) ? all.filter((f) => /Mono/i.test(f)) : all
    if (!fonts.length) throw new Error("no font in the archive")
    mkdirSync(dir, { recursive: true })
    for (const f of fonts) move(join(work, f), join(dir, f))
    // fontconfig on Linux; CoreText picks a new file in ~/Library/Fonts up by itself on macOS.
    if (platform !== "darwin" && platform !== "win32") await run("fc-cache", ["-f", dir]).catch(() => undefined)
    if (!nerdFontInstalled({ ...process.env, YTM_NERD_FONT: "", TERM: "", TERM_PROGRAM: "" }, platform)) throw new Error(`${NERD_FAMILY} isn't visible to the system after installing it in ${dir}`)
    return dir
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
