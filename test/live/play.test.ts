/**
 * Live (npm run test:live): the real account, today's YouTube Music, real streams through yt-dlp
 * and mpv (volume 0), the daemon, the CLI and the MCP server. Invariants only, never what YouTube
 * happens to return: a search finds songs, a song plays, pause pauses, an agent's mood answers in
 * time and every song in it was measured within its energy cap.
 */
import assert from "node:assert/strict"
import { after, test } from "node:test"
import { Client as McpClient } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { ACTIONS } from "../../src/actions/registry.ts"
import { mcpName } from "../../src/actions/types.ts"
import { Client } from "../../src/client.ts"
import { findMood } from "../../src/moods.ts"
import { isolate, waitFor, YTM, ytm, ytmJson } from "../helpers.ts"

const env = isolate("live-play")
let client: Client | null = null
after(async () => {
  client?.close()
  await env.cleanup()
})
const mpv = async (property: string) => (await client!.call("debug.mpv", { property }).catch(() => null)) as unknown

test("live: doctor signed in: the cookies are there, the tier is premium or free", () => {
  const r = ytm(["doctor"])
  assert.match(r.stdout, /^ok {2}cookies /m, r.stdout)
  const d = ytmJson(["doctor", "--refresh"])
  assert.ok(d.tier === "premium" || d.tier === "free", JSON.stringify(d.tier))
})

test("live: a search finds songs with video ids; play starts audio within 30 s; pause and resume reach mpv", { timeout: 120_000 }, async () => {
  const found = ytmJson(["search", "lofi"])
  assert.ok(Array.isArray(found.songs) && found.songs.length >= 1, "≥ 1 song")
  assert.ok(found.songs.every((t: { id?: string }) => typeof t.id === "string" && t.id.length === 11), "every song has a video id")
  client = await Client.connect()
  const started = performance.now()
  assert.equal(ytm(["play", "lofi"]).code, 0)
  await waitFor(async () => ((await mpv("time-pos")) as number) > 1, 30_000, "audio (mpv time-pos > 1 s)")
  console.log(`play → audio: ${Math.round(performance.now() - started)} ms`)
  const status = await client.call("status")
  assert.equal(status.playing, true)
  assert.ok(status.track?.id, "a track")
  assert.equal(ytm(["pause"]).code, 0)
  await waitFor(async () => (await mpv("pause")) === true, 5000, "mpv paused")
  assert.equal(ytm(["resume"]).code, 0)
  await waitFor(async () => (await mpv("pause")) === false, 5000, "mpv playing")
  const added = ytm(["queue", "add", "lofi"])
  assert.equal(added.code, 0, added.stderr)
  assert.match(added.stdout, /^queued #\d+: /)
})

test("live: MCP lists every action; an agent's mood answers within 60 s, each song measured within the cap", { timeout: 150_000 }, async () => {
  // Past the manual lock of the play above.
  await client!.call("debug.advance", { ms: 21 * 60_000 })
  const transport = new StdioClientTransport({ command: YTM, args: ["mcp"], env: process.env as Record<string, string> })
  const mcp = new McpClient({ name: "ytm-live", version: "1.0.0" })
  await mcp.connect(transport)
  try {
    const { tools } = await mcp.listTools()
    assert.deepEqual(tools.map((t) => t.name).sort(), ACTIONS.map(mcpName).sort())
    const started = performance.now()
    // The MCP client's own 60 s request timeout is part of the check.
    const r = await mcp.callTool({ name: "ytm_set_mood", arguments: { mood: "debugging", reason: "live test" } })
    const ms = Math.round(performance.now() - started)
    assert.ok(!r.isError, JSON.stringify(r.content))
    const result = JSON.parse((r.content as { text: string }[])[0]!.text)
    console.log(`agent mood: ${result.added} songs in ${ms} ms`)
    assert.ok(result.added >= 1, "some songs")
    // Each reason ends with how its measured energy reads; debugging's cap (0.5) is "steady" at most.
    const cap = findMood("debugging")!.energy + 0.2
    assert.ok(cap <= 0.55)
    for (const t of result.tracks as { title: string; reason: string }[]) assert.match(t.reason, / · (calm|steady)( · |$)/, `${t.title}: ${t.reason}`)
  } finally {
    await mcp.close()
  }
})
