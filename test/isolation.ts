/**
 * A stand-in for the user's own daemon, in a root of its own (runtime, state, config, cache),
 * playing a local song: what the tests must never touch. `snapshot` reads what the user would see
 * (now playing, the queue, the socket and pidfile, the files in the root); the guard compares two.
 */
import { spawnSync } from "node:child_process"
import { createReadStream, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { killDaemon, sleep, waitFor, YTM } from "./helpers.ts"

export interface UserDaemon {
  root: string
  env: Record<string, string | undefined>
  snapshot: () => Promise<Snapshot>
  stop: () => Promise<void>
}

export interface Snapshot {
  pid: string
  socket: number
  track: string | null
  playing: boolean
  queue: string[]
  current: number
  files: string[]
}

/** The ytm-* entries $XDG_RUNTIME_DIR holds (the tests must add none). */
export function runtimeEntries(): string[] {
  const dir = process.env.XDG_RUNTIME_DIR
  if (!dir) return []
  try {
    return readdirSync(dir).filter((n) => n.startsWith("ytm")).sort()
  } catch {
    return []
  }
}

/** Every file under `dir`, relative, with its size (what a test would have written). */
function listing(dir: string, base = dir): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, name.name)
    if (name.isDirectory()) out.push(...listing(p, base))
    else out.push(p.slice(base.length + 1))
  }
  return out.sort()
}

export async function startUserDaemon(): Promise<UserDaemon> {
  const root = mkdtempSync(join(tmpdir(), "ytm-user-"))
  const [run, state, config, cache] = ["run", "state", "config", "cache"].map((n) => join(root, n)) as [string, string, string, string]
  for (const d of [run, state, config, cache]) spawnSync("mkdir", ["-p", d])
  const song = join(root, "song.webm")
  spawnSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=220:duration=600", "-c:a", "libopus", "-b:a", "64k", song])
  const size = statSync(song).size
  const server: Server = createServer((req, res) => {
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "")
    const start = m ? Number(m[1]) : 0
    const end = m && m[2] ? Number(m[2]) : size - 1
    res.writeHead(m ? 206 : 200, { "Content-Type": "audio/webm", "Content-Length": end - start + 1, "Accept-Ranges": "bytes", ...(m ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}) })
    createReadStream(song, { start, end }).pipe(res)
  })
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
  const port = (server.address() as { port: number }).port
  const env: Record<string, string | undefined> = {
    ...process.env,
    YTM_RUNTIME_DIR: run,
    XDG_STATE_HOME: state,
    XDG_CONFIG_HOME: config,
    XDG_CACHE_HOME: cache,
    YTM_STATE: join(state, "state.json"),
    YTM_DEMO: "1",
    YTM_VOLUME: "0",
    YTM_TEST_CLOCK: "1",
    YTM_MEDIA_KEYS: "0",
    YTM_LANG: "en",
    YTM_TEST_STREAM_URL: `http://127.0.0.1:${port}/song.webm`,
  }
  const cli = (...args: string[]) => spawnSync(process.execPath, [YTM, ...args], { env, encoding: "utf8", timeout: 60_000 })
  const stop = async () => {
    cli("stop")
    await sleep(300)
    killDaemon(run)
    server.close()
    rmSync(root, { recursive: true, force: true })
  }
  cli("daemon", "--detach")
  cli("play", "get lucky daft punk pharrell williams nile rodgers")
  const json = (args: string[]) => {
    const r = cli(...args, "--json")
    try {
      return JSON.parse(r.stdout)
    } catch {
      return null
    }
  }
  try {
    await waitFor(async () => json(["now"])?.playing === true, 30_000, "the user daemon playing")
    // Its up next arrives after the first song: the queue settles before anything is compared.
    await waitFor(async () => (json(["queue"])?.tracks?.length ?? 0) > 1, 30_000, "the user's up next")
    let n = -1
    await waitFor(async () => {
      const len = json(["queue"])?.tracks?.length ?? 0
      const same = len === n
      n = len
      await sleep(1000)
      return same
    }, 30_000, "the user's queue settled")
  } catch (error) {
    // Never left running when it didn't start right (it outlived a failed run once).
    await stop()
    throw error
  }
  writeFileSync(join(root, "marker"), "")
  const snapshot = async (): Promise<Snapshot> => {
    const status = json(["now"]) ?? {}
    const queue = json(["queue"]) ?? {}
    return {
      pid: String(spawnSync("cat", [join(run, "ytm.pid")], { encoding: "utf8" }).stdout).trim(),
      socket: statSync(join(run, "ytm.sock")).ino,
      track: status.track?.id ?? null,
      playing: !!status.playing,
      queue: (queue.tracks ?? []).map((t: { id: string }) => t.id),
      current: queue.current ?? -1,
      // The history grows while it plays; what the root holds is the list of files, not their sizes.
      // What the user daemon writes itself (its log, history, taste, tier) isn't a test's doing.
      files: listing(root).filter((f) => !/^state\/ytm\/(daemon\.log|history\.jsonl|taste\.json|tier\.json)$/.test(f)),
    }
  }
  return {
    root,
    env,
    snapshot,
    stop,
  }
}
