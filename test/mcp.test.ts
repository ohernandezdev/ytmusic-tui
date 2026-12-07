import assert from "node:assert/strict"
import { after, test } from "node:test"
import { Client as McpClient } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { ACTIONS } from "../src/actions/registry.ts"
import { mcpName } from "../src/actions/types.ts"
import { Client } from "../src/client.ts"
import { isolate, waitFor, YTM, ytm } from "./helpers.ts"

// Moods need a library (a taste): the demo account's, never a real one (test/guard.ts).
process.env.YTM_DEMO = "1"
const env = isolate("mcp")
after(() => env.cleanup())

test("ytm mcp: one tool per action; ytm_now_playing, ytm_set_mood, ytm_queue_add, ytm_queue_undo", async () => {
  assert.equal(ytm(["play", "get lucky daft punk pharrell williams nile rodgers"]).code, 0)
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
  assert.deepEqual(names, ACTIONS.map(mcpName).sort(), "one tool per registered action")
  assert.ok(tools.every((t) => (t.description ?? "").includes("user-picked")), "every tool states the etiquette")

  const now = await mcp.callTool({ name: "ytm_now_playing", arguments: {} })
  const status = JSON.parse((now.content as { text: string }[])[0]!.text)
  assert.match(status.track.title, /Get Lucky/)

  const mood = await mcp.callTool({ name: "ytm_set_mood", arguments: { mood: "focus", reason: "starting a long implementation" } })
  assert.ok(!mood.isError, JSON.stringify(mood.content))
  const result = JSON.parse((mood.content as { text: string }[])[0]!.text)
  assert.equal(result.mood, "focus")
  assert.ok(result.added >= 10)

  // Agent permissions (src/policy.ts): one unasked change per 10 minutes, so a queue add right
  // after the mood is refused; asked by the user it goes through, and undo needs the user too.
  const text = (r: Record<string, unknown>) => (r.content as { text: string }[])[0]!.text
  const limited = await mcp.callTool({ name: "ytm_queue_add", arguments: { query: "tycho awake", reason: "something calm" } })
  assert.ok(limited.isError)
  assert.match(text(limited), /rate-limited/)
  const add = await mcp.callTool({ name: "ytm_queue_add", arguments: { query: "tycho awake", userAsked: true } })
  assert.ok(!add.isError, JSON.stringify(add.content))
  assert.ok(JSON.parse(text(add)).position >= 1)
  const unasked = await mcp.callTool({ name: "ytm_queue_undo", arguments: {} })
  assert.ok(unasked.isError)
  assert.match(text(unasked), /user-asked-required/)
  const undo = await mcp.callTool({ name: "ytm_queue_undo", arguments: { userAsked: true } })
  assert.match(text(undo), /add 1/)
  const login = await mcp.callTool({ name: "ytm_login", arguments: {} })
  assert.ok(login.isError, "agents can't sign in")

  const again = await mcp.callTool({ name: "ytm_set_mood", arguments: { mood: "writing", reason: "docs" } })
  assert.ok(again.isError)
  assert.match((again.content as { text: string }[])[0]!.text, /rate-limited/)
  await mcp.close()
})
