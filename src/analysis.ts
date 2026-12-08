import { type ChildProcess, spawn } from "node:child_process"
import { toolEnv, toolPath } from "./deps.ts"

export const RATE = 22050
export const FFT_SIZE = 2048
// A25: bins are tilt-compensated (+3 dB per octave above 1 kHz), then mapped from −70…−15 dB.
const MIN_DB = -70
const MAX_DB = -15
/** A27: the top band ends at 12 kHz (above it, compressed streams are nearly empty). */
const TOP_HZ = 12000
/** A29: smoothing by time, not per call (two UIs must not double the decay). */
const TAU_ATTACK = 0.021
const TAU_DECAY = 0.13
/** A26: a peak holds 250 ms, then falls at 1.6 of the height a second. */
const PEAK_HOLD = 0.25
const PEAK_FALL = 1.6

/** Seconds of PCM kept per track: a ring around the playhead, never the whole track (700 kB). */
export const RING_SECONDS = 16
/** A burst of decoding starts when less than this is decoded ahead of the playhead… */
const LOW_SECONDS = 3
/** …and ffmpeg goes once this much is (a 64 kB pipe chunk may overshoot it by 1.5 s). */
const HIGH_SECONDS = 13
/** A decoder that isn't current stops after this much (the next track's first moments). */
const PREFIX_SECONDS = 2

/**
 * A track's audio as mono 16-bit PCM at 22050 Hz around the playhead: a ring of RING_SECONDS
 * filled in bursts. ffmpeg starts (with -ss where the ring ends) when less than LOW_SECONDS are
 * decoded ahead, and is stopped at HIGH_SECONDS: it lives ~0.4 s every ~10 s instead of the whole
 * track (an idle ffmpeg holds ~50 MB of RSS), and a seek outside the ring restarts it there.
 */
export class Pcm {
  private ring = new Int16Array(RATE * RING_SECONDS)
  /** One past the newest decoded sample, as an index into the whole track. */
  end = 0
  /** ffmpeg reached the end of the track. */
  done = false
  /** The playhead as a sample index (follow()); the decoder stays within reach of it. */
  private clock = 0
  /** Where this run of samples started (after a seek, older ring slots are stale). */
  private first = 0
  private process: ChildProcess | null = null
  private odd: number | null = null
  /** After free(), ffmpeg's last chunks are dropped. */
  private freed = false
  private url: string
  private ffmpeg: string
  private onFail: ((failure: { code: number | null; stderr: string }) => void) | undefined
  /** Decode only the first PREFIX_SECONDS, then let ffmpeg go (a prefetched next track). */
  private prefixOnly: boolean

  /** A23: ffmpeg's exit code and the end of its stderr, when it failed. */
  failure: { code: number | null; stderr: string } | null = null
  private stderr = ""

  constructor(url: string, ffmpeg: string, onFail?: (failure: { code: number | null; stderr: string }) => void, prefixOnly = false) {
    this.url = url
    this.ffmpeg = ffmpeg
    this.onFail = onFail
    this.prefixOnly = prefixOnly
    this.start(0)
  }

  /** Samples decoded so far (the index one past the newest): 0 means no signal yet. */
  get length(): number {
    return this.end
  }

  /** The sample at `index` (of the whole track) as -1…1, or 0 when it isn't in the ring. */
  at(index: number): number {
    if (index < this.first || index >= this.end || index < this.end - this.ring.length) return 0
    return this.ring[index % this.ring.length]! / 32768
  }

  /**
   * The playhead moved to `seconds`: decode on from there (resume, or restart after a seek). A
   * burst starts when less than `low` seconds are decoded ahead (Arcade asks for more: its notes
   * show 1.6 s before they're due, and ffmpeg can take a second to start on a loaded machine).
   */
  follow(seconds: number, low = LOW_SECONDS): void {
    if (this.freed) return
    const want = Math.max(0, Math.floor(seconds * RATE))
    this.clock = want
    this.prefixOnly = false
    const oldest = this.end - this.ring.length
    // A seek back out of the ring, or far ahead of what's decoded: start again just before it.
    if (want < oldest + FFT_SIZE || want > this.end + 4 * RATE) {
      if (!(this.done && want >= this.end)) this.start(Math.max(0, want - FFT_SIZE))
      return
    }
    // The next burst: carry on from where the ring ends.
    if (!this.process && !this.done && want + low * RATE > this.end) this.start(this.end)
  }

