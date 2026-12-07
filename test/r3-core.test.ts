/**
 * QA round 3 fixes in the daemon, the CLI and MCP, offline (test/offline.ts): one queue numbering
 * on screen and off it (flows H3), an undoable clear and no stale undo (flows M2), Settings › DJ's
 * undo of the agent's change only (Now Playing H2).
 */
import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { createTestApp } from "tui"
import { offline } from "./offline.ts"
import { sleep, waitFor, ytm as cli } from "./helpers.ts"

const env = await offline("r3-core")
const { createYtm } = await import("../src/tui/app.ts")
const { Client } = await import("../src/client.ts")
let ytm: ReturnType<typeof createYtm>
let app: ReturnType<typeof createTestApp>
let daemon: Awaited<ReturnType<typeof Client.connect>>
type Row = { id: string; title: string; by?: string }
const q = async () => (await daemon.call("queue.list")) as { current: number; tracks: Row[] }
const upcoming = async () => {
  const l = await q()
  return l.tracks.slice(l.current + 1).map((t) => t.title)
}
const tick = async (ms = 50) => {
  await sleep(ms)
  app.advance(16)
}
/** A fresh queue: Get Lucky playing, its radio after it, no undo history worth keeping. */
const fresh = async () => {
  // Picks from an earlier test would stay (A3: Enter keeps them): a clear first.
  await daemon.call("queue.clear")
  await daemon.call("play", { query: "get lucky", when: "now" })
  await waitFor(async () => (await q()).tracks.length > 6, 10_000, "the radio after the song")
  await waitFor(() => ytm.state.remote.track?.title.startsWith("Get Lucky") && ytm.state.queue.length > 6, 10_000, "the TUI follows")
}

before(async () => {
  ytm = createYtm()
  app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
  daemon = await Client.connect()
  await waitFor(() => ytm.state.connected && !ytm.state.home.loading, 20_000, "the TUI to reach the daemon")
  await fresh()
})

after(async () => {
  ytm?.dispose()
  daemon?.close()
  await env.cleanup()
})

/** The line of the screen that shows a title (the first one, below the row `after`). */
const lineOf = (title: string, after = -1) => app.screen().findIndex((l, i) => i > after && l.includes(title))

test("flows H3: one numbering — the queue tab, the toast, the Q marker, Mini, `ytm queue`, `queue rm` and MCP", async () => {
  await fresh()
  const add = cli(["queue", "add", "awake", "--json"])
  assert.equal(add.code, 0, add.stderr)
  const added = JSON.parse(add.stdout)
  assert.equal(added.position, 2, "the first pick plays next: 2 (the playing song is 1)")
  assert.equal(added.index, 2, "MCP's index: the same number")
  // The queue tab: ▶ 1 Get Lucky, 2 Awake.
  app.resize(160, 48)
  ytm.state.search.focused = false
  ytm.state.overlay = null
  ytm.run("view", { name: "queue" })
  ytm.state.focus = "player"
  await waitFor(() => ytm.state.queue.some((t) => t.title === "Awake"), 5000, "the TUI's queue")
  await tick(100)
  const playing = app.screen().findIndex((l) => /▶ 1\s+.*Get Lucky/.test(l))
  assert.ok(playing >= 0, `the playing row is ▶ 1\n${app.screen().join("\n")}`)
  assert.match(app.screen()[lineOf("Awake", playing)]!, /\b2\s/, "Awake is 2 on screen")
  // `ytm queue`: the same numbers.
  const text = cli(["queue"]).stdout.split("\n")
  assert.match(text[0]!, /^▶\s+1\. Get Lucky/)
  assert.match(text[1]!, /^\s+2\. Awake/)
  const third = (await q()).tracks[(await q()).current + 2]!
  assert.match(text[2]!, new RegExp(`^\\s+3\\. ${third.title.slice(0, 10).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`))
  assert.match(app.screen()[lineOf(third.title.slice(0, 20), playing)]!, /\b3\s/, "and 3 on screen is the same song")
  // ytm_queue_list says each row's number.
  const listed = JSON.parse(cli(["queue", "--json"]).stdout) as { tracks: (Row & { position: number | null })[]; current: number }
  assert.deepEqual(listed.tracks.slice(listed.current, listed.current + 3).map((t) => t.position), [1, 2, 3])
  // A song already queued shows its number in search results: Q2, the toast said #2.
  ytm.state.search.value = "awake"
  ytm.run("search", { query: "awake" })
  await waitFor(() => ytm.state.search.songs.some((t) => t.title === "Awake"), 5000, "the search")
  await tick(100)
  assert.match(app.screen()[lineOf("Awake")]!, /Q2\s/, "the Q marker is the queue's number")
  // Mini's up next: 2 Awake.
  app.resize(40, 10)
  ytm.state.view = "home"
  ytm.state.search.focused = false
  ytm.state.overlay = null
  await tick(100)
  assert.match(app.screen()[lineOf("Awake")]!, /^\s*\S*\s*2\s+Awake/, app.screen().join("\n"))
  app.resize(160, 48)
  // `ytm queue rm 3` removes what the screen called 3; MCP's descriptions say so.
  const rm = cli(["queue", "rm", "3", "--json"])
  assert.equal(rm.code, 0, rm.stderr)
  assert.equal(JSON.parse(rm.stdout).track.id, third.id)
  assert.equal(cli(["queue", "rm", "0"]).code, 1, "0 isn't a position")
  const { ACTIONS } = await import("../src/actions/registry.ts")
  for (const id of ["queue.remove", "queue.move", "queue.jump"]) {
    const desc = ACTIONS.find((a) => a.id === id)!.args.map((a) => a.description).join(" ")
    assert.match(desc, /2 = the next/, `${id}: ${desc}`)
    assert.doesNotMatch(desc, /1 = the next|1 = next/, id)
  }
})

