/**
 * What `ytm doctor` repairs, not only reports: cookies that exist but don't work (a real signed-in
 * request and a short stream request), orphan sockets and pidfiles, extra daemons on the same
 * runtime dir, and test or dev daemons from another checkout using the user's runtime dir.
 * Each finding carries its fix; `ytm doctor --fix` applies them, a terminal asks first.
 */
import { execFile, spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { connect } from "node:net"
import { join, resolve } from "node:path"
import { hasCookies, runCookies, spawnPrivate } from "./config.ts"
import { binDir, DepsError, systemHint, type Tool, ensureTools, forgetResolved, installDir, removeInstall, jsRuntimes, progressPrinter, resolveTool, TOOLS, toolPath, verifyManaged, YTDLP_ISOLATION, ytdlpCwd } from "./deps.ts"
import { findExecutable, packageManager } from "./doctor.ts"
import { ipcDir, isPipe, PIPE_DIR, pickRuntimeDir, removeSocket, runtimeCandidates, runtimeDir } from "./paths.ts"

export interface Finding {
  id: "cookies" | "orphan" | "extra-daemon" | "foreign-daemon" | "deps" | "deps-system"
  /** Asked even with --fix (it runs the system's package manager). */
  confirm?: boolean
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

/** Processes whose command line has `arg` as one of its words (an mpv by its IPC socket). */
export function pidsWithArg(arg: string, platform = process.platform): number[] {
  const out: number[] = []
  if (platform === "linux") {
    for (const d of readdirSync("/proc")) {
      if (!/^\d+$/.test(d)) continue
      try {
        if (readFileSync(`/proc/${d}/cmdline`, "utf8").split("\0").includes(arg)) out.push(Number(d))
      } catch {
        // Gone, or not ours.
      }
    }
    return out
  }
  if (platform === "win32") {
    // No ps: CIM's Win32_Process has every process's command line (this user's; others' are empty).
    // A network logon (ssh) gets "Access denied" from WMI as a standard user: then nothing is found,
    // and callers rely on the pipe itself (a listed pipe has its mpv behind it: stopMpv).
    const script = "Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId)`t$($_.CommandLine)\" }"
    const ps = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", windowsHide: true, timeout: 15_000 })
    for (const line of String(ps.stdout ?? "").split(/\r?\n/)) {
      const m = /^(\d+)\t(.*)$/.exec(line)
      if (m && m[2]!.split(/\s+/).map((w) => w.replace(/^"|"$/g, "")).includes(arg)) out.push(Number(m[1]))
    }
    return out
  }
  // platform-ok: BSD (macOS) and GNU ps both take -A -o pid=,command= (Linux reads /proc above).
  const ps = spawnSync("ps", ["-A", "-o", "pid=,command="], { encoding: "utf8" })
  for (const line of String(ps.stdout ?? "").split("\n")) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line)
    if (m && m[2]!.split(/\s+/).includes(arg)) out.push(Number(m[1]))
  }
  return out
}

/** The mpv still running behind an IPC socket (its pids), by its `--input-ipc-server=` word. */
export const mpvBehind = (socket: string) => pidsWithArg(`--input-ipc-server=${socket}`)

/**
 * QA r3 first run H1: stops the mpv behind an IPC socket whose daemon is gone (it kept playing,
 * and removing its socket made it unreachable): `quit` over the socket, then SIGTERM to what's
 * left; only then is the socket removed. True when an mpv was running.
 */
export async function stopMpv(socket: string): Promise<boolean> {
  // A named pipe (Windows) exists only while its mpv listens: one that's listed has an mpv to stop,
  // found without asking WMI for command lines (slow, and denied to a standard user over ssh).
  const pipe = isPipe(socket)
  const pids = pipe ? [] : mpvBehind(socket)
  const running = pids.length > 0 || pipe
  if (running) {
    await new Promise<void>((done) => {
      const c = connect(socket)
      const end = () => {
        clearTimeout(timer)
        c.destroy()
        done()
      }
      const timer = setTimeout(end, 1000)
      c.once("connect", () => c.write(`${JSON.stringify({ command: ["quit"] })}\n`))
      // mpv answers, then closes: its answer is read (a paused stream never sees the end).
      c.resume()
      c.once("end", end)
      c.once("close", end)
      c.once("error", end)
    })
    const gone = () => (pipe ? !pipeListed(socket) : !mpvBehind(socket).length)
    for (let i = 0; i < 20 && !gone(); i++) await new Promise((r) => setTimeout(r, 50))
    for (const pid of pipe ? [] : mpvBehind(socket)) {
      try {
        process.kill(pid, "SIGTERM")
      } catch {
        // Gone.
      }
    }
  }
  removeSocket(socket)
  return running
}

