/**
 * A signed-out user (no library, nothing played yet: no taste) still gets a mood. A fresh signed-out
 * `ytm mood focus` answered "found nothing for that mood": its first song waited 2.5 s for four
 * measurements that need yt-dlp's URL signed out (~3 s each), and the queue after it had no
 * candidates without taste artists. Offline: made-up search results and measurements.
 */
import "./guard.ts"
import assert from "node:assert/strict"
import { test } from "node:test"
import type { FeatureStore } from "../src/features.ts"
import { findMood, firstWithinCap, resolveMood, withinCap } from "../src/moods.ts"
import type { Track, YTMusic } from "../src/ytmusic.ts"

const song = (id: string, title: string, duration = 200): Track => ({ id, title, artists: `Artist ${id}`, album: "", duration, thumb: "", year: "" })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

test("the first song of a cold mood: the first measured within the cap, waiting for a signed-out measurement (~3 s)", async () => {
  const focus = findMood("focus")!
  const hits = [song("mix", "Deep Focus Mix (2 hours)", 7200), song("loud", "Loud"), song("calm", "Calm"), song("calm2", "Calm 2")]
  const energy: Record<string, number> = { mix: 0.3, loud: 0.95, calm: 0.4, calm2: 0.35 }
  const measured: string[] = []
  const measure = async (id: string) => {
    measured.push(id)
    await sleep(id === "calm" ? 3000 : 3200)
    return { energy: energy[id]! }
  }
  const t0 = performance.now()
  const pick = await firstWithinCap(focus, hits, measure, 8000)
  const ms = performance.now() - t0
  assert.equal(pick?.id, "calm", "the first one within the cap")
  assert.ok(ms < 3150, `as soon as it fits (${ms.toFixed(0)} ms)`)
  assert.ok(!measured.includes("mix"), "a 2-hour mix isn't a song")
  // None fits: null once all are measured, or at the timeout.
  assert.equal(await firstWithinCap(focus, [song("loud", "Loud")], measure, 8000), null)
  assert.equal(await firstWithinCap(focus, [song("calm", "Calm")], measure, 100), null)
})

test("no taste: the mood's own searches fill its queue, measured within the cap, no mixes", { timeout: 60_000 }, async () => {
  const focus = findMood("focus")!
  const catalog = Array.from({ length: 40 }, (_, i) => song(`s${i}`, `Focus Track ${i}${i % 3 === 0 ? " (Instrumental)" : ""}`))
  catalog.push(song("mix", "Deep Focus Mix", 7200))
  const queries = new Set<string>()
  const music = {
    signedIn: false,
    // Each query its own ten songs (and the mix), as different searches find different songs.
    search: async (q: string) => {
      const at = [...queries].indexOf(q) >= 0 ? [...queries].indexOf(q) : (queries.add(q), queries.size - 1)
      return [...catalog.slice(at * 10, at * 10 + 10), catalog.at(-1)!]
    },
    upNext: async () => [],
    artistId: async () => null,
    artist: async () => null,
  } as unknown as YTMusic
  // Energies made up from the id: every other one over focus's cap (0.7).
  const energyOf = (id: string) => (Number(id.slice(1)) % 2 === 0 ? 0.45 : 0.85)
  const features = {
    audio: async (id: string) => (id === "mix" ? { energy: 0.4, rmsDb: -20, centroid: 1500, duration: 7200 } : { energy: energyOf(id), rmsDb: -20, centroid: 1500, duration: 200 }),
    vocals: async () => false,
    known: () => undefined,
    save: () => undefined,
  } as unknown as FeatureStore
  const tracks = await resolveMood(focus, { music, taste: null, exclude: new Set(), previous: null, features, budgetMs: 20_000 })
  assert.ok(tracks.length >= 10, `a queue: ${tracks.length}`)
  assert.ok(tracks.every((t) => withinCap(focus, energyOf(t.id))), "within the cap")
  assert.ok(!tracks.some((t) => t.id === "mix"), "no mixes")
  assert.match(tracks[0]!.reason!, /^search: /)
})
