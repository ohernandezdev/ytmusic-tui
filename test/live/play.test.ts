/**
 * Live (npm run test:live): today's YouTube Music, real streams through yt-dlp and mpv (volume 0),
 * the daemon, the CLI and the MCP server, signed out (test/guard.ts: no test has the account).
 * Invariants only, never what YouTube happens to return: a search finds songs, a song plays,
 * pause pauses, an agent's mood answers in time and every song in it was measured within its
 * energy cap. YouTube's bot check (it refuses some signed-out streams) skips a test with that
 * reason (test/live/bot.ts), never passes it.
 */
import assert from "node:assert/strict"
import { after, test } from "node:test"
import { Client as McpClient } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { ACTIONS } from "../../src/actions/registry.ts"
import { mcpName } from "../../src/actions/types.ts"
import { Client } from "../../src/client.ts"
import { isolate, waitFor, YTM, ytm, ytmJson } from "../helpers.ts"
import { botChecked, streamBotChecked } from "./bot.ts"

const env = isolate("live-play")
let client: Client | null = null
let firstSong = ""
after(async () => {
  client?.close()
  await env.cleanup()
})
const mpv = async (property: string) => (await client!.call("debug.mpv", { property }).catch(() => null)) as unknown

test("live: a search finds songs with video ids", () => {
  const found = ytmJson(["search", "lofi"])
  assert.ok(Array.isArray(found.songs) && found.songs.length >= 1, "≥ 1 song")
  assert.ok(found.songs.every((t: { id?: string }) => typeof t.id === "string" && t.id.length === 11), "every song has a video id")
  firstSong = found.songs[0].id
})

test("live: play starts audio within 30 s (or the bot check refuses it); pause and resume reach mpv", { timeout: 120_000 }, async (t) => {
  client = await Client.connect()
  const started = performance.now()
  assert.equal(ytm(["play", "lofi"]).code, 0)
  const outcome = await waitFor(async () => {
    if (((await mpv("time-pos")) as number) > 1) return "audio"
    return botChecked(await client!.call("status")) ? "bot" : null
  }, 30_000, "audio (mpv time-pos > 1 s) or the bot check")
  if (outcome === "bot") return t.skip(botChecked(await client.call("status"))!)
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

test("live: MCP lists every action; an agent's mood answers within 60 s, each song measured within the cap", { timeout: 150_000 }, async (t) => {
  // Measuring a mood's songs streams them through yt-dlp: the bot check would leave none.
  const bot = await streamBotChecked(firstSong || "5qap5aO4i9A")
  if (bot) return t.skip(bot)
  client ??= await Client.connect()
  await client.call("debug.advance", { ms: 31 * 60_000 })
  const transport = new StdioClientTransport({ command: YTM, args: ["mcp"], env: process.env as Record<string, string> })
  const mcp = new McpClient({ name: "ytm-live", version: "1.0.0" })
  await mcp.connect(transport)
  try {
    const { tools } = await mcp.listTools()
    assert.deepEqual(tools.map((x) => x.name).sort(), ACTIONS.map(mcpName).sort())
    const started = performance.now()
    // The MCP client's own 60 s request timeout is part of the check.
    const r = await mcp.callTool({ name: "ytm_set_mood", arguments: { mood: "debugging", reason: "live test" } })
    const ms = Math.round(performance.now() - started)
    assert.ok(!r.isError, JSON.stringify(r.content))
    const result = JSON.parse((r.content as { text: string }[])[0]!.text)
    console.log(`agent mood: ${result.added} songs in ${ms} ms`)
    assert.ok(result.added >= 1, "some songs")
    // Each reason ends with how its measured energy reads; debugging's cap (0.5) reads "steady" at most.
    for (const x of result.tracks as { title: string; reason: string }[]) assert.match(x.reason, / · (calm|steady)( · |$)/, `${x.title}: ${x.reason}`)
  } finally {
    await mcp.close()
  }
})
