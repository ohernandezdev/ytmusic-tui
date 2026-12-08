/**
 * `ytm arcade calibrate`: tap along to a click and Arcade learns how late the audio arrives.
 * mpv plays the click (its own process, the same audio path as the daemon's mpv); each tap asks
 * mpv for its playback time over IPC, so a tap and a click are on the clock the game judges by
 * (the daemon's mpv position). The median of tap − click is the offset (arcade.json).
 */
import { spawn } from "node:child_process"
import { connect, type Socket } from "node:net"
import { join } from "node:path"
import { PIPE_DIR, removeSocket, runtimeDir } from "../paths.ts"
import { toolPath } from "../deps.ts"
import { offsetFromTaps } from "./game.ts"
import { saveArcadeSettings } from "./store.ts"

/** A click every PERIOD s (100 BPM), from FIRST s on; WARMUP taps don't count. */
const PERIOD = 0.6
const FIRST = 1.2
const CLICKS = 24
const WARMUP = 4
const NEEDED = 8
export const CLICK_TIMES = Array.from({ length: CLICKS }, (_, i) => FIRST + i * PERIOD)

/** The click: a 1.5 kHz ping decaying in ~40 ms, on every beat from FIRST s. */
const CLICK_GRAPH = `aevalsrc='0.6*sin(2*PI*1500*t)*exp(-80*mod(t-${FIRST},${PERIOD}))*gte(t,${FIRST - 0.001})':s=44100:d=${(FIRST + CLICKS * PERIOD + 0.4).toFixed(1)}`

export interface CalibrateIo {
  input: NodeJS.ReadableStream & { isTTY?: boolean; setRawMode?: (on: boolean) => unknown }
  output: NodeJS.WritableStream
  volume?: number
}

/** Runs the calibration; the exit code (0 saved, 1 too few taps or no mpv, 130 aborted). */
export async function calibrate(io: CalibrateIo = { input: process.stdin, output: process.stdout }): Promise<number> {
  const out = (s: string) => void io.output.write(s)
  const mpv = toolPath("mpv")
  if (!mpv) {
    out("mpv not found: ytm doctor says how to install it.\n")
    return 1
  }
  // Windows: a named pipe (mpv's --input-ipc-server takes its name; nothing to remove).
  const sock = process.platform === "win32" ? `${PIPE_DIR}ytm-calibrate-${process.pid}` : join(runtimeDir(), `ytm-calibrate-${process.pid}.sock`)
  removeSocket(sock)
  const volume = io.volume ?? Number(process.env.YTM_CALIBRATE_VOLUME ?? 80)
  const child = spawn(mpv, ["--no-config", "--no-video", "--no-terminal", "--idle=no", `--volume=${volume}`, `--input-ipc-server=${sock}`, `av://lavfi:${CLICK_GRAPH}`], { stdio: "ignore", windowsHide: true })
  const reap = () => child.kill("SIGKILL")
  process.once("exit", reap)
  let ended = false
  child.once("exit", () => {
    ended = true
    process.off("exit", reap)
  })

  // mpv's IPC: one request per tap, answered with the playback time.
  let ipc: Socket | null = null
  for (let i = 0; i < 100 && !ipc && !ended; i++) {
    ipc = await new Promise<Socket | null>((resolve) => {
      const s = connect(sock)
      s.once("connect", () => resolve(s))
      s.once("error", () => setTimeout(() => resolve(null), 30))
    })
  }
  if (!ipc) {
    out("mpv didn't start the click.\n")
    reap()
    return 1
  }
  const waiting = new Map<number, (t: number | null) => void>()
  let buf = ""
  ipc.on("data", (d) => {
    buf += d.toString("utf8")
    let nl = buf.indexOf("\n")
    while (nl >= 0) {
      const line = buf.slice(0, nl)
      buf = buf.slice(nl + 1)
      nl = buf.indexOf("\n")
      try {
        const m = JSON.parse(line) as { request_id?: number; data?: unknown }
        const done = m.request_id !== undefined ? waiting.get(m.request_id) : undefined
        if (done) {
          waiting.delete(m.request_id!)
          done(typeof m.data === "number" ? m.data : null)
        }
      } catch {
        // An event line that isn't ours.
      }
    }
  })
  ipc.on("error", () => undefined)
  let nextId = 1
  const playbackTime = (): Promise<number | null> =>
    new Promise((resolve) => {
      const id = nextId++
      waiting.set(id, resolve)
      ipc!.write(`${JSON.stringify({ command: ["get_property", "playback-time"], request_id: id })}\n`)
      setTimeout(() => waiting.delete(id) && resolve(null), 500)
    })

  out(`Tap any key on each click (${CLICKS} clicks, the first ${WARMUP} are practice). Esc stops.\n`)
  const taps: number[] = []
  const raw = !!io.input.isTTY && !!io.input.setRawMode
  if (raw) io.input.setRawMode!(true)
  const aborted = await new Promise<boolean>((resolve) => {
    const onData = (chunk: Buffer | string) => {
      const text = typeof chunk === "string" ? chunk : chunk.toString("latin1")
      if (text === "\x1b" || text === "\x03" || text === "q") return finish(true)
      for (let i = 0; i < text.length; i++) {
        const at = performance.now()
        void playbackTime().then((t) => {
          if (t === null) return
          // The request's round trip happened after the tap: take it off.
          const tap = t - (performance.now() - at) / 1000
          taps.push(tap)
          const n = taps.length - WARMUP
          const err = offsetFromTaps(CLICK_TIMES, [tap])
          out(`\r  ${n > 0 ? `tap ${n}` : "practice"}  ${err >= 0 ? "+" : ""}${err} ms     `)
        })
      }
    }
    const finish = (abort: boolean) => {
      io.input.off("data", onData)
      clearInterval(watch)
      resolve(abort)
    }
    const watch = setInterval(() => ended && finish(false), 50)
    io.input.on("data", onData)
    io.input.resume?.()
  })
  if (raw) io.input.setRawMode!(false)
  io.input.pause?.()
  ipc.destroy()
  reap()
  removeSocket(sock)
  out("\n")
  if (aborted) {
    out("Calibration stopped; nothing saved.\n")
    return 130
  }
  const counted = taps.slice(WARMUP)
  if (counted.length < NEEDED) {
    out(`Only ${counted.length} taps counted (${NEEDED} needed); nothing saved. Run it again.\n`)
    return 1
  }
  const offsetMs = offsetFromTaps(CLICK_TIMES, counted)
  saveArcadeSettings({ offsetMs })
  out(`Arcade offset: ${offsetMs >= 0 ? "+" : ""}${offsetMs} ms (saved).\n`)
  return 0
}