  /** Whether the ring holds samples [a, b) of this run (decoded, not yet overwritten). */
  holds(a: number, b: number): boolean {
    return a >= this.first && a >= this.end - this.ring.length && b <= this.end
  }

  /**
   * Decodes `seconds` again from `from` (s) when the ring doesn't hold them (the waveform's history
   * for a player opened paused: nothing followed the playhead while no UI was open).
   */
  backfill(from: number, to: number): void {
    const a = Math.floor(from * RATE)
    const b = Math.floor(to * RATE)
    if (this.freed || this.holds(Math.max(a, b - 2 * RATE), b)) return
    // Already decoding that stretch (asked a moment ago): let it run.
    if (this.process && this.first <= a && this.end < b) return
    this.prefixOnly = false
    this.clock = Math.floor(to * RATE)
    this.start(Math.max(0, Math.floor(from * RATE)))
  }

  /** Whether ffmpeg is running (tests). */
  get decoding(): boolean {
    return this.process !== null
  }

  /** (Re)starts ffmpeg at sample `from`. */
  private start(from: number): void {
    this.stop()
    if (from !== this.end) this.first = from
    this.end = from
    this.done = false
    this.odd = null
    const seek = from > 0 ? ["-ss", (from / RATE).toFixed(3)] : []
    const http = /^https?:/.test(this.url) ? ["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "4"] : []
    const child = spawn(this.ffmpeg, ["-loglevel", "error", ...http, ...seek, "-i", this.url, "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-"], {
      stdio: ["ignore", "pipe", "pipe"],
      env: toolEnv("ffmpeg", this.ffmpeg),
      // Windows: the daemon has no console, so a console tool would open a window of its own.
      windowsHide: true,
    })
    this.process = child
    child.stdout!.on("data", (chunk: Buffer) => {
      if (this.process === child) this.push(chunk)
    })
    child.stderr!.on("data", (chunk: Buffer) => {
      this.stderr = (this.stderr + chunk.toString()).slice(-300)
    })
    child.on("close", (code, signal) => {
      if (this.process !== child) return
      this.process = null
      if (code === 0) this.done = true
      else if (!this.freed && signal === null) {
        this.done = true
        this.failure = { code, stderr: this.stderr }
        this.onFail?.(this.failure)
      }
    })
    child.on("error", () => {
      if (this.process === child) this.done = true
    })
  }

  private stop(): void {
    const child = this.process
    this.process = null
    child?.kill("SIGKILL")
  }

  private push(chunk: Buffer): void {
    if (this.freed) return
    let bytes = chunk
    if (this.odd !== null) {
      bytes = Buffer.concat([Buffer.from([this.odd]), chunk])
      this.odd = null
    }
    const count = bytes.length >> 1
    if (bytes.length & 1) this.odd = bytes[bytes.length - 1]!
    const size = this.ring.length
    for (let i = 0; i < count; i++) this.ring[(this.end + i) % size] = bytes.readInt16LE(i * 2)
    this.end += count
    // Enough ahead (or, for the next track, its first moments): ffmpeg goes; follow() starts the
    // next burst where this one ended.
    if (this.prefixOnly ? this.end >= PREFIX_SECONDS * RATE : this.end - this.clock >= HIGH_SECONDS * RATE) this.stop()
  }

  /** Nobody draws the music: the burst stops (follow() starts the next where it ended). */
  sleep(): void {
    this.stop()
  }

  free(): void {
    this.freed = true
    this.stop()
    this.ring = new Int16Array(0)
    this.end = 0
  }
}

/** The PCM of the tracks around the current one: current, previous and next. */
export class PcmStore {
  private map = new Map<string, Pcm>()
  private ffmpeg = toolPath("ffmpeg")

  /** Called when a decode fails: (id, failure) → a fresh URL to retry once, or null. */
  onFail: ((id: string, failure: { code: number | null; stderr: string }) => Promise<string | null>) | null = null
  private retried = new Set<string>()

