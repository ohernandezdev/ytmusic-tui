import { loginSource, sourceText } from "./auth.ts"
import { en, type StringId } from "./i18n/en.ts"
import { detectTerminal, fontTipOf } from "./ui/terminal.ts"
import { spawnSync } from "node:child_process"
import { accessSync, constants, statSync } from "node:fs"
import { homedir } from "node:os"
import { delimiter, dirname, join } from "node:path"
import { aclProblem, cookiesPath, hasCookies } from "./config.ts"
import { assetFor, fetchOff, resolveTool, type Tool, TOOLS } from "./deps.ts"

/**
 * Where tools live besides PATH: `uv tool` and `pipx` put yt-dlp in ~/.local/bin, and on macOS
 * Homebrew's prefix (/opt/homebrew on Apple Silicon, /usr/local on Intel) is on PATH only in a login
 * shell: an agent or app started from the Dock or launchd gets /usr/bin:/bin:/usr/sbin:/sbin.
 * `YTM_PATH_ONLY=1` searches PATH alone (tests that hide a tool).
 */
export function extraBinDirs(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string[] {
  if (env.YTM_PATH_ONLY === "1") return []
  const dirs = [join(homedir(), ".local", "bin")]
  if (platform === "darwin") {
    if (env.HOMEBREW_PREFIX) dirs.push(join(env.HOMEBREW_PREFIX, "bin"))
    dirs.push("/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin")
  }
  return dirs
}

/**
 * Windows looks an executable up with its extensions (PATHEXT); elsewhere the name is the file.
 * A bare name isn't one on Windows: npm puts a shell script `ytm` beside `ytm.cmd`, and only the
 * second runs there.
 */
export function candidates(name: string, platform = process.platform, pathext = process.env.PATHEXT): string[] {
  if (platform !== "win32") return [name]
  const exts = (pathext ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)
  if (exts.some((e) => name.toLowerCase().endsWith(e.toLowerCase()))) return [name]
  return exts.map((e) => name + e.toLowerCase())
}

/** The full path of an executable on PATH (or in extraBinDirs), or null. */
export function findExecutable(name: string): string | null {
  const dirs = (process.env.PATH ?? "").split(delimiter).filter(Boolean)
  dirs.push(...extraBinDirs())
  for (const dir of dirs) {
    for (const file of candidates(name)) {
      const full = join(dir, file)
      try {
        accessSync(full, constants.X_OK)
        if (statSync(full).isFile()) return full
      } catch {
        // Not here.
      }
    }
  }
  return null
}

/**
 * PATH for the children: mpv runs yt-dlp, which runs `node` (`--js-runtimes node`), and none of
 * them search extraBinDirs. On macOS, adds the missing extra dirs and this Node's own directory at
 * the end, so a ytm started without a login shell still finds Homebrew's tools. Elsewhere PATH is
 * unchanged (Linux sessions have the full PATH).
 */
export function childPath(env: NodeJS.ProcessEnv = process.env, platform = process.platform, node = process.execPath): string | undefined {
  const path = env.PATH
  if (platform !== "darwin" || env.YTM_PATH_ONLY === "1") return path
  const have = (path ?? "").split(delimiter).filter(Boolean)
  const add = [...extraBinDirs(env, platform), dirname(node)].filter((d, i, all) => !have.includes(d) && all.indexOf(d) === i)
  return [...have, ...add].join(delimiter)
}

export type PackageManager = "apt" | "dnf" | "pacman" | "brew" | "scoop" | null

let detected: PackageManager | undefined

/** The system's package manager, for the install hints (looked up once). */
export function packageManager(): PackageManager {
  if (detected !== undefined) return detected
  if (process.platform === "darwin") detected = "brew"
  // Windows: scoop installs per user, no admin (winget's packages may ask for UAC, and a new
  // account on Windows 11 doesn't have winget until the Store registers App Installer for it).
  else if (process.platform === "win32") detected = "scoop"
  else if (findExecutable("apt-get")) detected = "apt"
  else if (findExecutable("dnf")) detected = "dnf"
  else if (findExecutable("pacman")) detected = "pacman"
  else detected = null
  return detected
}

const SYSTEM: Record<Exclude<PackageManager, null>, (pkgs: string) => string> = {
  apt: (pkgs) => `sudo apt install ${pkgs}`,
  dnf: (pkgs) => `sudo dnf install ${pkgs.replace("ffmpeg", "ffmpeg-free")}`,
  pacman: (pkgs) => `sudo pacman -S ${pkgs}`,
  brew: (pkgs) => `brew install ${pkgs}`,
  scoop: (pkgs) => `scoop install ${pkgs}  (scoop: https://scoop.sh, no admin)`,
}

/** The install command for mpv/ffmpeg on this system's package manager (root on Linux: opt-in only). */
export function installHint(pkgs: string, pm = packageManager()): string {
  return pm ? SYSTEM[pm](pkgs) : `install ${pkgs} with your package manager`
}

/**
 * How to get a missing mpv, yt-dlp or ffmpeg. The default path never needs root: ytm fetches its
 * own copy into the user's home whenever it has a build for this system, so the fix is to run
 * `ytm doctor` again (online). Only a system ytm has no build for, or YTM_NO_DOWNLOAD=1, gets the
 * system's package (dogfood: docs/qa-round/dogfood-install.md).
 */
export function toolHint(tool: Tool, ownCopy = hasOwnCopy(tool)): string {
  if (ownCopy) return "run ytm doctor again when online: it fetches ytm's own copy (no root)"
  return fixCommand(tool, false)
}

/** ytm can fetch its own copy of the tool here (a build for this system, downloads on). */
export function hasOwnCopy(tool: Tool): boolean {
  return assetFor(tool) !== null && !fetchOff()
}

/** The one command that gets a missing tool: `ytm doctor`, or the system's package without a build. */
export function fixCommand(tool: Tool, ownCopy = hasOwnCopy(tool)): string {
  if (ownCopy) return "ytm doctor"
  return tool === "yt-dlp" ? ytdlpHint() : installHint(tool)
}

/**
 * yt-dlp with its JavaScript challenge solver and, on Linux, Chrome's keyring support (macOS reads
 * Chrome's key from the Keychain with `security`, which needs no Python package). On macOS without
 * uv, Homebrew installs uv first.
 */
export function ytdlpHint(platform = process.platform, hasUv = platform === "darwin" ? findExecutable("uv") !== null : true): string {
  // Windows: scoop's yt-dlp is the standalone .exe, which bundles yt-dlp-ejs.
  if (platform === "win32") return SYSTEM.scoop("yt-dlp")
  const extras = platform === "linux" ? " --with secretstorage" : ""
  const uv = hasUv ? "" : "brew install uv && "
  return `${uv}uv tool install yt-dlp --with yt-dlp-ejs${extras}  (or: pipx install yt-dlp && pipx inject yt-dlp yt-dlp-ejs${extras ? " secretstorage" : ""})`
}

/** Node.js 24 or later, the way this system installs it. */
export function nodeHint(pm = packageManager()): string {
  if (pm === "brew") return "Node.js 24 or later: brew install node (or: fnm install 24)"
  if (pm === "scoop") return "Node.js 24 or later: https://nodejs.org (or: scoop install nodejs-lts)"
  return "Node.js 24 or later: https://nodejs.org (or: fnm install 24)"
}

/**
 * macOS terminals type a character for Option+letter (⌥V is √) unless Option is set to act as
 * Alt/Meta, so ytm's Alt shortcuts (Alt+V, Alt+E, Alt+B, Alt+H, Alt+G) never arrive. The setting
 * for the terminal running this, or null when Option already sends Alt (WezTerm's left Option).
 */
export function optionAsAltHint(env: NodeJS.ProcessEnv = process.env): string | null {
  const program = env.TERM_PROGRAM ?? ""
  if (program === "WezTerm") return null
  if (program === "Apple_Terminal") return "Terminal › Settings › Profiles › Keyboard › Use Option as Meta key"
  if (program === "iTerm.app") return "iTerm2 › Settings › Profiles › Keys › Left Option key: Esc+"
  if (program === "ghostty" || env.TERM === "xterm-ghostty") return "macos-option-as-alt = left in ~/.config/ghostty/config"
  if (env.TERM === "xterm-kitty") return "macos_option_as_alt left in ~/.config/kitty/kitty.conf"
  return "set your terminal's Option key to act as Alt (Meta)"
}

/**
 * Windows PowerShell's execution policy, or null off Windows (or when it can't tell). Windows
 * client's default, Restricted, runs no scripts: npm's `ytm.ps1` (and `npm.ps1`) don't load there,
 * while `ytm.cmd` does. CurrentUser RemoteSigned needs no admin rights.
 */
export function powershellPolicy(platform = process.platform): string | null {
  if (platform !== "win32") return null
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Get-ExecutionPolicy"], { encoding: "utf8", timeout: 15_000, windowsHide: true })
  const policy = String(r.stdout ?? "").trim()
  return /^[A-Za-z]+$/.test(policy) ? policy : null
}

export interface Check {
  name: string
  ok: boolean
  /** Not a failure: something to do next (sign in). */
  note?: boolean
  detail: string
  /** The command that fixes it. */
  fix?: string
  line: string
}

function check(name: string, ok: boolean, detail: string, fix?: string, note = false): Check {
  const status = ok ? "ok" : note ? "--" : "missing"
  const line = `${status}  ${[name, detail].filter(Boolean).join(" ")}${fix ? ` — ${note || fix.startsWith("install ") ? "" : "install: "}${fix}` : ""}`
  return { name, ok, ...(note ? { note } : {}), detail, ...(fix ? { fix } : {}), line }
}

/** System requirements and the sign-in state. Only the requirements fail `ytm doctor`. */
export function checks(): Check[] {
  const result: Check[] = []
  const major = Number(process.versions.node.split(".")[0])
  result.push(check("node", major >= 24, process.versions.node, major >= 24 ? undefined : nodeHint()))
  // mpv, ffmpeg and yt-dlp: the system's copy when it's recent enough, else ytm's own (src/deps.ts).
  for (const tool of TOOLS) {
    const r = resolveTool(tool)
    const skipped = r.skipped ? `; not ${r.skipped}` : ""
    if (!r.path) {
      result.push(check(tool, false, r.skipped ? `(${r.skipped})` : r.managedProblem ? `(ytm's copy: ${r.managedProblem})` : "", toolHint(tool)))
      continue
    }
    result.push(check(tool, true, `${r.version ?? "?"}${r.source === "ytm" ? ` (ytm's copy${skipped})` : ""}`))
    if (tool !== "yt-dlp") continue
    // ytm's copy bundles yt-dlp-ejs and secretstorage; a system copy without yt-dlp-ejs isn't used.
    const libraries = r.libraries
    result.push(check("yt-dlp-ejs", true, libraries.match(/yt_dlp_ejs-(\S+?)(,|$)/)?.[1] ?? (r.source === "ytm" ? "(bundled)" : "")))
    if (process.platform === "linux") {
      const keyring = /secretstorage/.test(libraries)
      // Only `ytm login --browser chrome` needs it (signing in is opt-in): a note, never a failure.
      result.push(keyring ? check("secretstorage", true, "(only for ytm login with Chrome)") : check("secretstorage", false, "(only for ytm login with Chrome)", ytdlpHint(), true))
    }
  }
  if (process.platform === "win32") {
    const policy = powershellPolicy()
    if (policy === "Restricted" || policy === "AllSigned")
      result.push(check("powershell", false, `scripts are off (${policy}): ytm.ps1 won't run in PowerShell; ytm.cmd does`, "Set-ExecutionPolicy -Scope CurrentUser RemoteSigned (no admin)", true))
  }
  if (process.platform === "darwin") {
    const keys = optionAsAltHint()
    if (keys) result.push(check("keys", false, "panels: Ctrl+W then V/E/B/H/G (Alt+V… needs Option to act as Alt)", keys, true))
  }
  // Where the sign-in came from (ytm login): the browser and profile, ytm's window, or a file.
  // Windows: signing in needs the cookie file to be the user's alone (icacls; red-team N4).
  const acl = aclProblem()
  if (acl) result.push(check("sign-in", false, `disabled: ${acl}`, "music plays signed out; ytm login needs icacls and whoami working", true))
  const from = sourceText(loginSource())
  result.push(hasCookies() ? check("cookies", true, `${cookiesPath()}${from ? ` (from ${from})` : ""}`) : check("account", false, "signed out", "music plays signed out; ytm login adds your library (optional)", true))
  // The text size is the terminal's (ytm can't change it): how to make it bigger in this one.
  {
    // An agent runs ytm without a terminal: say so instead of "unknown terminal".
    const term = detectTerminal(process.env)
    // QA r3 first run M9: doctor speaks English throughout (its text and --json), whatever the UI's language.
    result.push(process.stdout.isTTY ? check("terminal", true, `${term.name} · ${en[`font.${fontTipOf(term.id)}` as StringId]}`) : check("terminal", true, en["doctor.noTty"]))
    // The Windows console draws Consolas' glyphs and no images (src/ui/glyphs.ts).
    if (process.stdout.isTTY && term.id === "conhost") result.push(check("console", false, "the Windows console shows no images and only Consolas' symbols", "open ytm in Windows Terminal (1.22 or later shows covers and icons)", true))
    // Warp on Windows (measured): at its default line height (1.2) box-drawing lines stop short of
    // the row, so every frame's sides are dashed; at 1.0 they join (odd/tasks/windows.md R6).
    if (process.stdout.isTTY && process.platform === "win32" && term.id === "warp") result.push(check("frames", false, "Warp draws frame sides dashed at its default line height (1.2)", "Warp › Settings › Appearance › Text › Line height 1.0", true))
  }
  return result
}

/** Whether `ytm doctor` passes: every requirement met (signing in is a next step, not a failure). */
export function passes(list: Check[]): boolean {
  return list.every((c) => c.ok || c.note)
}
