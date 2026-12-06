/**
 * The action registry's parity: every action is bound to the CLI and MCP (and has a label in both
 * languages); keys don't collide; the CLI parses into the right arguments; the skill lists every tool.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { Client as McpClient } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { ACTIONS } from "../src/actions/registry.ts"
import { mcpName } from "../src/actions/types.ts"
import { parseArgs, resolveCli } from "../src/cli.ts"
import { en } from "../src/i18n/en.ts"
import { es } from "../src/i18n/es.ts"
import { ROOT, YTM } from "./helpers.ts"

const REQUIRED = ["toggle", "pause", "resume", "next", "prev", "seek", "volume", "queue.add", "queue.next", "queue.remove", "queue.move", "queue.undo", "like", "open.artist", "open.album", "radio", "search", "mood.set", "dj", "theme", "lang", "panel"]

test("the owner's list of actions is registered", () => {
  const ids = new Set(ACTIONS.map((a) => a.id))
  assert.deepEqual(REQUIRED.filter((id) => !ids.has(id)), [])
})

test("parity: every action has a CLI binding, an MCP tool, a label in es and en, and a mouse note", () => {
  const missing: string[] = []
  for (const a of ACTIONS) {
    if (!a.cli.length) missing.push(`${a.id}: no CLI`)
    if (!/^ytm_[a-z_]+$/.test(mcpName(a))) missing.push(`${a.id}: bad MCP name ${mcpName(a)}`)
    if (!(a.label in en) || !(a.label in es)) missing.push(`${a.id}: label ${a.label}`)
    if (!a.mouse) missing.push(`${a.id}: mouse`)
    if (!a.description) missing.push(`${a.id}: description`)
  }
  assert.deepEqual(missing, [])
  const ids = ACTIONS.map((a) => a.id)
  assert.equal(new Set(ids).size, ids.length, "unique ids")
  const tools = ACTIONS.map(mcpName)
  assert.equal(new Set(tools).size, tools.length, "unique MCP names")
})

test("every CLI spelling resolves back to its own action", () => {
  for (const a of ACTIONS) {
    for (const words of [a.cli, ...(a.cliAliases ?? [])]) assert.equal(resolveCli(words)?.action.id, a.id, words.join(" "))
  }
})

test("no two actions share a key", () => {
  const seen = new Map<string, string>()
  for (const a of ACTIONS) {
    for (const k of a.keys) {
      const key = `${k.key}${k.args ? JSON.stringify(k.args) : ""}`
      const bare = k.key
      const other = seen.get(bare)
      assert.ok(!other || other === a.id, `${bare}: ${other} and ${a.id}`)
      seen.set(bare, a.id)
      void key
    }
  }
})

test("CLI arguments: positional, rest, flags, on/off", () => {
  const p = (line: string) => {
    const r = resolveCli(line.split(" "))!
    return { id: r.action.id, ...parseArgs(r.action, r.rest) }
  }
  assert.deepEqual(p("play get lucky daft punk pharrell williams nile rodgers --next").args, { query: "get lucky daft punk pharrell williams nile rodgers", when: "next" })
  assert.deepEqual(p("queue mv 3 1").args, { from: 3, to: 1 })
  assert.equal(p("queue mv 3 1").id, "queue.move")
  assert.equal(p("queue").id, "queue.list")
  assert.deepEqual(p("panel visualizer off").args, { name: "visualizer", on: false })
  assert.deepEqual(p("like").args, {})
  assert.deepEqual(p("dj off").args, { on: false })
  assert.deepEqual(p("mood debugging --agent --reason tests").args, { mood: "debugging", reason: "tests" })
  assert.equal(p("mood debugging --agent --reason tests").agent, true)
  assert.deepEqual(p("seek +10").args, { seconds: "+10" })
  assert.deepEqual(p("theme cyan --bg plum").args, { accent: "cyan", bg: "plum" })
  assert.throws(() => p("lang fr"), /es, en/)
  assert.throws(() => p("queue rm"), /required/)
})

test("ytm mcp lists one tool per action, each with the etiquette", async () => {
  const transport = new StdioClientTransport({ command: YTM, args: ["mcp"], env: process.env as Record<string, string> })
  const mcp = new McpClient({ name: "ytm-parity", version: "1.0.0" })
  await mcp.connect(transport)
  const { tools } = await mcp.listTools()
  await mcp.close()
  assert.deepEqual(tools.map((t) => t.name).sort(), ACTIONS.map(mcpName).sort())
  assert.ok(tools.every((t) => (t.description ?? "").includes("user-picked")))
})

test("skills/ytm-dj/SKILL.md lists every MCP tool", () => {
  const skill = readFileSync(join(ROOT, "skills", "ytm-dj", "SKILL.md"), "utf8")
  assert.deepEqual(ACTIONS.map(mcpName).filter((n) => !skill.includes(`\`${n}\``)), [])
})

test("TUI keys come from the registry: space, Shift+→, L, G / B, Alt+V; no lower-case letter changes the account or the queue", async () => {
  const { KeyMap, capOf, helpGroups } = await import("../src/actions/keys.ts")
  const k = (name: string, text = "", mods: { ctrl?: boolean; alt?: boolean; shift?: boolean } = {}) =>
    ({ name, text, base: text || name, event: "press", ctrl: false, alt: false, shift: false, alone: true, ...mods }) as never
  const map = new KeyMap()
  const id = (r: unknown) => (r && typeof r === "object" && "action" in r ? (r as { action: { id: string } }).action.id : r)
  assert.equal(id(map.resolve(k("char", " "))), "toggle")
  const seek = map.resolve(k("right", "", { shift: true })) as { action: { id: string }; args: Record<string, unknown> }
  assert.equal(seek.action.id, "seek")
  assert.deepEqual(seek.args, { seconds: "+5" })
  assert.equal(id(map.resolve(k("right"))), "next")
  assert.equal(id(map.resolve(k("char", "L"))), "like")
  assert.equal(map.resolve(k("char", "l")), null, "l alone never likes")
  assert.equal(id(map.resolve(k("char", "G"))), "open.artist")
  assert.equal(id(map.resolve(k("char", "B"))), "open.album")
  assert.equal(id(map.resolve(k("char", "A"))), "queue.add")
  assert.equal(id(map.resolve(k("char", "U"))), "queue.undo")
  assert.equal(id(map.resolve(k("char", "v", { alt: true }))), "panel")
  assert.equal(id(map.resolve(k("char", "l", { ctrl: true }))), "login")
  // Account- or queue-changing actions never sit on a bare lower-case letter (typing goes to search).
  const { ACTIONS } = await import("../src/actions/registry.ts")
  for (const a of ACTIONS) {
    if (!["account", "user-queue", "safe-queue", "mood"].includes(a.cls)) continue
    for (const key of a.keys) {
      if (key.key === "o") continue // radio: only on a song row or the player (contextual in the TUI)
      assert.ok(!/^[a-z]$/.test(key.key), `${a.id} is on the bare key ${key.key}`)
    }
  }
  assert.equal(capOf("S-right"), "Shift+→")
  assert.equal(capOf("C-l"), "Ctrl+L")
  assert.equal(helpGroups().length, 4)
})
