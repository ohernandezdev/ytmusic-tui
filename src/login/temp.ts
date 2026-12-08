/**
 * Private temp dirs for what a sign-in briefly holds (red-team H2): the cut-down cookie database
 * yt-dlp reads, yt-dlp's cookie jar. Each is 0700 (files in it 0600) and goes when the step ends,
 * when the process exits, and on Ctrl-C, SIGTERM or SIGHUP: after the shutdown steps registered
 * with `onShutdown` (a sign-in window's browser closing first) have run.
 */
import { chmodSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve, sep } from "node:path"

const live = new Set<string>()
const steps = new Set<() => Promise<void> | void>()
let hooked = false

function removeAll(): void {
  for (const dir of live) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    } catch {
      // Held (Windows): nothing more can be done at exit.
    }
    live.delete(dir)
  }
}

const SIGNALS: [NodeJS.Signals, number][] = [
  ["SIGINT", 130],
  ["SIGTERM", 143],
  ["SIGHUP", 129],
]

function hook(): void {
  if (hooked) return
  hooked = true
  process.once("exit", removeAll)
  for (const [signal, code] of SIGNALS) {
    process.once(signal, () => {
      // The registered steps first (each at most 10 s), then the temp dirs, then exit.
      const all = [...steps].map((f) => Promise.race([Promise.resolve().then(f), new Promise((r) => setTimeout(r, 10_000).unref())]))
      void Promise.allSettled(all).then(() => {
        removeAll()
        process.exit(code)
      })
    })
  }
}

/** A new private temp dir (`prefix` + random), removed by `dropTemp` or at exit and on a signal. */
export function privateTemp(prefix: string): string {
  hook()
  const dir = mkdtempSync(join(tmpdir(), prefix))
  chmodSync(dir, 0o700)
  live.add(dir)
  return dir
}

export function dropTemp(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  } catch {
    // Removed at exit.
    return
  }
  live.delete(dir)
}

/** Whether `path` is inside a temp dir of this process's that's still alive. */
export function inPrivateTemp(path: string): boolean {
  const p = resolve(path)
  return [...live].some((dir) => p === dir || p.startsWith(dir + sep))
}

/** A step that runs before the process exits on a signal (closing a sign-in window's browser); returns its removal. */
export function onShutdown(step: () => Promise<void> | void): () => void {
  hook()
  steps.add(step)
  return () => steps.delete(step)
}
