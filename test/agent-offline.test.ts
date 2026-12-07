/**
 * Agents through the real MCP server and daemon, offline (test/offline.ts): the queue order of the
 * user's asked-for adds (twittero). Deterministic: no YouTube, a local audio file.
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

