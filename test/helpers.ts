// The owner's config, state, cache and runtime dir are off limits (test/guard.ts): first.
import "./guard.ts"
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"

export const ROOT = resolve(import.meta.dirname, "..")

// The tests never download mpv, yt-dlp or ffmpeg (docs/PROVISIONING.md): the machine's own copies,
// or a tool missing on purpose (test/faults.test.ts), stay that way.
process.env.YTM_NO_DOWNLOAD ??= "1"
export const YTM = join(ROOT, "bin", "ytm")

/**
 * Runs the tests against a daemon of their own: its socket in a fresh runtime dir, its history
 * and taste in a fresh state dir, volume 0, a state.json of its own, and the etiquette clock movable.
 * Never the user's cookies: test/guard.ts gave the process an empty config (signed out; the demo
 * account, YTM_DEMO=1, is the signed-in one).
 */
export function isolate(name: string): { cleanup: () => Promise<void> } {
  const runtime = mkdtempSync(join(tmpdir(), `ytm-${name}-`))
  const state = mkdtempSync(join(tmpdir(), `ytm-state-${name}-`))
  const cache = mkdtempSync(join(tmpdir(), `ytm-cache-${name}-`))
  // Nothing of a test lands beside the user's daemon: its socket, pidfile and mpv's IPC socket in
  // the runtime root (src/paths.ts), its history, taste and caches in roots of its own.
  process.env.YTM_RUNTIME_DIR = runtime
  process.env.XDG_STATE_HOME = state
  process.env.XDG_CACHE_HOME = cache
  // The UI settings (theme, icons, images) of a fresh install, never the owner's state.json.
  process.env.YTM_STATE ??= join(state, "state.json")
  // The terminal the tests run in (Orca, a CI shell) must not decide frames or colors.
  process.env.YTM_TERMINAL ??= "ghostty"
  // …nor which fonts the machine has (icons=auto would pick Nerd where its Mono font is installed).
  process.env.YTM_NERD_FONT ??= "0"
  process.env.YTM_VOLUME = "0"
  process.env.YTM_TEST_CLOCK = "1"
  // The tests read the English strings (the UI defaults to Spanish).
  process.env.YTM_LANG ??= "en"
  // Even when the test process ends without its after() hooks: nothing it started keeps running.
  process.on("exit", () => {
    killDaemon(runtime)
    for (const dir of [runtime, state, cache]) rmSync(dir, { recursive: true, force: true })
  })
  return {
    cleanup: async () => {
      // Stops the test's daemon if it still runs, without starting one.
      const { Client } = await import("../src/client.ts")
      try {
        // A hung daemon still accepts the connection but never answers: 3 s, then killDaemon.
        const timeout = new Promise<void>((resolve) => setTimeout(resolve, 3000).unref())
        const client = await Promise.race([Client.connect(false), timeout.then(() => null)])
        if (client) {
          await Promise.race([client.call("stop").catch(() => undefined), timeout])
          client.close()
          await sleep(500)
        }
      } catch {
        // Not running.
      }
      killDaemon(runtime)
      // YTM_TEST_LOGS=<dir>: the daemon's log survives the cleanup (as <name>.daemon.log).
      if (process.env.YTM_TEST_LOGS && existsSync(join(state, "ytm", "daemon.log"))) cpSync(join(state, "ytm", "daemon.log"), join(process.env.YTM_TEST_LOGS, `${name}.daemon.log`), { force: true, errorOnExist: false })
      for (const dir of [runtime, state, cache]) rmSync(dir, { recursive: true, force: true })
    },
  }
}

/**
 * Last resort after `stop`: SIGKILLs the daemon of a runtime dir (from its pidfile) and its mpv
 * (`--input-ipc-server=…/ytm-<pid>[-n].sock`), which a SIGKILLed daemon can't take down itself.
 */
export function killDaemon(runtime: string): void {
  let pid = 0
  try {
    pid = Number(readFileSync(join(runtime, "ytm.pid"), "utf8").trim())
  } catch {
    return
  }
  if (!pid) return
  // The daemon starts detached: its group holds the ffmpeg decoders too.
  for (const target of [-pid, pid]) {
    try {
      process.kill(target, "SIGKILL")
    } catch {
      // Already gone.
    }
  }
  spawnSync("pkill", ["-KILL", "-f", "--", `input-ipc-server=[^ ]*/ytm-${pid}(-[0-9]+)?\\.sock`])
}

/**
 * `script` running a shell command in a pseudo-terminal, as [file, args]. util-linux (Linux) takes
 * the command with -c and flushes with -f; BSD script (macOS) takes it after the log file.
 */
export function ptyCommand(command: string, platform = process.platform): [string, string[]] {
  if (platform === "linux") return ["script", ["-qfec", command, "/dev/null"]]
  return ["script", ["-q", "/dev/null", "sh", "-c", command]]
}

/** Every process as pid → { ppid, comm }: /proc on Linux, `ps` elsewhere (macOS has no /proc). */
export function processTable(platform = process.platform): Map<number, { ppid: number; comm: string }> {
  const out = new Map<number, { ppid: number; comm: string }>()
  if (platform === "linux") {
    for (const d of readdirSync("/proc")) {
      if (!/^\d+$/.test(d)) continue
      try {
        const stat = readFileSync(`/proc/${d}/stat`, "utf8")
        const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1])
        out.set(Number(d), { ppid, comm: readFileSync(`/proc/${d}/comm`, "utf8").trim() })
      } catch {
        // Gone.
      }
    }
    return out
  }
  const ps = spawnSync("ps", ["-A", "-o", "pid=,ppid=,comm="], { encoding: "utf8" })
  for (const line of ps.stdout.split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)
    // BSD ps prints the executable's path as comm: its last component, like /proc/<pid>/comm.
    if (m) out.set(Number(m[1]), { ppid: Number(m[2]), comm: basename(m[3]!.trim()) })
  }
  return out
}

/** A process's resident set in MB: VmRSS on Linux, `ps -o rss=` (KiB) elsewhere; 0 when gone. */
export function rssMb(pid: number, platform = process.platform): number {
  try {
    if (platform === "linux") return Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))?.[1] ?? 0) / 1024
    return Number(spawnSync("ps", ["-o", "rss=", "-p", String(pid)], { encoding: "utf8" }).stdout.trim() || 0) / 1024
  } catch {
    return 0
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/** Waits until `check` is truthy (polling), or throws after `ms`. */
export async function waitFor<T>(check: () => T | Promise<T>, ms: number, what: string, every = 100): Promise<T> {
  const started = Date.now()
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() - started > ms) throw new Error(`timed out after ${ms} ms waiting for ${what}`)
    await sleep(every)
  }
}

/** Runs `ytm <args>` and returns its exit code and output. */
export function ytm(args: string[], timeout = 60_000): { code: number; stdout: string; stderr: string } {
  const r = spawnSync(YTM, args, { env: process.env, encoding: "utf8", timeout })
  return { code: r.status ?? -1, stdout: r.stdout, stderr: r.stderr }
}

/** Runs `ytm <args> --json` and parses what it prints, errors included. */
export function ytmJson<T = any>(args: string[]): T {
  const r = spawnSync(YTM, [...args, "--json"], { env: process.env, encoding: "utf8", timeout: 60_000 })
  return JSON.parse(r.stdout) as T
}
