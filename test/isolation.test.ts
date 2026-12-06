/**
 * The tests never touch the user's daemon (the owner's songs skipped while the suite ran,
 * 2026-12-06): a stand-in user daemon plays in a root of its own while a test daemon, started the
 * way every test starts one, plays, skips, queues and stops. The user's socket, pidfile, now
 * playing, queue and files stay as they were, and nothing new lands in $XDG_RUNTIME_DIR.
 * `npm run guard:isolation` runs the whole suite against the same stand-in.
 */
import assert from "node:assert/strict"
import { after, test } from "node:test"
import { isolate, waitFor } from "./helpers.ts"
import { runtimeEntries, startUserDaemon, type UserDaemon } from "./isolation.ts"

let user: UserDaemon | null = null
after(async () => {
  await user?.stop()
})

test("a test daemon leaves the user's daemon, its root and $XDG_RUNTIME_DIR alone", { timeout: 180_000 }, async () => {
  const before = runtimeEntries()
  user = await startUserDaemon()
  const was = await user.snapshot()
  assert.ok(was.track && was.playing, "the user daemon plays")

  const { cleanup } = isolate("iso")
  try {
    // The test daemon streams the same local song (no YouTube needed to prove the isolation).
    process.env.YTM_DEMO = "1"
    process.env.YTM_TEST_STREAM_URL = user.env.YTM_TEST_STREAM_URL
    const { Client } = await import("../src/client.ts")
    const client = await Client.connect(true)
    await client.call("play", { query: "daft punk" })
    await waitFor(async () => (await client.call("status")).playing === true, 30_000, "the test daemon playing")
    await client.call("next")
    await client.call("queue.add", { query: "daft punk around the world" }).catch(() => undefined)
    await client.call("pause")
    client.close()
  } finally {
    delete process.env.YTM_DEMO
    delete process.env.YTM_TEST_STREAM_URL
    await cleanup()
  }

  const now = await user.snapshot()
  assert.equal(now.pid, was.pid, "the user's pidfile")
  assert.equal(now.socket, was.socket, "the user's socket (same file)")
  assert.equal(now.track, was.track, "the user's song")
  assert.equal(now.playing, true, "still playing")
  assert.deepEqual(now.queue, was.queue, "the user's queue")
  assert.equal(now.current, was.current, "the user's position in it")
  assert.deepEqual(now.files, was.files, "nothing new in the user's root")
  assert.deepEqual(runtimeEntries(), before, "nothing new in $XDG_RUNTIME_DIR")
})
