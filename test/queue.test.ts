/**
 * Queue truth against the real daemon, YouTube Music and mpv (volume 0): the new queue shows at
 * once (A2), your picks land after your picks and survive Enter and moods (A3), move (A18), undo,
 * radio (A17), like/unlike (A6), artist and album pages, grouped search (A32).
 */
import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { Client } from "../src/client.ts"
import type { Track } from "../src/ytmusic.ts"
import { isolate, waitFor } from "./helpers.ts"

const env = isolate("queue")
let c: Client
const q = async () => (await c.call("queue.list")) as { current: number; tracks: Track[] }
const upcoming = async () => {
  const l = await q()
  return l.tracks.slice(l.current + 1)
}

before(async () => {
  c = await Client.connect()
})
after(async () => {
  c?.close()
  await env.cleanup()
})

test("A2: after play, queue.list is the new queue within 1 s", async () => {
  const r = await c.call("play", { query: "get lucky daft punk pharrell williams nile rodgers", when: "now" })
  const started = Date.now()
  const l = await q()
  assert.equal(l.tracks[0]!.id, r.track.id)
  assert.equal(l.current, 0)
  assert.ok(Date.now() - started < 1000)
  await waitFor(async () => (await q()).tracks.length > 5, 15_000, "the automix")
})

test("A3: a lands after your picks, before autoplay; N plays next", async () => {
  const a = await c.call("queue.add", { query: "tycho awake" })
  assert.equal(a.position, 1, "first pick right after the playing song")
  const b = await c.call("queue.add", { query: "bonobo kerala" })
  assert.equal(b.position, 2, "second pick after the first, not after 40 autoplay songs")
  const n = await c.call("queue.add", { query: "khruangbin time you and i", when: "next" })
  assert.equal(n.position, 1)
  const up = await upcoming()
  assert.deepEqual(
    up.slice(0, 3).map((t) => t.by),
    ["user", "user", "user"],
  )
  assert.equal(up[3]!.by, undefined, "autoplay after the picks")
})

test("A18 + undo: move a row, undo the move; remove a row, undo brings it back", async () => {
  const before = (await q()).tracks.map((t) => t.id)
  await c.call("queue.move", { from: 1, to: 4 })
  const moved = (await q()).tracks.map((t) => t.id)
  assert.equal(moved[4], before[1])
  await assert.rejects(c.call("queue.move", { from: 2, to: 0 }), /playing song/)
  assert.match((await c.call("queue.undo")).undone, /move/)
  assert.deepEqual((await q()).tracks.map((t) => t.id), before)
  const removed = await c.call("queue.remove", { index: 2 })
  assert.equal(removed.track.id, before[2])
  assert.match((await c.call("queue.undo")).undone, /remove/)
  assert.deepEqual((await q()).tracks.map((t) => t.id), before)
})

test("A3: a user mood and a new Enter keep your upcoming picks", async () => {
  const picks = (await upcoming()).filter((t) => t.by === "user").map((t) => t.id)
  assert.equal(picks.length, 3)
  await c.call("mood.set", { mood: "focus", reason: "test" })
  let up = await upcoming()
  assert.deepEqual(up.slice(0, 3).map((t) => t.id), picks, "picks first, then the mood's songs")
  assert.ok(up.length >= 10)
  assert.match((await c.call("queue.undo")).undone, /mood/)
  await c.call("play", { query: "parcels overnight", when: "now" })
  up = await upcoming()
  assert.deepEqual(up.slice(0, 3).map((t) => t.id), picks, "Enter on another song keeps them too")
})

test("A17: radio from a song replaces autoplay with its automix", async () => {
  const r = await c.call("radio", { videoId: "dm4tkSNKfFI" })
  assert.ok(r.queued > 5, JSON.stringify(r))
  const l = await q()
  assert.equal(l.tracks[l.current]!.id, "dm4tkSNKfFI")
})

test("A6: like then unlike a song that wasn't liked", async (t) => {
  const s = await c.call("status")
  if (s.tier === "signed-out") return t.skip("signed out")
  // A well-known public song the test likes and then unlikes, leaving the account as it was.
  const id = "dm4tkSNKfFI"
  const status = await c.call("status")
  if (status.liked) return t.skip("already liked by the account: left alone")
  const on = await c.call("like", { videoId: id, on: true })
  assert.equal(on.liked, true)
  const off = await c.call("like", { videoId: id, on: false })
  assert.equal(off.liked, false)
})

test("artist and album pages; grouped search", async () => {
  const artist = await c.call("artist", { name: "Daft Punk" })
  assert.match(artist.name, /Daft Punk/)
  assert.ok(artist.songs.length >= 5)
  const album = await c.call("album", { query: "random access memories daft punk" })
  assert.ok(album.tracks.length >= 8, album.name)
  const g = await c.call("search", { query: "daft punk", groups: true })
  assert.ok(g.songs.length > 0)
  assert.ok(g.artists.some((a: { name: string }) => /daft punk/i.test(a.name)), JSON.stringify(g.artists))
  assert.ok(g.albums.length > 0)
})
