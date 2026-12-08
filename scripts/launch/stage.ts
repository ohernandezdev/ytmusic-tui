/**
 * The stage every launch capture shares (scripts/launch/README.md): a headless X display at
 * 1920×1080 (Xvfb), a private D-Bus session (nothing reaches the desktop: no notifications, no
 * MPRIS), a PipeWire null sink that only the stage's mpv plays into (never the owner's output),
 * real Ghostty windows placed on the display, an isolated ytm (temp XDG dirs, its own runtime dir),
 * and a recorder (x11grab at 60 fps + the sink's monitor). `close()` stops every process it
 * started, destroys the sink and removes the temp dirs.
 */
import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { connect } from "node:net"
import { delimiter, join, resolve } from "node:path"

export const ROOT = resolve(import.meta.dirname, "..", "..")
export const MAIN = join(ROOT, "dist", "main.js")
/** `YTM_LAUNCH_OUT` renders into another directory (a refresh diffed against the delivered set). */
export const OUT = process.env.YTM_LAUNCH_OUT || join(homedir(), "Videos", "ytm-launch")
/** Lossless takes (kept: the deliverables are encoded from them). */
export const MASTERS = join(OUT, "masters")
export const WIDTH = 1920
export const HEIGHT = 1080
/** ytm's background (Midnight), for the root window and Ghostty's padding. */
export const BG = "#070b09"
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** The owner's real ytm roots: an isolated ytm stops (exit 70) before touching one (src/paths.ts). */
function forbidden(): string {
  const home = homedir()
  const env = process.env
  return [
    join(env.XDG_CONFIG_HOME || join(home, ".config"), "ytm"),
    join(env.XDG_STATE_HOME || join(home, ".local", "state"), "ytm"),
    join(env.XDG_CACHE_HOME || join(home, ".cache"), "ytm"),
    env.XDG_RUNTIME_DIR ? join(env.XDG_RUNTIME_DIR, "ytm") : "",
  ]
    .filter(Boolean)
    .join(delimiter)
}

export interface Win {
  id: string
  proc: ChildProcess
}

export interface Stage {
  display: string
  tmp: string
  /** Environment for anything on the stage (display, private bus, isolated ytm). */
  env: Record<string, string | undefined>
  /** The isolated ytm CLI, synchronously. */
  ytm: (...args: string[]) => string
  /** A Ghostty window running `cmd`, at x,y on the display, `cols`×`rows` cells. */
  ghostty: (cmd: string[], o?: { cols?: number; rows?: number; x?: number; y?: number; fontSize?: number; cwd?: string; env?: Record<string, string>; title?: string }) => Promise<Win>
  /** xdotool key names into a window. */
  keys: (win: Win, ...keys: string[]) => Promise<void>
  /** Types text into a window as a person would. */
  type: (win: Win, text: string, delayMs?: number) => Promise<void>
  /** One PNG of the whole display (or a w:h:x:y crop). */
  shot: (out: string, crop?: string) => void
  /** Starts recording the display (and the sink, when the stage has one) to a lossless master. */
  record: (out: string) => { stop: () => Promise<void> }
  /** Records only the sink (48 kHz stereo PCM WAV); the stage needs a volume (a sink). */
  recordAudio: (out: string) => { stop: () => Promise<void> }
  close: () => Promise<void>
}

export interface StageOptions {
  /** Demo account (YTM_DEMO=1); otherwise signed out. */
  demo?: boolean
  tier?: "premium" | "free"
  /** Audio through the null sink at this volume; without it ytm plays at volume 0. */
  volume?: number
  /**
   * YTM_LANG for the stage; null leaves it unset (the saved setting rules: a TUI's theme change
   * reloads its settings, and YTM_LANG wins over a language switched live).
   */
  lang?: "es" | "en" | null
  /** Extra ytm environment. */
  extra?: Record<string, string>
  /** The display's size (stills can use a bigger one). */
  screen?: [number, number]
}


/** Every descendant of `pid` (children first found, deepest last). */
function descendants(pid: number): number[] {
  const out: number[] = []
  const kids = (spawnSync("ps", ["-o", "pid=", "--ppid", String(pid)], { encoding: "utf8" }).stdout ?? "").split("\n").map(Number).filter(Boolean)
  for (const k of kids) out.push(k, ...descendants(k))
  return out
}

