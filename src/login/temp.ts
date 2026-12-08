/**
 * Private temp dirs for what a sign-in briefly holds (red-team H2): the cut-down cookie database
 * yt-dlp reads, yt-dlp's cookie jar. Each is 0700 (files in it 0600) and goes when the step ends,
 * when the process exits, and on Ctrl-C, SIGTERM or SIGHUP: after the shutdown steps registered
 * with `onShutdown` (a sign-in window's browser closing first) have run.
 */
import { chmodSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs"
import { restrictDirToUser } from "../config.ts"
import { claim, ownerOf } from "./owner.ts"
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
  // Whose it is, first (P4: a sweep during the ACL step leaves it alone): a SIGKILL skips every
  // exit hook, so the next ytm sweeps it once its owner is gone.
  claim(dir)
  // Windows' %TEMP% lets SYSTEM and Administrators in: what goes in here is the user's alone (N4).
  restrictDirToUser(dir)
  live.add(dir)
  return dir
}

/**
 * The private temp dirs a killed ytm left (SIGKILL: no exit hook ran), with what they held (a
 * filtered cookie database, yt-dlp's jar): removed when their owner is gone (owner.ts). One with
 * no owner file is from before owners: removed once a minute old.
 */
export async function sweepPrivateTemps(): Promise<number> {
  let n = 0
  let entries: string[] = []
  try {
    entries = readdirSync(tmpdir()).filter((e) => e.startsWith("ytm-read-") || e.startsWith("ytm-login-"))
  } catch {
    return 0
  }
  for (const e of entries) {
    const dir = join(tmpdir(), e)
    const owner = await ownerOf(dir)
    let old = false
    try {
      old = Date.now() - statSync(dir).mtimeMs > 60_000
    } catch {
      continue
    }
    if (owner === "gone" || (owner === "none" && old)) {
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
        n++
      } catch {
        // Held: the next sweep.
      }
    }
  }
  return n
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
