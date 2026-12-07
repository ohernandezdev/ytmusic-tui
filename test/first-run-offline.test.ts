/**
 * A fresh player (no history, nothing playing) opens on Search with the field focused (§15.8).
 * Its first q typed a "q" into the field instead of opening the quit menu; a word that starts with
 * q ("queen") still goes to the search. Offline (test/offline.ts), a daemon of its own.
 */
import assert from "node:assert/strict"
import { after, test } from "node:test"
import { createTestApp } from "tui"
import { offline } from "./offline.ts"
import { sleep, waitFor } from "./helpers.ts"

const env = await offline("first-run")
const { createYtm } = await import("../src/tui/app.ts")
let quit = 0
const ytm = createYtm({ onQuit: () => quit++ })
const app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
after(async () => {
  ytm.dispose()
  await env.cleanup()
})

test("a fresh player: q opens the quit menu; q then a letter is a word in the search", async () => {
  await waitFor(() => ytm.state.connected && ytm.state.firstRun, 20_000, "a first run")
  assert.equal(ytm.state.search.focused, true, "Search, focused")
  app.press("q")
  await sleep(50)
  assert.equal(ytm.state.overlay?.kind === "menu" && ytm.state.overlay.quit, true, "the quit menu")
  assert.equal(ytm.state.search.value, "", "no q in the field")
  app.press("escape")
  assert.equal(ytm.state.overlay, null)
  // A word: q, then u, … : the search reads "queen shakira", nothing quit.
  app.type("queen shakira")
  await sleep(50)
  assert.equal(ytm.state.search.value, "queen shakira")
  assert.equal(quit, 0)
  // Typing already: a q is a letter.
  app.type(" q")
  assert.equal(ytm.state.search.value, "queen shakira q")
  assert.equal(ytm.state.overlay, null)
})
