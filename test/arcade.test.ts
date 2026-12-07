/**
 * Arcade, end to end without a terminal: a fixed PCM (tone bursts in the four bands at known
 * times) gives a deterministic chart; presses at exact times give known grades and a known score;
 * the bests file; the calibration's median.
 */
import "./guard.ts"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { CHART_RATE, ChartBuilder, chartOf } from "../src/arcade/chart.ts"
import { ArcadeGame, gradeOf, multiplierOf, offsetFromTaps } from "../src/arcade/game.ts"

/** Each band's tone (Hz): inside 40–250, 250–1000, 1000–4000, 4000–11000. */
const TONES = [110, 520, 2100, 6300]
/** The fixed song: 24 bursts, every 0.5 s from 1 s, cycling the bands 0 1 2 3 2 1 …. */
const EVENTS = Array.from({ length: 24 }, (_, i) => ({ t: 1 + i * 0.5, band: [0, 1, 2, 3, 2, 1][i % 6]! }))

function song(seconds = 14): Float32Array {
  const out = new Float32Array(seconds * CHART_RATE)
  for (const e of EVENTS) {
    const start = Math.round(e.t * CHART_RATE)
    for (let i = 0; i < 0.45 * CHART_RATE && start + i < out.length; i++) {
      // A 2 ms attack, then a 60 ms decay: a struck note.
      const env = Math.min(1, i / (0.002 * CHART_RATE)) * Math.exp(-i / (0.06 * CHART_RATE))
      out[start + i]! += 0.5 * env * Math.sin((2 * Math.PI * TONES[e.band]! * i) / CHART_RATE)
    }
  }
  return out
}

const tmp = mkdtempSync(join(tmpdir(), "ytm-arcade-"))
after(() => rmSync(tmp, { recursive: true, force: true }))

test("the chart: one onset a burst, in its band, within 15 ms", () => {
  const onsets = chartOf(song())
  for (const e of EVENTS) {
    const hit = onsets.find((o) => o.band === e.band && Math.abs(o.t - e.t) <= 0.015)
    assert.ok(hit, `a band-${e.band} onset at ${e.t} s; got ${JSON.stringify(onsets.filter((o) => Math.abs(o.t - e.t) < 0.1))}`)
  }
  // Nothing else of note: no strong onsets away from the bursts.
  const strays = onsets.filter((o) => o.s > 0.25 && !EVENTS.some((e) => Math.abs(o.t - e.t) <= 0.03))
  assert.deepEqual(strays, [], "no strong stray onsets")
})

test("the chart is the same fed in pieces (as the daemon decodes ahead) as all at once", () => {
  const pcm = song()
  const whole = chartOf(pcm)
  const b = new ChartBuilder()
  for (let end = 0; end <= pcm.length; end += 7919) b.feed((i) => pcm[i] ?? 0, end)
  b.feed((i) => pcm[i] ?? 0, pcm.length)
  assert.deepEqual(b.onsets.sort((x, y) => x.t - y.t || x.band - y.band), whole)
})

test("presses at exact times: Perfecto, Bien, Fallo, combo, ×2, score, accuracy and grade", () => {
  const game = new ArcadeGame({ lanes: 4, difficulty: "normal" })
  game.addOnsets(chartOf(song()))
  assert.equal(game.notes.length, EVENTS.length, "every burst a note at Normal")
  const notes = game.notes.slice()
  // The first 12 exactly on time, 3 late by 70 ms (Bien), then 2 left alone (Fallo), the rest 30 ms early.
  notes.forEach((n, i) => {
    if (i < 12) assert.equal(game.press(n.lane, n.t)?.grade, "perfect", `note ${i}`)
    else if (i < 15) assert.equal(game.press(n.lane, n.t + 0.07)?.grade, "good", `note ${i}`)
    else if (i < 17) game.update(n.t + 0.2)
    else assert.equal(game.press(n.lane, n.t - 0.03)?.grade, "perfect", `note ${i}`)
  })
  game.update(100)
  assert.equal(game.perfect, 19)
  assert.equal(game.good, 3)
  assert.equal(game.miss, 2)
  assert.equal(game.maxCombo, 15)
  // 10 Perfecto at ×1, 2 at ×2, 3 Bien at ×2 (combo 12–14), then 7 Perfecto from a fresh combo at ×1.
  assert.equal(game.score, 10 * 100 + 2 * 200 + 3 * 100 + 7 * 100)
  assert.equal(game.accuracy, Math.round(((19 + 1.5) / 24) * 1000) / 10)
  assert.equal(game.results().grade, "A")
  // A stray press or a wrong lane judges nothing.
  assert.equal(game.press(0, 50), null)
})

test("difficulty thins the notes: Fácil ≤ Normal ≤ Difícil, the density capped", () => {
  const onsets = chartOf(song())
  const count = (d: "easy" | "normal" | "hard") => {
    const g = new ArcadeGame({ difficulty: d })
    g.addOnsets(onsets)
    return g.notes.length
  }
  assert.ok(count("easy") < count("normal") && count("normal") <= count("hard"), `${count("easy")} ${count("normal")} ${count("hard")}`)
  // Mobile's 3 lanes: the two middle bands share one.
  const g3 = new ArcadeGame({ lanes: 3 })
  g3.addOnsets(onsets)
  assert.ok(g3.notes.every((n) => n.lane >= 0 && n.lane < 3))
})

test("multiplier, grades, calibration", () => {
  assert.deepEqual([0, 9, 10, 19, 20, 29, 30, 99].map(multiplierOf), [1, 1, 2, 2, 4, 4, 8, 8])
  assert.deepEqual([100, 95, 94.9, 85, 70, 69.9].map(gradeOf), ["S", "S", "A", "A", "B", "C"])
  // Taps 80 ms after each click (one wild one ignored): the audio lags 80 ms.
  const clicks = [1, 1.5, 2, 2.5, 3, 3.5]
  assert.equal(offsetFromTaps(clicks, [1.08, 1.58, 2.07, 2.59, 3.08, 3.9]), 80)
  // With that offset, a press 80 ms after a note is on time.
  const game = new ArcadeGame({ offsetMs: 80 })
  game.addOnsets([{ t: 2, band: 0, s: 1 }])
  assert.equal(game.press(0, 2.08)?.grade, "perfect")
})

test("bests: kept per song, only a higher score replaces one", async () => {
  process.env.XDG_STATE_HOME = tmp
  const { bestScores, recordResult, loadArcade, saveArcadeSettings } = await import("../src/arcade/store.ts")
  const base = { title: "Get Lucky", artists: "Daft Punk", maxCombo: 40, accuracy: 91, grade: "A" as const, difficulty: "normal" as const, at: "2026-12-07" }
  assert.equal(recordResult("abc", { ...base, score: 5000 }), true)
  assert.equal(recordResult("abc", { ...base, score: 4000 }), false)
  assert.equal(recordResult("def", { ...base, title: "Lose Yourself", score: 9000 }), true)
  assert.deepEqual(bestScores().map((b) => [b.id, b.score]), [["def", 9000], ["abc", 5000]])
  saveArcadeSettings({ offsetMs: 60 })
  assert.equal(loadArcade().offsetMs, 60)
  assert.equal(loadArcade().best.abc?.score, 5000)
})
