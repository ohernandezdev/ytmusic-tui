/**
 * What a new user meets: doctor and the account tier signed out (signed in: test/live), the demo library
 * (YTM_DEMO=1) and signed-out playback, and nothing that offers downloads.
 */
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { killDaemon, ROOT, sleep, testSongs, waitFor, YTM } from "./helpers.ts"

const dirs: string[] = []
function temp(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), `ytm-${name}-`))
  dirs.push(dir)
  return dir
}

/** An environment with its own daemon (every test is signed out: test/guard.ts). */
function envFor(name: string, extra: Record<string, string> = {}, signedOut = false): NodeJS.ProcessEnv {
  return {
    ...process.env,
    YTM_RUNTIME_DIR: temp(`${name}-run`),
    XDG_STATE_HOME: temp(`${name}-state`),
    ...(signedOut ? { XDG_CONFIG_HOME: temp(`${name}-config`) } : {}),
    YTM_VOLUME: "0",
    YTM_TEST_CLOCK: "1",
    ...extra,
  }
}

function run(args: string[], env: NodeJS.ProcessEnv, timeout = 60_000) {
  const r = spawnSync(YTM, args, { env, encoding: "utf8", timeout })
  return { code: r.status ?? -1, stdout: r.stdout, stderr: r.stderr }
}

function json<T = any>(args: string[], env: NodeJS.ProcessEnv): T {
  const r = run([...args, "--json"], env)
  return JSON.parse(r.stdout) as T
}

const started: NodeJS.ProcessEnv[] = []
after(async () => {
  for (const env of started) run(["stop"], env, 10_000)
  await sleep(500)
  for (const env of started) killDaemon(env.YTM_RUNTIME_DIR!)
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

test("doctor signed out: exits 0, sign-in is optional, tier signed-out", () => {
  const env = envFor("doctor-out", {}, true)
  const r = run(["doctor"], env)
  process.stdout.write(r.stdout)
  assert.equal(r.code, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /^ok {2}node /m)
  assert.match(r.stdout, /^ok {2}ffmpeg /m)
  assert.match(r.stdout, /^ok {2}yt-dlp-ejs /m)
  // Signed out plays music; signing in is opt-in (dogfood: no credential access by default).
  assert.match(r.stdout, /^-- {2}account signed out — music plays signed out; ytm login adds your library \(optional\)$/m)
  assert.doesNotMatch(r.stdout, /sudo/)
  assert.match(r.stdout, /^ok {2}tier signed out$/m)
  const d = json(["doctor"], env)
  assert.equal(d.ok, true)
  assert.equal(d.tier, "signed-out")
})

test("doctor with a missing requirement: exits 1 with the install command", () => {
  const bin = temp("doctor-path")
  spawnSync("ln", ["-s", process.execPath, join(bin, "node")])
  const env = { ...envFor("doctor-missing", {}, true), PATH: bin, HOME: temp("doctor-home") }
  const r = run(["doctor"], env)
  process.stdout.write(r.stdout)
  assert.equal(r.code, 1)
  assert.match(r.stdout, /^missing {2}mpv — /m)
  assert.match(r.stdout, /^missing {2}yt-dlp — install: uv tool install yt-dlp --with yt-dlp-ejs/m)
})

test("tier signed out: the daemon says signed-out", async () => {
  const env = envFor("tier-out", {}, true)
  started.push(env)
  run(["daemon", "--detach"], env)
  const status = await waitFor(() => {
    const s = json(["now"], env)
    return s.tier && s.tier !== "unknown" ? s : null
  }, 20_000, "status.tier")
  assert.equal(status.tier, "signed-out")
})

test("YTM_DEMO=1: a made-up signed-in library, search, and playback without cookies", async () => {
  // The local test songs under the recordings (npm test); signed-out yt-dlp streams: test/live.
  const env = envFor("demo", { YTM_DEMO: "1", ...(process.env.YTM_FIXTURES ? { YTM_TEST_STREAM_URL: `${testSongs()}/v{v}.webm` } : {}) })
  started.push(env)
  const doctor = run(["doctor"], env)
  assert.equal(doctor.code, 0, doctor.stdout)
  assert.match(doctor.stdout, /^ok {2}demo YTM_DEMO=1/m)
  run(["daemon", "--detach"], env)
  const { Client } = await import("../src/client.ts")
  const saved = process.env.YTM_RUNTIME_DIR
  process.env.YTM_RUNTIME_DIR = env.YTM_RUNTIME_DIR
  const client = await Client.connect(false)
  process.env.YTM_RUNTIME_DIR = saved
  try {
    const account = await client.call("account")
    assert.deepEqual([account.name, account.signedIn, account.demo], ["Demo Listener", true, true])
    const library = await client.call("library")
    assert.deepEqual(
      library.map((p: { name: string }) => p.name),
      ["Liked Music", "Night Drive", "Coffee & Code", "Sunday Morning", "Gym Bangers"],
    )
    const playlist = await client.call("playlist", { id: library[1].id })
    assert.equal(playlist.tracks.length, 6)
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
      assert.equal(status.playing, false, "a bot check stops playback instead of skipping through the queue")
      console.log("demo playback: YouTube's bot check on this network; the daemon stopped on the blocked fault")
    } else console.log(`demo playback: ${status.kbps} kbps`)
  } finally {
    client.close()
  }
})

test("no download or offline feature is offered anywhere", () => {
  const files = [
    "README.md",
    "skills/ytm-dj/SKILL.md",
    ...readdirSync(join(ROOT, "skills", "ytm-dj", "references")).map((f) => `skills/ytm-dj/references/${f}`),
    "src/main.ts",
    "src/cli.ts",
    "src/mcp.ts",
  ]
  for (const file of files) {
    const text = readFileSync(join(ROOT, file), "utf8")
    // "download" may appear only to say there is none, in yt-dlp's own flag names, or for the
    // player's own programs ytm fetches on first run (docs/PROVISIONING.md: "downloading mpv …").
    for (const line of text.split("\n")) {
      if (!/\b(download|offline)/i.test(line)) continue
      assert.match(line, /no download|doesn't download|does not download|never download|--skip-download|downloaded once|no offline|downloading (mpv|yt-dlp|ffmpeg) \d|YTM_NO_DOWNLOAD/i, `${file}: ${line}`)
    }
  }
})

test("the skill's frontmatter is valid YAML for `npx skills add`: plain scalars, no ': ' inside a value", () => {
  // QA dogfood: "below: no root" in the description made the skills CLI find no skill at all.
  const skill = readFileSync(join(ROOT, "skills", "ytm-dj", "SKILL.md"), "utf8")
  const front = skill.match(/^---\n([\s\S]*?)\n---\n/)?.[1]
  assert.ok(front, "frontmatter")
  const keys: string[] = []
  for (const line of front.split("\n")) {
    const m = line.match(/^([a-z-]+): (.+)$/)
    assert.ok(m, `not key: value: ${line}`)
    keys.push(m[1]!)
    assert.doesNotMatch(m[2]!, /: |^[\[{>|*&!%@`'"]| #/, `${m[1]} needs quoting in YAML`)
  }
  assert.deepEqual(keys, ["name", "description", "allowed-tools"])
})
