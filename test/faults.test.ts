/**
 * QA section A against the real daemon, YouTube Music and mpv (volume 0): faults are states with a
 * fix key (A4, A5, C1), errors are human (A7), shuffle applies to Enter (A8), toasts tell the truth
 * (A9), and nothing animates without a visualizer (A16).
 */
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { createTestApp } from "tui"
import { Client } from "../src/client.ts"
import { errorId } from "../src/daemon.ts"
import { createYtm } from "../src/tui/app.ts"
import { isolate, killDaemon, sleep, waitFor } from "./helpers.ts"

const env = isolate("faults")
after(() => env.cleanup())

test("A7: errors map to C8 ids, never a raw URL or path", () => {
  assert.equal(errorId(new Error("fetch failed")), "err.offline")
  assert.equal(errorId(new Error("getaddrinfo ENOTFOUND music.youtube.com")), "err.offline")
  assert.equal(errorId("audio output initialization failed"), "err.audio")
  assert.equal(errorId(new Error("HTTP 403 Forbidden")), "err.auth")
  assert.equal(errorId(new Error("Video unavailable")), "err.unavailable")
  assert.equal(errorId(new Error("loading failed")), "err.loading")
})

test("A5 + C1: the daemon dies → 'The player stopped' with R; R starts it again", async () => {
  const ytm = createYtm()
  const app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
  try {
    await waitFor(() => ytm.state.connected && ytm.state.booted, 20_000, "connected")
    const c = await Client.connect()
    await c.call("stop")
    c.close()
    await waitFor(() => ytm.state.daemonDown, 10_000, "the fault")
    await sleep(100)
    app.advance(16)
    const text = app.screen().join("\n")
    assert.match(text, /The player stopped/)
    assert.match(text, /Press R to start it/)
    assert.match(text, /● Player stopped/)
    assert.equal(ytm.state.remote.playing, false, "nothing claims to play")
    // Out of the first run's search field (R would type there).
    ytm.state.search.focused = false
    ytm.state.focus = "player"
    app.press("R")
    await waitFor(() => ytm.state.connected && !ytm.state.daemonDown, 20_000, `reconnected (${JSON.stringify({ c: ytm.state.connected, d: ytm.state.daemonDown, toast: ytm.state.toast?.text, f: ytm.state.search.focused })})`)
  } finally {
    ytm.dispose()
  }
})

test("A4 + C1: mpv missing is a fault in the status, the Now Playing frame and the hint bar", async () => {
  // A daemon of its own whose PATH has no mpv.
  const runtime = mkdtempSync(join(tmpdir(), "ytm-nompv-"))
  const bin = mkdtempSync(join(tmpdir(), "ytm-bin-"))
  const { findExecutable, fixCommand } = await import("../src/doctor.ts")
  // The package manager is looked up once per process, with the user's PATH (before it's emptied).
  // `ytm doctor` when ytm can fetch its own mpv (no root); tests run with YTM_NO_DOWNLOAD=1, so here
  // it's the system's package (test/platform.test.ts covers both).
  const hint = fixCommand("mpv")
  const ffmpeg = findExecutable("ffmpeg")
  assert.ok(ffmpeg, "ffmpeg is installed")
  for (const tool of ["ffmpeg", "node"]) symlinkSync(tool === "node" ? process.execPath : ffmpeg, join(bin, tool))
  const saved = { runtime: process.env.YTM_RUNTIME_DIR, path: process.env.PATH, home: process.env.HOME, only: process.env.YTM_PATH_ONLY }
  process.env.YTM_RUNTIME_DIR = runtime
  process.env.PATH = bin
  // Not in ~/.local/bin or Homebrew's prefix either.
  process.env.YTM_PATH_ONLY = "1"
  const ytm = createYtm()
  const app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
  try {
    await waitFor(() => ytm.state.connected && ytm.state.booted, 20_000, "connected")
    await waitFor(() => ytm.state.remote.fault === "mpv" || !ytm.state.remote.mpv, 10_000, "the mpv fault")
    await sleep(100)
    app.advance(16)
    const text = app.screen().join("\n")
    assert.match(text, /The player \(mpv\) is/, text)
    // The help wraps instead of being cut: the whole fix is on screen.
    // Wherever the column wraps it, the words of the fix in order, nothing cut.
    const lines = app.screen().map((l) => [...l])
    const top = lines.findIndex((l) => l.includes("✕"))
    const x0 = lines[top]!.indexOf("✕")
    const column = lines
      .slice(top, top + 8)
      .map((l) => l.slice(x0, x0 + 40).join("").split(/[┃│]/)[0]!.trim())
      .join(" ")
    // This system's install command (apt here, brew on macOS…).
    assert.ok(column.includes(`Install it with \`${hint}\`, then press R`), column)
    assert.match(text, /(▐R▌|│ ?R ?│) Retry/, "the fix in the hint bar (chip or rounded outlined cap)")
  } finally {
    ytm.dispose()
    process.env.YTM_RUNTIME_DIR = saved.runtime
    process.env.PATH = saved.path
    if (saved.only === undefined) delete process.env.YTM_PATH_ONLY
    else process.env.YTM_PATH_ONLY = saved.only
    killDaemon(runtime)
    rmSync(runtime, { recursive: true, force: true })
    rmSync(bin, { recursive: true, force: true })
  }
})

