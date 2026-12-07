/**
 * The TUI end to end: real YouTube Music, the real daemon and mpv (volume 0), the screen as a
 * terminal would show it (tui's test app). DESIGN.md §8 layouts, §11 keys and mouse, QA section A.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { after, before, test } from "node:test"
import { createTestApp } from "tui"
import { Client } from "../src/client.ts"
import { createYtm, type Ytm } from "../src/tui/app.ts"
import { pickLayout } from "../src/tui/layout.ts"
import { width } from "../src/ui/components/core.ts"
import { clearOfMinute, FRAME_CPU_MS, framesSince, isolate, p95, sleep, waitFor } from "./helpers.ts"

const env = isolate("tui")
let ytm: Ytm
let app: ReturnType<typeof createTestApp>
let client: Client
let quit = 0

const screen = () => app.screen().join("\n")
const mpv = (property: string) => client.call("debug.mpv", { property }).catch(() => null)
const rightClick = (x: number, y: number) => app.input(`\x1b[<2;${x + 1};${y + 1}M\x1b[<2;${x + 1};${y + 1}m`)
const doubleClick = (x: number, y: number) => {
  app.click(x, y)
  app.click(x, y)
}
/** Where `text` is on the screen, right of column `minX` (the content panel). */
const findRight = (text: string, minX = 88) => {
  const lines = app.screen()
  for (let y = 0; y < lines.length; y++) {
    const x = lines[y]!.indexOf(text, minX)
    if (x >= 0) return { x: [...lines[y]!.slice(0, x)].length, y }
  }
  return null
}
/**
 * Draws what's asked until nothing is for 600 ms (at most 10 s): data that lands late has landed.
 * A song paused before its waveform had any loudness asks the daemon for it every 700 ms (up to 6
 * times, 2e1de2f) and draws once it comes: that waits too (up to 6 s), longer than 600 ms apart.
 */
const quiet = async () => {
  const started = Date.now()
  const end = started + 10_000
  let seen = ytm.frames()
  let since = Date.now()
  while ((Date.now() - since < 600 || (ytm.debug.loudness() === 0 && Date.now() - started < 6000)) && Date.now() < end) {
    await sleep(50)
    app.settle()
    if (ytm.frames() !== seen) {
      seen = ytm.frames()
      since = Date.now()
    }
  }
}
const tick = async (ms = 50) => {
  await sleep(ms)
  app.advance(16)
}

before(async () => {
  ytm = createYtm({ onQuit: () => quit++ })
  app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
  client = await Client.connect()
  await waitFor(() => ytm.state.booted && !ytm.state.home.loading, 30_000, "the TUI to reach the daemon and load Home")
})

after(async () => {
  ytm?.dispose()
  client?.close()
  await env.cleanup()
})

test("§15.8 first run opens on Search, focused; A1: typing never fires hotkeys", async () => {
  await waitFor(() => ytm.state.firstRun, 5000, "first run")
  assert.equal(ytm.state.view, "search")
  assert.equal(ytm.state.search.focused, true)
  const shuffle = ytm.state.remote.shuffle
  // "queen" has q (quit), "shakira" s (shuffle), r (repeat), a (queue).
  app.type("queen shakira")
  await tick()
  assert.equal(ytm.state.search.value, "queen shakira")
  assert.equal(quit, 0, "q didn't quit")
  assert.equal(ytm.state.remote.shuffle, shuffle, "s didn't toggle shuffle")
  // A20: reopening the input selects the text: the first key replaces it.
  app.press("escape")
  app.press("/")
  app.type("d")
  assert.equal(ytm.state.search.value, "d")
  app.press("backspace")
})

