/**
 * Live (npm run test:live): moods from the real account's taste (signed in with a copy of its
 * cookies, test/guard.ts) on today's YouTube Music. Invariants only: what YouTube returns changes
 * from day to day.
 */
import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { cookieHeader } from "../../src/auth.ts"
import { FeatureStore } from "../../src/features.ts"
import { blocked, findMood, resolveMood, withinCap } from "../../src/moods.ts"
import { buildTaste, type HistoryEntry, playedSince, type Taste } from "../../src/taste.ts"
import { normalizeName, type Track, YTMusic } from "../../src/ytmusic.ts"
import { isolate } from "../helpers.ts"

// The test's own history (test/guard.ts: never the owner's): empty.
const history: HistoryEntry[] = []
const env = isolate("dj")
const music = new YTMusic(cookieHeader())
let taste: Taste
let features: FeatureStore

/** Independent of the resolver's own patterns: what the owner called filler. */
const FILLER = /sleep|baby|relaxing|study music|white noise|rain sounds|music for|lullab|meditation|\d+\s*hours?/i

before(async () => {
  taste = await buildTaste(music)
  features = new FeatureStore(music)
  console.log(`taste: ${taste.artists.slice(0, 10).map((a) => a.name).join(", ")} · ${taste.known?.length} known artists · ${history.length} history entries`)
})
after(() => env.cleanup())

for (const name of ["debugging", "deep-work", "shipping", "late-night"]) {
  test(`live mood ${name}: within the energy cap and measured, nothing blocklisted or filler, no duplicates`, { timeout: 180_000 }, async () => {
    const mood = findMood(name)!
    const exclude = playedSince(history, 7)
    const started = performance.now()
    const tracks = (await resolveMood(mood, { music, taste, exclude, previous: null, features })) as Track[]
    const ms = Math.round(performance.now() - started)
    console.log(`### ${name} (energy ${mood.energy}, vocals ${mood.vocals}) — ${tracks.length} tracks in ${ms} ms`)
    assert.ok(tracks.length >= 1, "some songs")
    assert.ok(ms <= 50_000, `${ms} ms: inside the budget an MCP client waits for`)
    for (const t of tracks) {
      assert.equal(blocked(t, taste), "", `${t.title} is blocked`)
      assert.ok(!FILLER.test(`${t.title} ${t.artists}`) || (taste.libraryIds ?? []).includes(t.id), `filler: ${t.artists} — ${t.title}`)
      assert.ok(!exclude.has(t.id), `played in the last 7 days: ${t.title}`)
      assert.ok(t.reason, `no reason for ${t.title}`)
      assert.ok(withinCap(mood, features.known(t.id)?.energy), `${t.title}: energy ${features.known(t.id)?.energy} over the cap or unmeasured`)
    }
    assert.equal(new Set(tracks.map((t) => t.id)).size, tracks.length, "duplicate ids")
    const keys = tracks.map((t) => `${normalizeName(t.artists)}|${normalizeName(t.title)}`)
    assert.equal(new Set(keys).size, keys.length, "duplicate songs")
  })
}
