/**
 * §18 instant moods, end to end (demo mode, volume 0; songs stream from a local HTTP server so
 * YouTube's bot checks can't decide the timing; the moods themselves are resolved on YouTube Music):
 * a click on a sidebar mood plays within 1.5 s with a warm cache and 3 s cold; the upcoming queue is
 * refined later without touching the playing song; the mood stays active.
 */
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createReadStream, mkdtempSync, rmSync, statSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { createTestApp } from "tui"
import { isolate, waitFor } from "./helpers.ts"

const audio = mkdtempSync(join(tmpdir(), "ytm-moods-audio-"))
const song = join(audio, "song.webm")
execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "anoisesrc=color=pink:amplitude=0.25:duration=300", "-c:a", "libopus", "-b:a", "96k", song])
const size = statSync(song).size
const server = createServer((req, res) => {
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "")
  const start = m ? Number(m[1]) : 0
  const end = m && m[2] ? Number(m[2]) : size - 1
  res.writeHead(m ? 206 : 200, { "Content-Type": "audio/webm", "Content-Length": end - start + 1, "Accept-Ranges": "bytes", ...(m ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}) })
  createReadStream(song, { start, end }).pipe(res)
})
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
process.env.YTM_TEST_STREAM_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}/song.webm`
process.env.YTM_DEMO = "1"

const env = isolate("moods")
const { createYtm } = await import("../src/tui/app.ts")
const { Client } = await import("../src/client.ts")
const ytm = createYtm()
const app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
after(async () => {
  ytm.dispose()
  await env.cleanup()
  server.close()
  rmSync(audio, { recursive: true, force: true })
})

/** Clicks a sidebar mood by its label; ms until mpv plays (time-pos > 0). */
async function clickMood(label: string): Promise<number> {
  const c = await Client.connect(false)
  ytm.state.search.focused = false
  ytm.state.view = "home"
  app.advance(16)
  // The sidebar's row (a toast or a title may name the mood too, further right).
  const lines = app.screen()
  const y = lines.findIndex((l) => { const x = l.indexOf(label); return x >= 0 && x < 25 })
  const at = y >= 0 ? { x: [...lines[y]!.slice(0, lines[y]!.indexOf(label))].length, y } : null
  assert.ok(at, `${label} in the sidebar:\n${lines.join("\n")}`)
  const before = (await c.call("status")).track?.id
  const t0 = performance.now()
  app.click(at.x, at.y)
  await waitFor(async () => {
    const st = await c.call("status")
    const pos = (await c.call("debug.mpv", { property: "time-pos" }).catch(() => 0)) as number
    return st.track?.id !== before && typeof pos === "number" && pos > 0
  }, 10_000, `audio after clicking ${label}`, 20)
  const ms = performance.now() - t0
  c.close()
  return ms
}

test("§18: a sidebar mood plays at once (warm ≤ 1.5 s, cold ≤ 3 s); the queue is refined later; it stays active", { timeout: 300_000 }, async () => {
  await waitFor(() => ytm.state.booted && !ytm.state.home.loading, 30_000, "the TUI")
  const c = await Client.connect(false)

  // Cold: nothing measured yet. A song measured within the cap plays at once; the rest is refined.
  const coldMs = await clickMood("Focus")
  console.log(`cold mood → audio in ${coldMs.toFixed(0)} ms`)
  assert.ok(coldMs <= 3000, `cold: ${coldMs.toFixed(0)} ms`)
  assert.equal(ytm.state.moodPending ?? ytm.state.remote.mood, "focus", "active the instant it's clicked")
  const playing = (await c.call("status")).track.id
  await waitFor(() => ytm.state.moodRefining === null, 240_000, "the refined queue")
  const q = await c.call("queue.list")
  assert.ok(q.tracks.length - q.current - 1 >= 5, `${q.tracks.length - q.current - 1} songs after the playing one`)
  assert.equal((await c.call("status")).track.id, playing, "the playing song wasn't interrupted")
  assert.equal(ytm.state.remote.mood, "focus", "Focus stays the mood")

  // Warm: a queue from measured songs only (QA r2 M7), so a mood resolved before warms it.
  const warm = await c.call("mood.warm", { mood: "focus" })
  assert.ok(warm.cached >= 5, `focus warmed with ${warm.cached}`)
  // Workout only takes Focus's place here: warmed too, its first song is the warm queue's, not
  // whichever of four cold measurements ends first (that one's cover may not be recorded).
  await c.call("mood.warm", { mood: "workout" })
  await clickMood("Workout")
  assert.equal(ytm.state.moodPending ?? ytm.state.remote.mood, "workout", "Workout is the mood")
  const warmMs = await clickMood("Focus")
  console.log(`warm mood → audio in ${warmMs.toFixed(0)} ms`)
  assert.ok(warmMs <= 1500, `warm: ${warmMs.toFixed(0)} ms`)
  assert.equal(ytm.state.remote.mood, "focus", "Focus is the mood")
  await waitFor(() => /✓/.test(ytm.state.toast?.text ?? ""), 5000, "the ✓ toast")
  c.close()
})