test("A32 search shows Artists, Songs and Albums; Enter plays the song (mpv time-pos > 1 s)", async () => {
  app.type("get lucky daft punk pharrell williams nile rodgers")
  app.press("enter")
  await waitFor(() => ytm.state.search.songs.length > 0 && screen().includes("Get Lucky"), 15_000, "results")
  assert.match(screen(), /Songs/)
  assert.equal(ytm.state.focus, "list", "the results take the keys")
  // Live YouTube ranks the songs differently from run to run: Enter plays the selected one (the
  // first song row), whichever it is.
  const picked = ytm.state.search.songs[0]!
  const started = performance.now()
  app.press("enter")
  await waitFor(async () => ((await mpv("time-pos")) as number) > 1, 20_000, "audio")
  console.log(`Enter→audio: ${Math.round(performance.now() - started)} ms`)
  await waitFor(() => ytm.state.remote.track?.id === picked.id, 5000, `the selected song in the state (${picked.title}; playing ${ytm.state.remote.track?.title})`)
  await tick(200)
  assert.match(screen(), /Now playing/)
})

test("space pauses (mpv) and a paused screen draws 0 frames; space plays again", async () => {
  // Esc in the results goes back to the input (A21); a second Esc leaves it.
  app.press("escape")
  assert.equal(ytm.state.search.focused, true)
  app.press("escape")
  assert.equal(ytm.state.search.focused, false)
  ytm.state.focus = "player"
  app.press("space")
  await waitFor(async () => (await mpv("pause")) === true, 5000, "mpv pause")
  await waitFor(() => ytm.state.remote.paused, 5000, "paused in the state")
  try {
    // What lands after the song started (its up next, covers decoded under load) draws once, as it
    // should: the screen settles (no frame for 600 ms) before the paused second is counted.
    await quiet()
    await clearOfMinute(1000)
    app.settle()
    const frames = ytm.frames()
    for (let i = 0; i < 10; i++) {
      await sleep(100)
      app.settle()
    }
    assert.equal(ytm.frames(), frames, "frames drawn while paused")
  } finally {
    // Playing again whatever the assert said: the tests below need the music.
    app.press("space")
    await waitFor(async () => (await mpv("pause")) === false, 5000, "mpv playing")
  }
})

test("a visualizer answer that lands after the pause draws no frame (a slow daemon drew one: 77 !== 76)", async () => {
  app.press("space")
  await waitFor(() => ytm.state.remote.paused, 5000, "paused")
  await quiet()
  await clearOfMinute(400)
  app.settle()
  const pid = Number(readFileSync(join(process.env.YTM_RUNTIME_DIR!, "ytm.pid"), "utf8").trim())
  let frames = 0
  // The daemon held: the TUI, playing for a frame, asks for the visualizer and waits; then it's
  // paused, as the daemon's event says it is, and draws. The answer comes after that frame.
  process.kill(pid, "SIGSTOP")
  try {
    ytm.state.remote.paused = false
    app.frame.redraw()
    app.settle()
    await sleep(50)
    ytm.state.remote.paused = true
    app.frame.redraw()
    app.settle()
    frames = ytm.frames()
  } finally {
    process.kill(pid, "SIGCONT")
  }
  for (let i = 0; i < 5; i++) {
    await sleep(60)
    app.settle()
  }
  assert.equal(ytm.frames(), frames, "a frame for a late visualizer answer")
  app.press("space")
  await waitFor(async () => (await mpv("pause")) === false, 5000, "mpv playing")
})

test("frame p95 within the CPU budget at 160×48 while playing (visualizer on)", async () => {
  const from = ytm.frames()
  for (let i = 0; i < 120; i++) await tick(16)
  const { wall, cpu } = framesSince(ytm, from)
  console.log(`frames ${cpu.length}, p95 ${p95(cpu).toFixed(2)} ms CPU (${p95(wall).toFixed(2)} ms on the clock)`)
  assert.ok(cpu.length > 20, `frames while playing: ${cpu.length}`)
  assert.ok(p95(cpu) <= FRAME_CPU_MS, `p95 ${p95(cpu)} ms CPU`)
})

