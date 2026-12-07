/**
 * `ytm play <query>` plays the song the query names, not whatever YouTube Music ranked first that
 * time: real search results, in the order one run got ("Lose Yourself to Dance" over "Get Lucky").
 */
import assert from "node:assert/strict"
import { after, test } from "node:test"
import { cookieHeader } from "../src/auth.ts"
import { bestMatch, YTMusic } from "../src/ytmusic.ts"
import { isolate } from "./helpers.ts"

const env = isolate("search-pick")
after(() => env.cleanup())

test("play <query>: the song whose title the query names wins over YouTube's first; its order on a tie", async () => {
  const music = new YTMusic(cookieHeader())
  const query = "get lucky daft punk pharrell williams nile rodgers"
  const songs = await music.search(query)
  const lucky = songs.find((t) => /^Get Lucky/.test(t.title))
  const other = songs.find((t) => !/Get Lucky/.test(t.title))
  assert.ok(lucky && other, `both in the results: ${songs.slice(0, 5).map((t) => t.title).join(" | ")}`)
  // The order run 9 got: another Daft Punk song first.
  const reordered = [other, ...songs.filter((t) => t !== other)]
  assert.match(bestMatch(query, reordered)!.title, /^Get Lucky/)
  // A tie keeps YouTube's order (both versions of Get Lucky: the first one).
  const both = songs.filter((t) => /^Get Lucky/.test(t.title))
  assert.equal(bestMatch(query, both), both[0])
  // A query that names no title (an artist): YouTube's first. The songs whose titles don't name
  // Tycho, whatever YouTube ranked around them that day.
  const tycho = (await music.search("tycho")).filter((t) => !/tycho/i.test(t.title))
  assert.ok(tycho.length >= 2, "songs by Tycho that don't name him")
  assert.equal(bestMatch("tycho", tycho), tycho[0])
})