/** Whether a named pipe is still listed (its server still runs). */
function pipeListed(path: string): boolean {
  try {
    return readdirSync(PIPE_DIR).includes(path.slice(PIPE_DIR.length))
  } catch {
    return false
  }
}

/** mpv IPC sockets (ytm-<pid>[-n].sock) in these dirs whose daemon is gone. */
export function straySockets(dirs: string[]): string[] {
  const out: string[] = []
  for (const base of new Set(dirs)) {
    let names: string[] = []
    try {
      names = readdirSync(base)
    } catch {
      continue
    }
    for (const name of names) {
      const m = /^ytm-(\d+)(-\d+)?\.sock$/.exec(name)
      if (m && !alive(Number(m[1]))) out.push(join(base, name))
    }
  }
  return out
}

/** At a daemon's start (R, `ytm stop`, any command): the mpv a killed daemon left playing stops. */
export async function stopStrayMpv(dirs = [runtimeDir(), ipcDir("ytm-0.sock")]): Promise<string[]> {
  const stopped: string[] = []
  for (const socket of straySockets(dirs)) if (await stopMpv(socket)) stopped.push(socket)
  return stopped
}

/** Sockets and pidfiles nothing lives behind: ytm's own, and mpv's IPC sockets (ytm-<pid>.sock). */
export function orphans(dir = runtimeDir(), ipc = ipcDir("ytm-0.sock")): Finding[] {
  const out: Finding[] = []
  const pidFile = join(dir, "ytm.pid")
  const pid = pidOf(pidFile)
  const sock = join(dir, "ytm.sock")
  if (existsSync(pidFile) && !alive(pid)) out.push({ id: "orphan", text: `a pidfile for a daemon that's gone (${pid || "empty"}): ${pidFile}`, fix: "remove it", apply: () => rmSync(pidFile, { force: true }) })
  if (existsSync(sock) && !alive(pid)) out.push({ id: "orphan", text: `a socket with no daemon behind it: ${sock}`, fix: "remove it", apply: () => rmSync(sock, { force: true }) })
  for (const path of straySockets([dir, ipc])) {
    // An mpv still behind it is still playing: stopped first, never cut off from its socket.
    const pids = isPipe(path) ? [] : mpvBehind(path)
    if (pids.length || isPipe(path)) out.push({ id: "orphan", text: `an mpv still playing whose daemon is gone${pids.length ? ` (pid ${pids.join(", ")})` : ""}: ${path}`, fix: "stop it", apply: async () => void (await stopMpv(path)) })
    else out.push({ id: "orphan", text: `an mpv socket whose daemon is gone: ${path}`, fix: "remove it", apply: () => removeSocket(path) })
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
  // Always asked (--fix too): signing in again reads the browser's cookies, which needs the user's yes.
  return { id: "cookies", text: `your saved cookies don't work: ${problem}`, fix: /^[A-Za-z0-9._:-]+$/.test(browser) ? `sign in again: ytm login --browser ${browser}` : "sign in again: ytm login", apply: relogin, confirm: true }
}

/** A short stream request with the saved cookies (a private copy): the HLS manifest's HTTP status. */
export function streamStatus(cookies: string, id = "4D7u5KF7SP8"): Promise<number> {
  const ytdlp = toolPath("yt-dlp")
  if (!ytdlp) return Promise.resolve(0)
  return new Promise((done) => {
    // This run's own copy of the cookies, gone when it exits (N2).
    const copy = runCookies(cookies, runtimeDir())
    spawnPrivate(() => execFile(ytdlp, [...YTDLP_ISOLATION, "-f", "234/bestaudio[protocol^=m3u8]/bestaudio", "-g", "--js-runtimes", jsRuntimes(), "--no-warnings", "--cookies", copy.path, `https://music.youtube.com/watch?v=${id}`], { timeout: 45_000, windowsHide: true, cwd: ytdlpCwd() }, (error, stdout, stderr) => {
      copy.done()
      const url = String(stdout).split("\n").find((l) => l.startsWith("http"))
      if (!url) return done(/403|forbidden/i.test(String(stderr)) ? 403 : /401|sign in/i.test(String(stderr)) ? 401 : 0)
      fetch(url, { headers: { Range: "bytes=0-1023" } })
        .then((r) => {
          void r.body?.cancel()
          done(r.status)
        })
        .catch(() => done(0))
      void error
    }))
  })
}

/** The system's install command for a tool, as `ytm doctor --fix` runs it (no second prompt). */
export function systemInstall(tool: string, pm = packageManager(), hasScoop = () => findExecutable("scoop") !== null): string | null {
  // Windows: scoop when the user has it (per user, no admin); its yt-dlp bundles yt-dlp-ejs.
  if (pm === "scoop") return hasScoop() ? `scoop install ${tool}` : null
  if (tool === "yt-dlp") return pm === "brew" ? "brew install yt-dlp" : null
  const pkg = tool === "ffmpeg" && pm === "dnf" ? "ffmpeg-free" : tool
  if (pm === "apt") return `sudo apt-get install -y ${pkg}`
  if (pm === "dnf") return `sudo dnf install -y ${pkg}`
  if (pm === "pacman") return `sudo pacman -S --noconfirm ${pkg}`
  if (pm === "brew") return `brew install ${pkg}`
  return null
}

/**
 * ytm's copies of mpv, yt-dlp and ffmpeg: one whose files changed since ytm verified them is
 * downloaded again; a tool still missing (no build for this system, or one that doesn't run here)
 * is offered through the system's package manager, asked first even with --fix.
 */
export function depsFindings(missing: { tool: Tool; kind: DepsError["kind"] }[] = [], root = binDir()): Finding[] {
  const out: Finding[] = []
  for (const tool of TOOLS) {
    const r = resolveTool(tool)
    if (r.source === "system") continue
    // Offline or a refused download: the line above says to connect and run it again.
    if (missing.some((m) => m.tool === tool && (m.kind === "offline" || m.kind === "checksum"))) continue
    const dir = installDir(tool, undefined, root)
    if (r.source === "ytm" || (dir && existsSync(dir))) {
      const check = verifyManaged(tool, root)
      if (check.ok) continue
      out.push({
        id: "deps",
        text: `ytm's copy of ${tool}: ${check.problem}`,
        fix: "download it again",
        apply: async () => {
          const refused = removeInstall(tool, root)
          if (refused) throw new DepsError(`ytm won't touch it (${refused}): fix or remove ${root} by hand`, tool, "broken")
          // Through ensureTools: its lock keeps two ytm processes from installing at once.
          const got = await ensureTools([tool], { root, progress: progressPrinter(process.stdout) })
          if (got.missing.length) throw new DepsError(got.missing[0]!.message, tool, got.missing[0]!.kind)
        },
      })
      continue
    }
    const command = systemInstall(tool)
    out.push({
      id: "deps-system",
      text: `${tool} is missing${r.skipped ? ` (not ${r.skipped})` : ""}`,
      fix: command ? `install it: ${command}` : `install it: ${systemHint(tool)}`,
      confirm: true,
      ...(command
        ? {
            apply: async () => {
              // ytm's own copy first (a network that came back); the system's package if that fails.
              const got = await ensureTools([tool], { root, progress: progressPrinter(process.stdout) })
              if (!got.missing.length) return
              const run = spawnSync(command, { shell: true, stdio: "inherit" })
              forgetResolved()
              if (run.status !== 0) throw new DepsError(`${command} exited ${run.status}`, tool, "broken")
            },
          }
        : {}),
    })
  }
  return out
}