async function stopProc(p: ChildProcess, group = false): Promise<void> {
  // What it started (a shell, claude, its MCP servers) goes too: Ghostty's children outlive it.
  const tree = p.pid ? descendants(p.pid) : []
  for (const pid of tree.reverse()) {
    try {
      process.kill(pid, "SIGTERM")
    } catch {
      // Gone.
    }
  }
  const signal = (sig: NodeJS.Signals) => {
    try {
      if (group && p.pid) process.kill(-p.pid, sig)
      else p.kill(sig)
    } catch {
      // Gone.
    }
  }
  if (p.exitCode !== null || p.signalCode !== null) return
  signal("SIGTERM")
  await new Promise((r) => {
    const t = setTimeout(() => {
      signal("SIGKILL")
      r(null)
    }, 3000)
    p.once("exit", () => {
      clearTimeout(t)
      r(null)
    })
  })
}

/** The PipeWire null sink: low priority so WirePlumber never makes it the default. */
function createSink(name: string): string {
  const props = `{ factory.name=support.null-audio-sink node.name=${name} node.description=${name} media.class=Audio/Sink audio.position=[ FL FR ] audio.rate=48000 object.linger=true priority.session=1 priority.driver=1 node.virtual=true monitor.channel-volumes=true }`
  execFileSync("pw-cli", ["create-node", "adapter", props], { stdio: "ignore" })
  for (let i = 0; i < 20; i++) {
    const id = sinkId(name)
    if (id) return id
    spawnSync("sleep", ["0.2"])
  }
  throw new Error(`sink ${name} did not appear`)
}

function sinkId(name: string): string | null {
  const out = spawnSync("pw-cli", ["ls", "Node"], { encoding: "utf8" }).stdout ?? ""
  for (const block of out.split(/\n\s*id /)) {
    if (block.includes(`node.name = "${name}"`)) return /^(\d+)/.exec(block.trim().replace(/^id /, ""))?.[1] ?? null
  }
  return null
}

export function defaultSink(): string {
  return (spawnSync("wpctl", ["inspect", "@DEFAULT_AUDIO_SINK@"], { encoding: "utf8" }).stdout ?? "").match(/node\.name = "([^"]+)"/)?.[1] ?? ""
}

