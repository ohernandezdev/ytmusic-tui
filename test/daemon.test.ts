import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { Client } from "../src/client.ts"
import { isolate, sleep, waitFor, ytm, ytmJson } from "./helpers.ts"

// Moods need a library (a taste): the demo account's, never a real one (test/guard.ts).
process.env.YTM_DEMO = "1"
const env = isolate("daemon")
let client: Client

before(async () => {
  client = await Client.connect()
})

after(async () => {
  client?.close()
  await env.cleanup()
})

test("ytm play → status shows it playing", async () => {
  const r = ytm(["play", "get lucky daft punk pharrell williams nile rodgers"])
  assert.equal(r.code, 0, r.stderr)
  assert.match(r.stdout, /Get Lucky/)
  await waitFor(async () => ((await client.call("debug.mpv", { property: "time-pos" }).catch(() => 0)) as number) > 1, 15_000, "mpv time-pos > 1 s")
  const status = await client.call("status")
  assert.equal(status.playing, true)
  assert.match(status.track.title, /Get Lucky/)
  const now = ytm(["now"])
  assert.match(now.stdout, /^Playing: Get Lucky/m)
})

test("ytm queue add → `queued #N: Title — Artist`; the RPC returns the position; queue.move puts a row next", async () => {
  const r = ytm(["queue", "add", "tycho awake"])
  assert.equal(r.code, 0, r.stderr)
  const q = await client.call("queue.list")
  // A3: your pick goes after your picks (here: right after the playing song), not after autoplay.
  const at = q.tracks.findIndex((t: { by?: string }, i: number) => i > q.current && t.by === "user")
  assert.equal(at, q.current + 1)
  const added = q.tracks[at]
  // The player's numbers (QA r3 H3): the playing song is 1, the next 2.
  assert.equal(r.stdout.trim(), `queued #${at - q.current + 1}: ${added.title} — ${added.artists}`)
  const rpc = await client.call("queue.add", { videoId: added.id })
  assert.equal(rpc.position, rpc.index - q.current + 1)
  assert.equal(rpc.track.by, "user")
  const moved = await client.call("queue.move", { from: rpc.index })
  assert.equal(moved.position, 2, "next: 2")
  const after = await client.call("queue.list")
  assert.equal(after.tracks[after.current + 1].id, added.id)
  await client.call("queue.remove", { index: after.current + 1 })
  await client.call("queue.remove", { index: after.current + 1 })
})

test("analysis: bands are non-zero and ≥ 2 beats in 3 s", async () => {
  const started = Date.now()
  let maxBand = 0
  let first = -1
  let last = 0
  let frames = 0
  let fftMax = 0
  while (Date.now() - started < 3000) {
    const vis = await client.call("vis.frame", { count: 48, points: 0 })
    if (first < 0) first = vis.beats
    last = vis.beats
    maxBand = Math.max(maxBand, ...vis.bands)
    fftMax = Math.max(fftMax, vis.fftMs)
    frames++
    await sleep(16)
  }
  console.log(`analysis: ${frames} frames in 3 s, max band ${maxBand.toFixed(3)}, beats ${last - first}, fft max ${fftMax.toFixed(3)} ms`)
  assert.ok(maxBand > 0.05, `max band ${maxBand}`)
  assert.ok(last - first >= 2, `beats ${last - first}`)
})

test("mood (agent) → ≥ 10 tracks after the current one, current unchanged; etiquette errors", async () => {
  const before = await client.call("status")
  // The play above is a user action: the manual lock lasts 20 min. Move the daemon's clock past it.
  await client.call("debug.advance", { ms: 21 * 60_000 })
  const r = ytm(["mood", "debugging", "--agent", "--reason", "tests failing"])
  assert.equal(r.code, 0, r.stderr)
  const q = await client.call("queue.list")
  const after = await client.call("status")
  assert.equal(after.track.id, before.track.id, "current track unchanged")
  assert.ok(q.tracks.length - q.current - 1 >= 10, `upcoming ${q.tracks.length - q.current - 1}`)
  // The mood is the agent's; the song that plays is still the user's (QA r2 M8: source follows the song).
  assert.equal(q.source, "agent")
  assert.equal(after.source, "user")
  assert.equal(after.mood, "debugging")

  // A second agent call within 10 min → rate-limited.
  const limited = ytmJson(["mood", "focus", "--agent", "--reason", "again"])
  assert.equal(limited.data.error, "rate-limited")
  assert.ok(limited.data.retryAfter > 0)

  // After a manual next, an agent mood call → user-picked.
  assert.equal(ytm(["next"]).code, 0)
  const picked = ytmJson(["mood", "focus", "--agent", "--reason", "after next"])
  assert.equal(picked.data.error, "user-picked")
  assert.ok(picked.data.until)

  // Agents can't change the track now without userAsked.
  await client.call("debug.advance", { ms: 31 * 60_000 })
  const now = ytmJson(["mood", "focus", "--agent", "--now", "--reason", "x"])
  assert.equal(now.data.error, "user-asked-required")
  assert.equal(ytmJson(["next", "--agent"]).data.error, "user-asked-required")
  assert.equal(ytmJson(["play", "tycho awake", "--agent"]).data.error, "user-asked-required")
})

test("dj off rejects agent calls except status, taste and moods", async () => {
  assert.equal(ytm(["dj", "off"]).code, 0)
  const rejected = ytmJson(["next", "--agent"])
  assert.equal(rejected.data.error, "dj-off")
  assert.equal(ytm(["now", "--agent"]).code, 0)
  assert.equal(ytm(["dj", "on"]).code, 0)
})