test("A queues after your picks with ✓ toast, flash and Qn; U undoes", async () => {
  ytm.run("search", { query: "tycho awake" })
  await waitFor(() => !ytm.state.search.loading && ytm.state.search.submitted === "tycho awake" && ytm.state.search.songs.some((t) => t.title === "Awake"), 15_000, "results")
  ytm.state.search.focused = false
  ytm.state.focus = "list"
  const before = ytm.state.queue.length
  app.press("A")
  await waitFor(() => ytm.state.queue.length === before + 1, 5000, "queued")
  await tick()
  // The player's numbers (QA r3 H3): the playing song is 1, the first pick 2 (1 with nothing playing).
  const n = ytm.state.remote.index >= 0 ? 2 : 1
  assert.match(ytm.state.toast?.text ?? "", new RegExp(`^✓ Queued #${n} · `))
  assert.ok(ytm.state.flashes.size > 0, "the row flashes")
  await tick(100)
  if (n === 2) assert.match(screen(), /Q2/, screen())
  app.press("U")
  await waitFor(() => ytm.state.queue.length === before, 5000, "undone")
})

test("§11 mouse: double click plays a row; right click opens the song menu; the menu starts a radio", async () => {
  await tick(100)
  const at = findRight("Awake")
  assert.ok(at, "a result row on screen")
  doubleClick(at.x, at.y)
  await waitFor(() => ytm.state.remote.track?.title === "Awake", 15_000, "the double-clicked song plays")
  await tick(100)
  const row = findRight("Awake")!
  rightClick(row.x, row.y)
  await tick()
  assert.equal(ytm.state.overlay?.kind, "menu")
  assert.match(screen(), /Start radio/)
  const radio = app.find("Start radio")!
  app.click(radio.x, radio.y)
  await waitFor(() => /Radio from/.test(ytm.state.toast?.text ?? ""), 15_000, "the radio toast")
  assert.equal(ytm.state.overlay, null)
})

test("artist and album pages: a click on the artist's name, Enter on an album, Esc back", async () => {
  ytm.run("view", { name: "home" })
  await tick(200)
  const tr = ytm.state.remote.track!
  // The artist's name in Now Playing's text column (E6), not the same name in a queue row.
  const col = ytm.debug.canvas.marks.get("E6")!
  const artist = tr.artists.split(",")[0]!.trim()
  const lines = app.screen()
  const y = lines.findIndex((l, i) => i >= col.y && i < col.y + col.h && [...l].slice(col.x, col.x + col.w).join("").includes(artist))
  assert.ok(y >= 0, "the artist in Now Playing")
  app.click(col.x + [...lines[y]!].slice(col.x).join("").indexOf(artist), y)
  await waitFor(() => ytm.state.page?.kind === "artist" && !ytm.state.page.loading, 20_000, "the artist page")
  assert.ok(ytm.state.page!.tracks.length > 3)
  await tick()
  assert.match(screen(), /Artist/)
  ytm.state.page!.tab = "albums"
  ytm.state.focus = "list"
  await tick()
  if (ytm.state.page!.albums.length) {
    app.press("enter")
    await waitFor(() => ytm.state.page?.kind === "album" && !ytm.state.page.loading, 20_000, "the album page")
    assert.ok(ytm.state.page!.tracks.length > 0)
    app.press("escape")
    assert.equal(ytm.state.page?.kind, "artist")
  }
  app.press("escape")
  assert.equal(ytm.state.view, "home")
})

test("§8.8 Alt+V hides the visualizer (remembered per size class); Alt+V shows it", async () => {
  ytm.state.focus = "player"
  app.press("alt+v")
  await tick()
  assert.equal(ytm.state.panels.desktop?.visualizer, false)
  assert.ok(!screen().includes("Spectrum"))
  app.press("alt+v")
  await tick()
  assert.match(screen(), /Spectrum/)
})

test("§3.1 theme: the accent crossfades to cyan in 300 ms; §12 lang es", async () => {
  await ytm.run("theme", { accent: "#3DE7FF" })
  await sleep(350)
  app.advance(16)
  assert.equal(ytm.debug.tokens().accent, 0x3de7ff)
  await ytm.run("theme", { accent: "#39FF6A" })
  await ytm.run("lang", { lang: "es" })
  await tick()
  assert.match(screen(), /Reproduciendo ahora/)
  await ytm.run("lang", { lang: "en" })
})