export async function openStage(name: string, o: StageOptions = {}): Promise<Stage> {
  const tmp = mkdtempSync(join(tmpdir(), `ytm-launch-${name}-`))
  // Per stage: a script can open several, one after another.
  const procs: ChildProcess[] = []
  const cleanups: (() => Promise<void> | void)[] = []
  let closing = false
  const [W, H] = o.screen ?? [WIDTH, HEIGHT]
  const process_ = process
  const onSignal = () => void close().then(() => process_.exit(130))
  process.once("SIGINT", onSignal)
  process.once("SIGTERM", onSignal)

  // The display.
  let n = 70
  while (existsSync(`/tmp/.X11-unix/X${n}`) || existsSync(`/tmp/.X${n}-lock`)) n++
  const display = `:${n}`
  const xvfb = spawn("Xvfb", [display, "-screen", "0", `${W}x${H}x24`, "-nolisten", "tcp", "-nocursor"], { stdio: "ignore" })
  procs.push(xvfb)
  await sleep(1000)
  // The root shows where a window leaves a few pixels: ytm's own background (Amber on Midnight).
  spawnSync("xsetroot", ["-solid", BG], { env: { ...process.env, DISPLAY: display } })

  // A private session bus: GTK, Ghostty and ytm find it instead of the desktop's.
  const bus = spawn("dbus-daemon", ["--session", "--nofork", "--print-address=1"], { stdio: ["ignore", "pipe", "ignore"] })
  procs.push(bus)
  const busAddress = await new Promise<string>((r) => bus.stdout!.once("data", (d: Buffer) => r(d.toString().trim())))

  // Isolated ytm roots.
  const dirs = Object.fromEntries(["config", "state", "cache", "run"].map((d) => [d, join(tmp, d)])) as Record<"config" | "state" | "cache" | "run", string>
  for (const d of Object.values(dirs)) mkdirSync(d, { recursive: true, mode: 0o700 })

  // The null sink and mpv pointed at it (mpv reads $XDG_CONFIG_HOME/mpv/mpv.conf).
  const sink = o.volume !== undefined ? `ytm_launch_${name.replace(/\W/g, "_")}_${process.pid}` : ""
  const before = defaultSink()
  if (sink) {
    createSink(sink)
    cleanups.push(() => {
      const id = sinkId(sink)
      if (id) spawnSync("pw-cli", ["destroy", id], { stdio: "ignore" })
    })
    mkdirSync(join(dirs.config, "mpv"), { recursive: true })
    writeFileSync(join(dirs.config, "mpv", "mpv.conf"), `ao=pipewire\naudio-device=pipewire/${sink}\n`)
    if (defaultSink() !== before) throw new Error(`the default sink changed (${before} → ${defaultSink()})`)
  }

  const env: Record<string, string | undefined> = {
    ...process.env,
    DISPLAY: display,
    WAYLAND_DISPLAY: "",
    GDK_BACKEND: "x11",
    LIBGL_ALWAYS_SOFTWARE: "1",
    DBUS_SESSION_BUS_ADDRESS: busAddress,
    XDG_CONFIG_HOME: dirs.config,
    XDG_STATE_HOME: dirs.state,
    XDG_CACHE_HOME: dirs.cache,
    YTM_RUNTIME_DIR: dirs.run,
    YTM_TEST_FORBID: forbidden(),
    YTM_MEDIA_KEYS: "0",
    YTM_VOLUME: String(o.volume ?? 0),
    ...(o.lang === null ? {} : { YTM_LANG: o.lang ?? "es" }),
    COLORTERM: "truecolor",
    // A clean prompt: no user, no host.
    PS1: "$ ",
    ...(o.demo ? { YTM_DEMO: "1", YTM_DEMO_TIER: o.tier ?? "premium" } : {}),
    ...o.extra,
  }
  // Never inherited from the shell that runs this.
  for (const k of ["YTM_TEST_CLOCK", "YTM_TEST_STREAM_URL", "YTM_OFFLINE", "TMUX", "ORCA_SESSION_ID"]) if (!(o.extra && k in o.extra)) delete env[k]
  if (o.lang === null) delete env.YTM_LANG
  if (!o.demo) {
    delete env.YTM_DEMO
    delete env.YTM_DEMO_TIER
  }

  const ytm = (...args: string[]) => {
    const r = spawnSync(process.execPath, [MAIN, ...args], { env, encoding: "utf8", timeout: 90_000 })
    return (r.stdout ?? "") + (r.stderr ?? "")
  }

  const xenv = { ...process.env, DISPLAY: display }
  const ghostty: Stage["ghostty"] = async (cmd, g = {}) => {
    const conf = mkdtempSync(join(tmp, "ghostty-"))
    const cols = g.cols ?? 120
    const rows = g.rows ?? 33
    writeFileSync(
      join(conf, "config"),
      [
        `font-size = ${g.fontSize ?? 20}`,
        "adjust-cell-height = -10%",
        "window-decoration = false",
        `window-width = ${cols}`,
        `window-height = ${rows}`,
        "window-padding-x = 0",
        "window-padding-y = 0",
        "window-padding-balance = true",
        `background = ${BG}`,
        "foreground = #e5f4e9",
        "cursor-style-blink = false",
        "confirm-close-surface = false",
        "resize-overlay = never",
        "shell-integration = none",
        "desktop-notifications = false",
        "app-notifications = false",
        `title = ${g.title ?? "ytm"}`,
      ].join("\n") + "\n",
    )
    const before = windows(display)
    const proc = spawn("ghostty", ["--config-default-files=false", `--config-file=${join(conf, "config")}`, `--working-directory=${g.cwd ?? tmp}`, "-e", ...cmd], {
      env: { ...env, ...g.env, XDG_CONFIG_HOME: conf },
      cwd: g.cwd ?? tmp,
      stdio: "ignore",
    })
    procs.push(proc)
    let id = ""
    for (let i = 0; i < 50 && !id; i++) {
      await sleep(200)
      id = windows(display).find((w) => !before.includes(w)) ?? ""
    }
    if (!id) throw new Error("no Ghostty window")
    spawnSync("xdotool", ["windowmove", id, String(g.x ?? 0), String(g.y ?? 0)], { env: xenv })
    await sleep(300)
    return { id, proc }
  }

  // Ghostty (GTK) ignores synthetic events sent to a window: focus it, then XTEST input.
  const focus = (win: Win) => spawnSync("xdotool", ["windowfocus", "--sync", win.id], { env: xenv })
  const keys: Stage["keys"] = async (win, ...ks) => {
    focus(win)
    for (const k of ks) {
      spawnSync("xdotool", ["key", "--clearmodifiers", k], { env: xenv })
      await sleep(120)
    }
  }
  // This Xvfb takes no keymap changes (xmodmap, setxkbmap and xdotool's own remapping are all
  // ignored), so a letter the US map lacks ("é", "ú") would be dropped: it's pasted instead, one
  // letter at a time (xclip serves one paste and exits; Ghostty pastes with Ctrl+Shift+V).
  const type: Stage["type"] = async (win, text, delayMs = 45) => {
    focus(win)
    for (const ch of text) {
      if (/^[\x20-\x7e]$/.test(ch)) spawnSync("xdotool", ["type", "--delay", "0", ch], { env: xenv })
      else {
        const clip = spawn("xclip", ["-selection", "clipboard", "-loops", "1"], { env: xenv, stdio: ["pipe", "ignore", "ignore"] })
        clip.stdin!.end(ch)
        await sleep(60)
        spawnSync("xdotool", ["key", "--clearmodifiers", "ctrl+shift+v"], { env: xenv })
        await new Promise((r) => {
          const t = setTimeout(() => {
            clip.kill()
            r(null)
          }, 2000)
          clip.once("exit", () => {
            clearTimeout(t)
            r(null)
          })
        })
      }
      await sleep(delayMs)
    }
  }
  const shot: Stage["shot"] = (out, crop) => {
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "x11grab", "-draw_mouse", "0", "-video_size", `${W}x${H}`, "-i", display, "-frames:v", "1", ...(crop ? ["-vf", `crop=${crop}`] : []), out])
  }
  const record: Stage["record"] = (out) => {
    // A lossless-ish master: x264 ultrafast at CRF 0 in RGB (yuv444p) so text stays crisp, and
    // PCM audio from the sink's monitor; encoding for X happens after (encode.ts).
    const audio = sink ? ["-f", "pulse", "-thread_queue_size", "4096", "-i", `${sink}.monitor`] : []
    const ff = spawn(
      "ffmpeg",
      ["-loglevel", "error", "-y", "-thread_queue_size", "512", "-f", "x11grab", "-draw_mouse", "0", "-framerate", "60", "-video_size", `${W}x${H}`, "-i", display, ...audio, "-c:v", "libx264", "-preset", "ultrafast", "-qp", "0", "-pix_fmt", "yuv444p", ...(sink ? ["-c:a", "pcm_s16le"] : []), out],
      { stdio: ["pipe", "ignore", "inherit"], env: { ...process.env, PULSE_PROP: "application.name=ytm-launch-recorder" } },
    )
    procs.push(ff)
    return {
      stop: async () => {
        ff.stdin!.write("q")
        await new Promise((r) => ff.once("exit", r))
      },
    }
  }

  const recordAudio: Stage["recordAudio"] = (out) => {
    if (!sink) throw new Error("recordAudio needs a stage with a sink (a volume)")
    const ff = spawn("ffmpeg", ["-loglevel", "error", "-y", "-f", "pulse", "-thread_queue_size", "4096", "-i", `${sink}.monitor`, "-ac", "2", "-ar", "48000", "-c:a", "pcm_s16le", out], {
      stdio: ["pipe", "ignore", "inherit"],
      env: { ...process.env, PULSE_PROP: "application.name=ytm-launch-recorder" },
    })
    procs.push(ff)
    return {
      stop: async () => {
        ff.stdin!.write("q")
        await new Promise((r) => ff.once("exit", r))
      },
    }
  }

  const close = async () => {
    if (closing) return
    closing = true
    try {
      spawnSync(process.execPath, [MAIN, "stop"], { env, stdio: "ignore", timeout: 20_000 })
    } catch {
      // No daemon.
    }
    for (const p of procs.reverse()) await stopProc(p)
    for (const c of cleanups.reverse()) await c()
    // The daemon's last writes can land while the tree is removed: once more after a moment.
    for (let i = 0; i < 3; i++) {
      rmSync(tmp, { recursive: true, force: true })
      if (!existsSync(tmp)) break
      await sleep(1000)
    }
    process.off("SIGINT", onSignal)
    process.off("SIGTERM", onSignal)
    if (sink && defaultSink() !== before) console.error(`WARNING: the default sink is ${defaultSink()}, was ${before}`)
  }

  return { display, tmp, env, ytm, ghostty, keys, type, shot, record, recordAudio, close }
}

