/**
 * An agent and the sign-in picker (red-team, second pass): an agent's `ui.do login` may open the
 * picker in the player, never more: no reimport straight to the confirmation, no read. Offline
 * daemon (test/offline.ts), made-up profiles: no real browser profile is looked at.
 */
import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { createTestApp } from "tui"
import { offline } from "./offline.ts"
import { sleep, waitFor } from "./helpers.ts"

const env = await offline("login-agent")
const { createYtm } = await import("../src/tui/app.ts")
const { Client } = await import("../src/client.ts")
const { hasCookies } = await import("../src/config.ts")
const PROFILES = [{ browser: "chrome" as const, profile: "Default", name: "Personal", dir: "/made/up/Default", signedIn: true, readable: true, lastUsed: Date.now() }]
let ytm: ReturnType<typeof createYtm>
let app: ReturnType<typeof createTestApp>
let agent: Awaited<ReturnType<typeof Client.connect>>

before(async () => {
  ytm = createYtm({ loginDetect: async () => PROFILES })
  app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
  agent = await Client.connect()
  await waitFor(() => ytm.state.booted, 20_000, "the TUI to reach the daemon")
})

after(async () => {
  ytm?.dispose()
  agent?.close()
  await env.cleanup()
})

test("an agent's ui.do login opens the picker on the list, nothing more (no reimport, no read)", async () => {
  // An agent the policy lets through (the user asked), with arguments that would skip to the confirmation.
  await agent.call("ui.do", { action: "login", args: { browser: "chrome", profile: "Default" }, source: "agent", userAsked: true })
  await waitFor(() => ytm.state.overlay?.kind === "login", 5000, "the picker opens")
  await sleep(300)
  app.advance(16)
  const screen = app.screen().join("\n")
  assert.match(screen, /Chrome\s+Personal/, "the list, as the user would see it")
  assert.doesNotMatch(screen, /ytm can reuse the YouTube Music sign-in|ytm puede reutilizar/, "an agent skipped to the confirmation")
  // Another agent call can't press anything: still the list, nothing read.
  await agent.call("ui.do", { action: "login", args: {}, source: "agent", userAsked: true })
  await sleep(300)
  app.advance(16)
  assert.doesNotMatch(app.screen().join("\n"), /ytm can reuse|ytm puede reutilizar|Reading cookies|Leyendo las cookies/)
  assert.equal(hasCookies(), false)
})