  /** `prefix`: only the first seconds for now (the next track, prefetched). */
  ensure(id: string, url: string, prefix = false): Pcm | null {
    if (!this.ffmpeg) return null
    let pcm = this.map.get(id)
    if (!pcm) {
      const ffmpeg = this.ffmpeg
      const fail = (failure: { code: number | null; stderr: string }) => {
        if (this.map.get(id) !== pcm || this.retried.has(id) || !this.onFail) return
        this.retried.add(id)
        // A23: once, 2 s later, with a fresh URL.
        setTimeout(() => {
          this.onFail?.(id, failure)
            .then((fresh) => {
              if (!fresh || this.map.get(id) !== pcm) return
              pcm!.free()
              this.map.delete(id)
              this.ensure(id, fresh, prefix)
            })
            .catch(() => undefined)
        }, 2000).unref()
      }
      pcm = new Pcm(url, ffmpeg, fail, prefix)
      this.map.set(id, pcm)
    }
    return pcm
  }

  get(id: string): Pcm | undefined {
    return this.map.get(id)
  }

  /** No visualizer asked for a while: the decoders stop (their rings stay). */
  sleep(): void {
    for (const pcm of this.map.values()) pcm.sleep()
  }

  keep(ids: ReadonlySet<string>): void {
    for (const [id, pcm] of this.map) {
      if (!ids.has(id)) {
        pcm.free()
        this.map.delete(id)
      }
    }
  }
}

/** Smoothed, log-spaced bands with falling peaks, for one visualizer size. */
export class BandSet {
  count: number
  values = new Float32Array(64)
  peaks = new Float32Array(64)
  hold = new Float32Array(64)

  constructor(count: number) {
    this.count = count
  }

  resize(count: number): void {
    if (count === this.count) return
    this.count = count
    this.values.fill(0)
    this.peaks.fill(0)
    this.hold.fill(0)
  }

  /** Moves the bands toward the spectrum `norm` (0–1 per bin) over `dt` seconds. */
  update(norm: Float32Array, dt: number): void {
    const n = norm.length
    const nyquist = RATE / 2
    for (let b = 0; b < this.count; b++) {
      const f0 = 40 * Math.pow(TOP_HZ / 40, b / this.count)
      const f1 = 40 * Math.pow(TOP_HZ / 40, (b + 1) / this.count)
      const i0 = Math.floor((f0 / nyquist) * n)
      const i1 = Math.max(i0 + 1, Math.ceil((f1 / nyquist) * n))
      let m = 0
      for (let i = i0; i < i1 && i < n; i++) if (norm[i]! > m) m = norm[i]!
      const x = Math.pow(m, 1.5)
      const v = this.values[b]!
      const alpha = 1 - Math.exp(-dt / (x > v ? TAU_ATTACK : TAU_DECAY))
      this.values[b] = v + (x - v) * alpha
      if (this.values[b]! >= this.peaks[b]!) {
        this.peaks[b] = this.values[b]!
        this.hold[b] = PEAK_HOLD
      } else {
        this.hold[b] = this.hold[b]! - dt
        if (this.hold[b]! <= 0) this.peaks[b] = Math.max(this.values[b]!, this.peaks[b]! - dt * PEAK_FALL)
      }
    }
  }

  mean(): number {
    let sum = 0
    for (let b = 0; b < this.count; b++) sum += this.values[b]!
    return this.count ? sum / this.count : 0
  }
}

/**
 * The music's analysis, once per frame: an FFT of the 2048 samples that end at the playback
 * clock, the bands of each visualizer, the beat and the energy.
 */
export class Analyzer {
  /** The window as -1…1, oldest first: what the scope draws. */
  wave = new Float32Array(FFT_SIZE)
  /** Each bin's magnitude in dB, mapped from -85…-12 to 0…1. */
  norm = new Float32Array(FFT_SIZE / 2)
  main = new BandSet(64)
  mini = new BandSet(16)
  beat = 0
  beats = 0
  energy = 0
  lastBeat = -Infinity
  /** How long the last FFT took, in ms. */
  fftMs = 0
  private re = new Float64Array(FFT_SIZE)
  private im = new Float64Array(FFT_SIZE)
  private window = new Float64Array(FFT_SIZE)
  private reversed = new Uint32Array(FFT_SIZE)
  private history: { at: number; v: number }[] = []