/** Mapped, viewable top-level windows of at least 50×50 px. */
function windows(display: string): string[] {
  const r = spawnSync("xwininfo", ["-root", "-children", "-display", display], { encoding: "utf8" })
  const ids: string[] = []
  for (const m of String(r.stdout).matchAll(/^\s+(0x[0-9a-f]+).*\s(\d+)x(\d+)\+/gm)) {
    if (Number(m[2]) < 50 || Number(m[3]) < 50) continue
    const info = spawnSync("xwininfo", ["-id", m[1]!, "-display", display], { encoding: "utf8" }).stdout ?? ""
    if (/Map State: IsViewable/.test(info)) ids.push(m[1]!)
  }
  return ids
}

/** Builds dist/ (the stage runs the built CLI). */
export function build(): void {
  execFileSync(join(ROOT, "node_modules", ".bin", "tsc"), ["-p", join(ROOT, "tsconfig.build.json")], { stdio: "inherit" })
}

/** Ensures the output directory. */
export function out(file: string): string {
  mkdirSync(OUT, { recursive: true })
  return join(OUT, file)
}

/** A path in the masters directory. */
export function master(file: string): string {
  mkdirSync(MASTERS, { recursive: true })
  return join(MASTERS, file)
}

/** `ytm now --json`, parsed (null when the daemon doesn't answer). */
export function now(s: Stage): { mood?: string | null; moodReason?: string; duration?: number; track?: { id: string; title: string; artists: string } | null; volume?: number; position?: number } | null {
  try {
    return JSON.parse(s.ytm("now", "--json"))
  } catch {
    return null
  }
}

