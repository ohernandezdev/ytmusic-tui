import { execFileSync } from "node:child_process"
import { type StringId, t } from "./i18n/index.ts"
import { detectTerminal, fontTipOf } from "./ui/terminal.ts"
import { accessSync, constants, statSync } from "node:fs"
import { homedir } from "node:os"
import { delimiter, dirname, join } from "node:path"
import { cookiesPath, hasCookies } from "./config.ts"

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

/** Windows looks an executable up with its extensions (PATHEXT); elsewhere the name is the file. */
function candidates(name: string): string[] {
  if (process.platform !== "win32") return [name]
  const exts = (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)
  return [name, ...exts.map((e) => name + e.toLowerCase())]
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

function run(path: string, args: string[]): string {
  try {
    return execFileSync(path, args, { encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "pipe"] })
  } catch (error) {
    // yt-dlp exits 2 on an empty URL after printing what doctor reads.
    const e = error as { stdout?: string; stderr?: string }
    return `${e.stdout ?? ""}${e.stderr ?? ""}`
  }
}

function versionOf(path: string, args: string[], pattern: RegExp): string {
  return run(path, args).match(pattern)?.[1] ?? "?"
}

export type PackageManager = "apt" | "dnf" | "pacman" | "brew" | null

let detected: PackageManager | undefined

/** The system's package manager, for the install hints (looked up once). */
export function packageManager(): PackageManager {
  if (detected !== undefined) return detected
  if (process.platform === "darwin") detected = "brew"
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
}

/** The install command for mpv/ffmpeg on this system. */
export function installHint(pkgs: string, pm = packageManager()): string {
  return pm ? SYSTEM[pm](pkgs) : `install ${pkgs} with your package manager`
}

/**
 * yt-dlp with its JavaScript challenge solver and, on Linux, Chrome's keyring support (macOS reads
 * Chrome's key from the Keychain with `security`, which needs no Python package). On macOS without
 * uv, Homebrew installs uv first.
 */
export function ytdlpHint(platform = process.platform, hasUv = platform === "darwin" ? findExecutable("uv") !== null : true): string {
  const extras = platform === "linux" ? " --with secretstorage" : ""
  const uv = hasUv ? "" : "brew install uv && "
  return `${uv}uv tool install yt-dlp --with yt-dlp-ejs${extras}  (or: pipx install yt-dlp && pipx inject yt-dlp yt-dlp-ejs${extras ? " secretstorage" : ""})`
}

/** Node.js 24 or later, the way this system installs it. */
export function nodeHint(pm = packageManager()): string {
  return pm === "brew" ? "Node.js 24 or later: brew install node (or: fnm install 24)" : "Node.js 24 or later: https://nodejs.org (or: fnm install 24)"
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
  const mpv = findExecutable("mpv")
  result.push(mpv ? check("mpv", true, versionOf(mpv, ["--version"], /mpv v?(\S+)/)) : check("mpv", false, "", installHint("mpv")))
  const ffmpeg = findExecutable("ffmpeg")
  result.push(ffmpeg ? check("ffmpeg", true, versionOf(ffmpeg, ["-version"], /ffmpeg version (\S+)/)) : check("ffmpeg", false, "", installHint("ffmpeg")))
  const ytdlp = findExecutable("yt-dlp")
  if (!ytdlp) result.push(check("yt-dlp", false, "", ytdlpHint()))
  else {
    // The verbose header lists the optional libraries without any network access.
    const header = run(ytdlp, ["-v", "--ignore-config", "--simulate", ""])
    const version = header.match(/yt-dlp version \S*?@?([\d.]+)/)?.[1] ?? versionOf(ytdlp, ["--version"], /(\S+)/)
    const libraries = header.match(/Optional libraries: (.*)/)?.[1] ?? ""
    result.push(check("yt-dlp", true, version))
    const ejs = /yt_dlp_ejs/.test(libraries)
    result.push(ejs ? check("yt-dlp-ejs", true, libraries.match(/yt_dlp_ejs-(\S+?)(,|$)/)?.[1] ?? "") : check("yt-dlp-ejs", false, "(YouTube's JavaScript challenges: without it there are no audio formats)", ytdlpHint()))
    if (process.platform === "linux") {
      const keyring = /secretstorage/.test(libraries)
      result.push(keyring ? check("secretstorage", true, "(reads Chrome's cookies)") : check("secretstorage", false, "(yt-dlp can't decrypt Chrome's cookies without it)", ytdlpHint()))
    }
  }
  if (process.platform === "darwin") {
    const keys = optionAsAltHint()
    if (keys) result.push(check("keys", false, "panels: Ctrl+W then V/E/B/H/G (Alt+V… needs Option to act as Alt)", keys, true))
  }
  result.push(hasCookies() ? check("cookies", true, cookiesPath()) : check("account", false, "signed out", "sign in: ytm login (or try YTM_DEMO=1 ytm)", true))
  // The text size is the terminal's (ytm can't change it): how to make it bigger in this one.
  {
    // An agent runs ytm without a terminal: say so instead of "unknown terminal".
    const term = detectTerminal(process.env)
    result.push(process.stdout.isTTY ? check("terminal", true, `${term.name} · ${t(`font.${fontTipOf(term.id)}` as StringId)}`) : check("terminal", true, t("doctor.noTty")))
  }
  return result
}

/** Whether `ytm doctor` passes: every requirement met (signing in is a next step, not a failure). */
export function passes(list: Check[]): boolean {
  return list.every((c) => c.ok || c.note)
}
