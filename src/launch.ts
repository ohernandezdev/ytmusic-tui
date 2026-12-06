import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { connect } from "node:net"
import { basename, join } from "node:path"
import { findExecutable } from "./doctor.ts"
import { socketPath } from "./paths.ts"

/** The daemon's V8 semi-space cap, in MB. */
export const DAEMON_SEMI_SPACE_MB = 4

/**
 * glibc keeps freed memory in its arenas: after a DJ mood (pipes' 64 kB chunks, network buffers)
 * the daemon's RSS stayed ~40 MB over its heap. Blocks of 64 kB and up are mmapped (returned to
 * the system when freed), and two arenas instead of one per thread. Other libcs ignore these.
 */
export const DAEMON_MALLOC = { MALLOC_MMAP_THRESHOLD_: "65536", MALLOC_ARENA_MAX: "2" }

/** Whether something answers on the daemon's socket. */
export function daemonAlive(path = socketPath()): Promise<boolean> {
  return new Promise((resolve) => {
    if (!existsSync(path)) return resolve(false)
    const socket = connect(path)
    socket.once("connect", () => {
      socket.destroy()
      resolve(true)
    })
    socket.once("error", () => resolve(false))
  })
}

/** Whether an executable is Node itself (`node`, `node.exe`, `node24`…), not a native build of ytm. */
export function isNode(execPath: string): boolean {
  return /^node(\d+)?(\.exe)?$/i.test(basename(execPath))
}

/** Starts the daemon in the background and waits until it answers. */
export async function startDetached(): Promise<void> {
  if (await daemonAlive()) return
  // main.ts from a checkout, main.js from the npm package's dist/.
  const main = join(import.meta.dirname, import.meta.filename.endsWith(".ts") ? "main.ts" : "main.js")
  // From a native build, process.execPath is the build itself: the daemon runs on Node.
  const node = isNode(process.execPath) ? process.execPath : (findExecutable("node") ?? "node")
  // A small young generation: the daemon allocates little per second, and V8's default (up to
  // 32 MB a semi-space on a big machine) only holds garbage in RSS (docs/BENCHMARK.md, memory).
  const child = spawn(node, [`--max-semi-space-size=${DAEMON_SEMI_SPACE_MB}`, main, "daemon"], { detached: true, stdio: "ignore", windowsHide: true, env: { ...DAEMON_MALLOC, ...process.env } })
  child.unref()
  const started = Date.now()
  while (Date.now() - started < 8000) {
    if (await daemonAlive()) return
    await new Promise((r) => setTimeout(r, 30))
  }
  throw new Error("the daemon did not start")
}

