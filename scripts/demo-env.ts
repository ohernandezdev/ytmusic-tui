/**
 * The isolated demo environment the screenshot scripts share: temp XDG dirs, volume 0, demo mode,
 * audio from a local HTTP server (no YouTube stream needed), the built CLI. `cleanup()` stops the
 * daemon, the server and removes the dirs.
 */
import { execFileSync, spawnSync } from "node:child_process"
import { createReadStream, mkdtempSync, rmSync, statSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

export const ROOT = resolve(import.meta.dirname, "..")
export const MAIN = join(ROOT, "dist", "main.js")

export async function demoEnv(opts: { song?: string } = {}): Promise<{ env: Record<string, string | undefined>; ytm: (...args: string[]) => void; cleanup: () => Promise<void> }> {
  const audio = mkdtempSync(join(tmpdir(), "ytm-gh-audio-"))
  // A song of the caller's (Arcade's beat track), else the made-up one.
  const song = opts.song ?? join(audio, "song.webm")
  // Music-like dynamics (the waveform draws the song's loudness over time): pink noise in phrases
  // that hit fast and fade slowly, of uneven height (a slow swell over them), with quiet stretches
  // between, never silent (as a song), and a faster pulse inside them (ragged, not smooth hills).
  if (!opts.song) execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "anoisesrc=color=pink:amplitude=0.3:duration=600", "-af", "volume='0.14+0.86*min(1,mod(t,2.3)/0.3)*exp(-max(0,mod(t,2.3)-0.3)/0.9)*(0.3+0.7*abs(sin(PI*t/6.1+0.6)))*(0.6+0.4*abs(sin(PI*t/0.29)))':eval=frame", "-c:a", "libopus", "-b:a", "128k", song])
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
  const dirs = ["runtime", "state", "config", "cache"].map((n) => mkdtempSync(join(tmpdir(), `ytm-gh-${n}-`)))
  const [runtime, state, config, cache] = dirs as [string, string, string, string]
  const env = {
    ...process.env,
    YTM_RUNTIME_DIR: runtime,
    XDG_STATE_HOME: state,
    XDG_CONFIG_HOME: config,
    XDG_CACHE_HOME: cache,
    YTM_VOLUME: "0",
    YTM_TEST_CLOCK: "1",
    YTM_DEMO: "1",
    // The reference shows a Premium account (Hi-Fi, the Premium badge).
    YTM_DEMO_TIER: "premium",
    YTM_LANG: process.env.YTM_LANG ?? "es",
    YTM_TEST_STREAM_URL: `http://127.0.0.1:${port}/song.webm`,
    COLORTERM: "truecolor",
  }
  const ytm = (...args: string[]) => void spawnSync(process.execPath, [MAIN, ...args], { env, stdio: "ignore", timeout: 60_000 })
  return {
    env,
    ytm,
    cleanup: async () => {
      ytm("stop")
      await new Promise((r) => setTimeout(r, 500))
      for (const d of [...dirs, audio]) rmSync(d, { recursive: true, force: true })
      server.close()
    },
  }
}

/** Builds dist/ (the screenshots run the built CLI). */
export function build(): void {
  execFileSync(join(ROOT, "node_modules", ".bin", "tsc"), ["-p", join(ROOT, "tsconfig.build.json")], { stdio: "inherit" })
}
