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
/** The windowshade bar: row 0 at 81×22 (the small layout). */
const shade = () => screen()[0] ?? ""
/** An mpv property, or null while mpv has none (idle, loading). */
const mpv = (property: string) => client.call("debug.mpv", { property }).catch(() => null)
/** mpv's audio filter chain, as text. */
const af = async () => JSON.stringify(await mpv("af"))
/** Draws the next frame of what's animating (a crossfade): the test app's clock only moves on advance. */
const tick = async (ms: number) => {
  await sleep(ms)
  app.advance(16)
}

before(async () => {
  ytm = createYtm()
  app = createTestApp({ ...ytm.options, columns: 81, rows: 22 })
  client = await Client.connect()
  await waitFor(() => ytm.state.connected, 10_000, "the TUI to reach the daemon")
})

after(async () => {
  ytm?.dispose()
  client?.close()
  await env.cleanup()
})

test("0. idle (nothing playing): no frames for 1 s; 81×22 opens in windowshade", async () => {
  // Everything the UI loads at start (home, account, library, taste) has arrived and been drawn.
  await waitFor(() => !ytm.state.home.loading && ytm.state.accountKnown && (ytm.state.library.loaded || !ytm.state.signedIn) && ytm.state.taste.artists.length > 0, 90_000, "the start-up data")
  await sleep(500)
  screen()
  assert.match(shade(), /◆ ■\s+00:00/)
  assert.ok(screen().some((l) => l.includes("M E D I A   L I B R A R Y")))
  const count = ytm.frames()
  for (let i = 0; i < 10; i++) {
    await sleep(100)
    screen()
  }
  assert.equal(ytm.frames(), count, "frames drawn while idle")
})

test("1. search 'Daft Punk Get Lucky' → a Get Lucky row within 10 s", async () => {
  app.press("/")
  app.type("Daft Punk Get Lucky")
  const started = performance.now()
  app.press("enter")
  await waitFor(() => ytm.state.search.results.length > 0 && screen().some((l) => /\d\s+Get Lucky/.test(l)), 10_000, "a Get Lucky row")
  console.log(`search: results on screen ${Math.round(performance.now() - started)} ms after Enter (daemon reply ${Math.round(ytm.state.search.lastMs)} ms)`)
  dump("Search 81×22")
})

test("2. Enter → mpv time-pos > 1 s within 10 s; ▶ and the track in the windowshade", async () => {
  const started = performance.now()
  app.press("enter")
  await waitFor(async () => ((await mpv("time-pos")) as number) > 0, 10_000, "audio")
  const audio = performance.now() - started
  await waitFor(async () => ((await mpv("time-pos")) as number) > 1, 10_000, "time-pos > 1 s")
  console.log(`Enter→audio (mpv time-pos > 0): ${Math.round(audio)} ms`)
  await waitFor(() => /◆ ▶\s+00:0\d/.test(shade()) && shade().includes("Daft Punk"), 5000, "▶ and the track in the shade bar")
})

test("3. space → mpv pause and ❚❚; space again → playing", async () => {
  app.press("space")
  await waitFor(async () => (await mpv("pause")) === true, 5000, "mpv pause")
  await waitFor(() => / ❚❚ /.test(shade().slice(0, 8)), 5000, "❚❚")
  app.press("space")
  await waitFor(async () => (await mpv("pause")) === false, 5000, "mpv playing")
  await waitFor(() => /◆ ▶/.test(shade()), 5000, "▶ again")
})

test("4. n → a different video plays within 10 s", async () => {
  const first = ytm.state.remote.track!.id
  await waitFor(() => ytm.state.queue.length > 1, 10_000, "the automix")
  const started = performance.now()
  app.press("n")
  await waitFor(() => ytm.state.remote.track && ytm.state.remote.track.id !== first, 10_000, "the next track")
  await waitFor(async () => ytm.state.remote.playing && ((await mpv("time-pos")) as number) > 0, 10_000, "its audio", 20)
  console.log(`n→audio: ${Math.round(performance.now() - started)} ms (no 50 % prefetch yet)`)
})

test("5. + from 0 → VOL 5% in the marquee and mpv volume 5", async () => {
  assert.equal(ytm.state.remote.volume, 0)
  app.type("+") // press("+") would split the shortcut on "+"
  await waitFor(async () => (await mpv("volume")) === 5, 5000, "mpv volume 5")
  await waitFor(() => shade().includes("VOL 5%"), 2000, "VOL 5% on screen")
  app.press("-")
  await waitFor(async () => (await mpv("volume")) === 0, 5000, "mpv volume 0")
})

