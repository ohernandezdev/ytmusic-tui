/**
 * QA r3 Now Playing M2: an agent's mood queued another version of the playing song ("Get Lucky
 * (Radio Edit - feat. …)" while "Get Lucky (feat. …)" played). Offline: made-up search results and
 * measurements, as test/moods-signed-out.test.ts.
 */
import "./guard.ts"
import assert from "node:assert/strict"
import { test } from "node:test"
import type { FeatureStore } from "../src/features.ts"
import { dedupeKey, findMood, resolveMood } from "../src/moods.ts"
import type { Track, YTMusic } from "../src/ytmusic.ts"

const song = (id: string, title: string, artists = `Artist ${id}`): Track => ({ id, title, artists, album: "", duration: 200, thumb: "", year: "" })
const playing = song("lucky", "Get Lucky (feat. Pharrell Williams and Nile Rodgers)", "Daft Punk, Pharrell Williams, Nile Rodgers")
const edit = song("edit", "Get Lucky (Radio Edit - feat. Pharrell Williams and Nile Rodgers)", "Daft Punk, Pharrell Williams, Nile Rodgers")

test("another version of the playing song is the same song (dedupeKey)", () => {
  assert.equal(dedupeKey(edit), dedupeKey(playing))
  assert.notEqual(dedupeKey(song("x", "Lose Yourself to Dance", "Daft Punk")), dedupeKey(playing))
})

test("a mood leaves out every version of the songs it's told to avoid (the playing one)", { timeout: 60_000 }, async () => {
  const workout = findMood("workout")!
  // The Radio Edit first in every search, then songs of their own.
  const catalog = [edit, ...Array.from({ length: 30 }, (_, i) => song(`s${i}`, `Track ${i}`))]
  let n = 0
  const music = {
    signedIn: false,
    search: async () => [edit, ...catalog.slice(1 + (n++ % 3) * 10, 11 + (n % 3) * 10)],
    upNext: async () => [],
    artistId: async () => null,
    artist: async () => null,
  } as unknown as YTMusic
  const features = {
    audio: async () => ({ energy: workout.energy, rmsDb: -12, centroid: 2500, duration: 200 }),
    vocals: async () => false,
    known: () => undefined,
    save: () => undefined,
  } as unknown as FeatureStore
  const ctx = { music, taste: null, exclude: new Set([playing.id]), previous: null, features, budgetMs: 20_000 }
  const before = await resolveMood(workout, ctx)
  assert.ok(before.some((t) => t.id === "edit"), "without avoid the Radio Edit is a candidate (the test means something)")
  n = 0
  const tracks = await resolveMood(workout, { ...ctx, avoid: [playing] })
  assert.ok(tracks.length >= 5, `a queue: ${tracks.length}`)
  assert.ok(!tracks.some((t) => dedupeKey(t) === dedupeKey(playing)), tracks.map((t) => t.title).join(", "))
})
