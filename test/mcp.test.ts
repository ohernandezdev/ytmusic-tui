import assert from "node:assert/strict"
import { after, test } from "node:test"
import { Client as McpClient } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { Client } from "../src/client.ts"
import { isolate, waitFor, YTM, ytm } from "./helpers.ts"

const env = isolate("mcp")
after(() => env.cleanup())

test("ytm mcp: lists the tools, calls ytm_now_playing and ytm_set_mood", async () => {
  assert.equal(ytm(["play", "daft punk get lucky"]).code, 0)
  const daemon = await Client.connect()
  await waitFor(async () => (await daemon.call("status")).playing, 15_000, "playing")
  // Past the manual lock of that play.
  await daemon.call("debug.advance", { ms: 21 * 60_000 })
  daemon.close()

  const transport = new StdioClientTransport({ command: YTM, args: ["mcp"], env: process.env as Record<string, string> })
  const mcp = new McpClient({ name: "ytm-test", version: "1.0.0" })
  await mcp.connect(transport)
  const { tools } = await mcp.listTools()
  const names = tools.map((t) => t.name).sort()
  console.log("tools:", names.join(", "))
  assert.deepEqual(names, ["ytm_control", "ytm_moods", "ytm_now_playing", "ytm_play", "ytm_queue", "ytm_search", "ytm_set_mood", "ytm_taste"])
  assert.ok(tools.every((t) => (t.description ?? "").includes("user-picked")), "every tool states the etiquette")

  const now = await mcp.callTool({ name: "ytm_now_playing", arguments: {} })
  const status = JSON.parse((now.content as { text: string }[])[0]!.text)
  assert.match(status.track.title, /Get Lucky/)

  const mood = await mcp.callTool({ name: "ytm_set_mood", arguments: { mood: "focus", reason: "starting a long implementation" } })
  assert.ok(!mood.isError, JSON.stringify(mood.content))
  const result = JSON.parse((mood.content as { text: string }[])[0]!.text)
  assert.equal(result.mood, "focus")
  assert.ok(result.added >= 10)

  const again = await mcp.callTool({ name: "ytm_set_mood", arguments: { mood: "writing", reason: "docs" } })
  assert.ok(again.isError)
  assert.match((again.content as { text: string }[])[0]!.text, /rate-limited/)
  await mcp.close()
})