/**
 * The real claude CLI for a take: the existing login, but only the project's settings, skills and
 * MCP servers (no user settings, plugins, hooks or global MCP servers: the owner's ytm server
 * points at his daemon), no auto-update, and none of this session's own CLAUDE_* variables.
 */
export function claudeCmd(mcpConfig: string, model = "sonnet"): { cmd: string[]; env: Record<string, string> } {
  const env: Record<string, string> = { DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_TERMINAL_TITLE: "1" }
  return { cmd: ["env", ...Object.keys(process.env).filter((k) => /^(CLAUDE|ANTHROPIC|ORCA_)/.test(k) || k === "CLAUDECODE").map((k) => `-u${k}`), "claude", "--setting-sources", "project,local", "--strict-mcp-config", "--mcp-config", mcpConfig, "--model", model, "--permission-mode", "acceptEdits"], env }
}

export function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, "utf8")) as T
}

/**
 * NCS releases (YouTube Music ids from a signed-out search; every one an NCS release, the credits
 * list them): what plays, and the queue the captures show (no autoplay radio of other music).
 */
export const NCS: [id: string, name: string][] = [
  ["DY7XljLkjJ4", "Elektronomia - Sky High"],
  ["yP32JFCwxB0", "Janji - Heroes Tonight (feat. Johnning)"],
  ["BmrSzhw3rGE", "Tobu - Hope"],
  ["aRC29sr2P1s", "Tobu & Itro - Cloud 9"],
  ["t5ocorAnGV8", "Disfigure - Blank"],
  ["-d7yUp03nX0", "Jim Yosef - Firefly"],
  ["ied_4BlW9vA", "Lost Sky - Dreams"],
  ["3guL5bGJ_zY", "Different Heaven - Nekozilla"],
  ["8nxcHti_rxM", "Itro - Panda"],
  ["TI9w3sLjrqo", "Cartoon, Jéja - On & On (feat. Daniel Levi)"],
]

/** Plays `id` with only NCS songs after it (the radio autoplay cleared). */
export async function playNcs(s: Stage, id: string, seek?: number): Promise<void> {
  s.ytm("play", "--id", id)
  for (let i = 0; i < 40 && !now(s)?.position; i++) await sleep(500)
  s.ytm("queue", "clear")
  for (const [other] of NCS) if (other !== id) s.ytm("queue", "add", "--id", other)
  if (seek !== undefined) s.ytm("seek", String(seek))
}

/**
 * The three songs the launch videos play (the owner's picks; YouTube Music ids from a signed-out
 * search). Excerpts only, a few seconds each (scripts/launch/README.md, CREDITS.md).
 */
