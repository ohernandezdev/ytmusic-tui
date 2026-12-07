/**
 * A test daemon that never asks YouTube for anything: the demo account with its offline catalog
 * (`YTM_OFFLINE=1`, src/demo.ts) and every song streamed from a local file (`YTM_TEST_STREAM_URL`).
 * Deterministic: the same queue, search hits and pages on every run.
 */
import "./guard.ts"
import { spawnSync } from "node:child_process"
import { createReadStream, statSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { join } from "node:path"
import { isolate } from "./helpers.ts"

export interface Offline {
  cleanup: () => Promise<void>
}

/** Call at the top of a test file, before importing anything that reads the environment. */
export async function offline(name: string): Promise<Offline> {
  const env = isolate(name)
  process.env.YTM_DEMO = "1"
  process.env.YTM_OFFLINE = "1"
  const song = join(process.env.XDG_STATE_HOME!, "song.webm")
  spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=240", "-c:a", "libopus", "-b:a", "32k", song])
  const size = statSync(song).size
  const server: Server = createServer((req, res) => {
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "")
    const start = m ? Number(m[1]) : 0
    const end = m && m[2] ? Number(m[2]) : size - 1
    res.writeHead(m ? 206 : 200, { "Content-Type": "audio/webm", "Content-Length": end - start + 1, "Accept-Ranges": "bytes", ...(m ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}) })
    createReadStream(song, { start, end }).pipe(res)
  })
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
  server.unref()
  process.env.YTM_TEST_STREAM_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}/song.webm`
  return {
    cleanup: async () => {
      await env.cleanup()
      server.close()
      server.closeAllConnections()
    },
  }
}
