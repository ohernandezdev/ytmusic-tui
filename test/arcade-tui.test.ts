/**
 * Arcade in the TUI, end to end: a demo daemon plays a fixed song (tone bursts in the four bands
 * every 0.5 s) from a local server; J opens Arcade, the chart comes from the daemon's decoded PCM,
 * the lanes' keys are pressed when each note is due, the song ends on the results card, the best
 * lands in arcade.json and `ytm arcade scores` lists it. Frame p95 ≤ 8 ms at 160×48 while playing,
 * 0 frames paused; Mobile plays 3 lanes; a smaller window says it needs room. Volume 0.
 */
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createReadStream, statSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"
import { after, before, test } from "node:test"
import { createTestApp } from "tui"
import { clearOfMinute, FRAME_CPU_MS, framesSince, isolate, p95, sleep, waitFor } from "./helpers.ts"

const env = isolate("arcade")
process.env.YTM_DEMO = "1"

/** The fixed song: 18 s, a struck tone every 0.5 s from 2 s to 13.5 s, cycling the bands. */
const RATE = 44100
const TONES = [110, 520, 2100, 6300]
const BURSTS = Array.from({ length: 24 }, (_, i) => ({ t: 2 + i * 0.5, band: [0, 1, 2, 3, 2, 1][i % 6]! }))
const wav = join(process.env.XDG_STATE_HOME!, "song.wav")
const song = join(process.env.XDG_STATE_HOME!, "song.webm")
{
  const n = 18 * RATE
  const pcm = new Int16Array(n)
  for (const b of BURSTS) {
    const start = Math.round(b.t * RATE)
    for (let i = 0; i < 0.45 * RATE; i++) {
      const e = Math.min(1, i / (0.002 * RATE)) * Math.exp(-i / (0.06 * RATE))
      pcm[start + i] = Math.round(0.5 * e * Math.sin((2 * Math.PI * TONES[b.band]! * i) / RATE) * 32767)
    }
  }
  const head = Buffer.alloc(44)
  head.write("RIFF", 0)
  head.writeUInt32LE(36 + n * 2, 4)
  head.write("WAVEfmt ", 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(RATE, 24)
  head.writeUInt32LE(RATE * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write("data", 36)
  head.writeUInt32LE(n * 2, 40)
  writeFileSync(wav, Buffer.concat([head, Buffer.from(pcm.buffer)]))
  spawnSync("ffmpeg", ["-loglevel", "error", "-i", wav, "-c:a", "libopus", "-b:a", "128k", song])
}
const size = statSync(song).size
const server = createServer((req, res) => {
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "")
  const start = m ? Number(m[1]) : 0
  const end = m && m[2] ? Number(m[2]) : size - 1
  res.writeHead(m ? 206 : 200, { "Content-Type": "audio/webm", "Content-Length": end - start + 1, "Accept-Ranges": "bytes", ...(m ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}) })
  createReadStream(song, { start, end }).pipe(res)
})

let ytm: ReturnType<typeof import("../src/tui/app.ts")["createYtm"]>
let app: ReturnType<typeof createTestApp>
const screen = () => app.screen().join("\n")
const KEYS = ["d", "f", "j", "k"]

