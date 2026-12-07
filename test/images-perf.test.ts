/**
 * The terrain and the waveforms as kitty images (judging #4): frame p95 ≤ 8 ms at 160×48 and
 * 250×80 while playing, every surface sent under one id (the terminal's storage stays flat), and
 * no frames while paused. The TUI runs as in Ghostty (TERM=xterm-ghostty) against a demo daemon
 * streaming a local song; what it writes to the terminal is counted, not shown.
 */
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createReadStream, statSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"
import { after, before, test } from "node:test"
import { createTestApp } from "tui"
import { clearOfMinute, FRAME_CPU_MS, framesSince, isolate, p95, sleep, waitFor } from "./helpers.ts"

const env = isolate("imgperf")
process.env.TERM = "xterm-ghostty"
process.env.YTM_DEMO = "1"
const song = join(process.env.XDG_STATE_HOME!, "song.webm")
spawnSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "anoisesrc=color=pink:amplitude=0.3:duration=300", "-af", "volume='0.1+0.9*pow(abs(sin(PI*t/4.2)),1.5)':eval=frame", "-c:a", "libopus", "-b:a", "96k", song])
const size = statSync(song).size
const server = createServer((req, res) => {
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "")
  const start = m ? Number(m[1]) : 0
  const end = m && m[2] ? Number(m[2]) : size - 1
  res.writeHead(m ? 206 : 200, { "Content-Type": "audio/webm", "Content-Length": end - start + 1, "Accept-Ranges": "bytes", ...(m ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}) })
  createReadStream(song, { start, end }).pipe(res)
})

// What the TUI writes straight to the terminal (the surfaces' data): counted, not printed.
let written = ""
const realWrite = process.stdout.write.bind(process.stdout)
let ytm: Awaited<ReturnType<typeof import("../src/tui/app.ts")["createYtm"]>>
let app: ReturnType<typeof createTestApp>

before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
  process.env.YTM_TEST_STREAM_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}/song.webm`
  process.stdout.write = ((chunk: string | Uint8Array) => {
    const s = String(chunk)
    if (s.includes("\x1b_G")) written += s
    else realWrite(chunk)
    return true
  }) as typeof process.stdout.write
  const { createYtm } = await import("../src/tui/app.ts")
  ytm = createYtm({ onQuit: () => undefined })
  app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
  await waitFor(() => ytm.state.booted, 30_000, "the TUI to reach the daemon (its first run's search open)")
  await ytm.run("play", { query: "daft punk" })
  await ytm.run("view", { name: "queue" })
  await ytm.run("viz", { mode: "terrain" })
  ytm.state.search.focused = false
  ytm.state.focus = "player"
  await waitFor(() => !!ytm.state.remote.track && !ytm.state.remote.paused && !ytm.state.remote.loading, 30_000, "playing")
})

after(async () => {
  process.stdout.write = realWrite
  ytm?.dispose()
  server.close()
  await env.cleanup()
})

/** Frames for `ms`: their p95 time, and the kitty data written meanwhile. */
async function run(ms: number): Promise<{ p95: number; wall: number; frames: number; bytes: number; ids: Set<string> }> {
  const from = ytm.frames()
  written = ""
  const end = Date.now() + ms
  while (Date.now() < end) {
    await sleep(16)
    app.advance(16)
  }
  const { wall, cpu } = framesSince(ytm, from)
  const ids = new Set([...written.matchAll(/a=t,f=32,o=z,[^;]*?i=(\d+)/g)].map((m) => m[1]!))
  // CPU time: the TUI's own work, which another process on the machine can't inflate.
  return { p95: p95(cpu), wall: p95(wall), frames: cpu.length, bytes: written.length, ids }
}

for (const [cols, rows] of [[160, 48], [250, 80]] as const) {
  test(`${cols}×${rows}: the terrain and the waveform as images, frame p95 within the CPU budget, one id each`, async () => {
    app.resize(cols, rows)
    await run(1500)
    const r = await run(3000)
    realWrite(`${cols}×${rows}: ${r.frames} frames, p95 ${r.p95.toFixed(2)} ms CPU (${r.wall.toFixed(2)} on the clock), ${(r.bytes / 3 / 1024).toFixed(0)} kB/s of image data, ids ${[...r.ids].join(" ")}\n`)
    assert.ok(r.bytes > 0, "the surfaces were sent")
    assert.ok(r.p95 <= FRAME_CPU_MS, `p95 ${r.p95} ms CPU`)
    // The terrain and the Now Playing / sidebar waveforms: a fixed set of ids, reused frame after frame.
    assert.ok(r.ids.size <= 4, `ids ${[...r.ids].join(" ")}`)
  })
}

test("paused: no frames, nothing sent", async () => {
  await ytm.run("pause", {})
  await waitFor(() => ytm.state.remote.paused, 5000, "paused")
  // The visualizer's bars fall for about a second after a pause: wait until the screen has drawn
  // nothing for 500 ms (the last image is compressed off the frame: it lands meanwhile).
  const settleBy = Date.now() + 5000
  let quietSince = Date.now()
  let seen = ytm.frames()
  while (Date.now() - quietSince < 500 && Date.now() < settleBy) {
    await sleep(16)
    app.advance(16)
    if (ytm.frames() !== seen) {
      seen = ytm.frames()
      quietSince = Date.now()
    }
  }
  await clearOfMinute(1500)
  app.advance(16)
  const r = await run(1500)
  assert.equal(r.frames, 0, "frames while paused")
  assert.equal(r.bytes, 0, "image data while paused")
})
