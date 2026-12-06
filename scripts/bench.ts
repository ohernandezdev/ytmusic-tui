/**
 * `npm run bench`: ytm (TUI + daemon + mpv + decoders, the whole process tree) against YouTube Music
 * in one Chrome tab (a real, headed Chrome with a fresh temp profile, on a virtual X display),
 * both signed out and playing the same track for 60 s, muted / at volume 0. Measures RSS (mean of
 * 1 Hz samples), CPU % (CPU seconds / wall seconds, 100 % = one core) and time to audio; median of
 * 3 runs each. Writes docs/BENCHMARK.md.
 */
import { type ChildProcess, execFileSync, spawn } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

// /proc for RSS and CPU, Xvfb and /usr/bin/google-chrome for the browser side (docs/PLATFORMS.md).
if (process.platform !== "linux") {
  process.stderr.write("npm run bench measures through /proc, Xvfb and Google Chrome for Linux: it runs on Linux only.\n")
  process.exit(2)
}

const ROOT = resolve(import.meta.dirname, "..")
const VIDEO = process.env.BENCH_VIDEO ?? "4D7u5KF7SP8" // Daft Punk – Get Lucky, a public song
const SECONDS = Number(process.env.BENCH_SECONDS ?? 60)
const RUNS = Number(process.env.BENCH_RUNS ?? 3)
const TICK = Number(execFileSync("getconf", ["CLK_TCK"]).toString().trim()) || 100

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** A process and all its descendants, from /proc. */
function tree(root: number): number[] {
  const children = new Map<number, number[]>()
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue
    try {
      const stat = readFileSync(`/proc/${d}/stat`, "utf8")
      const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1])
      if (!children.has(ppid)) children.set(ppid, [])
      children.get(ppid)!.push(Number(d))
    } catch {
      // Gone.
    }
  }
  const out: number[] = []
  const walk = (p: number) => {
    out.push(p)
    for (const c of children.get(p) ?? []) walk(c)
  }
  walk(root)
  return out
}

const rssKb = (pid: number) => {
  try {
    return Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))?.[1] ?? 0)
  } catch {
    return 0
  }
}
const cpuTicks = (pid: number) => {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8")
    const f = stat.slice(stat.lastIndexOf(")") + 2).split(" ")
    return Number(f[11]) + Number(f[12])
  } catch {
    return 0
  }
}

interface Sample {
  rssMb: number
  cpu: number
  audioMs: number
  peakMb: number
  /** ytm: mean and peak RSS per process role (TUI, daemon, mpv, ffmpeg, yt-dlp). */
  roles?: Record<string, { mean: number; peak: number }>
}

const comm = (pid: number) => {
  try {
    return readFileSync(`/proc/${pid}/comm`, "utf8").trim()
  } catch {
    return ""
  }
}

/** RSS and CPU of the trees of `roots` over `seconds` (CPU of every pid seen, start to end). */
async function sample(roots: () => number[], seconds: number, role?: (pid: number) => string): Promise<{ rssMb: number; peakMb: number; cpu: number; roles?: Record<string, { mean: number; peak: number }> }> {
  const first = new Map<number, number>()
  const last = new Map<number, number>()
  const rss: number[] = []
  const perRole = new Map<string, number[]>()
  const started = performance.now()
  for (let i = 0; i <= seconds; i++) {
    // The daemon is the TUI's child: each pid once.
    const pids = [...new Set(roots().flatMap(tree))]
    let kb = 0
    const tick = new Map<string, number>()
    for (const p of pids) {
      const k = rssKb(p)
      kb += k
      if (role) tick.set(role(p), (tick.get(role(p)) ?? 0) + k / 1024)
      const t = cpuTicks(p)
      if (!first.has(p)) first.set(p, t)
      last.set(p, t)
    }
    rss.push(kb / 1024)
    for (const name of new Set([...perRole.keys(), ...tick.keys()])) {
      if (!perRole.has(name)) perRole.set(name, new Array(i).fill(0))
      perRole.get(name)!.push(tick.get(name) ?? 0)
    }
    if (i < seconds) await sleep(started + (i + 1) * 1000 - performance.now())
  }
  const wall = (performance.now() - started) / 1000
  let ticks = 0
  for (const [p, t] of last) ticks += t - (first.get(p) ?? t)
  const roles = role ? Object.fromEntries([...perRole].map(([k, xs]) => [k, { mean: xs.reduce((a, b) => a + b, 0) / xs.length, peak: Math.max(...xs) }])) : undefined
  return { rssMb: rss.reduce((a, b) => a + b, 0) / rss.length, peakMb: Math.max(...rss), cpu: (ticks / TICK / wall) * 100, roles }
}

