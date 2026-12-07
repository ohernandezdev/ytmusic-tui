/**
 * Arcade's rules, pure: notes picked from the chart's onsets by difficulty, presses judged
 * against them (Perfecto ±45 ms, Bien ±90 ms, else a note passes as Fallo), the score with its
 * combo multiplier (×2 at 10, ×4 at 20, ×8 at 30), accuracy and the final grade. Times are the
 * song's seconds; `offset` (the calibration, ms) is the audio's lag behind the reported position.
 */
import type { Onset } from "./chart.ts"

export type Difficulty = "easy" | "normal" | "hard"
export const DIFFICULTIES: Difficulty[] = ["easy", "normal", "hard"]
export type Grade = "perfect" | "good" | "miss"

export const PERFECT_MS = 45
export const GOOD_MS = 90

/** How a difficulty thins the onsets: the weakest kept, gaps in a lane and between notes, a cap a second. */
export const RULES: Record<Difficulty, { strength: number; laneGap: number; gap: number; perSecond: number }> = {
  easy: { strength: 0.5, laneGap: 0.4, gap: 0.3, perSecond: 2 },
  normal: { strength: 0.25, laneGap: 0.24, gap: 0.15, perSecond: 4 },
  hard: { strength: 0.08, laneGap: 0.15, gap: 0.08, perSecond: 7 },
}

export interface Note {
  t: number
  lane: number
  /** Set once judged. */
  grade?: Grade
  /** The press's error in ms (negative: early). */
  error?: number
}

export interface Judgement {
  grade: Grade
  lane: number
  /** When it happened (song seconds). */
  at: number
  error?: number
}

/** The lane of a band: 4 lanes one a band; 3 lanes (Mobile) the two middle bands together. */
export const laneOf = (band: number, lanes: number) => (lanes >= 4 ? band : [0, 1, 1, 2][band]!)

export const multiplierOf = (combo: number) => (combo >= 30 ? 8 : combo >= 20 ? 4 : combo >= 10 ? 2 : 1)

export function gradeOf(accuracy: number): "S" | "A" | "B" | "C" {
  return accuracy >= 95 ? "S" : accuracy >= 85 ? "A" : accuracy >= 70 ? "B" : "C"
}

export class ArcadeGame {
  readonly notes: Note[] = []
  readonly lanes: number
  readonly difficulty: Difficulty
  readonly offset: number
  score = 0
  combo = 0
  maxCombo = 0
  perfect = 0
  good = 0
  miss = 0
  /** The latest judgements (for the flashes), newest last. */
  readonly recent: Judgement[] = []
  /** Onsets up to this time were considered. */
  private seen = -Infinity
  private lastInLane: number[]
  private last = -Infinity

  constructor(o: { lanes?: number; difficulty?: Difficulty; offsetMs?: number } = {}) {
    this.lanes = o.lanes ?? 4
    this.difficulty = o.difficulty ?? "normal"
    this.offset = (o.offsetMs ?? 0) / 1000
    this.lastInLane = new Array(this.lanes).fill(-Infinity)
  }

  /** New onsets (any order, repeats ignored): the ones the difficulty keeps become notes. */
  addOnsets(onsets: readonly Onset[]): void {
    const r = RULES[this.difficulty]
    const fresh = onsets.filter((o) => o.t > this.seen).sort((a, b) => a.t - b.t || b.s - a.s)
    for (const o of fresh) {
      this.seen = Math.max(this.seen, o.t)
      if (o.s < r.strength) continue
      const lane = laneOf(o.band, this.lanes)
      if (o.t - this.lastInLane[lane]! < r.laneGap || o.t - this.last < r.gap) continue
      let inSecond = 0
      for (let i = this.notes.length - 1; i >= 0 && this.notes[i]!.t > o.t - 1; i--) inSecond++
      if (inSecond >= r.perSecond) continue
      this.notes.push({ t: o.t, lane })
      this.lastInLane[lane] = o.t
      this.last = o.t
    }
  }

  /** A key down on `lane` at song time `t`: the nearest open note there within ±90 ms, judged. */
  press(lane: number, t: number): Judgement | null {
    const at = t - this.offset
    let best: Note | null = null
    for (const n of this.notes) {
      if (n.grade || n.lane !== lane) continue
      const d = Math.abs(n.t - at) * 1000
      if (d <= GOOD_MS && (!best || d < Math.abs(best.t - at) * 1000)) best = n
      if (n.t - at > GOOD_MS / 1000) break
    }
    if (!best) return null
    const error = Math.round((at - best.t) * 1000)
    const grade: Grade = Math.abs(error) <= PERFECT_MS ? "perfect" : "good"
    best.grade = grade
    best.error = error
    this.score += (grade === "perfect" ? 100 : 50) * multiplierOf(this.combo)
    this.combo++
    this.maxCombo = Math.max(this.maxCombo, this.combo)
    if (grade === "perfect") this.perfect++
    else this.good++
    return this.judged({ grade, lane, at: t, error })
  }

  /** Time moves on to `t`: notes past their window are misses (the combo breaks). */
  update(t: number): Judgement[] {
    const at = t - this.offset
    const out: Judgement[] = []
    for (const n of this.notes) {
      if (n.t > at) break
      if (n.grade || (at - n.t) * 1000 <= GOOD_MS) continue
      n.grade = "miss"
      this.miss++
      this.combo = 0
      out.push(this.judged({ grade: "miss", lane: n.lane, at: n.t + this.offset + GOOD_MS / 1000 }))
    }
    return out
  }

  private judged(j: Judgement): Judgement {
    this.recent.push(j)
    if (this.recent.length > 16) this.recent.shift()
    return j
  }

  get multiplier(): number {
    return multiplierOf(this.combo)
  }

  /** (Perfecto + ½ Bien) / judged, in %; 100 before any. */
  get accuracy(): number {
    const judged = this.perfect + this.good + this.miss
    return judged ? Math.round(((this.perfect + this.good * 0.5) / judged) * 1000) / 10 : 100
  }

  results(): { score: number; maxCombo: number; accuracy: number; grade: "S" | "A" | "B" | "C"; perfect: number; good: number; miss: number } {
    return { score: this.score, maxCombo: this.maxCombo, accuracy: this.accuracy, grade: gradeOf(this.accuracy), perfect: this.perfect, good: this.good, miss: this.miss }
  }
}

/** The calibration: the audio's lag (ms) from taps on a click track at `clicks` (s), the median error. */
export function offsetFromTaps(clicks: readonly number[], taps: readonly number[]): number {
  const errs: number[] = []
  for (const tap of taps) {
    let best = Infinity
    for (const c of clicks) if (Math.abs(tap - c) < Math.abs(best)) best = tap - c
    if (Math.abs(best) <= 0.3) errs.push(best * 1000)
  }
  if (!errs.length) return 0
  errs.sort((a, b) => a - b)
  return Math.round(errs[Math.floor(errs.length / 2)]!)
}