test("§8 every size from 12×1 to 300×100 draws its layout without throwing; below 12 cols nothing", async () => {
  const sizes: [number, number][] = []
  for (const w of [300, 200, 160, 150, 149, 128, 110, 109, 96, 81, 80, 79, 56, 40, 36, 35, 30, 20, 19, 12, 11, 5, 1]) for (const h of [100, 48, 40, 39, 30, 29, 22, 20, 19, 14, 13, 8, 7, 6, 5, 3, 2, 1]) sizes.push([w, h])
  const slow: string[] = []
  for (const [w, h] of sizes) {
    app.resize(w, h)
    const t0 = performance.now()
    app.settle()
    const ms = performance.now() - t0
    const layout = ytm.debug.layout()
    assert.equal(layout, pickLayout(w, h).name, `${w}×${h}`)
    const text = screen()
    if (w < 12) assert.equal(text.trim(), "", `${w}×${h} draws nothing`)
    else assert.ok(!/too small/i.test(text), `${w}×${h}`)
    if (w >= 12 && layout !== "none") assert.ok(text.trim().length > 0, `${w}×${h} draws something`)
    if (ms > 50) slow.push(`${w}×${h} ${ms.toFixed(1)} ms`)
  }
  assert.deepEqual(slow, [])
  app.resize(160, 48)
})

test("input model: typing lofi, queen, radio, love on every view only types into the search", async () => {
  const snapshot = async () => {
    const st = await client.call("status")
    const q = await client.call("queue.list")
    return JSON.stringify({ track: st.track?.id, playing: st.playing, shuffle: st.shuffle, repeat: st.repeat, liked: st.liked, volume: st.volume, mood: st.mood, dj: st.dj, queue: q.tracks.map((t: { id: string }) => t.id), current: q.current })
  }
  const views: [string, () => void][] = [
    ["home", () => ytm.run("view", { name: "home" })],
    ["library", () => ytm.run("view", { name: "library" })],
    ["playlists", () => ytm.run("view", { name: "playlists" })],
    ["liked", () => ytm.run("view", { name: "liked" })],
    ["explore", () => ytm.run("view", { name: "explore" })],
  ]
  // A song still loading (the HLS audio takes a few seconds to start) would flip `playing` mid-test.
  await waitFor(async () => !(await client.call("status")).loading, 30_000, "the song settled")
  const before = await snapshot()
  const quits = quit
  for (const [name, open] of views) {
    for (const focus of ["list", "player", "nav", "viz"] as const) {
      for (const word of ["lofi", "queen", "radio", "love"]) {
        app.press("escape")
        open()
        await tick()
        ytm.state.search.focused = false
        ytm.state.search.value = ""
        ytm.state.focus = focus
        ytm.state.overlay = null
        app.type(word)
        await tick(30)
        assert.equal(ytm.state.search.value, word, `${word} on ${name} (${focus}) → the search field`)
        assert.equal(ytm.state.view, "search", `${word} on ${name} opens the search`)
        assert.equal(ytm.state.overlay, null, `${word} on ${name} opened no overlay`)
      }
    }
  }
  await sleep(500)
  assert.equal(await snapshot(), before, "no playback, queue, like, shuffle, repeat, volume or mood change")
  assert.equal(quit, quits, "nothing quit")
  ytm.state.search.value = ""
  app.press("escape")
})

