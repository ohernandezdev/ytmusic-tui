import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

export const ROOT = resolve(import.meta.dirname, "..")
export const YTM = join(ROOT, "bin", "ytm")

/**
 * Runs the tests against a daemon of their own: its socket in a fresh runtime dir, its history
 * and taste in a fresh state dir, volume 0, state.json read-only, and the etiquette clock movable.
 * Cookies come from the real config (ytm login).
 */
export function isolate(name: string): { cleanup: () => Promise<void> } {
  const runtime = mkdtempSync(join(process.env.XDG_RUNTIME_DIR || tmpdir(), `ytm-${name}-`))
  const state = mkdtempSync(join(tmpdir(), `ytm-state-${name}-`))
  process.env.YTM_RUNTIME_DIR = runtime
  process.env.XDG_STATE_HOME = state
  // The UI settings (theme, icons, images) of a fresh install, never the owner's state.json.
  process.env.YTM_STATE ??= join(state, "state.json")
  process.env.YTM_VOLUME = "0"
  process.env.YTM_TEST_CLOCK = "1"
  // The tests read the English strings (the UI defaults to Spanish).
  process.env.YTM_LANG ??= "en"
  // Even when the test process ends without its after() hooks: nothing it started keeps running.
  process.on("exit", () => killDaemon(runtime))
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
      rmSync(runtime, { recursive: true, force: true })
      rmSync(state, { recursive: true, force: true })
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