  constructor() {
    for (let i = 0; i < FFT_SIZE; i++) this.window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1))
    const bits = Math.log2(FFT_SIZE)
    for (let i = 0; i < FFT_SIZE; i++) {
      let r = 0
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b)
      this.reversed[i] = r
    }
  }

  /** A24: 512 samples from the first rising zero crossing in the newest 1536 (a steady scope). */
  triggered(points: number): number[] {
    const n = FFT_SIZE
    let start = n - 1536
    for (let i = n - 1536; i < n - 512; i++) {
      if (this.wave[i - 1]! < 0 && this.wave[i]! >= 0) {
        start = i
        break
      }
    }
    const out: number[] = []
    for (let i = 0; i < points; i++) out.push(this.wave[start + Math.floor((i * 512) / points)]!)
    return out
  }

  reset(): void {
    this.history.length = 0
    this.beat = 0
    this.energy = 0
    this.main.values.fill(0)
    this.main.peaks.fill(0)
    this.mini.values.fill(0)
    this.mini.peaks.fill(0)
  }

  /** Analyses the window of `pcm` ending at `clock` seconds; `now` in ms, `dt` in seconds. */
  update(pcm: Pcm | null, clock: number, now: number, dt: number, mainBands: boolean): void {
    const started = performance.now()
    const end = Math.floor(clock * RATE)
    pcm?.follow(clock)
    for (let i = 0; i < FFT_SIZE; i++) {
      const s = pcm ? pcm.at(end - FFT_SIZE + i) : 0
      this.wave[i] = s
      this.re[this.reversed[i]!] = s * this.window[i]!
      this.im[this.reversed[i]!] = 0
    }
    fft(this.re, this.im)
    const half = FFT_SIZE / 2
    for (let k = 0; k < half; k++) {
      const magnitude = Math.hypot(this.re[k]!, this.im[k]!) / FFT_SIZE
      const f = Math.max(20, (k * RATE) / FFT_SIZE)
      const db = magnitude > 0 ? 20 * Math.log10(magnitude) + 3 * Math.log2(f / 1000) : -Infinity
      this.norm[k] = Math.min(1, Math.max(0, (db - MIN_DB) / (MAX_DB - MIN_DB)))
    }
    this.fftMs = performance.now() - started
    if (mainBands) this.main.update(this.norm, dt)
    this.mini.update(this.norm, dt)

    const nyquist = RATE / 2
    const i0 = Math.floor((40 / nyquist) * half)
    const i1 = Math.ceil((150 / nyquist) * half)
    let bass = 0
    for (let i = i0; i < i1; i++) bass += this.norm[i]! * this.norm[i]!
    bass /= Math.max(1, i1 - i0)
    // A29: the beat compares with the last 720 ms, whatever the call rate.
    this.history.push({ at: now, v: bass })
    while (this.history.length && now - this.history[0]!.at > 720) this.history.shift()
    let mean = 0
    for (const h of this.history) mean += h.v
    mean /= this.history.length
    if (bass > mean * 1.45 && bass > 0.02 && now - this.lastBeat >= 250) {
      this.lastBeat = now
      this.beat = 1
      this.beats++
    } else this.beat = Math.max(0, this.beat - dt / 0.2)
    const e = mainBands ? this.main.mean() : this.mini.mean()
    this.energy += (e - this.energy) * (1 - Math.exp(-dt / 0.08))
  }
}

/** An in-place radix-2 FFT of bit-reversed input. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1
    const step = (-2 * Math.PI) / size
    const wr = Math.cos(step)
    const wi = Math.sin(step)
    for (let start = 0; start < n; start += size) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < half; k++) {
        const a = start + k
        const b = a + half
        const tr = re[b]! * cr - im[b]! * ci
        const ti = re[b]! * ci + im[b]! * cr
        re[b] = re[a]! - tr
        im[b] = im[a]! - ti
        re[a] = re[a]! + tr
        im[a] = im[a]! + ti
        const next = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = next
      }
    }
  }
}