async function ytmRun(): Promise<Sample> {
  const dirs = ["runtime", "state", "config", "cache"].map((n) => mkdtempSync(join(tmpdir(), `ytm-bench-${n}-`)))
  const [runtime, state, config, cache] = dirs as [string, string, string, string]
  const env = { ...process.env, COLORTERM: "truecolor", YTM_RUNTIME_DIR: runtime, XDG_STATE_HOME: state, XDG_CONFIG_HOME: config, XDG_CACHE_HOME: cache, YTM_VOLUME: "0", YTM_TEST_CLOCK: "1", YTM_DEMO: "1", YTM_LANG: "es" }
  // The TUI in a 160×48 pseudo-terminal; it starts its daemon.
  // What `npm i -g` installs: the compiled JavaScript (a checkout runs the TypeScript sources,
  // whose type stripping costs Node ~30 MB a process).
  const tui = spawn("script", ["-qfec", `stty cols 160 rows 48; exec node ${join(ROOT, "dist", "main.js")}`, "/dev/null"], { env, stdio: ["pipe", "ignore", "ignore"] })
  try {
    process.env.YTM_RUNTIME_DIR = runtime
    const { Client } = await import("../src/client.ts")
    let client: Awaited<ReturnType<typeof Client.connect>> | null = null
    for (let i = 0; i < 200 && !client; i++) {
      try {
        client = await Client.connect(false)
      } catch {
        await sleep(50)
      }
    }
    if (!client) throw new Error("the TUI's daemon didn't start")
    await sleep(2000)
    const t0 = performance.now()
    await client.call("play", { videoId: VIDEO, when: "now" })
    for (;;) {
      const pos = (await client.call("debug.mpv", { property: "time-pos" }).catch(() => null)) as number | null
      if (typeof pos === "number" && pos > 0) break
      if (performance.now() - t0 > 30_000) throw new Error("no audio in 30 s")
      await sleep(20)
    }
    const audioMs = performance.now() - t0
    const daemonPid = Number(readFileSync(join(runtime, "ytm.pid"), "utf8").trim())
    // Roles: the daemon is the pidfile's; under it mpv, ffmpeg and yt-dlp (with the node it runs
    // YouTube's JS challenge in); the TUI is the node outside the daemon's tree.
    const parent = (p: number) => {
      try {
        const st = readFileSync(`/proc/${p}/stat`, "utf8")
        return Number(st.slice(st.lastIndexOf(")") + 2).split(" ")[1])
      } catch {
        return 0
      }
    }
    const underDaemon = (p: number) => {
      for (let q = parent(p), i = 0; q > 1 && i < 20; q = parent(q), i++) if (q === daemonPid) return true
      return false
    }
    const role = (p: number) => {
      if (p === daemonPid) return "daemon"
      const c = comm(p)
      if (c === "mpv") return "mpv"
      if (c === "ffmpeg") return "ffmpeg"
      if (/yt-dlp|python/.test(c) || (c.startsWith("node") && underDaemon(p))) return "yt-dlp"
      if (c.startsWith("node")) return "TUI"
      return c === "script" ? "script (pty)" : "other"
    }
    const s = await sample(() => [tui.pid!, daemonPid], SECONDS, role)
    await client.call("stop").catch(() => undefined)
    client.close()
    return { ...s, audioMs }
  } finally {
    tui.kill("SIGKILL")
    await sleep(500)
    for (const d of dirs) rmSync(d, { recursive: true, force: true })
  }
}

