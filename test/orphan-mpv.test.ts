/**
 * QA r3 first run H1: a killed daemon left mpv playing, and nothing in ytm could stop it (doctor
 * --fix deleted its socket, so it couldn't even be reached). Now mpv dies with its daemon (Linux:
 * a parent-death signal), and an mpv some daemon left anyway is stopped, then its socket removed,
 * by the next daemon's start (R, `ytm stop`) and by `ytm doctor --fix`. Offline, a runtime dir of
 * its own: nothing here can see the user's mpv.
 */
import assert from "node:assert/strict"
import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { after, test } from "node:test"
import { offline } from "./offline.ts"
import { sleep, waitFor, YTM } from "./helpers.ts"

const env = await offline("orphan-mpv")
const { Client } = await import("../src/client.ts")
const { mpvBehind } = await import("../src/repair.ts")
const { findExecutable } = await import("../src/doctor.ts")
const run = process.env.YTM_RUNTIME_DIR!
const strays: ChildProcess[] = []
after(async () => {
  for (const s of strays) s.kill("SIGKILL")
  await env.cleanup()
})
const linux = process.platform === "linux" ? false : "Linux (setpriv, /proc)"

/** A pid that isn't running (a daemon that's gone). */
function deadPid(): number {
  for (let pid = 4_000_000; ; pid--) {
    try {
      process.kill(pid, 0)
    } catch (error) {
      if ((error as { code?: string }).code === "ESRCH") return pid
    }
  }
}

/** An mpv as a gone daemon would have left it: idle, on an IPC socket named after that daemon. */
async function stray(): Promise<string> {
  const socket = join(run, `ytm-${deadPid()}.sock`)
  const mpv = spawn(findExecutable("mpv")!, ["--idle=yes", "--no-video", "--no-terminal", "--no-config", `--input-ipc-server=${socket}`], { stdio: "ignore", detached: true })
  strays.push(mpv)
  await waitFor(() => existsSync(socket) && mpvBehind(socket).length === 1, 10_000, "the stray mpv")
  return socket
}

test("mpv dies with its daemon, even a SIGKILLed one", { skip: linux }, async () => {
  const c = await Client.connect()
  await c.call("play", { query: "get lucky", when: "now" })
  await waitFor(async () => (await c.call("status")).playing === true, 20_000, "playing")
  c.close()
  const daemon = Number(readFileSync(join(run, "ytm.pid"), "utf8").trim())
  const socket = join(run, `ytm-${daemon}.sock`)
  const pids = mpvBehind(socket)
  assert.equal(pids.length, 1, "the daemon's mpv")
  process.kill(daemon, "SIGKILL")
  await waitFor(() => mpvBehind(socket).length === 0, 5000, "mpv gone with its daemon")
})

test("ytm doctor --fix stops an mpv a gone daemon left playing, then removes its socket", { skip: linux }, async () => {
  const socket = await stray()
  const r = spawnSync(YTM, ["doctor", "--fix"], { env: process.env, encoding: "utf8", timeout: 60_000 })
  assert.match(r.stdout, /an mpv still playing whose daemon is gone .* — stop it\n\s+fixed/, r.stdout)
  assert.deepEqual(mpvBehind(socket), [], "stopped")
  assert.equal(existsSync(socket), false, "its socket removed")
})

test("the next daemon's start (R, ytm stop) stops it too", { skip: linux }, async () => {
  const socket = await stray()
  const r = spawnSync(YTM, ["stop"], { env: process.env, encoding: "utf8", timeout: 60_000 })
  assert.equal(r.status, 0, r.stderr)
  await waitFor(() => mpvBehind(socket).length === 0, 5000, "the stray mpv stopped")
  assert.equal(existsSync(socket), false)
  await sleep(300)
})
