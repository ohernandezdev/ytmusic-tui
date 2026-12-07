/**
 * Live (npm run test:live): the demo library without cookies on today's YouTube Music, its songs
 * streamed signed out through yt-dlp. YouTube's bot check must stop the daemon on its fault (never
 * skip through the queue), and then the test is skipped with that reason, not passed.
 */
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { killDaemon, waitFor, YTM } from "../helpers.ts"

const dirs: string[] = []
const temp = (name: string) => {
  const dir = mkdtempSync(join(tmpdir(), `ytm-${name}-`))
  dirs.push(dir)
  return dir
}
const envFor = (name: string, extra: Record<string, string>): NodeJS.ProcessEnv => ({
  ...process.env,
  YTM_RUNTIME_DIR: temp(`${name}-run`),
  XDG_STATE_HOME: temp(`${name}-state`),
  XDG_CONFIG_HOME: temp(`${name}-config`),
  YTM_VOLUME: "0",
  YTM_TEST_CLOCK: "1",
  ...extra,
})
const run = (args: string[], env: NodeJS.ProcessEnv) => {
  const r = spawnSync(YTM, args, { env, encoding: "utf8", timeout: 60_000 })
  return { code: r.status ?? -1, stdout: r.stdout, stderr: r.stderr }
}
const started: NodeJS.ProcessEnv[] = []
after(() => {
  for (const env of started) {
    run(["stop"], env)
    killDaemon(env.YTM_RUNTIME_DIR!)
  }
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

test("live YTM_DEMO=1: the made-up library, real search, signed-out playback (or the bot-check fault)", async (t) => {
  const env = envFor("demo", { YTM_DEMO: "1" })
  started.push(env)
  const doctor = run(["doctor"], env)
  assert.equal(doctor.code, 0, doctor.stdout)
  assert.match(doctor.stdout, /^ok {2}demo YTM_DEMO=1/m)
  run(["daemon", "--detach"], env)
  const { Client } = await import("../../src/client.ts")
  const saved = process.env.YTM_RUNTIME_DIR
  process.env.YTM_RUNTIME_DIR = env.YTM_RUNTIME_DIR
  const client = await Client.connect(false)
  process.env.YTM_RUNTIME_DIR = saved
  try {
    const account = await client.call("account")
    assert.deepEqual([account.name, account.signedIn, account.demo], ["Demo Listener", true, true])
    const r = run(["play", "daft punk around the world"], env)
    assert.equal(r.code, 0, r.stderr)
    // Signed out, YouTube may answer yt-dlp with its bot check for a while: then the daemon must
    // stop on the `blocked` fault (no skip-through), which the test accepts and reports.
    const outcome = await waitFor(
      async () => {
        if (((await client.call("debug.mpv", { property: "time-pos" }).catch(() => 0)) as number) > 1) return "played"
        return (await client.call("status")).fault === "blocked" ? "blocked" : null
      },
      30_000,
      "signed-out playback (mpv time-pos > 1 s) or the bot-check fault",
    )
    const status = await client.call("status")
    assert.equal(status.tier, "free")
    if (outcome === "blocked") {
      // Stopped on the fault, not skipping through the queue: then the playback itself is untested.
      assert.equal(status.playing, false, "a bot check stops playback instead of skipping through the queue")
      return t.skip("signed out, YouTube's bot check refused the stream: the daemon stopped on its blocked fault")
    }
    console.log(`demo playback: ${status.kbps} kbps`)
  } finally {
    client.close()
  }
})
