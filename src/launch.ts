import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { connect } from "node:net"
import { basename, join } from "node:path"
import { setFlagsFromString } from "node:v8"
import { findExecutable } from "./doctor.ts"
import { isPipe, socketPath } from "./paths.ts"

/** V8 favors memory over speed in the TUI (not allowed in NODE_OPTIONS: a flag on the command line). */
const TUI_SIZE_FLAG = "--optimize-for-size"

/** The daemon's (and the TUI's) V8 semi-space cap, in MB. */
export const DAEMON_SEMI_SPACE_MB = 4

/**
 * The TUI runs again under the same caps as the daemon (memory budget, test/memory.test.ts): a
 * frame's garbage grew V8's young generation to ~47 MB of heap for ~20 MB used, the TUI at
 * 122–126 MB RSS; capped, 27 MB of heap and ~105 MB. Node can't change the cap once running, so the
 * process replaces itself (process.execve, Node ≥ 23.11) before anything loads. Returns only when it
 * doesn't (already capped, Windows, YTM_NO_REEXEC).
 */
export function capTui(): void {
  // QA r3 motion M3: on a kitty terminal the images' data (the terrain's, 30 times a second) left
  // tens of MB of garbage between collections (the TUI at 120–207 MB); favoring size keeps it near
  // 100 MB with no measurable cost per frame. Set now (it applies at once) and passed on below.
  setFlagsFromString(TUI_SIZE_FLAG)
  const flag = `--max-semi-space-size=${DAEMON_SEMI_SPACE_MB}`
  const execve = (process as { execve?: (file: string, args: string[], env: NodeJS.ProcessEnv) => never }).execve
  if (!execve || process.platform === "win32" || process.env.YTM_NO_REEXEC || process.execArgv.some((a) => a.startsWith("--max-semi-space-size"))) return
  execve(process.execPath, [process.execPath, flag, TUI_SIZE_FLAG, ...process.execArgv, ...process.argv.slice(1)], { ...DAEMON_MALLOC, ...process.env, YTM_NO_REEXEC: "1" })
}

/**
 * glibc keeps freed memory in its arenas: after a DJ mood (pipes' 64 kB chunks, network buffers)
 * the daemon's RSS stayed ~40 MB over its heap. Blocks of 64 kB and up are mmapped (returned to
 * the system when freed), and two arenas instead of one per thread. Other libcs ignore these.
 */
export const DAEMON_MALLOC = { MALLOC_MMAP_THRESHOLD_: "65536", MALLOC_ARENA_MAX: "2" }

/** Whether something answers on the daemon's socket (a named pipe on Windows: nothing to stat). */
export function daemonAlive(path = socketPath()): Promise<boolean> {
  return new Promise((resolve) => {
    if (!isPipe(path) && !existsSync(path)) return resolve(false)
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
  // mpv, yt-dlp and ffmpeg before the daemon (it must answer within 8 s): a first run downloads
  // them here, with one progress line on stderr (stdout may be the MCP protocol).
  const { prepareTools } = await import("./deps.ts")
  await prepareTools(process.stderr)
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

