// The owner's config, state, cache and runtime dir are off limits (test/guard.ts): first.
import "./guard.ts"
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"
import { installFixtures } from "../src/fixtures.ts"

export const ROOT = resolve(import.meta.dirname, "..")

// The tests never download mpv, yt-dlp or ffmpeg (docs/PROVISIONING.md): the machine's own copies,
// or a tool missing on purpose (test/faults.test.ts), stay that way.
process.env.YTM_NO_DOWNLOAD ??= "1"
export const YTM = join(ROOT, "bin", "ytm")

// Recorded tests (npm test, fixtures:record): this process's HTTP from the recordings too (what it
// starts installs them in src/main.ts). Its config is empty already (test/guard.ts).
if (process.env.YTM_FIXTURES) installFixtures()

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
  if (process.env.YTM_FIXTURES) recorded(state)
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
  // The tests read the English strings (the UI follows the locale, Spanish on a Spanish one).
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

/** The recorded tests' HTTP (src/fixtures.ts): test/fixtures/http, read or written. */
export const FIXTURES = join(ROOT, "test", "fixtures", "http")

/**
 * `npm test` (YTM_FIXTURES=replay) and `npm run fixtures:record`: YouTube Music answers from the
 * recordings (or the network, recorded), the demo account (a made-up library: no one's library in
 * a recording), and the eight local songs instead of streams (no yt-dlp, no googlevideo). The empty
 * config is set for every test process above.
 */
function recorded(state: string): void {
  process.env.YTM_FIXTURES_DIR ??= FIXTURES
  process.env.YTM_DEMO ??= "1"
  process.env.YTM_TEST_STREAM_URL ??= `${testSongs()}/v{v}.webm`
}

/**
 * Eight 40 s songs of measured energy 0.04–0.70 (filtered noise, a swell every 0.5 s for the beat
 * tracker), made once per machine: a video id always streams the same one (src/stream.ts "{v}").
 */
export function testSongs(): string {
  const specs = ["pink:0.03:600", "pink:0.06:1200", "pink:0.1:2500", "pink:0.15:4000", "pink:0.25:6000", "white:0.25:9000", "white:0.4:11000", "white:0.6:20000"]
  const dir = join(tmpdir(), `ytm-test-songs-${specs.join(",").length}-v1`)
  specs.forEach((spec, i) => {
    const file = join(dir, `v${i}.webm`)
    if (existsSync(file)) return
    mkdirSync(dir, { recursive: true })
    const [color, amplitude, cutoff] = spec.split(":")
    const tmp = `${file}.${process.pid}.webm`
    spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `anoisesrc=color=${color}:amplitude=${amplitude}:duration=40`, "-af", `lowpass=f=${cutoff},volume='0.3+0.7*pow(abs(sin(2*PI*t)),2)':eval=frame`, "-c:a", "libopus", "-b:a", "96k", tmp])
    renameSync(tmp, file)
  })
  return dir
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

/**
 * The frames a TUI drew since its `frames()` count was `from`: render times on the clock (`wall`, what
 * the user waits) and in CPU time (`cpu`: the TUI's own work, which a busy machine can't inflate).
 * Counted from the end, so the 4000-frame history's cap can't hide them.
 */
export function framesSince(ytm: { frames: () => number; frameTimes: number[]; frameCpu: number[] }, from: number): { wall: number[]; cpu: number[] } {
  const n = Math.min(ytm.frames() - from, ytm.frameTimes.length)
  if (n <= 0) return { wall: [], cpu: [] }
  return { wall: ytm.frameTimes.slice(-n), cpu: ytm.frameCpu.slice(-n) }
}

/**
 * A frame's CPU-time budget in the tests, p95: the design budget is 8 ms (docs/BENCHMARK.md, 5–7 ms
 * measured idle), but a machine loaded 24 deep on 16 threads doubles even a thread's own CPU time
 * (10–14 ms measured: shared cores and cache). 20 ms still fails a real regression.
 */
export const FRAME_CPU_MS = 20

/** The 95th percentile (0 for none). */
export function p95(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length * 0.95)] ?? 0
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

/**
 * The status bar's clock draws a frame as each minute turns (§8.1): a count of the frames a still
 * screen draws gets that one when its window spans the turn (reproduced: a paused Arcade's 1.5 s
 * started at :59.3 drew 1). When the turn falls within the next `ms` (and 300 ms to spare), waits
 * until it's past; the caller settles the screen before counting.
 */
export async function clearOfMinute(ms: number): Promise<void> {
  const d = new Date()
  const left = 60_000 - (d.getSeconds() * 1000 + d.getMilliseconds())
  if (left < ms + 300) await sleep(left + 100)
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
