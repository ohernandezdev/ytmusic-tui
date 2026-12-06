/**
 * `npm run guard:isolation`: the whole suite against a stand-in user daemon (test/isolation.ts) in
 * a root of its own, paused on its song so nothing should move: afterwards its socket, pidfile,
 * song, queue and files are the same, and $XDG_RUNTIME_DIR holds no new ytm-* entry. Exit 1 if not.
 */
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { runtimeEntries, startUserDaemon } from "../test/isolation.ts"
import { ROOT, YTM } from "../test/helpers.ts"

const before = runtimeEntries()
const user = await startUserDaemon()
let code = 0
try {
  spawnSync(process.execPath, [YTM, "pause"], { env: user.env })
  const was = await user.snapshot()
  const suite = spawnSync("npm", ["test"], { cwd: ROOT, stdio: "inherit" })
  const now = await user.snapshot()
  for (const [what, a, b] of [
    ["pidfile", now.pid, was.pid],
    ["socket", now.socket, was.socket],
    ["song", now.track, was.track],
    ["paused", now.playing, was.playing],
    ["queue", now.queue, was.queue],
    ["position", now.current, was.current],
    ["files", now.files, was.files],
    ["$XDG_RUNTIME_DIR", runtimeEntries(), before],
  ] as const) {
    try {
      assert.deepEqual(a, b)
      console.log(`isolation: the user's ${what} unchanged`)
    } catch {
      console.error(`isolation: the user's ${what} CHANGED: ${JSON.stringify(b)} → ${JSON.stringify(a)}`)
      code = 1
    }
  }
  console.log(`isolation: the suite exited ${suite.status}`)
} finally {
  await user.stop()
}
process.exit(code)