test("stream info: live kbps, kHz and channels from mpv", async () => {
  const s = await waitFor(async () => {
    const st = await client.call("status")
    return st.kbps > 0 && st.khz > 0 && st.channels > 0 ? st : null
  }, 10_000, "audio-bitrate, samplerate and channel count")
  console.log(`stream: ${s.kbps} kbps · ${s.khz} kHz · ${s.channels} ch`)
  app.press("5")
  await waitFor(() => screen().some((l) => /\d+ kbps · \d+ kHz/.test(l)), 3000, "kbps · kHz in Now Playing")
  dump("Now Playing 81×22")
  app.press("5")
})

test("t → remaining time (−m:ss); s → the next skin, crossfaded; w toggles the windowshade at 160×48", async () => {
  app.press("t")
  await waitFor(() => /◆ ▶\s+-\d\d:\d\d/.test(shade()), 2000, "remaining time")
  app.press("t")
  const timeCell = () => app.cell(7, 0).fg
  const classic = timeCell()
  app.press("s")
  assert.equal(ytm.state.skin, 1)
  await tick(450)
  assert.equal(timeCell(), "#ffb000", `Amber lit after the crossfade (was ${classic})`)
  for (let i = 0; i < 3; i++) app.press("s")
  assert.equal(ytm.state.skin, 0)
  await tick(450)
  assert.equal(timeCell(), classic)
  app.resize(160, 48)
  assert.ok(screen()[0]!.includes("Y T M"), "the main window at 160×48")
  app.press("w")
  assert.match(shade(), /◆ ▶/)
  app.press("w")
  assert.ok(screen()[0]!.includes("Y T M"))
  app.resize(81, 22)
})

test("EQ: a real mpv superequalizer, from the EQ window's keys", async () => {
  // The daemon starts from the real state.json, where the EQ may be off.
  await client.call("eq.set", { on: true, preset: "Flat" })
  app.resize(160, 48)
  while (ytm.state.focus !== "eq") app.press("tab")
  app.press("right")
  app.press("up")
  app.press("up")
  await waitFor(async () => (await af()).includes("superequalizer"), 5000, "af with superequalizer")
  const eq = (await client.call("status")).eq
  assert.equal(eq.gains[1], 2)
  assert.equal(eq.preset, "Custom")
  app.press("o")
  await waitFor(async () => !(await af()).includes("superequalizer"), 5000, "EQ off")
  app.press("o")
  await waitFor(async () => (await af()).includes("superequalizer"), 5000, "EQ on")
  await client.call("eq.set", { preset: "Flat" })
  app.resize(81, 22)
})

test("6. resize to 60×20 → the small layout, no size message; 11×1 → the short message", () => {
  app.resize(60, 20)
  const s = screen()
  assert.ok(!s.some((l) => l.includes("Terminal too small")), s.join("\n"))
  assert.match(s[0]!, /◆ [▶■❚]/)
  dump("small 60×20")
  app.resize(11, 1)
  assert.equal(screen()[0]!.trim(), "too small")
  app.resize(81, 22)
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
  dump("Library 160×48")
  app.press("down")
  app.press("enter")
  await waitFor(() => ytm.state.playlist?.data, 20_000, "the playlist")
  assert.ok(ytm.state.playlist!.data!.tracks.length >= 1)
  const first = ytm.state.playlist!.data!.tracks[0]!.title.slice(0, 12)
  await waitFor(() => screen().some((l) => l.includes(first)), 5000, "the first track")
  dump("Playlist 160×48")
  app.press("escape")
  app.press("4")
  dump("Queue 160×48")
  app.resize(81, 22)
})

test("14. pause freezes the analysis: no visualizer frames, only the clock's 1 Hz blink", async () => {
  app.press("2")
  await waitFor(() => ytm.state.vis !== null, 5000, "a visualizer frame")
  app.press("space")
  await waitFor(() => ytm.state.remote.paused, 5000, "paused")
  await sleep(300)
  screen()
  const vis = ytm.state.vis
  const count = ytm.frames()
  for (let i = 0; i < 10; i++) {
    await sleep(100)
    screen()
  }
  const drawn = ytm.frames() - count
  assert.equal(ytm.state.vis, vis, "the analysis didn't move")
  assert.ok(drawn <= 3, `${drawn} frames in 1 s while paused (the blink is 2 a second)`)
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
