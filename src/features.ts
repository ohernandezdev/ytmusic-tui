import { spawn } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { toolEnv, toolPath } from "./deps.ts"
import { stateDir } from "./paths.ts"
import type { YTMusic } from "./ytmusic.ts"

/** What the DJ measures of a song's audio, from its first 20 s at 11 kHz. */
export interface Features {
  /** 0 (quiet, dark) … 1 (loud, bright): loudness and brightness together. */
  energy: number
  /** RMS level, dBFS. */
  rmsDb: number
  /** Mean spectral centroid, Hz. */
  centroid: number
  /** Seconds, from the stream's info. */
  duration: number
  /** Whether YT Music has lyrics for it. */
  vocals?: boolean
}

const RATE = 11025
const SECONDS = 20
const N = 1024

function cachePath(): string {
  return join(stateDir(), "features.json")
}

/** Features of songs, measured once per video id and kept in the state dir. */
export class FeatureStore {
  private music: YTMusic
  private cache: Record<string, Features>
  private pending = new Map<string, Promise<Features | null>>()
  private ffmpeg = toolPath("ffmpeg")
  private dirty = false

  private resolve: ((id: string) => Promise<{ url: string; duration: number }>) | null

  /** `resolve` replaces youtubei.js' stream URL (signed out, those answer 403 to ffmpeg). */
  constructor(music: YTMusic, resolve: ((id: string) => Promise<{ url: string; duration: number }>) | null = null) {
    this.music = music
    this.resolve = resolve
    try {
      this.cache = JSON.parse(readFileSync(cachePath(), "utf8")) as Record<string, Features>
    } catch {
      this.cache = {}
    }
  }

  known(id: string): Features | undefined {
    return this.cache[id]
  }

  /** The audio features (energy, level, brightness, duration). */
  audio(id: string): Promise<Features | null> {
    const found = this.cache[id]
    if (found && found.energy !== undefined) return Promise.resolve(found)
    let job = this.pending.get(id)
    if (!job) {
      job = this.measure(id)
        .then((f) => {
          if (f) {
            this.cache[id] = { ...this.cache[id], ...f }
            this.dirty = true
          }
          return f
        })
        .catch(() => null)
        .finally(() => this.pending.delete(id))
      this.pending.set(id, job)
    }
    return job
  }

  /** Whether the song has lyrics, cached beside its audio features. */
  async vocals(id: string): Promise<boolean> {
    const found = this.cache[id]
    if (found?.vocals !== undefined) return found.vocals
    const vocals = await this.music.hasLyrics(id)
    this.cache[id] = { ...(this.cache[id] ?? { energy: NaN, rmsDb: NaN, centroid: NaN, duration: 0 }), vocals }
    this.dirty = true
    return vocals
  }

  save(): void {
    if (!this.dirty) return
    try {
      writeFileSync(cachePath(), JSON.stringify(this.cache), { mode: 0o600 })
      this.dirty = false
    } catch {
      // Kept in memory.
    }
  }

  private async measure(id: string): Promise<Features | null> {
    if (!this.ffmpeg) return null
    const { url, duration } = await (this.resolve ? this.resolve(id) : this.music.stream(id))
    const pcm = await new Promise<Int16Array>((resolve, reject) => {
      const child = spawn(this.ffmpeg!, ["-loglevel", "error", "-t", String(SECONDS), "-i", url, "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-"], {
        stdio: ["ignore", "pipe", "ignore"],
        env: toolEnv("ffmpeg", this.ffmpeg),
        windowsHide: true,
      })
      // One buffer of the clip's size, filled in place (the daemon's memory budget: six decodes'
      // chunks plus their concatenated copies made a ~35 MB spike during a DJ mood).
      const buf = Buffer.allocUnsafe(SECONDS * RATE * 2)
      let at = 0
      const timer = setTimeout(() => child.kill("SIGKILL"), 15_000)
      child.stdout!.on("data", (c: Buffer) => {
        at += c.copy(buf, at)
      })
      child.on("error", reject)
      child.on("close", () => {
        clearTimeout(timer)
        resolve(new Int16Array(buf.buffer, buf.byteOffset, at >> 1))
      })
    })
    if (pcm.length < RATE * 3) return null
    return { ...analyse(pcm), duration }
  }
}

/** RMS level and mean spectral centroid of mono 16-bit PCM at 11025 Hz, and the energy they make. */
export function analyse(pcm: Int16Array): { energy: number; rmsDb: number; centroid: number } {
  let sum = 0
  for (let i = 0; i < pcm.length; i++) sum += (pcm[i]! / 32768) ** 2
  const rms = Math.sqrt(sum / pcm.length)
  const rmsDb = rms > 0 ? 20 * Math.log10(rms) : -90
  const re = new Float64Array(N)
  const im = new Float64Array(N)
  let weighted = 0
  let total = 0
  for (let start = 0; start + N <= pcm.length; start += N * 4) {
    for (let i = 0; i < N; i++) {
      re[i] = (pcm[start + i]! / 32768) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)))
      im[i] = 0
    }
    fft(re, im)
    for (let k = 1; k < N / 2; k++) {
      const m = Math.hypot(re[k]!, im[k]!)
      weighted += m * ((k * RATE) / N)
      total += m
    }
  }
  const centroid = total > 0 ? weighted / total : 0
  const loud = Math.max(0, Math.min(1, (rmsDb + 32) / 22))
  const bright = Math.max(0, Math.min(1, Math.log2(Math.max(1, centroid) / 400) / 3))
  return { energy: Math.round((0.65 * loud + 0.35 * bright) * 1000) / 1000, rmsDb: Math.round(rmsDb * 10) / 10, centroid: Math.round(centroid) }
}

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j]!, re[i]!]
      ;[im[i], im[j]] = [im[j]!, im[i]!]
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const step = (-2 * Math.PI) / size
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        const wr = Math.cos(step * k)
        const wi = Math.sin(step * k)
        const a = start + k
        const b = a + size / 2
        const tr = re[b]! * wr - im[b]! * wi
        const ti = re[b]! * wi + im[b]! * wr
        re[b] = re[a]! - tr
        im[b] = im[a]! - ti
        re[a] = re[a]! + tr
        im[a] = im[a]! + ti
      }
    }
  }
}