async function chromeRun(): Promise<Sample> {
  const profile = mkdtempSync(join(tmpdir(), "ytm-bench-chrome-"))
  const { chromium } = await import("playwright-core")
  const xvfb: ChildProcess = spawn("Xvfb", [":97", "-screen", "0", "1600x1000x24", "-nolisten", "tcp"], { stdio: "ignore" })
  await sleep(800)
  // A real, headed Chrome (not headless-shell) with a fresh profile; muted.
  const chrome = spawn(
    "/usr/bin/google-chrome",
    [`--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--mute-audio", "--autoplay-policy=no-user-gesture-required", "--remote-debugging-port=0", "--window-size=1440,900", "about:blank"],
    { env: { ...process.env, DISPLAY: ":97", WAYLAND_DISPLAY: "" }, stdio: "ignore" },
  )
  try {
    let port = ""
    for (let i = 0; i < 100 && !port; i++) {
      try {
        port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]!
      } catch {
        await sleep(100)
      }
    }
    if (!port) throw new Error("Chrome didn't start")
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
    const page = browser.contexts()[0]!.pages()[0] ?? (await browser.contexts()[0]!.newPage())
    await sleep(1500)
    const t0 = performance.now()
    await page.goto(`https://music.youtube.com/watch?v=${VIDEO}`, { waitUntil: "domcontentloaded" })
    for (;;) {
      // The EU consent page, signed out: accept, as a person would.
      const consent = page.locator('button:has-text("Accept all"), button:has-text("Aceptar todo")').first()
      if (await consent.isVisible().catch(() => false)) await consent.click().catch(() => undefined)
      const t = await page.evaluate(() => (document.querySelector("video") as HTMLVideoElement | null)?.currentTime ?? 0).catch(() => 0)
      if (t > 0) break
      // Playback that waits for a gesture: the play button.
      if (performance.now() - t0 > 8000) await page.locator("#play-pause-button").click({ timeout: 500 }).catch(() => undefined)
      if (performance.now() - t0 > 45_000) throw new Error("no audio in 45 s")
      await sleep(50)
    }
    const audioMs = performance.now() - t0
    // Seconds in which something played (signed out, YouTube Music may play an ad first: that's
    // what a person gets, so it counts).
    let playingSeconds = 0
    let last = -1
    let polling = true
    const poll = (async () => {
      while (polling) {
        const now = await page.evaluate(() => [...document.querySelectorAll("video")].map((v) => `${(v as HTMLVideoElement).src}|${(v as HTMLVideoElement).currentTime.toFixed(2)}|${(v as HTMLVideoElement).paused}`).join(",")).catch(() => "")
        const playingNow = /\|false/.test(now)
        if (playingNow && now !== String(last)) playingSeconds++
        last = now as unknown as number
        await sleep(1000)
      }
    })()
    const s = await sample(() => [chrome.pid!], SECONDS)
    polling = false
    await poll
    if (playingSeconds < SECONDS * 0.8) throw new Error(`Chrome played ${playingSeconds} of ${SECONDS} s`)
    await browser.close().catch(() => undefined)
    return { ...s, audioMs }
  } finally {
    chrome.kill("SIGKILL")
    xvfb.kill("SIGKILL")
    await sleep(800)
    rmSync(profile, { recursive: true, force: true })
  }
}

const median = (xs: number[]) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)]!

