import { execFileSync } from "node:child_process"
import { accessSync, constants, statSync } from "node:fs"
import { homedir } from "node:os"
import { delimiter, join } from "node:path"
import { cookiesPath, hasCookies } from "./config.ts"

/** The full path of an executable on PATH (or ~/.local/bin), or null. */
export function findExecutable(name: string): string | null {
  const dirs = (process.env.PATH ?? "").split(delimiter).filter(Boolean)
  dirs.push(join(homedir(), ".local", "bin"))
  for (const dir of dirs) {
    const full = join(dir, name)
    try {
      accessSync(full, constants.X_OK)
      if (statSync(full).isFile()) return full
    } catch {
      // Not here.
    }
  }
  return null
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

/** The system's package manager, for the install hints. */
export function packageManager(): PackageManager {
  if (process.platform === "darwin") return "brew"
  if (findExecutable("apt-get")) return "apt"
  if (findExecutable("dnf")) return "dnf"
  if (findExecutable("pacman")) return "pacman"
  return null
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

/** yt-dlp with its JavaScript challenge solver (and, on Linux, Chrome's keyring support). */
export function ytdlpHint(): string {
  const extras = process.platform === "linux" ? " --with secretstorage" : ""
  return `uv tool install yt-dlp --with yt-dlp-ejs${extras}  (or: pipx install yt-dlp && pipx inject yt-dlp yt-dlp-ejs${extras ? " secretstorage" : ""})`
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
  result.push(check("node", major >= 24, process.versions.node, major >= 24 ? undefined : "Node.js 24 or later: https://nodejs.org (or: fnm install 24)"))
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
  result.push(hasCookies() ? check("cookies", true, cookiesPath()) : check("account", false, "signed out", "sign in: ytm login (or try YTM_DEMO=1 ytm)", true))
  return result
}

/** Whether `ytm doctor` passes: every requirement met (signing in is a next step, not a failure). */
export function passes(list: Check[]): boolean {
  return list.every((c) => c.ok || c.note)
}
