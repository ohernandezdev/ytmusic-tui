/**
 * Synthetic songs for Arcade's chart (deterministic, no audio files, no YouTube): drums, bass and
 * chords at a pop mix's levels (the low end carries most of the power), 22050 Hz mono.
 */
import { CHART_RATE } from "../src/arcade/chart.ts"

/** A seeded PRNG (mulberry32): the same noise every run. */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface SongSpec {
  name: string
  bpm: number
  seconds: number
  seed: number
  /** Per 16th step of a bar: which parts hit. */
  kick: number[]
  snare: number[]
  hat: number[]
  /** Steps where a chord (and its bass note) changes. */
  chord: number[]
}

export const SONGS: SongSpec[] = [
  // Four on the floor (house, ~Around the World's 121 BPM).
  { name: "house", bpm: 121, seconds: 40, seed: 1, kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14], chord: [0, 8] },
  // A backbeat (pop/funk, ~Billie Jean's 117 BPM): kick on 1 and the "and" of 2, snare on 2 and 4.
  { name: "backbeat", bpm: 117, seconds: 40, seed: 2, kick: [0, 6, 8], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], chord: [0, 6, 10] },
  // Half time with syncopated chords (hip-hop, 90 BPM).
  { name: "halftime", bpm: 90, seconds: 40, seed: 3, kick: [0, 3, 10], snare: [8], hat: [0, 2, 4, 6, 8, 10, 12, 14], chord: [0, 3, 6, 11] },
]

export function render(spec: SongSpec): Float32Array {
  const out = new Float32Array(Math.round(spec.seconds * CHART_RATE))
  const r = rng(spec.seed)
  const step = 60 / spec.bpm / 4
  const add = (at: number, len: number, f: (t: number) => number) => {
    const i0 = Math.round(at * CHART_RATE)
    for (let i = 0; i < len * CHART_RATE && i0 + i < out.length; i++) out[i0 + i]! += f(i / CHART_RATE)
  }
  // A one-pole high-pass for the hats' noise (state per hit).
  const roots = [110, 98, 87.31, 130.81]
  let chordN = 0
  for (let s = 0, at = 0; at < spec.seconds; s++, at += step) {
    const pos = s % 16
    if (spec.kick.includes(pos)) add(at, 0.25, (t) => 0.9 * Math.sin(2 * Math.PI * (55 + 60 * Math.exp(-t * 30)) * t) * Math.exp(-t * 12))
    if (spec.snare.includes(pos)) {
      add(at, 0.2, (t) => 0.35 * (r() * 2 - 1) * Math.exp(-t * 18) + 0.2 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 25))
    }
    if (spec.hat.includes(pos)) {
      let prev = 0
      let hp = 0
      add(at, 0.06, (t) => {
        const n = r() * 2 - 1
        hp = 0.85 * (hp + n - prev)
        prev = n
        return 0.12 * hp * Math.exp(-t * 60)
      })
    }
    if (spec.chord.includes(pos)) {
      const root = roots[chordN++ % roots.length]!
      const dur = step * 4
      // The bass note and a chord a couple of octaves up (fifth, third), softer.
      add(at, dur, (t) => 0.35 * Math.sin(2 * Math.PI * root * t) * Math.exp(-t * 3))
      add(at, dur, (t) => 0.08 * (Math.sin(2 * Math.PI * root * 4 * t) + Math.sin(2 * Math.PI * root * 5 * t) + Math.sin(2 * Math.PI * root * 6 * t)) * Math.min(1, t * 200) * Math.exp(-t * 4))
    }
  }
  return out
}
