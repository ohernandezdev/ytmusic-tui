/**
 * The TUI against a real daemon, offline (test/offline.ts): the screen as a terminal would show
 * it, driven by keys, clicks and resizes. QA round 2 fixes that show on screen.
 */
import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { createTestApp } from "tui"
import { offline } from "./offline.ts"
import { sleep, waitFor, ytm as cli } from "./helpers.ts"

const env = await offline("tui-offline")
const { createYtm } = await import("../src/tui/app.ts")
const { Client } = await import("../src/client.ts")
let ytm: ReturnType<typeof createYtm>
let app: ReturnType<typeof createTestApp>
let daemon: Awaited<ReturnType<typeof Client.connect>>

const screen = () => app.screen().join("\n")
const tick = async (ms = 50) => {
  await sleep(ms)
  app.advance(16)
}

before(async () => {
  ytm = createYtm()
  app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
  daemon = await Client.connect()
  await waitFor(() => ytm.state.connected && !ytm.state.home.loading, 20_000, "the TUI to reach the daemon")
  await daemon.call("play", { query: "get lucky", when: "now" })
  await waitFor(() => ytm.state.remote.track?.title.startsWith("Get Lucky") && ytm.state.queue.length > 5, 10_000, "Get Lucky playing")
  ytm.state.search.focused = false
  ytm.state.focus = "player"
  ytm.state.view = "home"
  await tick()
})

after(async () => {
  ytm?.dispose()
  daemon?.close()
  await env.cleanup()
})

test("QA r2 M5: `ytm artist … --show` and `ytm album … --show` open the page in the open player", async () => {
  const r = cli(["artist", "Kavinsky", "--show"])
  assert.equal(r.code, 0, r.stderr)
  await waitFor(() => ytm.state.view === "page" && ytm.state.page?.kind === "artist" && ytm.state.page.title === "Kavinsky" && !ytm.state.page.loading, 5000, "Kavinsky's page")
  const a = cli(["album", "discovery", "--show"])
  assert.equal(a.code, 0, a.stderr)
  await waitFor(() => ytm.state.page?.kind === "album" && ytm.state.page.title === "Discovery" && !ytm.state.page.loading, 5000, "Discovery's page")
  // Without --show the player stays where it is.
  cli(["artist", "Tycho"])
  await tick(200)
  assert.equal(ytm.state.page?.title, "Discovery")
  ytm.state.view = "home"
  ytm.state.page = null
  ytm.state.pages = []
})