before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
  process.env.YTM_TEST_STREAM_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}/song.webm`
  const { createYtm } = await import("../src/tui/app.ts")
  ytm = createYtm({ onQuit: () => undefined })
  app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
  await waitFor(() => ytm.state.booted, 30_000, "the TUI to reach the daemon (its first run's search open)")
  await ytm.run("volume", { level: 0 }).catch(() => undefined)
  ytm.state.search.focused = false
  ytm.state.focus = "player"
})

after(async () => {
  ytm?.dispose()
  server.close()
  await env.cleanup()
})

test("agents can't play: ytm_arcade refuses them; the scores are readable", async () => {
  const { action } = await import("../src/actions/registry.ts")
  const ctx = { call: async () => ({}), source: "agent" as const, via: "mcp" as const }
  await assert.rejects(async () => action("arcade")!.run(ctx as never, {}), /only the user plays Arcade/)
  assert.deepEqual(await action("arcade.scores")!.run(ctx as never, {}), { scores: [] })
})

test("J opens Arcade; notes from the song; presses on time score Perfecto; p95 within the CPU budget; paused draws 0 frames; the results card and the best", async () => {
  await ytm.run("play", { query: "daft punk" })
  await waitFor(() => !!ytm.state.remote.track && !ytm.state.remote.paused && !ytm.state.remote.loading, 30_000, "playing")
  const id = ytm.state.remote.track!.id
  app.type("J")
  await waitFor(() => !!ytm.debug.arcade(), 2000, "Arcade open")
  assert.match(screen(), /Puntos|Score/)
  await waitFor(() => (ytm.debug.arcade()?.game.notes.length ?? 0) >= 20, 15_000, "the chart from the daemon")
  // Press each note's lane when it's due (polling every 2 ms); frames as the terminal asks (16 ms).
  const pressed = new Set<object>()
  const from = ytm.frames()
  let pausedOnce = false
  let lastAdvance = 0
  // The chart runs ahead: while bursts remain, the notes are known at least 2 s before they're due.
  let minLead = Infinity
  const deadline = Date.now() + 40_000
  while (Date.now() < deadline) {
    const a = ytm.debug.arcade()!
    if (a.results) break
    if (ytm.state.remote.track?.id !== id) {
      await sleep(20)
      app.advance(16)
      continue
    }
    const lastNote = a.game.notes.at(-1)?.t ?? 0
    if (a.now > 1 && a.now < BURSTS.at(-1)!.t - 2.5) minLead = Math.min(minLead, lastNote - a.now)
    for (const n of a.game.notes) if (!n.grade && !pressed.has(n) && n.t - a.now <= 0.004) {
      pressed.add(n)
      app.type(KEYS[n.lane]!)
    }
    // Halfway: pause, no frames for 1.5 s, then play again.
    if (!pausedOnce && a.now > 8) {
      pausedOnce = true
      const { wall, cpu } = framesSince(ytm, from)
      process.stdout.write(`# arcade 160×48: ${cpu.length} frames, p95 ${p95(cpu).toFixed(2)} ms CPU (${p95(wall).toFixed(2)} ms on the clock)\n`)
      assert.ok(cpu.length > 100, `frames while playing: ${cpu.length}`)
      assert.ok(p95(cpu) <= FRAME_CPU_MS, `p95 ${p95(cpu)} ms CPU`)
      app.type(" ")
      await waitFor(() => ytm.state.remote.paused, 5000, "paused")
      // Past the release, and what landed late (a cover, up next over a real network) has drawn:
      // no frame for 600 ms (at most 10 s) before the paused 1.5 s is counted.
      const end = Date.now() + 10_000
      let seen = ytm.frames()
      let since = Date.now()
      while (Date.now() - since < 600 && Date.now() < end) {
        await sleep(50)
        app.advance(16)
        if (ytm.frames() !== seen) [seen, since] = [ytm.frames(), Date.now()]
      }
      await clearOfMinute(1500)
      app.advance(16)
      const before = ytm.frames()
      for (let i = 0; i < 90; i++) {
        await sleep(16)
        app.advance(16)
      }
      assert.equal(ytm.frames() - before, 0, "frames while paused")
      assert.match(screen(), /En pausa|Paused/)
      app.type(" ")
      await waitFor(() => !ytm.state.remote.paused && !ytm.state.remote.loading, 5000, "playing again")
    }
    await sleep(2)
    if (performance.now() - lastAdvance >= 16) {
      lastAdvance = performance.now()
      app.advance(16)
    }
  }
  const a = ytm.debug.arcade()!
  assert.ok(a.results, "the song ended on the results card")
  assert.ok(minLead >= 2, `notes known ${minLead.toFixed(2)} s ahead at least`)
  app.advance(16)
  assert.match(screen(), /Resultados|Results/)
  const g = a.game
  process.stdout.write(`# arcade: ${g.notes.length} notes, ${g.perfect} perfect, ${g.good} good, ${g.miss} miss, score ${g.score}, max combo ${g.maxCombo}, grade ${a.results.grade}\n`)
  assert.ok(g.notes.length >= 20 && g.notes.length <= 26, `notes ${g.notes.length} for ${BURSTS.length} bursts`)
  assert.ok(g.perfect >= g.notes.length * 0.8, `${g.perfect} Perfecto of ${g.notes.length}`)
  assert.ok(g.maxCombo >= 10 && g.score > 0)
  assert.ok(a.record, "a new best")
  // `ytm arcade scores`: the best, from arcade.json.
  const cli = spawnSync(process.execPath, [join(import.meta.dirname, "..", "src", "main.ts"), "arcade", "scores", "--json"], { encoding: "utf8", env: process.env })
  const scores = JSON.parse(cli.stdout).scores as { id: string; score: number; grade: string }[]
  assert.equal(scores[0]?.id, id)
  assert.equal(scores[0]?.score, g.score)
  // Enter plays again; Esc leaves.
  app.press("escape")
  assert.equal(ytm.debug.arcade(), null)
})

