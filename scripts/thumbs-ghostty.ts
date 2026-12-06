/**
 * Before/after of the queue's thumbnails in a real Ghostty (160×48, demo mode, volume 0): `main`
 * (exported to a temp dir) against this checkout. Usage: node scripts/thumbs-ghostty.ts <out-dir>
 */
import { execFileSync, spawnSync } from "node:child_process"
import { createReadStream, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { ghosttyShot } from "./ghostty.ts"

const ROOT = resolve(import.meta.dirname, "..")
const out = resolve(process.argv[2] ?? "shots")
mkdirSync(out, { recursive: true })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// Local audio over HTTP: no YouTube streams (bot checks), Home and search stay real.
const audio = mkdtempSync(join(tmpdir(), "ytm-thumbs-audio-"))
const song = join(audio, "song.webm")
execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "anoisesrc=color=pink:amplitude=0.25:duration=240", "-c:a", "libopus", "-b:a", "128k", song])
const size = statSync(song).size
const server = createServer((req, res) => {
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "")
  const start = m ? Number(m[1]) : 0
  const end = m && m[2] ? Number(m[2]) : size - 1
  res.writeHead(m ? 206 : 200, { "Content-Type": "audio/webm", "Content-Length": end - start + 1, "Accept-Ranges": "bytes", ...(m ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}) })
  createReadStream(song, { start, end }).pipe(res)
})
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
const port = (server.address() as { port: number }).port

async function capture(name: string, root: string): Promise<void> {
  const dirs = ["runtime", "state", "config", "cache"].map((n) => mkdtempSync(join(n === "runtime" ? process.env.XDG_RUNTIME_DIR || tmpdir() : tmpdir(), `ytm-thumbs-${n}-`)))
  const [runtime, state, config, cache] = dirs as [string, string, string, string]
  const env = { ...process.env, YTM_RUNTIME_DIR: runtime, XDG_STATE_HOME: state, XDG_CONFIG_HOME: config, XDG_CACHE_HOME: cache, YTM_VOLUME: "0", YTM_TEST_CLOCK: "1", YTM_DEMO: "1", YTM_LANG: "es", YTM_TEST_STREAM_URL: `http://127.0.0.1:${port}/song.webm`, COLORTERM: "truecolor" }
  const main = join(root, "dist", "main.js")
  try {
    spawnSync(process.execPath, [main, "daemon", "--detach"], { env, stdio: "ignore" })
    spawnSync(process.execPath, [main, "play", "daft punk get lucky"], { env, stdio: "ignore", timeout: 60_000 })
    await sleep(3000)
    await ghosttyShot({ cmd: [process.execPath, main], cols: 160, rows: 48, env, out: join(out, `${name}.png`), waitMs: 9000 })
    console.log("captured", name)
  } finally {
    spawnSync(process.execPath, [main, "stop"], { env, stdio: "ignore", timeout: 10_000 })
    await sleep(500)
    for (const d of dirs) rmSync(d, { recursive: true, force: true })
  }
}

// Before: main, built in a temp dir that shares this checkout's node_modules.
const before = mkdtempSync(join(tmpdir(), "ytm-main-"))
try {
  execFileSync("sh", ["-c", `git -C '${ROOT}' archive main | tar -x -C '${before}'`])
  symlinkSync(join(ROOT, "node_modules"), join(before, "node_modules"))
  execFileSync(join(ROOT, "node_modules", ".bin", "tsc"), ["-p", join(before, "tsconfig.build.json")], { stdio: "inherit" })
  execFileSync(join(ROOT, "node_modules", ".bin", "tsc"), ["-p", join(ROOT, "tsconfig.build.json")], { stdio: "inherit" })
  await capture("queue-before-ghostty-160x48", before)
  await capture("queue-after-ghostty-160x48", ROOT)
} finally {
  rmSync(before, { recursive: true, force: true })
  rmSync(audio, { recursive: true, force: true })
  server.close()
}
process.exit(0)