test("queue positions: the playing row is ▶ 1 in the TUI (the reference's), `ytm queue` and MCP, across track changes", async () => {
  const { ACTIONS } = await import("../src/actions/registry.ts")
  const list = ACTIONS.find((a) => a.id === "queue.list")!
  for (let step = 0; step < 2; step++) {
    const q = await client.call("queue.list")
    assert.ok(q.tracks.length - q.current >= 3, "a queue with songs after the playing one")
    const playing = q.tracks[q.current]
    ytm.run("view", { name: "queue" })
    ytm.state.focus = "player"
    await tick(100)
    // The TUI (E15, DESIGN-ISSUES #26): the queue's first row is the playing song, `▶ 1`; the next is 2.
    const lines = app.screen()
    const row = lines.findIndex((l) => l.includes(playing.title.slice(0, 20)) && /▶ 1\s/.test(l))
    assert.ok(row >= 0, `the playing row (${playing.title}) carries ▶\n${lines.join("\n")}`)
    const nextTitle = q.tracks[q.current + 1].title.slice(0, 20)
    const nextRow = lines.findIndex((l, i) => i > row && l.includes(nextTitle))
    assert.match(lines[nextRow]!, /\b2\s/, "the next song is 2")
    // The CLI / MCP text: the same numbers (QA r3 H3): ▶ 1, then 2 is next.
    const text = list.format!(q, {})
    assert.match(text.split("\n")[0]!, new RegExp(`▶\\s+1\\. .*${playing.title.slice(0, 12).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`))
    assert.match(text.split("\n")[1]!, /^\s+2\. /)
    // n: the next song plays; the frame follows it (once the current one has loaded: HLS audio).
    await waitFor(async () => !(await client.call("status")).loading, 30_000, "the song loaded")
    app.press("n")
    await waitFor(async () => (await client.call("queue.list")).current === q.current + 1, 30_000, "the next song")
    await waitFor(() => ytm.state.remote.index === q.current + 1, 5000, "the TUI follows")
  }
})

test("visualizers: V cycles all eight, ytm viz picks one by name, the tabs keep the active one in view", async () => {
  const { VIZ_NAMES } = await import("../src/ui/settings.ts")
  assert.equal(VIZ_NAMES.length, 8)
  await ytm.run("viz", { mode: "terrain" })
  // Not typing into the search (a first run opens it focused).
  await ytm.run("view", { name: "queue" })
  ytm.state.search.focused = false
  ytm.state.focus = "player"
  const seen: number[] = []
  for (let k = 0; k < VIZ_NAMES.length; k++) {
    app.press("V")
    await tick()
    seen.push(ytm.state.viz)
  }
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 6, 7, 0], "V walks every visualizer and wraps")
  for (const [i, name] of VIZ_NAMES.entries()) {
    await ytm.run("viz", { mode: name })
    assert.equal(ytm.state.viz, i, name)
  }
  // Sun is last: the visualizer frame's tabs scroll to show it; ‹ marks the hidden tabs before it
  // and nothing hides after it (QA r3 motion M7 brought §10's markers back).
  await tick()
  const text = screen()
  assert.match(text, /Sun/)
  const tabs = text.split("\n").find((l) => l.includes("Spectrogram")) ?? ""
  assert.match(tabs, /‹/)
  assert.doesNotMatch(tabs, /›/)
  await ytm.run("viz", { mode: "terrain" })
})

