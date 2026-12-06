/**
 * What `ytm doctor` repairs, not only reports: cookies that exist but don't work (a real signed-in
 * request and a short stream request), orphan sockets and pidfiles, extra daemons on the same
 * runtime dir, and test or dev daemons from another checkout using the user's runtime dir.
 * Each finding carries its fix; `ytm doctor --fix` applies them, a terminal asks first.
 */
import { execFile } from "node:child_process"
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { join, resolve } from "node:path"
import { hasCookies, toolCookies } from "./config.ts"
import { findExecutable } from "./doctor.ts"
import { ipcDir, pickRuntimeDir, runtimeCandidates, runtimeDir } from "./paths.ts"

export interface Finding {
  id: "cookies" | "orphan" | "extra-daemon" | "foreign-daemon"
  /** What's wrong, in plain words. */
  text: string
  /** What the fix does ("" when there's nothing to run). */
  fix: string
  apply?: () => Promise<void> | void
}

const alive = (pid: number) => {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as { code?: string }).code === "EPERM"
  }
}

const pidOf = (file: string) => {
  try {
    return Number(readFileSync(file, "utf8").trim()) || 0
  } catch {
    return 0
  }
}

/** Sockets and pidfiles nothing lives behind: ytm's own, and mpv's IPC sockets (ytm-<pid>.sock). */
export function orphans(dir = runtimeDir(), ipc = ipcDir("ytm-0.sock")): Finding[] {
  const out: Finding[] = []
  const pidFile = join(dir, "ytm.pid")
  const pid = pidOf(pidFile)
  const sock = join(dir, "ytm.sock")
  if (existsSync(pidFile) && !alive(pid)) out.push({ id: "orphan", text: `a pidfile for a daemon that's gone (${pid || "empty"}): ${pidFile}`, fix: "remove it", apply: () => rmSync(pidFile, { force: true }) })
  if (existsSync(sock) && !alive(pid)) out.push({ id: "orphan", text: `a socket with no daemon behind it: ${sock}`, fix: "remove it", apply: () => rmSync(sock, { force: true }) })
  for (const base of new Set([dir, ipc])) {
    let names: string[] = []
    try {
      names = readdirSync(base)
    } catch {
      continue
    }
    for (const name of names) {
      const m = /^ytm-(\d+)(-\d+)?\.sock$/.exec(name)
      if (!m || alive(Number(m[1]))) continue
      const path = join(base, name)
      out.push({ id: "orphan", text: `an mpv socket whose daemon is gone: ${path}`, fix: "remove it", apply: () => rmSync(path, { force: true }) })
    }
  }
  return out
}

export interface DaemonProc {
  pid: number
  /** The checkout or install it runs from (the dir above src/ or dist/). */
  root: string
  /** The runtime dir it uses (from its environment). */
  runtime: string
}

/** ytm daemons running for this user (Linux: /proc), with where they run from and their runtime dir. */
export function daemons(): DaemonProc[] {
  if (process.platform !== "linux") return []
  const out: DaemonProc[] = []
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue
    try {
      const argv = readFileSync(`/proc/${d}/cmdline`, "utf8").split("\0").filter(Boolean)
      const at = argv.findIndex((a) => /[/\\](src[/\\]main\.ts|dist[/\\]main\.js)$/.test(a))
      if (at < 0 || argv[at + 1] !== "daemon") continue
      const env: Record<string, string> = {}
      // platform-ok: daemons() returns [] off Linux (checked at its top).
      for (const kv of readFileSync(`/proc/${d}/environ`, "utf8").split("\0")) {
        const i = kv.indexOf("=")
        if (i > 0) env[kv.slice(0, i)] = kv.slice(i + 1)
      }
      out.push({ pid: Number(d), root: resolve(argv[at]!, "..", ".."), runtime: pickRuntimeDir(runtimeCandidates(env)) })
    } catch {
      // Gone, or not ours.
    }
  }
  return out
}

/**
 * Daemons on the user's runtime dir: more than the pidfile's one (offer to stop the extra), and any
 * from another checkout than this one (a test or dev daemon: warn, offer to stop it).
 */
export function daemonFindings(dir = runtimeDir(), own = resolve(import.meta.dirname, ".."), list = daemons()): Finding[] {
  const out: Finding[] = []
  const pid = pidOf(join(dir, "ytm.pid"))
  const stop = (p: number) => () => {
    for (const target of [-p, p]) {
      try {
        process.kill(target, "SIGTERM")
      } catch {
        // Gone.
      }
    }
  }
  for (const d of list) {
    if (resolve(d.runtime) !== resolve(dir) || d.pid === process.pid) continue
    const foreign = resolve(d.root) !== own
    // The pidfile's daemon is the one commands reach: from another checkout it's only a warning
    // (it may be the user's own dev copy); any other daemon on this dir is an extra, stopped on --fix.
    if (d.pid !== pid) out.push({ id: "extra-daemon", text: `a second daemon (pid ${d.pid}${foreign ? `, from ${d.root}` : ""}) on your runtime dir ${dir}; the pidfile names ${pid || "none"}`, fix: `stop it (kill ${d.pid})`, apply: stop(d.pid) })
    else if (foreign) out.push({ id: "foreign-daemon", text: `the daemon on your runtime dir runs from another checkout (${d.root}, pid ${d.pid}): if it's a test or dev copy, it answers your commands`, fix: `if it isn't yours: kill ${d.pid}` })
  }
  return out
}

/** Whether the saved cookies work: a signed-in request, then a short stream request. */
export async function cookieFinding(probe: () => Promise<string>, stream: () => Promise<number>, browser: string, relogin: () => Promise<void>): Promise<Finding | null> {
  if (!hasCookies()) return null
  let problem = ""
  try {
    await probe()
  } catch (error) {
    const m = String((error as Error).message)
    problem = /401|403|sign/i.test(m) ? "YouTube says they're not signed in (401)" : `the account didn't answer (${m.slice(0, 80)})`
  }
  if (!problem) {
    const status = await stream().catch(() => 0)
    if (status === 401 || status === 403) problem = `YouTube refuses the stream with them (${status})`
  }
  if (!problem) return null
  return { id: "cookies", text: `your saved cookies don't work: ${problem}`, fix: `sign in again: ytm login --browser ${browser}`, apply: relogin }
}

/** A short stream request with the saved cookies (a private copy): the HLS manifest's HTTP status. */
export function streamStatus(cookies: string, id = "4D7u5KF7SP8"): Promise<number> {
  const ytdlp = findExecutable("yt-dlp")
  if (!ytdlp) return Promise.resolve(0)
  return new Promise((done) => {
    execFile(ytdlp, ["-f", "234/bestaudio[protocol^=m3u8]/bestaudio", "-g", "--js-runtimes", "node", "--no-warnings", "--cookies", toolCookies(cookies, runtimeDir()), `https://music.youtube.com/watch?v=${id}`], { timeout: 45_000 }, (error, stdout, stderr) => {
      const url = String(stdout).split("\n").find((l) => l.startsWith("http"))
      if (!url) return done(/403|forbidden/i.test(String(stderr)) ? 403 : /401|sign in/i.test(String(stderr)) ? 401 : 0)
      fetch(url, { headers: { Range: "bytes=0-1023" } })
        .then((r) => {
          void r.body?.cancel()
          done(r.status)
        })
        .catch(() => done(0))
      void error
    })
  })
}