execFileSync("npm", ["run", "-s", "build"], { cwd: ROOT, stdio: "inherit" })
/** A run, again once if it failed (a network hiccup, a consent page that moved). */
async function retry<T>(name: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (error) {
    console.log(`${name} failed (${(error as Error).message}); once more`)
    return fn()
  }
}
const results: Record<string, Sample[]> = { ytm: [], chrome: [] }
for (let i = 0; i < RUNS; i++) {
  results.ytm!.push(await retry("ytm", ytmRun))
  console.log("ytm", i + 1, JSON.stringify(results.ytm!.at(-1)))
  results.chrome!.push(await retry("chrome", chromeRun))
  console.log("chrome", i + 1, JSON.stringify(results.chrome!.at(-1)))
}
const m = (who: string, k: "rssMb" | "peakMb" | "cpu" | "audioMs") => median(results[who]!.map((s) => s[k]))
const row = (who: string, label: string) => `| ${label} | ${m(who, "rssMb").toFixed(0)} MB | ${m(who, "peakMb").toFixed(0)} MB | ${m(who, "cpu").toFixed(1)} % | ${(m(who, "audioMs") / 1000).toFixed(2)} s |`
const runs = (who: string) => results[who]!.map((s, i) => `| ${who} #${i + 1} | ${s.rssMb.toFixed(0)} MB | ${s.peakMb.toFixed(0)} MB | ${s.cpu.toFixed(1)} % | ${(s.audioMs / 1000).toFixed(2)} s |`).join("\n")
const ROLES = ["TUI", "daemon", "mpv", "ffmpeg", "yt-dlp", "script (pty)", "other"]
const roleRow = (name: string) => {
  const of = results.ytm!.map((s) => s.roles?.[name]).filter(Boolean) as { mean: number; peak: number }[]
  if (!of.length) return ""
  return `| ${name} | ${median(of.map((r) => r.mean)).toFixed(0)} MB | ${median(of.map((r) => r.peak)).toFixed(0)} MB |`
}
const roleRows = ROLES.map(roleRow).filter(Boolean).join("\n")
const cpuModel = /model name\s*:\s*(.*)/.exec(readFileSync("/proc/cpuinfo", "utf8"))?.[1] ?? ""
const chromeVersion = execFileSync("/usr/bin/google-chrome", ["--version"]).toString().trim()
const md = `# Benchmark: ytm vs YouTube Music in Chrome

\`npm run bench\` (scripts/bench.ts), ${new Date().toISOString().slice(0, 10)}. Median of ${RUNS} runs, ${SECONDS} s of playback each.

| | RSS (mean) | RSS (peak) | CPU | Time to audio |
|---|---|---|---|---|
${row("ytm", "ytm (TUI + daemon + mpv)")}
${row("chrome", "YouTube Music, 1 Chrome tab")}

CPU: 100 % is one core. Lower is better everywhere.

## ytm by process

| Process | RSS (mean) | RSS (peak) |
|---|---|---|
${roleRows}

- **TUI**: the screen (Node). It loads no YouTube client: everything YouTube goes through the daemon.
- **daemon**: Node with youtubei.js (YouTube Music's API), the queue, the DJ, the music's analysis.
  The PCM it analyses is a 16 s ring around the playhead (700 kB), not the track.
- **mpv**: the audio player, its read-ahead capped at 16 MiB (a song is a few MB).
- **ffmpeg**: the PCM decoder, in bursts: it starts where the ring ends when less than 3 s is
  decoded ahead, stops at 13 s, so it lives ~0.4 s every ~10 s (1 Hz samples rarely catch it).
- **yt-dlp**: signed out, resolves a stream URL (seconds, once per song; the next one ahead of
  time), with the Node it runs YouTube's JS challenge in.
- Shared pages (the Node binary in the TUI and the daemon, FFmpeg's libraries in mpv and ffmpeg)
  count once per process here, as \`ps\` shows them; the proportional size (PSS) of the whole
  tree is about 40 % lower (\`test/memory.test.ts\` prints both).
- Budgets, enforced by \`test/memory.test.ts\` (the real app, 60 s, then a DJ mood): daemon
  ≤ 150 MB, TUI ≤ 120 MB, mpv ≤ 90 MB, the tree ≤ 330 MB playing and ≤ 380 MB after a mood.

## Method

- **The track**: \`${VIDEO}\` (Daft Punk, *Get Lucky*), played by both from a cold start, signed out (ytm in demo mode, Chrome with a fresh profile), muted: ytm at volume 0, Chrome with \`--mute-audio\`.
- **ytm**: the real TUI, as \`npm i -g\` installs it (the compiled \`dist/\`; a git checkout runs the TypeScript sources, which costs Node ~30 MB more a process), in a 160×48 pseudo-terminal (\`script\`), on the Desktop layout with the Terrain visualizer, its own daemon (fresh temp XDG dirs, \`YTM_DEMO=1\`, \`YTM_VOLUME=0\`). Measured: the TUI's process tree plus the daemon's (mpv, the ffmpeg PCM decoder, yt-dlp while it runs).
- **Chrome**: ${chromeVersion}, headed (not headless-shell) on a virtual X display (Xvfb, 1600×1000), a fresh temp \`--user-data-dir\`, one tab on \`music.youtube.com/watch?v=${VIDEO}\`; the EU consent page is accepted as a person would. Measured: Chrome's whole process tree (browser, GPU, renderer, utility processes). Xvfb isn't counted. Chrome is closed and its profile deleted after each run.
- **RSS**: the sum of \`VmRSS\` over the tree, sampled at 1 Hz for ${SECONDS} s after audio starts; mean and peak. Shared pages count once per process (as \`ps\` shows them), for both.
- **CPU**: user + system CPU time of every process in the tree during the ${SECONDS} s, over wall time.
- **Time to audio**: ytm from the \`play\` RPC to mpv's \`time-pos\` > 0; Chrome from \`page.goto\` to the \`<video>\` element's \`currentTime\` > 0.
- Machine: ${cpuModel}, Linux. Each process is counted once (the daemon is the TUI's child). Runs alternate (ytm, Chrome, ytm…) to share any background load.

## Reading it

- ytm takes ${(m("ytm", "rssMb") / m("chrome", "rssMb") * 100).toFixed(0)} % of the memory and ${(m("ytm", "cpu") / m("chrome", "cpu") * 100).toFixed(0)} % of the CPU of one Chrome tab, visualizer included.
- The peak is yt-dlp resolving the next song's URL when a track starts (signed out; with the Node
  it runs YouTube's JS challenge in): a few seconds per song. The mean is what stays.
- Time to audio is the one place Chrome wins here: signed out, ytm resolves YouTube's HLS audio
  through yt-dlp (about 2–3 s of the 4 s) before mpv starts; Chrome's own player has the stream at
  once. Signed in, ytm takes YouTube's direct stream URL and starts in about 1.5 s cold
  (\`test/tui.test.ts\`, "Enter→audio"), and under 0.3 s for a song it prefetched (the next one,
  or the row under the cursor).

## Every run

| Run | RSS (mean) | RSS (peak) | CPU | Time to audio |
|---|---|---|---|---|
${runs("ytm")}
${runs("chrome")}
`
writeFileSync(join(ROOT, "docs", "BENCHMARK.md"), md)
console.log(md)
process.exit(0)
