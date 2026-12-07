/**
 * QA r2 Now Playing H1: the DJ's taste keeps band names whole. "Earth, Wind & Fire" is one artist,
 * not Earth (drone metal), Wind and Fire! (free jazz). Offline: the demo library and made-up rows.
 */
import assert from "node:assert/strict"
import { after, test } from "node:test"
import { isolate } from "./helpers.ts"

const env = isolate("taste-artists")
process.env.YTM_DEMO = "1"
const { artistsOf } = await import("../src/artists.ts")
const { buildTaste } = await import("../src/taste.ts")
const { DemoMusic } = await import("../src/demo.ts")
const { trackOf } = await import("../src/ytmusic.ts")
after(() => env.cleanup())

test("artistsOf: a band's name stays whole; real collaborations still split", () => {
  assert.deepEqual(artistsOf("Earth, Wind & Fire"), ["Earth, Wind & Fire"])
  assert.deepEqual(artistsOf("Simon & Garfunkel"), ["Simon & Garfunkel"])
  assert.deepEqual(artistsOf("Tyler, the Creator, Kali Uchis"), ["Tyler, the Creator", "Kali Uchis"])
  assert.deepEqual(artistsOf("Daft Punk, Pharrell Williams, Nile Rodgers"), ["Daft Punk", "Pharrell Williams", "Nile Rodgers"])
  assert.deepEqual(artistsOf("Gorillaz, De La Soul"), ["Gorillaz", "De La Soul"])
  assert.deepEqual(artistsOf("Calvin Harris & Earth, Wind & Fire"), ["Calvin Harris", "Earth, Wind & Fire"])
  // Not a name inside another word: "Fire" alone is still Fire.
  assert.deepEqual(artistsOf("Fire!"), ["Fire!"])
})

test("a name YouTube gives as one artist (its runs) stays one from then on", () => {
  assert.deepEqual(artistsOf("Lisa, Ana & Co"), ["Lisa", "Ana", "Co"])
  const t = trackOf({ id: "x1", item_type: "song", title: "Song", artists: [{ name: "Lisa, Ana & Co", channel_id: "UCx" }, { name: "Bob" }] })
  assert.equal(t?.artists, "Lisa, Ana & Co, Bob")
  assert.deepEqual(artistsOf(t!.artists), ["Lisa, Ana & Co", "Bob"])
})

test("the taste built from the demo account counts Earth, Wind & Fire once, as itself", async () => {
  const taste = await buildTaste(new DemoMusic())
  const names = taste.artists.map((a) => a.name)
  assert.ok(names.includes("Earth, Wind & Fire"), names.join(" | "))
  for (const split of ["Earth", "Wind", "Fire"]) assert.ok(!names.includes(split), `${split} isn't an artist of his: ${names.join(" | ")}`)
})

test("artistAt: the artist under a column of the artists text (QA r2 core M6)", async () => {
  const { artistAt } = await import("../src/artists.ts")
  const text = "Daft Punk, Pharrell Williams, Nile Rodgers"
  assert.equal(artistAt(text, 0), "Daft Punk")
  assert.equal(artistAt(text, 9), "Daft Punk", "its comma")
  assert.equal(artistAt(text, 11), "Pharrell Williams")
  assert.equal(artistAt(text, 30), "Nile Rodgers")
  assert.equal(artistAt(text, 99), "Nile Rodgers")
  assert.equal(artistAt("Earth, Wind & Fire, Calvin Harris", 8), "Earth, Wind & Fire")
})
