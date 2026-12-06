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

function versionOf(path: string, args: string[], pattern: RegExp): string {
  try {
    const out = execFileSync(path, args, { encoding: "utf8", timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] })
    return out.match(pattern)?.[1] ?? "?"
  } catch {
    return "?"
  }
}

export interface Check {
  ok: boolean
  line: string
}

export function checks(): Check[] {
  const result: Check[] = []
  result.push({ ok: true, line: `ok  node ${process.versions.node}` })
  const mpv = findExecutable("mpv")
  result.push(
    mpv
      ? { ok: true, line: `ok  mpv ${versionOf(mpv, ["--version"], /mpv v?(\S+)/)}` }
      : { ok: false, line: "missing  mpv — install: sudo apt install mpv" },
  )
  const ytdlp = findExecutable("yt-dlp")
  result.push(
    ytdlp
      ? { ok: true, line: `ok  yt-dlp ${versionOf(ytdlp, ["--version"], /(\S+)/)}` }
      : { ok: false, line: "missing  yt-dlp — install: pipx install yt-dlp" },
  )
  result.push(
    hasCookies()
      ? { ok: true, line: `ok  cookies ${cookiesPath()}` }
      : { ok: false, line: "missing  cookies — run: ytm login" },
  )
  return result
}
