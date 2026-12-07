/**
 * Agents through the real MCP server and daemon, offline (test/offline.ts): the queue order of the
 * user's asked-for adds (twittero), the etiquette clocks (QA r2 Now Playing M1–M3) and who picked a
 * song (M8). Deterministic: no YouTube, a local audio file.
 */
import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { Client as McpClient } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { offline } from "./offline.ts"
import { waitFor, YTM } from "./helpers.ts"

const env = await offline("agent-offline")
const { Client } = await import("../src/client.ts")
let daemon: Awaited<ReturnType<typeof Client.connect>>
let mcp: McpClient

const text = (r: Record<string, unknown>) => (r.content as { text: string }[])[0]!.text
const tool = async (name: string, args: Record<string, unknown> = {}) => {
  const r = await mcp.callTool({ name, arguments: args })
  return { error: r.isError === true, body: JSON.parse(text(r)) }
}
const upcoming = async () => {
  const q = await daemon.call("queue.list")
  return (q.tracks as { title: string; by?: string }[]).slice(q.current + 1)
}

before(async () => {
  daemon = await Client.connect()
  mcp = new McpClient({ name: "ytm-test", version: "1.0.0" })
  await mcp.connect(new StdioClientTransport({ command: YTM, args: ["mcp"], env: process.env as Record<string, string> }))
})

after(async () => {
  await mcp?.close()
  daemon?.close()
  await env.cleanup()
})

test("twittero: three asked-for adds land A, B, C, each with its own index and position", async () => {
  await daemon.call("play", { query: "get lucky", when: "now" })
  await waitFor(async () => (await daemon.call("queue.list")).tracks.length > 3, 5000, "the radio after the song")
  const got: { index: number; position: number }[] = []
  for (const q of ["awake tycho", "kerala bonobo", "nightcall kavinsky"]) {
    const r = await tool("ytm_queue_add", { query: q, userAsked: true, reason: "asked" })
    assert.ok(!r.error, JSON.stringify(r.body))
    got.push({ index: r.body.index, position: r.body.position })
  }
  assert.deepEqual(got, [
    { index: 1, position: 1 },
    { index: 2, position: 2 },
    { index: 3, position: 3 },
  ])
  assert.deepEqual((await upcoming()).slice(0, 3).map((t) => t.title), ["Awake", "Kerala", "Nightcall"])
  // The returned index is the one queue_remove takes: removing #2 removes Kerala.
  const rm = await tool("ytm_queue_remove", { index: got[1]!.index, userAsked: true })
  assert.ok(!rm.error, JSON.stringify(rm.body))
  assert.equal(rm.body.track.title, "Kerala")
  // The user's own A still lands after the asked-for picks.
  await daemon.call("queue.add", { query: "midnight city" })
  assert.deepEqual((await upcoming()).slice(0, 3).map((t) => t.title), ["Awake", "Nightcall", "Midnight City"])
})

/** Past the user's 20-min lock and the agent's 10-min rate limit. */
const later = () => daemon.call("debug.advance", { ms: 21 * 60_000 })

test("QA r2 M1: a refused or failed agent call doesn't use up the agent's 10 minutes", async () => {
  await later()
  const none = await tool("ytm_queue_add", { query: "zzzz qqqq", reason: "calm music" })
  assert.ok(none.error)
  assert.equal(none.body.error, "no-results")
  const noReason = await tool("ytm_queue_add", { query: "awake" })
  assert.equal(noReason.body.error, "reason-required")
  const add = await tool("ytm_queue_add", { query: "kerala", reason: "calm music" })
  assert.ok(!add.error, JSON.stringify(add.body))
  // The one that went through counts.
  const again = await tool("ytm_queue_add", { query: "shadow chromatics", reason: "calm music" })
  assert.equal(again.body.error, "rate-limited")
})

test("QA r2 M2: settings and the DJ switch don't lock the agent out; picking music does", async () => {
  await later()
  await daemon.call("volume", { level: 10 })
  await daemon.call("eq.set", { on: false })
  await daemon.call("ui.do", { action: "theme", args: {} })
  const add = await tool("ytm_queue_add", { query: "midnight city", reason: "night coding" })
  assert.ok(!add.error, `volume, EQ and theme aren't music picks: ${JSON.stringify(add.body)}`)
  await later()
  await daemon.call("queue.add", { query: "breathe prodigy" })
  const locked = await tool("ytm_queue_add", { query: "galvanize", reason: "more energy" })
  assert.equal(locked.body.error, "user-picked", "the user's own add locks it")
  // DJ off, then on: the user invites the agent.
  await daemon.call("dj", { on: false })
  await daemon.call("dj", { on: true })
  const invited = await tool("ytm_queue_add", { query: "galvanize", reason: "more energy" })
  assert.ok(!invited.error, `DJ on invites the agent: ${JSON.stringify(invited.body)}`)
})

test("QA r2 M3: an agent's mood needs a reason", async () => {
  await later()
  const r = await tool("ytm_set_mood", { mood: "focus" })
  assert.ok(r.error)
  assert.equal(r.body.error, "reason-required")
})

test("QA r2 M8: who picked the song follows the song, in now-playing and the history", async () => {
  await later()
  const added = await tool("ytm_queue_add", { query: "lovely day", reason: "sunny" })
  assert.ok(!added.error, JSON.stringify(added.body))
  const q = await daemon.call("queue.list")
  const row = (q.tracks as { title: string }[]).findIndex((t, i) => i > q.current && t.title === "Lovely Day")
  await daemon.call("queue.jump", { index: row })
  assert.equal((await daemon.call("status")).source, "agent")
  // An autoplay song (nobody's pick but the user's player) is the user's.
  const next = await daemon.call("queue.list")
  const auto = (next.tracks as { by?: string }[]).findIndex((t, i) => i > next.current && !t.by)
  await daemon.call("queue.jump", { index: auto })
  const status = await daemon.call("status")
  assert.equal(status.source, "user", `${status.track.title} is autoplay, not the agent's`)
  await daemon.call("next")
  await waitFor(async () => ((await daemon.call("history", { limit: 5 })) as unknown[]).length >= 2, 5000, "the history")
  const history = (await daemon.call("history", { limit: 5 })) as { title: string; source: string }[]
  const byTitle = new Map(history.map((h) => [h.title, h.source]))
  assert.equal(byTitle.get("Lovely Day"), "agent")
  assert.equal(byTitle.get(status.track.title), "user")
})
