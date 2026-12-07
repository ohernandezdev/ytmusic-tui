/**
 * Queue edits against the real daemon, offline (test/offline.ts): QA round 2 core flows M1 (a
 * radio from a queued song plays it once) and M2 (jumping past your picks keeps them).
 */
import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { offline } from "./offline.ts"
import { waitFor } from "./helpers.ts"

const env = await offline("queue-offline")
const { Client } = await import("../src/client.ts")
let c: Awaited<ReturnType<typeof Client.connect>>
type Row = { id: string; title: string; by?: string }
const q = async () => (await c.call("queue.list")) as { current: number; tracks: Row[] }
const titles = async () => {
  const l = await q()
  return l.tracks.slice(l.current + 1).map((t) => t.title)
}

before(async () => {
  c = await Client.connect()
  await c.call("play", { query: "get lucky", when: "now" })
  await waitFor(async () => (await q()).tracks.length > 5, 5000, "the radio after the song")
})
after(async () => {
  c?.close()
  await env.cleanup()
})

test("QA r2 M1: a radio from one of your queued songs plays it once (it leaves the queue)", async () => {
  await c.call("queue.add", { query: "awake tycho" })
  await c.call("queue.add", { query: "kerala bonobo" })
  const awake = (await q()).tracks.find((t) => t.title === "Awake")!
  await c.call("radio", { videoId: awake.id })
  const l = await q()
  assert.equal(l.tracks[l.current]!.title, "Awake")
  const up = await titles()
  assert.ok(!up.includes("Awake"), `Awake plays and isn't queued again: ${up.join(", ")}`)
  assert.equal(up[0], "Kerala", "your other pick stays next")
})

test("QA r2 M2: jumping to a row past your picks keeps them, right after that row", async () => {
  await c.call("queue.add", { query: "nightcall" })
  const l = await q()
  // The picks: Kerala, Nightcall (1, 2); the row 4 below them is autoplay.
  const picks = l.tracks.slice(l.current + 1).filter((t) => t.by === "user").map((t) => t.title)
  assert.deepEqual(picks, ["Kerala", "Nightcall"])
  const target = l.current + 4
  const name = l.tracks[target]!.title
  assert.equal(l.tracks[target]!.by, undefined, "an autoplay row")
  await c.call("queue.jump", { index: target })
  const after = await q()
  assert.equal(after.tracks[after.current]!.title, name)
  assert.deepEqual((await titles()).slice(0, 2), ["Kerala", "Nightcall"], "the skipped picks play next")
})
