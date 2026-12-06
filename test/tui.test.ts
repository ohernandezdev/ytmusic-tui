import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { after, before, test } from "node:test"
import { createTestApp } from "tui"
import { createYtm, type Ytm } from "../src/app.ts"
import { Client } from "../src/client.ts"
import { socketPath } from "../src/paths.ts"
import { isolate, sleep, waitFor } from "./helpers.ts"

const env = isolate("tui")
let ytm: Ytm
let app: ReturnType<typeof createTestApp>
let client: Client

const screen = () => app.screen()
const dump = (label: string) => console.log(`\n--- ${label} (${app.screen().length} rows) ---\n${app.screen().join("\n")}\n---`)
/** The compact player's first line (80×24: row 21). */
const playerLine = () => screen()[21] ?? ""
/** An mpv property, or null while mpv has none (idle, loading). */
const mpv = (property: string) => client.call("debug.mpv", { property }).catch(() => null)

before(async () => {
  ytm = createYtm()
  app = createTestApp({ ...ytm.options, columns: 80, rows: 24 })
  client = await Client.connect()
  await waitFor(() => ytm.state.connected, 10_000, "the TUI to reach the daemon")
})

after(async () => {
  ytm?.dispose()
  client?.close()
  await env.cleanup()
  setTimeout(() => {
    const handles = (process as any)._getActiveHandles().map((h: any) => h.constructor?.name + (h.constructor?.name === "Socket" ? `(${h.remoteAddress ?? h._pipeName ?? h.localAddress ?? "?"})` : ""))
    console.log("active handles after cleanup:", handles.join(", "))
  }, 3000).unref()
})

test("1. search 'Daft Punk Get Lucky' → a Get Lucky row within 10 s", async () => {
  app.press("/")
  app.type("Daft Punk Get Lucky")
  const started = performance.now()
  app.press("enter")
  await waitFor(() => screen().some((l) => /^\s+\d+\s+Get Lucky/.test(l)), 10_000, "a Get Lucky row")
  console.log(`search: results on screen ${Math.round(performance.now() - started)} ms after Enter (daemon reply ${Math.round(ytm.state.search.lastMs)} ms)`)
  dump("Search 80×24")
})

test("2. Enter → mpv time-pos > 1 s within 10 s; ▶ and the title on player line 1", async () => {
  const started = performance.now()
  app.press("enter")
  await waitFor(async () => ((await mpv("time-pos")) as number) > 0, 10_000, "audio")
  const audio = performance.now() - started
  await waitFor(async () => ((await mpv("time-pos")) as number) > 1, 10_000, "time-pos > 1 s")
  console.log(`Enter→audio (mpv time-pos > 0): ${Math.round(audio)} ms`)
  await waitFor(() => /^ ▶ Get Lucky/.test(playerLine()), 5000, "▶ on the player line")
})

test("3. space → mpv pause and ❚❚; space again → playing", async () => {
  app.press("space")
  await waitFor(async () => (await mpv("pause")) === true, 5000, "mpv pause")
  await waitFor(() => playerLine().startsWith(" ❚❚ Get Lucky"), 5000, "❚❚")
  app.press("space")
  await waitFor(async () => (await mpv("pause")) === false, 5000, "mpv playing")
  await waitFor(() => playerLine().startsWith(" ▶ "), 5000, "▶ again")
})

test("4. n → a different video plays within 10 s", async () => {
  const first = ytm.state.remote.track!.id
  await waitFor(() => ytm.state.queue.length > 1, 10_000, "the automix")
  const started = performance.now()
  app.press("n")
  await waitFor(() => ytm.state.remote.track && ytm.state.remote.track.id !== first, 10_000, "the next track")
  await waitFor(async () => ytm.state.remote.playing && ((await mpv("time-pos")) as number) > 0, 10_000, "its audio", 20)
  console.log(`n→audio: ${Math.round(performance.now() - started)} ms (no prefetch: the track was < 50% in)`)
})

test("5. + from 0 → Vol 5% and mpv volume 5", async () => {
  assert.equal(ytm.state.remote.volume, 0)
  app.type("+") // press("+") would split the shortcut on "+"
  await waitFor(async () => (await mpv("volume")) === 5, 5000, "mpv volume 5")
  await waitFor(() => playerLine().includes(" 5%"), 5000, "5% on screen")
  app.press("-")
  await waitFor(async () => (await mpv("volume")) === 0, 5000, "mpv volume 0")
})

test("6. resize to 60×20 → the size message", () => {
  app.resize(60, 20)
  const s = screen()
  assert.ok(s.some((l) => l.includes("Terminal too small")), s.join("\n"))
  assert.ok(s.some((l) => l.includes("need 80×24 · have 60×20")))
  dump("too small 60×20")
  app.resize(80, 24)
})

test("7. signed in: Library shows ≥ 1 playlist; opening one shows ≥ 1 track", async () => {
  await waitFor(() => ytm.state.accountKnown, 10_000, "the account")
  if (!ytm.state.signedIn) {
    console.log("SKIP: Chrome has no YouTube session (ytm login says not signed in)")
    return
  }
  app.resize(160, 48)
  app.press("3")
  await waitFor(() => ytm.state.library.loaded, 15_000, "the library")
  assert.ok(ytm.state.library.playlists.length >= 1)
  await sleep(1500)
  dump("Library 160×48")
  app.press("right")
  app.press("enter")
  await waitFor(() => ytm.state.playlist?.data, 20_000, "the playlist")
  assert.ok(ytm.state.playlist!.data!.tracks.length >= 1)
  const first = ytm.state.playlist!.data!.tracks[0]!.title.slice(0, 12)
  await waitFor(() => screen().some((l) => l.includes("PLAYLIST")) && screen().some((l) => /▌\s+1\s{2}/.test(l) && l.includes(first)), 5000, "the first row")
  dump("Playlist 160×48")
  app.press("escape")
  app.press("4")
  dump("Queue 160×48")
  app.resize(80, 24)
})

test("14. pause freezes the frame: no redraws for 1 s", async () => {
  app.press("5")
  await waitFor(() => ytm.state.vis !== null, 5000, "a visualizer frame")
  app.press("space")
  await waitFor(() => ytm.state.remote.paused, 5000, "paused")
  await sleep(300)
  screen()
  const count = ytm.frameTimes.length
  for (let i = 0; i < 10; i++) {
    await sleep(100)
    screen()
  }
  assert.equal(ytm.frameTimes.length, count, "frames drawn while paused")
  app.press("space")
  await waitFor(() => ytm.state.remote.playing, 5000, "playing again")
})

test("18. closing the TUI keeps the music playing; Q stops it", async () => {
  app.press("q")
  await sleep(500)
  const s = await client.call("status")
  assert.equal(s.playing, true, "still playing after q")
  const again = createYtm()
  const second = createTestApp({ ...again.options, columns: 80, rows: 24 })
  await waitFor(() => again.state.connected, 10_000, "the second TUI")
  second.press("Q")
  await waitFor(() => !existsSync(socketPath()), 10_000, "the daemon to stop")
  again.dispose()
})