test("flows M2: queue clear is undoable; an undo never reverts an add that already played", async () => {
  await fresh()
  const before = await upcoming()
  assert.equal(cli(["queue", "clear"]).code, 0)
  assert.deepEqual(await upcoming(), [])
  const undo = JSON.parse(cli(["undo", "--json"]).stdout)
  assert.match(undo.undone, /^clear /)
  assert.deepEqual(await upcoming(), before, "the cleared songs are back, in order")
  // A stale add: Awake queued, then played through. Undo must not touch the history (or anything).
  await daemon.call("queue.add", { query: "awake" })
  await daemon.call("next")
  await waitFor(async () => (await daemon.call("status")).track?.title === "Awake", 5000, "Awake plays")
  await daemon.call("next")
  await waitFor(async () => (await daemon.call("status")).track?.title !== "Awake", 5000, "past Awake")
  const was = await q()
  const stale = JSON.parse(cli(["undo", "--json"]).stdout)
  assert.equal(stale.undone, "", "nothing to undo")
  assert.deepEqual(await q(), was, "the queue is untouched")
})

test("Now Playing H2: undoing the agent's last change leaves the user's own pick", async () => {
  await fresh()
  // The agent queues Awake (the user asked it), then the user queues Kerala.
  const agent = cli(["queue", "add", "awake", "--agent", "--user-asked", "--reason", "calm"])
  assert.equal(agent.code, 0, agent.stderr)
  await daemon.call("queue.add", { query: "kerala" })
  assert.equal((await daemon.call("status")).agentUndo, true, "Settings › DJ › undo is on")
  const r = JSON.parse(cli(["undo", "--agent-change", "--json"]).stdout)
  assert.match(r.undone, /^add /)
  const up = await upcoming()
  assert.ok(!up.includes("Awake"), `the agent's Awake is gone: ${up.join(", ")}`)
  assert.equal(up[0], "Kerala", "the user's Kerala stays")
  assert.equal((await daemon.call("status")).agentUndo, false, "nothing of the agent's left: the item is off")
  assert.equal(JSON.parse(cli(["undo", "--agent-change", "--json"]).stdout).undone, "")
  assert.deepEqual((await upcoming()).slice(0, 1), ["Kerala"], "still there")
})

// Run first in its process too (--test-name-pattern): a player's first 2.5 s removed at once.
test("flows M1: removing the playing row names the key that removes it (Del), and that key does", async () => {
  await fresh()
  app.resize(160, 48)
  ytm.state.search.focused = false
  ytm.state.overlay = null
  ytm.run("view", { name: "queue" })
  ytm.state.focus = "list"
  ytm.state.lists.queue = { cursor: 0, top: 0 } as never
  await tick(100)
  app.press("delete")
  await tick()
  assert.equal(ytm.state.toast?.text, "Press Del again to remove the playing song")
  const before = (await daemon.call("status")).track.id
  app.press("delete")
  await waitFor(async () => (await daemon.call("status")).track?.id !== before, 5000, "the playing song removed")
})

test("first run M6: pause, resume and toggle report the state they leave (CLI text and --json)", async () => {
  await fresh()
  await waitFor(async () => (await daemon.call("status")).playing === true, 10_000, "playing")
  const seen: string[] = []
  for (let i = 0; i < 5; i++) {
    seen.push(cli(["pause"]).stdout.split(":")[0]!)
    seen.push(String(JSON.parse(cli(["resume", "--json"]).stdout).paused))
    seen.push(cli(["toggle"]).stdout.split(":")[0]!)
    seen.push(String(JSON.parse(cli(["toggle", "--json"]).stdout).paused))
  }
  assert.deepEqual(seen, Array(5).fill(["Paused", "false", "Paused", "false"]).flat())
})

test("Now Playing M1: an agent's radio from the playing song never queues that song again", async () => {
  await fresh()
  // Past the user's own 20-min lock (the play above).
  await daemon.call("debug.advance", { ms: 21 * 60_000 })
  const r = cli(["radio", "--agent", "--reason", "more like this", "--json"])
  assert.equal(r.code, 0, r.stdout + r.stderr)
  const l = await q()
  const playing = l.tracks[l.current]!
  assert.match(playing.title, /^Get Lucky/)
  const again = l.tracks.slice(l.current + 1).filter((t) => t.id === playing.id || /^Get Lucky/.test(t.title))
  assert.deepEqual(again.map((t) => `${t.title} (${t.by})`), [], "the playing song isn't queued again")
  assert.ok(l.tracks.slice(l.current + 1).some((t) => t.by === "agent"), "the radio's songs are queued, the agent's")
})
