/**
 * Live (npm run test:live): the TUI on today's YouTube Music, signed out (test/guard.ts), real audio
 * at volume 0. Invariants only: a typed search shows songs, Enter plays the selected one, a paused
 * screen draws nothing. YouTube's bot check refusing the stream skips it (test/live/bot.ts).
 */
import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { createTestApp } from "tui"
import { Client } from "../../src/client.ts"
import { createYtm, type Ytm } from "../../src/tui/app.ts"
import { isolate, sleep, waitFor } from "../helpers.ts"
import { botChecked } from "./bot.ts"

const env = isolate("live-tui")
let ytm: Ytm
let app: ReturnType<typeof createTestApp>
let client: Client
const mpv = (property: string) => client.call("debug.mpv", { property }).catch(() => null)

before(async () => {
  ytm = createYtm({ onQuit: () => undefined })
  app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
  client = await Client.connect()
  await waitFor(() => ytm.state.connected && !ytm.state.home.loading, 30_000, "the TUI to reach the daemon and load Home")
})

after(async () => {
  ytm?.dispose()
  client?.close()
  await env.cleanup()
})

test("live TUI: a search shows songs; Enter plays the selected one within 30 s; paused draws no frames", { timeout: 120_000 }, async (t) => {
  await waitFor(() => ytm.state.view === "search" && ytm.state.search.focused, 5000, "the search field")
  app.type("lofi hip hop")
  app.press("enter")
  await waitFor(() => !ytm.state.search.loading && ytm.state.search.songs.length > 0, 20_000, "songs")
  const picked = ytm.state.search.songs[0]!
  app.press("enter")
  const outcome = await waitFor(async () => {
    if (((await mpv("time-pos")) as number) > 1) return "audio"
    return botChecked(await client.call("status")) ? "bot" : null
  }, 30_000, "audio or the bot check")
  if (outcome === "bot") return t.skip(botChecked(await client.call("status"))!)
  await waitFor(() => ytm.state.remote.track?.id === picked.id, 5000, "the selected song playing")
  app.press("escape")
  app.press("escape")
  ytm.state.focus = "player"
  app.press("space")
  await waitFor(async () => (await mpv("pause")) === true, 5000, "mpv pause")
  await waitFor(() => ytm.state.remote.paused, 5000, "paused in the state")
  // What lands late (covers over the network, the up next) draws once: the screen settles first.
  const end = Date.now() + 15_000
  let seen = ytm.frames()
  let since = Date.now()
  while (Date.now() - since < 1000 && Date.now() < end) {
    await sleep(50)
    app.settle()
    if (ytm.frames() !== seen) {
      seen = ytm.frames()
      since = Date.now()
    }
  }
  const frames = ytm.frames()
  for (let i = 0; i < 10; i++) {
    await sleep(100)
    app.settle()
  }
  assert.equal(ytm.frames(), frames, "frames drawn while paused")
})
