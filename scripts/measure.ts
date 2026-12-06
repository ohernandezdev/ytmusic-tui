/**
 * Measurements for the report, against a daemon of its own (volume 0). Usage: node scripts/measure.ts
 * - frame time p95 and fps per visualizer mode at 160×48 while playing (fullscreen and Now Playing)
 * - key press → frame written, idle CPU of the UI and of the daemon
 * - Enter→audio cold and with the URL prefetched, n→audio with the 50 % prefetch
 */
import { execFileSync } from "node:child_process"
import { EventEmitter } from "node:events"
import { readFileSync } from "node:fs"
import { runApp } from "tui"
import { createYtm } from "../src/app.ts"
import { Client } from "../src/client.ts"
import { pidPath } from "../src/paths.ts"
import { isolate, sleep, waitFor } from "../test/helpers.ts"

const env = isolate("measure")

class FakeOutput extends EventEmitter {
  isTTY = true
  columns = 160
  rows = 48
  bytes = 0
  writes: number[] = []
  write(bytes: Uint8Array | string): boolean {
    this.bytes += typeof bytes === "string" ? Buffer.byteLength(bytes) : bytes.length
    this.writes.push(performance.now())
    return true
  }
}
class FakeInput extends EventEmitter {
  isTTY = false
  resume(): void {}
  pause(): void {}
}

const p = (list: number[], q: number) => {
  const s = list.slice().sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(s.length * q))] ?? 0
}
const cpuTicks = (pid: number) => {
  const f = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1]!.split(" ")
  return Number(f[11]) + Number(f[12])
}
const hz = Number(execFileSync("getconf", ["CLK_TCK"], { encoding: "utf8" }).trim())

const output = new FakeOutput()
const input = new FakeInput()
const ytm = createYtm()
const app = runApp({ ...ytm.options, output, input, colors: "truecolor" })
const client = await Client.connect()
const results: string[] = []