test("A8: with shuffle on, Enter on an album plays it shuffled; A9: the toast says what happened", async () => {
  const ytm = createYtm()
  const app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
  const c = await Client.connect()
  try {
    await waitFor(() => ytm.state.connected && ytm.state.booted, 20_000, "connected")
    await c.call("shuffle", { on: false })
    // Out of the first run's search field, on the player.
    ytm.state.search.focused = false
    ytm.state.view = "home"
    ytm.state.focus = "player"
    app.press("S")
    await waitFor(() => ytm.state.remote.shuffle === true && /Shuffle on/.test(ytm.state.toast?.text ?? ""), 5000, "Shuffle on")
    const album = await c.call("album", { query: "random access memories daft punk" })
    await c.call("play", { playlistId: album.id, when: "now" })
    const q = await c.call("queue.list")
    const order = q.tracks.map((t: { id: string }) => t.id)
    const original = album.tracks.map((t: { id: string }) => t.id)
    assert.equal(order[0], original[0], "starts at the album's first song")
    assert.notDeepEqual(order.slice(1, original.length), original.slice(1), "the rest is shuffled")
    app.press("S")
    await waitFor(() => ytm.state.remote.shuffle === false && /Shuffle off/.test(ytm.state.toast?.text ?? ""), 5000, "Shuffle off")
  } finally {
    ytm.dispose()
    c.close()
  }
})

test("A16: playing on Mobile (no visualizer, no waveform) asks no analysis and draws ≤ 3 frames in 2 s", async () => {
  const ytm = createYtm()
  const app = createTestApp({ ...ytm.options, columns: 56, rows: 28 })
  const c = await Client.connect()
  try {
    await waitFor(() => ytm.state.connected && ytm.state.booted, 20_000, "connected")
    await c.call("play", { query: "get lucky daft punk pharrell williams nile rodgers", when: "now" })
    await waitFor(() => ytm.state.remote.playing, 20_000, "playing")
    // The player view (the first run's search field would blink its caret).
    ytm.state.search.focused = false
    ytm.state.view = "home"
    ytm.state.toast = null
    // Steady state: the automix, the cover and the stream info have arrived.
    await waitFor(() => ytm.state.queue.length > 5, 20_000, "the automix")
    await sleep(3000)
    app.settle()
    // Live YouTube: a late thumbnail or stream detail draws a frame of its own. Steady means a
    // second with only the clock's tick (≤ 2 frames), then the 2 s are measured (≤ 20 s waiting).
    for (let tries = 0; tries < 20; tries++) {
      const at = ytm.frames()
      for (let i = 0; i < 10; i++) {
        await sleep(100)
        app.settle()
      }
      if (ytm.frames() - at <= 2) break
    }
    const frames = ytm.frames()
    for (let i = 0; i < 20; i++) {
      await sleep(100)
      app.settle()
    }
    const drawn = ytm.frames() - frames
    console.log(`mobile, playing: ${drawn} frames in 2 s`)
    assert.ok(drawn <= 3, `${drawn} frames`)
  } finally {
    ytm.dispose()
    c.close()
  }
})
