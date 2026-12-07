import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { DemoMusic } from "../src/demo.ts"
import { FeatureStore } from "../src/features.ts"
import { Streams } from "../src/stream.ts"
import { blocked, findMood, QUALITY, resolveMood, withinCap } from "../src/moods.ts"
import { buildTaste, type HistoryEntry, playedSince, type Taste } from "../src/taste.ts"
import { normalizeName, type Track } from "../src/ytmusic.ts"
import { isolate } from "./helpers.ts"

/**
 * Moods resolved from the demo account's taste (made up, never a real one) on recorded YouTube
 * Music answers (npm test), each song measured from the local test songs (energies 0.04–0.70 by
 * video id). The real account and today's YouTube: test/live/dj.test.ts.
 */
const env = isolate("dj")
// The test's own history (test/guard.ts: never the user's): the demo account's liked songs, an
// hour ago (filled in before()): none of them comes back.
const history: HistoryEntry[] = []
const music = new DemoMusic("en")
const streams = new Streams(null, null)
let taste: Taste
let features: FeatureStore

/** Independent of the resolver's own patterns: what the owner called filler. */
const FILLER = /sleep|baby|relaxing|study music|white noise|rain sounds|music for|lullab|meditation|\d+\s*hours?/i

before(async () => {
  taste = await buildTaste(music)
  const hourAgo = new Date(Date.now() - 3600_000).toISOString()
  for (const l of (taste.liked ?? []).slice(0, 20)) history.push({ id: l.id, title: l.title, artists: l.artists, album: "", duration: 0, start: hourAgo, end: hourAgo, played: 30 } as HistoryEntry)
  features = new FeatureStore(music, (id) => streams.url(id).then((url) => ({ url, duration: 0 })))
  console.log(`taste: ${taste.artists.slice(0, 10).map((a) => a.name).join(", ")} · ${taste.known?.length} known artists · ${history.length} history entries`)
})
after(() => env.cleanup())

for (const name of ["debugging", "deep-work", "shipping", "late-night"]) {
  test(`mood ${name}: ≥ 70 % his or similar artists, nothing blocklisted, no duplicates, nothing played in 7 days`, { timeout: 180_000 }, async () => {
    const mood = findMood(name)!
    const exclude = playedSince(history, 7)
    const started = performance.now()
    const tracks = (await resolveMood(mood, { music, taste, exclude, previous: null, features })) as Track[]
    const ms = Math.round(performance.now() - started)
    console.log(`\n### ${name} (energy ${mood.energy}, vocals ${mood.vocals}) — ${tracks.length} tracks in ${ms} ms`)
    tracks.forEach((t, i) => {
      const f = features.known(t.id)
      console.log(`${String(i + 1).padStart(2)}. ${t.artists} — ${t.title}  [${t.reason}${f?.energy !== undefined ? ` · energy ${f.energy}` : ""}${f?.vocals !== undefined ? ` · ${f.vocals ? "lyrics" : "no lyrics"}` : ""}]`)
    })
    assert.ok(tracks.length >= 10, `${tracks.length} tracks`)
    const his = tracks.filter((t) => t.match === "taste" || t.match === "related").length
    assert.ok(his / tracks.length >= QUALITY, `${his}/${tracks.length} by his or similar artists`)
    for (const t of tracks) {
      assert.equal(blocked(t, taste), "", `${t.title} is blocked`)
      assert.ok(!FILLER.test(`${t.title} ${t.artists}`) || (taste.libraryIds ?? []).includes(t.id), `filler: ${t.artists} — ${t.title}`)
      assert.ok(!exclude.has(t.id), `played in the last 7 days: ${t.title}`)
      assert.ok(t.reason, `no reason for ${t.title}`)
      // C5: provenance · energy · vocals, once measured.
      const f = features.known(t.id)
      if (f?.energy !== undefined) assert.match(t.reason!, / · (calm|steady|lively|intense)( · |$)/, t.reason)
    }
    // A11 / QA r2 M7: the energy cap (mood + 0.2) holds for every one, each one measured.
    const over = tracks.filter((t) => !((features.known(t.id)?.energy ?? Infinity) <= mood.energy + 0.2))
    assert.equal(over.length, 0, `${over.length} tracks over the energy cap or unmeasured: ${over.map((t) => `${t.title} (${features.known(t.id)?.energy})`).join(", ")}`)
    assert.equal(new Set(tracks.map((t) => t.id)).size, tracks.length, "duplicate ids")
    const keys = tracks.map((t) => `${normalizeName(t.artists)}|${normalizeName(t.title)}`)
    assert.equal(new Set(keys).size, keys.length, "duplicate songs")
  })
}

test("a stalled YouTube request holds a mood no longer than its budget (MCP clients wait 60 s)", { timeout: 60_000 }, async () => {
  // A recorded answer for the first request of each kind; every later one never answers (a stalled
  // connection: youtubei.js and ffmpeg had no limit, and one held ytm_set_mood past 60 s).
  const seen = new Map<string, number>()
  const stalled = <T extends object>(o: T): T =>
    new Proxy(o, {
      get(t, k) {
        const v = Reflect.get(t, k)
        if (typeof v !== "function") return v
        return (...a: unknown[]) => {
          const n = (seen.get(String(k)) ?? 0) + 1
          seen.set(String(k), n)
          return n === 1 || k === "known" || k === "save" ? v.apply(t, a) : new Promise(() => undefined)
        }
      },
    })
  const budgetMs = 8000
  const started = performance.now()
  const tracks = await resolveMood(findMood("focus")!, { music: stalled(music), taste, exclude: new Set(), previous: null, features: stalled(new FeatureStore(music, (id) => streams.url(id).then((url) => ({ url, duration: 0 })))), budgetMs })
  const ms = Math.round(performance.now() - started)
  console.log(`stalled: ${tracks.length} tracks in ${ms} ms (budget ${budgetMs} ms)`)
  assert.ok(ms <= budgetMs + 1000, `${ms} ms`)
})

test("the energy cap is a rule: nothing over it, nothing unmeasured, even short of songs (QA r2 M7)", { timeout: 120_000 }, async () => {
  // Recorded candidates from YouTube Music; their energies made up from the id: a third unmeasured,
  // a third just over the cap (0.51–0.6 for debugging's 0.5: what used to fill in), a third calm.
  const fake = (id: string) => [...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % 3
  const energyOf = (id: string) => (fake(id) === 1 ? 0.51 + (id.charCodeAt(0) % 10) / 100 : 0.3)
  const store = {
    audio: async (id: string) => (fake(id) === 0 ? null : { energy: energyOf(id), rmsDb: -20, centroid: 1500, duration: 200 }),
    vocals: async () => false,
    known: (id: string) => (fake(id) === 0 ? undefined : { energy: energyOf(id), rmsDb: -20, centroid: 1500, duration: 200, vocals: false }),
    save: () => undefined,
  } as unknown as FeatureStore
  for (const name of ["debugging", "break"]) {
    const mood = findMood(name)!
    const tracks = (await resolveMood(mood, { music, taste, exclude: new Set(), previous: null, features: store, budgetMs: 40_000 })) as Track[]
    const bad = tracks.filter((t) => fake(t.id) === 0 || !withinCap(mood, energyOf(t.id)))
    console.log(`${name}: ${tracks.length} tracks, ${bad.length} over the cap or unmeasured`)
    assert.ok(tracks.length > 0, `${name}: some calm songs fit`)
    assert.deepEqual(bad.map((t) => t.title), [], `${name}: over the cap or unmeasured`)
  }
})