try {
  await waitFor(() => ytm.state.connected && !ytm.state.home.loading, 20_000, "home")
  const daemonPid = Number(readFileSync(pidPath(), "utf8"))

  // Idle: nothing playing, the UI at 160×48 on Search.
  await waitFor(() => ytm.state.taste.artists.length > 0 && (ytm.state.library.loaded || !ytm.state.signedIn), 90_000, "start-up data")
  await sleep(2000)
  const idleFrames = ytm.frames()
  let ui0 = process.cpuUsage()
  let d0 = cpuTicks(daemonPid)
  await sleep(5000)
  let ui = process.cpuUsage(ui0)
  let d = cpuTicks(daemonPid) - d0
  results.push(`idle (nothing playing, 5 s): ${ytm.frames() - idleFrames} frames; CPU UI ${(((ui.user + ui.system) / 5e6) * 100).toFixed(2)} %, daemon ${((d / hz / 5) * 100).toFixed(2)} %`)

  // Enter→audio, cold (no prefetch): play a search result straight away.
  const [cold] = await client.call("search", { query: "Bonobo Kerala" })
  const audible = (id: string) => async () => {
    const st = await client.call("status")
    return st.track?.id === id && st.playing && !st.loading ? st : null
  }
  let t = performance.now()
  await client.call("play", { track: cold, when: "now" })
  let st = await waitFor(audible(cold.id), 15_000, "audio", 10)
  results.push(`Enter→audio cold (URL resolved on the spot): ${Math.round(performance.now() - t)} ms (daemon: ${st.startupMs} ms)`)

  // Enter→audio with the stream URL prefetched (what the UI does for the first result and the hovered row).
  const [warm] = await client.call("search", { query: "Tycho Awake" })
  await client.call("prefetch", { ids: [warm.id] })
  await sleep(4000)
  t = performance.now()
  await client.call("play", { track: warm, when: "now" })
  st = await waitFor(audible(warm.id), 15_000, "audio", 10)
  results.push(`Enter→audio with the URL prefetched: ${Math.round(performance.now() - t)} ms (daemon: ${st.startupMs} ms)`)

  // n→audio with the 50 % prefetch: seek past half, let the daemon prefetch, then next.
  await waitFor(async () => (await client.call("queue.list")).tracks.length > 1, 10_000, "automix")
  const s = await client.call("status")
  await client.call("seek", { seconds: Math.floor(s.duration * 0.55) })
  await sleep(5000)
  const nextId = (await client.call("queue.list")).tracks[(await client.call("status")).index + 1].id
  t = performance.now()
  await client.call("next")
  st = await waitFor(audible(nextId), 15_000, "next audio", 10)
  results.push(`n→audio with the 50 % prefetch: ${Math.round(performance.now() - t)} ms (daemon: ${st.startupMs} ms)`)
  await sleep(3000)

  // Key press → frame written to the terminal (UI on Search results, playing).
  app.press("4")
  await sleep(500)
  const keyLat: number[] = []
  for (let i = 0; i < 30; i++) {
    const n = output.writes.length
    const k = performance.now()
    input.emit("data", Buffer.from(i % 2 ? "\x1b[A" : "\x1b[B"))
    await waitFor(() => output.writes.length > n, 1000, "a frame", 1)
    keyLat.push(output.writes[n]! - k)
    await sleep(50)
  }
  results.push(`key → frame written: p50 ${p(keyLat, 0.5).toFixed(2)} ms, p95 ${p(keyLat, 0.95).toFixed(2)} ms, max ${Math.max(...keyLat).toFixed(2)} ms`)

  // Frame time and fps per mode at 160×48, while playing.
  for (const where of ["lib", "now", "full"] as const) {
    if (where === "full") app.press("f")
    else app.press(where === "now" ? "5" : "2")
    for (let m = 0; m < 3; m++) {
      while (ytm.state.mode !== m) app.press("v")
      await sleep(1500)
      const from = ytm.frames()
      const fromTimes = ytm.frameTimes.length
      const start = performance.now()
      const w0 = output.writes.length
      ui0 = process.cpuUsage()
      d0 = cpuTicks(daemonPid)
      await sleep(5000)
      const secs = (performance.now() - start) / 1000
      const drawn = ytm.frames() - from
      const times = ytm.frameTimes.slice(Math.max(0, fromTimes - (ytm.frameTimes.length < 4000 ? 0 : drawn)))
      times.splice(0, Math.max(0, times.length - drawn))
      ui = process.cpuUsage(ui0)
      d = cpuTicks(daemonPid) - d0
      results.push(
        `${where === "full" ? "fullscreen " : where === "now" ? "Now Playing" : "Library    "} ${["Bars  ", "Scope ", "Plasma"][m]} 160×48: ${(drawn / secs).toFixed(1)} fps (${((output.writes.length - w0) / secs).toFixed(1)} writes/s), frame p50 ${p(times, 0.5).toFixed(2)} ms, p95 ${p(times, 0.95).toFixed(2)} ms, max ${Math.max(...times).toFixed(2)} ms; CPU UI ${(((ui.user + ui.system) / (secs * 1e6)) * 100).toFixed(1)} %, daemon ${((d / hz / secs) * 100).toFixed(1)} %`,
      )
    }
    if (where === "full") app.press("f")
    if (where === "now") app.press("5")
  }
  const fft = await client.call("vis.frame", { count: 64, points: 0 })
  results.push(`FFT 2048 (last frame): ${fft.fftMs} ms`)

  // Paused: no frames, idle CPU.
  app.press("space")
  await sleep(1500)
  const f0 = ytm.frames()
  ui0 = process.cpuUsage()
  d0 = cpuTicks(daemonPid)
  await sleep(5000)
  ui = process.cpuUsage(ui0)
  d = cpuTicks(daemonPid) - d0
  results.push(`paused (5 s; the clock blinks at 1 Hz): ${ytm.frames() - f0} frames; CPU UI ${(((ui.user + ui.system) / 5e6) * 100).toFixed(2)} %, daemon ${((d / hz / 5) * 100).toFixed(2)} %`)
} finally {
  console.log(results.join("\n"))
  ytm.dispose()
  app.stop()
  client.close()
  await env.cleanup()
  process.exit(0)
}