export const SONGS = {
  reset: { id: "-sl1D02UGok", name: "MEUTE - Reset" },
  miami: { id: "Fp22B_1Mct8", name: "Bad Bunny - Otra Noche en Miami" },
  flower: { id: "JWxoRY7AFSw", name: "Justice, Tame Impala - Flower In A Hurricane" },
} as const
export type SongKey = keyof typeof SONGS

/** Plays a song with only the other two queued after it (the radio autoplay cleared). */
export async function playSong(s: Stage, key: SongKey, seek?: number): Promise<void> {
  const id = SONGS[key].id
  s.ytm("play", "--id", id)
  for (let i = 0; i < 40 && !now(s)?.position; i++) await sleep(500)
  s.ytm("queue", "clear")
  for (const k of Object.keys(SONGS) as SongKey[]) if (k !== key) s.ytm("queue", "add", "--id", SONGS[k].id)
  if (seek !== undefined) s.ytm("seek", String(seek))
}

/** A song's beat grid (masters/songs/<key>.json, written by scripts/launch/analyze.py). */
export interface Grid {
  bpm: number
  beats: number[]
  downbeats: number[]
}

/**
 * Maps the song's position to the wall clock: asks the daemon's status (over `rpc`) a dozen times
 * and returns when (Date.now() ms) song position `pos` plays. mpv's time-pos leads the sink by
 * the output latency: the edit measures the real offset on the recorded audio (audio.py).
 */
export async function songClock(r: Awaited<ReturnType<typeof rpc>>): Promise<(pos: number) => number> {
  // [round trip, wall time of position 0]: the quickest answers place the clock best.
  const samples: [number, number][] = []
  for (let i = 0; i < 20; i++) {
    const t0 = Date.now()
    const st = await r.call("status")
    const t1 = Date.now()
    if (st?.position) samples.push([t1 - t0, (t0 + t1) / 2 - st.position * 1000])
    await sleep(100)
  }
  if (samples.length < 5) throw new Error("no song position")
  const best = samples.sort((a, b) => a[0] - b[0]).slice(0, 5).map(([, z]) => z).sort((a, b) => a - b)
  if (samples[4]![0] > 60) console.warn(`songClock: the daemon answers slowly (${samples[4]![0]} ms): is the machine busy?`)
  const zero = best[2]!
  return (pos) => zero + pos * 1000
}

/**
 * A JSON-RPC connection to the stage's daemon (its socket in the stage's runtime dir): a command
 * lands in a few ms, where the CLI spends ~200 ms starting node. For what must hit a downbeat.
 */
export async function rpc(s: Stage): Promise<{ call: (method: string, params?: Record<string, unknown>) => Promise<any>; ui: (action: string, args?: Record<string, unknown>) => Promise<any>; close: () => void }> {
  const sock = connect(join(s.env.YTM_RUNTIME_DIR!, "ytm.sock"))
  await new Promise((r, j) => {
    sock.once("connect", r)
    sock.once("error", j)
  })
  let id = 1
  let buf = ""
  const waiting = new Map<number, (m: any) => void>()
  sock.setEncoding("utf8")
  sock.on("data", (chunk: string) => {
    buf += chunk
    let at: number
    while ((at = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, at)
      buf = buf.slice(at + 1)
      try {
        const m = JSON.parse(line)
        waiting.get(m.id)?.(m)
        waiting.delete(m.id)
      } catch {
        // Not a reply.
      }
    }
  })
  const call = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<any>((r) => {
      const n = id++
      waiting.set(n, (m) => r(m.error ? { error: m.error } : m.result))
      sock.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n")
    })
  return { call, ui: (action, args = {}) => call("ui.do", { action, args }), close: () => sock.destroy() }
}

/** Sleeps until the wall-clock time `at` (ms), then for the last few ms spins (a downbeat cue). */
export async function until(at: number): Promise<void> {
  const left = at - Date.now()
  if (left > 30) await sleep(left - 20)
  while (Date.now() < at) {
    // Spin.
  }
}

/**
 * ms a ui action is sent ahead of its downbeat by the song clock. Measured on the hero's take a: the frame
 * changes within ~5 ms of the send, the recorded audio runs ~175 ms behind mpv's time-pos (output
 * plus capture latency), so a cue goes ~95 ms after the clock's downbeat (scripts/launch/calib.py).
 */
export const LEAD_MS = Number(process.env.LEAD_MS ?? -95)