test("quit menu: q and Ctrl+C open it centered in every layout down to Mini; Micro and Nano hint q q / Q Q", async () => {
  ytm.state.focus = "player"
  for (const [w, h] of [[160, 48], [128, 40], [96, 30], [56, 28], [40, 14], [36, 7]] as const) {
    app.resize(w, h)
    app.settle()
    app.press("q")
    await tick()
    const o = ytm.state.overlay
    assert.ok(o?.kind === "menu" && o.quit, `${w}×${h} (${ytm.debug.layout()}): q opens the quit menu`)
    const lines = app.screen()
    const text = lines.join("\n")
    for (const label of [w < 42 ? "Minimize" : "Minimize · music keeps playing", "Stop and quit", "Cancel"]) assert.ok(text.includes(label), `${w}×${h}: ${label}\n${text}`)
    // Centered: the title row's frame starts as far from the left as it ends from the right (±1).
    const top = lines.findIndex((l) => /╭[━─] Quit /.test(l))
    assert.ok(top >= 0, `${w}×${h}: titled Quit`)
    const row = lines[top]!
    const start = row.search(/╭[━─] Quit /)
    const left = width(row.slice(0, start))
    const right = w - 1 - width(row.slice(0, row.indexOf("╮", start)))
    assert.ok(Math.abs(left - right) <= 1, `${w}×${h}: centered (${left} vs ${right})`)
    assert.equal(quit, 0)
    app.press("escape")
    await tick()
    assert.equal(ytm.state.overlay, null, `${w}×${h}: Esc cancels`)
  }
  // Ctrl+C opens it too; a click on Cancel closes it.
  app.resize(160, 48)
  app.settle()
  app.input("\x03")
  await tick()
  assert.ok(ytm.state.overlay?.kind === "menu" && ytm.state.overlay.quit, "Ctrl+C opens the quit menu")
  const cancel = app.screen().findIndex((l) => l.includes("Cancel"))
  app.click([...app.screen()[cancel]!].indexOf("C"), cancel)
  await tick()
  assert.equal(ytm.state.overlay, null, "a click on Cancel closes it")
  // Spanish.
  await ytm.run("lang", { lang: "es" })
  app.press("q")
  await tick()
  const es = screen()
  for (const label of ["Salir", "Minimizar · la música sigue", "Detener y salir", "Cancelar"]) assert.ok(es.includes(label), label)
  app.press("escape")
  await ytm.run("lang", { lang: "en" })
  // q then a letter is a word: it goes to the search.
  app.press("q")
  app.type("ueen")
  await tick()
  assert.equal(ytm.state.overlay, null)
  assert.equal(ytm.state.search.value, "queen")
  ytm.state.search.value = ""
  app.press("escape")
  // Micro and Nano: no menu, a one-line hint.
  for (const [w, h] of [[30, 4], [14, 2]] as const) {
    app.resize(w, h)
    app.settle()
    ytm.state.focus = "player"
    app.press("q")
    await tick()
    assert.equal(ytm.state.overlay, null, `${w}×${h} (${ytm.debug.layout()}): no menu`)
    assert.match(ytm.state.toast?.text ?? "", /q q minimizes · Q Q stops/)
    await sleep(1600)
  }
  app.resize(160, 48)
  app.settle()
  assert.equal(quit, 0)
})

test("quit menu, Minimize: the UI closes, the daemon keeps playing and the shell says so", async () => {
  await ytm.run("resume", {})
  await waitFor(() => ytm.state.remote.track && !ytm.state.remote.paused, 15_000, "a song playing")
  ytm.state.focus = "player"
  app.press("q")
  await tick()
  app.press("enter")
  assert.equal(quit, 1)
  assert.ok(ytm.exitMessage(), JSON.stringify({ track: !!ytm.state.remote.track, paused: ytm.state.remote.paused, down: ytm.state.daemonDown, stopped: ytm.state.stopped }))
  assert.match(ytm.exitMessage(), /^ytm keeps playing · ytm to come back · ytm stop to stop it$/)
  await sleep(300)
  const st = await client.call("status")
  assert.ok(st.track, "the daemon is alive and still has its song")
})

test("quit menu, Stop and quit: the music and the daemon stop, the UI closes", async () => {
  let quit2 = 0
  const ytm2 = createYtm({ onQuit: () => quit2++ })
  const app2 = createTestApp({ ...ytm2.options, columns: 160, rows: 48 })
  await waitFor(() => ytm2.state.connected, 30_000, "the second TUI to reach the daemon")
  ytm2.state.focus = "player"
  app2.press("q")
  await sleep(50)
  app2.advance(16)
  assert.ok(ytm2.state.overlay?.kind === "menu" && ytm2.state.overlay.quit)
  app2.press("d")
  await waitFor(() => quit2 === 1, 10_000, "the UI to close")
  assert.equal(ytm2.exitMessage(), "", "nothing keeps playing")
  await waitFor(async () => !(await Client.connect(false).then((c) => (c.close(), true)).catch(() => false)), 10_000, "the daemon to stop")
})
