/**
 * + in Now Playing → a playlist (the owner's button spec), `ytm playlist add` and MCP: the playing
 * song lands in the playlist. Demo library only (never the owner's account).
 */
import assert from "node:assert/strict"
import { after, test } from "node:test"
import { isolate, ytm as cli } from "./helpers.ts"

process.env.YTM_DEMO = "1"
const env = isolate("playlist-add")
after(() => env.cleanup())

test("ytm playlist add puts a song in a playlist (demo); an agent needs userAsked", async () => {
  const { Client } = await import("../src/client.ts")
  const r = cli(["playlist", "add", "VLdemo-night-drive", "--id", "dQw4w9WgXcQ"])
  assert.equal(r.code, 0, r.stderr)
  assert.match(r.stdout, /Added to VLdemo-night-drive/)
  const client = await Client.connect()
  try {
    const view = await client.call("playlist", { id: "VLdemo-night-drive" })
    assert.ok((view.tracks as { id: string }[]).some((t) => t.id === "dQw4w9WgXcQ"), "the song is in the playlist")
    // The policy: an agent (MCP) without userAsked can't change the account.
    await assert.rejects(client.call("playlist.add", { playlistId: "VLdemo-night-drive", videoId: "abc", source: "agent" }))
  } finally {
    client.close()
  }
})