test("a round that ends draws its results card at once (nothing else has to draw)", async () => {
  await waitFor(() => !!ytm.state.remote.track && !ytm.state.remote.loading, 30_000, "a song")
  app.type("J")
  await waitFor(() => !!ytm.debug.arcade(), 2000, "Arcade open")
  await waitFor(() => (ytm.debug.arcade()?.game.notes.length ?? 0) > 0, 15_000, "the chart")
  // The song ends (another one starts): every pending frame is drawn as soon as it's asked, so
  // only the round's own end can draw the card (it drew it when a stray frame happened to come).
  await ytm.run("next")
  await waitFor(() => {
    app.advance(16)
    return !!ytm.debug.arcade()?.results
  }, 5000, "the round's results", 1)
  app.advance(16)
  assert.match(app.screen().join("\n"), /Resultados|Results/)
  app.press("escape")
  assert.equal(ytm.debug.arcade(), null)
})

test("Mobile plays 3 lanes; a smaller window says Arcade needs room; Esc leaves", async () => {
  app.resize(56, 28)
  app.type("J")
  await waitFor(() => !!ytm.debug.arcade(), 2000, "Arcade open")
  await sleep(300)
  app.advance(16)
  assert.equal(ytm.debug.arcade()!.game.lanes, 3)
  assert.match(screen(), /│D│.*│F│.*│J│/)
  assert.doesNotMatch(screen(), /│K│/)
  app.resize(30, 12)
  await sleep(300)
  app.advance(16)
  assert.match(screen(), /espacio|room/)
  app.press("escape")
  assert.equal(ytm.debug.arcade(), null)
  app.resize(160, 48)
})

test("ytm arcade calibrate: taps to mpv's click (volume 0) give an offset, saved to arcade.json", async () => {
  const { spawn } = await import("node:child_process")
  const child = spawn(process.execPath, [join(import.meta.dirname, "..", "src", "main.ts"), "arcade", "calibrate"], { env: { ...process.env, YTM_CALIBRATE_VOLUME: "0" }, stdio: ["pipe", "pipe", "inherit"] })
  let out = ""
  child.stdout.on("data", (d) => (out += d))
  await waitFor(() => out.includes("Tap any key"), 10_000, "the click to start")
  // A tap every 0.6 s, as steady as a metronome: the offset is their phase against the clicks.
  const timer = setInterval(() => child.stdin.write("x"), 600)
  const code = await new Promise<number>((r) => child.once("exit", (c) => r(c ?? -1)))
  clearInterval(timer)
  assert.equal(code, 0, out)
  const shown = Number(/Arcade offset: ([+-]\d+) ms/.exec(out)?.[1])
  const { loadArcade } = await import("../src/arcade/store.ts")
  assert.equal(loadArcade().offsetMs, shown)
  assert.ok(Math.abs(shown) <= 300, `offset ${shown}`)
  assert.equal(Object.keys(loadArcade().best).length, 1, "the bests kept")
})

test("ytm arcade keys: four different keys for the lanes, saved; the field shows them; bad ones refused", async () => {
  const cli = (...a: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, "..", "src", "main.ts"), "arcade", "keys", ...a], { encoding: "utf8", env: process.env })
  assert.equal(cli("asdf").status, 0)
  assert.notEqual(cli("aabb").status, 0, "repeated keys refused")
  const { loadArcade } = await import("../src/arcade/store.ts")
  assert.equal(loadArcade().keys, "asdf")
  app.type("J")
  await waitFor(() => !!ytm.debug.arcade(), 2000, "Arcade open")
  await sleep(100)
  app.advance(16)
  assert.match(screen(), /│A│.*│S│.*│D│.*│F│/)
  app.press("escape")
  cli("dfjk")
})
