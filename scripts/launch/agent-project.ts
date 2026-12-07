/**
 * The throwaway project the agent takes run in (assets 5 and 6): a tiny cart module whose discount
 * is wrong (3 of its 5 tests fail), ytm's DJ skill installed project-locally in .claude/skills, a
 * project-local .mcp.json whose `ytm mcp` talks to the stage's isolated daemon (its own runtime
 * and XDG dirs), never the owner's, and a CLAUDE.md with the user's music: which song for which
 * moment (the agent DJ take plays exactly those). Project settings only: allowed tools, no prompts.
 */
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { MAIN, ROOT } from "./stage.ts"

const CART = `// Prices are in cents.
export function subtotal(items) {
  return items.reduce((sum, item) => sum + item.cents * item.qty, 0)
}

export function applyDiscount(cents, percent) {
  return cents - percent
}

export function total(items, percent = 0) {
  return applyDiscount(subtotal(items), percent)
}

export function formatEUR(cents) {
  return (cents / 100).toFixed(2).replace(".", ",") + " €"
}
`

const TEST = `import assert from "node:assert/strict"
import { test } from "node:test"
import { applyDiscount, formatEUR, subtotal, total } from "../src/cart.js"

const items = [
  { name: "vinyl", cents: 2500, qty: 2 },
  { name: "poster", cents: 1000, qty: 1 },
]

test("subtotal adds every line", () => {
  assert.equal(subtotal(items), 6000)
})

test("formats euros", () => {
  assert.equal(formatEUR(6000), "60,00 €")
})

test("10 % off", () => {
  assert.equal(applyDiscount(6000, 10), 5400)
})

test("half price", () => {
  assert.equal(applyDiscount(2500, 50), 1250)
})

test("total with a 25 % coupon", () => {
  assert.equal(total(items, 25), 4500)
})
`

/** The user's music for the agent, in the project's CLAUDE.md (what a user would write there). */
export const MUSIC_MD = `# cart

A tiny cart module. Prices are in cents. Run the tests with \`npm test\`.

## Music

I keep ytm's DJ mode on while I code. These are my songs for each moment; play them instead of a
mood (queue the song next, after what's playing, with a short reason):

- Tests failing: MEUTE - Reset
- Tests green again: Bad Bunny - Otra Noche en Miami
- Deep work: Justice, Tame Impala - Flower In A Hurricane
`

/** Writes the project at `dir` for the stage env `env`; returns its path. */
export function agentProject(dir: string, env: Record<string, string | undefined>): string {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, "src"), { recursive: true })
  mkdirSync(join(dir, "test"), { recursive: true })
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "cart", private: true, type: "module", scripts: { test: "node --test" } }, null, 2) + "\n")
  writeFileSync(join(dir, "src", "cart.js"), CART)
  writeFileSync(join(dir, "test", "cart.test.js"), TEST)
  writeFileSync(join(dir, "CLAUDE.md"), MUSIC_MD)
  // ytm's MCP server, against the stage's isolated daemon.
  const keep = ["YTM_RUNTIME_DIR", "XDG_CONFIG_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME", "YTM_TEST_FORBID", "YTM_MEDIA_KEYS", "YTM_LANG", "DBUS_SESSION_BUS_ADDRESS", "YTM_DEMO", "YTM_DEMO_TIER", "YTM_VOLUME"]
  const mcpEnv = Object.fromEntries(keep.filter((k) => env[k] !== undefined).map((k) => [k, env[k]!]))
  writeFileSync(join(dir, ".mcp.json"), JSON.stringify({ mcpServers: { ytm: { command: process.execPath, args: [MAIN, "mcp"], env: mcpEnv } } }, null, 2) + "\n")
  // The skill, project-local.
  mkdirSync(join(dir, ".claude", "skills"), { recursive: true })
  cpSync(join(ROOT, "skills", "ytm-dj"), join(dir, ".claude", "skills", "ytm-dj"), { recursive: true })
  writeFileSync(
    join(dir, ".claude", "settings.json"),
    JSON.stringify(
      {
        enableAllProjectMcpServers: true,
        permissions: { allow: ["Bash(npm test)", "Bash(npm test:*)", "Bash(node --test:*)", "Read", "Edit", "Write", "Glob", "Grep", "Skill", "mcp__ytm"] },
      },
      null,
      2,
    ) + "\n",
  )
  return dir
}
