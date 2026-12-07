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

/** Puts the TUI on Home with the player focused, at a size. */
const home = async (w = 160, h = 48) => {
  app.resize(w, h)
  ytm.state.view = "home"
  ytm.state.page = null
  ytm.state.pages = []
  ytm.state.tabletTab = "now"
  ytm.state.search.focused = false
  ytm.state.focus = "player"
  ytm.state.overlay = null
  ytm.state.toast = null
  await tick()
}

test("QA r2 H1: hiding a panel hands its focus to the player; its keys don't act on it unseen", async () => {
  await home()
  await daemon.call("queue.add", { query: "awake" })
  await waitFor(() => ytm.state.queue.some((t) => t.title === "Awake"), 3000, "Awake queued")
  app.press("tab")
  await tick()
  assert.equal(ytm.state.focus, "list", "Tab from the player: the queue")
  app.press("alt+e")
  await tick()
  assert.equal(ytm.state.focus, "player", "the queue hidden: the player")
  const before = (await daemon.call("queue.list")).tracks.length
  app.press("delete")
  await tick(200)
  assert.equal((await daemon.call("queue.list")).tracks.length, before, "Supr removed nothing from the hidden queue")
  app.press("alt+e")
  // The EQ: focused, then hidden.
  app.press("alt+g")
  await tick()
  while (ytm.state.focus !== "eq") app.press("tab")
  app.press("alt+g")
  await tick()
  assert.equal(ytm.state.focus, "player", "the EQ hidden: the player")
  // A size without the sidebar takes the nav's focus too.
  ytm.state.focus = "nav"
  app.resize(96, 30)
  await tick()
  assert.equal(ytm.state.focus, "player")
})

test("QA r2 H2: Mobile reaches the queue (Tab, Alt+E), shows it, and Esc goes back to the player", async () => {
  await home(56, 28)
  assert.ok(!screen().includes("Awake"), "the player card")
  app.press("tab")
  await tick()
  assert.equal(ytm.state.focus, "list")
  assert.match(screen(), /Awake/, "the queue on screen")
  app.press("escape")
  await tick()
  assert.equal(ytm.state.focus, "player")
  assert.ok(!screen().includes("Awake"), "back to the player")
  app.press("alt+e")
  await tick()
  assert.match(screen(), /Awake/, "Alt+E shows the queue")
  assert.match(ytm.state.toast?.text ?? "", /Queue shown/)
  app.press("alt+e")
  await tick()
  assert.ok(!screen().includes("Awake"))
  // A panel this size can't draw isn't "shown".
  app.press("alt+b")
  assert.match(ytm.state.toast?.text ?? "", /Sidebar: no room at this size/)
})

test("QA r2 core M3 / Now Playing M5: a toast covers neither a border, / Search, ? Help nor the clock", async () => {
  for (const [w, h] of [[160, 48], [128, 40], [96, 30], [56, 28], [60, 10]] as const) {
    await home(w, h)
    const clock = ytm.state.remote ? app.screen()[1]!.match(/\d\d:\d\d/)?.[0] : undefined
    await ytm.run("queue.add", { query: "kerala bonobo" })
    await tick(250)
    const lines = app.screen()
    const y = lines.findIndex((l) => l.includes("Queued #"))
    assert.ok(y >= 0, `${w}×${h}: the toast shows`)
    const line = lines[y]!
    const x = [...line.slice(0, line.indexOf("▐ ✓"))].length
    // Not on a frame's border: no rule (━ ─) right beside it.
    const start = line.indexOf("▐ ✓")
    const end = line.indexOf("▌", start) + 1
    assert.ok(!/[━─]/.test(line.slice(Math.max(0, start - 2), start) + line.slice(end, end + 2)), `${w}×${h}: on a border: ${line}`)
    if (lines.some((l) => l.includes("Search") && l.includes("Help"))) assert.ok(lines.some((l) => /\/.*Search.*\?.*Help/.test(l)), `${w}×${h}: / Search and ? Help stay`)
    if (clock && y === 1) assert.ok(line.includes(clock), `${w}×${h}: the clock stays: ${line}`)
    assert.ok(x > 0 && y > 0 && y < h - 1, `${w}×${h}: inside the shell (${x}, ${y})`)
  }
})
