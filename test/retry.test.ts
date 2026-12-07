/**
 * A song that fails as it starts (a stale or refused stream URL, a network blip) is tried once more
 * with a fresh URL before it's skipped: the user's pick plays. A demo daemon streams from a local
 * server that refuses mpv's first request (403); the same song must play, the queue not move.
 */
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createReadStream, statSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"
import { after, before, test } from "node:test"
import { Client } from "../src/client.ts"
import { isolate, waitFor, ytm } from "./helpers.ts"

const env = isolate("retry")
process.env.YTM_DEMO = "1"
const song = join(process.env.XDG_STATE_HOME!, "song.webm")
spawnSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "anoisesrc=color=pink:amplitude=0.3:duration=60", "-c:a", "libopus", "-b:a", "64k", song])
const size = statSync(song).size
let refused = 0
const server = createServer((req, res) => {
  // mpv's first request is refused, as YouTube refuses a stale URL; ffmpeg (the analysis) isn't.
  if (/mpv/i.test(req.headers["user-agent"] ?? "") && refused === 0) {
    refused++
    res.writeHead(403)
    res.end()
    return
  }
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "")
  const start = m ? Number(m[1]) : 0
  const end = m && m[2] ? Number(m[2]) : size - 1
  res.writeHead(m ? 206 : 200, { "Content-Type": "audio/webm", "Content-Length": end - start + 1, "Accept-Ranges": "bytes", ...(m ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}) })
  createReadStream(song, { start, end }).pipe(res)
})
let client: Client

before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
  process.env.YTM_TEST_STREAM_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}/song.webm`
  client = await Client.connect()
})

after(async () => {
  client?.close()
  server.close()
  await env.cleanup()
})

test("a song refused as it starts is tried again with a fresh URL: it plays, the queue doesn't move", async () => {
  const r = ytm(["play", "daft punk"])
  assert.equal(r.code, 0, r.stderr)
  const first = (await client.call("status")).track as { id: string; title: string }
  await waitFor(async () => ((await client.call("debug.mpv", { property: "time-pos" }).catch(() => 0)) as number) > 1, 20_000, "the song playing")
  assert.equal(refused, 1, "mpv's first request was refused")
  const now = (await client.call("status")).track as { id: string; title: string }
  assert.equal(now.id, first.id, `the same song plays (${first.title}), not the next one (${now.title})`)
})
