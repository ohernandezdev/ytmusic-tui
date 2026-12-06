import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { connect } from "node:net"
import { join } from "node:path"
import { findExecutable } from "./doctor.ts"
import { socketPath } from "./paths.ts"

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

/** Starts the daemon in the background and waits until it answers. */
export async function startDetached(): Promise<void> {
  if (await daemonAlive()) return
  // main.ts from a checkout, main.js from the npm package's dist/.
  const main = join(import.meta.dirname, import.meta.filename.endsWith(".ts") ? "main.ts" : "main.js")
  // From a native build, process.execPath is the build itself: the daemon runs on Node.
  const node = /(^|\/)node$/.test(process.execPath) ? process.execPath : (findExecutable("node") ?? "node")
  const child = spawn(node, [main, "daemon"], { detached: true, stdio: "ignore", env: process.env })
  child.unref()
  const started = Date.now()
  while (Date.now() - started < 8000) {
    if (await daemonAlive()) return
    await new Promise((r) => setTimeout(r, 30))
  }
  throw new Error("the daemon did not start")
}

