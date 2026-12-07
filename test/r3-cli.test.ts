/**
 * QA round 3, first run: the CLI. `ytm play` fails with the fault when nothing can sound (H2),
 * `ytm keys` (M7), `ytm help <command>` for every command (M8), doctor in one language (M9) and
 * a doctor prompt that takes Ctrl+D (M10), view/panel/viz with no player open (M13). Offline
 * (test/offline.ts): no YouTube, the demo account.
 */
import assert from "node:assert/strict"
import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { offline } from "./offline.ts"
import { killDaemon, ptyCommand, ROOT, sleep, waitFor, YTM, ytm } from "./helpers.ts"

const env = await offline("r3-cli")
const { Client } = await import("../src/client.ts")
const dirs: string[] = []
let child: ChildProcess | null = null
after(async () => {
  child?.kill("SIGKILL")
  for (const d of dirs) {
    killDaemon(d)
    rmSync(d, { recursive: true, force: true })
  }
  await env.cleanup()
})

test("M7: `ytm keys` prints the key table, in or out of a terminal; --json too", () => {
  const r = ytm(["keys"])
  assert.equal(r.code, 0, r.stderr)
  assert.match(r.stdout, /^space\s+toggle$/m)
  assert.match(r.stdout, /^U C-z\s+queue\.undo$/m)
  const j = JSON.parse(ytm(["keys", "--json"]).stdout) as { keys: { id: string; keys: string[] }[] }
  assert.ok(j.keys.some((k) => k.id === "next" && k.keys.includes("n")))
})

test("M8: `ytm help <command>` for every command, and every subcommand of a group", () => {
  for (const cmd of ["doctor", "config", "playlist", "agent", "daemon", "mcp", "fonts", "dev", "logout", "help", "login", "deps", "keys", "arcade", "queue", "play", "library"]) {
    const r = ytm(["help", cmd], 10_000)
    assert.equal(r.code, 0, `help ${cmd}: ${r.stdout}`)
    assert.match(r.stdout, new RegExp(`^Usage: ytm ${cmd}\\b`, "m"), `help ${cmd}`)
    assert.ok(!r.stdout.includes("ytm                         open the player"), `help ${cmd} isn't the whole usage`)
  }
  const queue = ytm(["help", "queue"]).stdout
  for (const sub of ["queue list", "queue add", "queue next", "queue rm", "queue mv", "queue jump", "queue clear", "undo"]) assert.match(queue, new RegExp(`^Usage: ytm ${sub}\\b`, "m"), sub)
  assert.match(ytm(["help", "doctor"]).stdout, /--fix[\s\S]*--json/)
  assert.match(ytm(["doctor", "--help"]).stdout, /^Usage: ytm doctor/)
  assert.match(ytm(["help", "arcade"]).stdout, /^Usage: ytm arcade calibrate/m)
  assert.equal(ytm(["help", "nosuch"]).code, 2)
})

test("M9: doctor speaks one language (English), its text and --json, whatever the UI's", () => {
  const r = spawnSync(YTM, ["doctor", "--json"], { env: { ...process.env, YTM_LANG: "es" }, encoding: "utf8", timeout: 60_000 })
  const d = JSON.parse(r.stdout) as { checks: { name: string; detail?: string }[] }
  const terminal = d.checks.find((c) => c.name === "terminal")
  assert.ok(terminal, JSON.stringify(d.checks.map((c) => c.name)))
  assert.doesNotMatch(r.stdout, /sin terminal|Texto más grande|Mayús|Preferencias/)
  assert.match(JSON.stringify(terminal), /no terminal \(agent mode\)/)
})

test("M10: Ctrl+D at doctor's repair prompt is a no, not a stack trace", { skip: process.platform !== "linux" && "util-linux script" }, async () => {
  // A finding to ask about: the pidfile of a daemon that's gone, in a runtime dir of its own.
  const run = mkdtempSync(join(tmpdir(), "ytm-doc-"))
  dirs.push(run)
  writeFileSync(join(run, "ytm.pid"), "999999\n")
  const [pty, args] = ptyCommand(`stty cols 120 rows 30; exec node ${join(ROOT, "src", "main.ts")} doctor`)
  child = spawn(pty, args, { env: { ...process.env, YTM_RUNTIME_DIR: run, YTM_LANG: "es" }, stdio: ["pipe", "pipe", "pipe"] })
  const chunks: Buffer[] = []
  child.stdout!.on("data", (d: Buffer) => chunks.push(d))
  child.stderr!.on("data", (d: Buffer) => chunks.push(d))
  const out = () => Buffer.concat(chunks).toString("utf8")
  const exited = new Promise<number | null>((r) => child!.once("exit", (code) => r(code)))
  await waitFor(() => out().includes("[y/N]"), 60_000, "the repair prompt")
  child.stdin!.write("\x04")
  const code = await Promise.race([exited, sleep(15_000).then(() => "hung")])
  assert.doesNotMatch(out(), /AbortError|at .*readline/)
  assert.equal(code, 0, out())
  assert.match(out(), /pidfile for a daemon that's gone/)
})

test("M13: view, panel and viz with no player open say so and exit 1", async () => {
  const c = await Client.connect()
  await c.call("status")
  c.close()
  for (const args of [["view", "library"], ["panel", "visualizer", "off"], ["viz", "scope"]]) {
    const r = ytm(args)
    assert.equal(r.code, 1, `${args.join(" ")}: ${r.stdout}`)
    assert.equal(r.stdout, "")
    assert.match(r.stderr, /No player is open: run ytm to open one/)
  }
  const j = JSON.parse(ytm(["viz", "scope", "--json"]).stdout)
  assert.equal(j.data.error, "no-player")
  // The fault messages say "then ytm retry": that one works with no player (the daemon's retry).
  const retry = ytm(["retry"])
  assert.equal(retry.code, 0, retry.stderr)
  assert.match(retry.stdout, /^(Nothing playing|Playing|Loading|Paused)/m)
})

test("H2: with mpv missing, `ytm play` fails with the fix and `ytm now` says it first", async () => {
  // A daemon of its own whose PATH has node and ffmpeg but no mpv.
  const run = mkdtempSync(join(tmpdir(), "ytm-nompv-"))
  const bin = join(run, "bin")
  dirs.push(run)
  mkdirSync(bin)
  const { findExecutable } = await import("../src/doctor.ts")
  symlinkSync(findExecutable("ffmpeg")!, join(bin, "ffmpeg"))
  symlinkSync(process.execPath, join(bin, "node"))
  const e = { ...process.env, YTM_RUNTIME_DIR: run, PATH: bin, YTM_PATH_ONLY: "1" }
  const cmd = (...args: string[]) => spawnSync(process.execPath, [join(ROOT, "src", "main.ts"), ...args], { env: e, encoding: "utf8", timeout: 60_000 })
  const play = cmd("play", "get lucky")
  assert.equal(play.status, 1, play.stdout + play.stderr)
  assert.doesNotMatch(play.stdout, /Playing/)
  assert.match(play.stderr, /No sound: mpv \(the player\) is missing\. ytm doctor --fix installs it/)
  const now = cmd("now")
  assert.equal(now.status, 0)
  assert.match(now.stdout.split("\n")[0]!, /^No sound: mpv \(the player\) is missing/)
  assert.match(now.stdout, /^Stopped: Get Lucky/m)
  const j = JSON.parse(cmd("play", "get lucky", "--json").stdout)
  assert.equal(j.data.error, "fault-mpv")
})

test("H2: no sound device (the fault comes once mpv tries): `ytm play` fails with its fix", async () => {
  const { ACTIONS } = await import("../src/actions/registry.ts")
  const play = ACTIONS.find((a) => a.id === "play")!
  let polls = 0
  const track = { id: "x1", title: "Song", artists: "Artist", album: "", duration: 100, thumb: "", year: "" }
  const call = async (method: string) => {
    if (method === "play") return { track, when: "now", queued: 1, index: 0, position: 1 }
    // Loading, then the audio fault (mpv's end-file error).
    polls++
    return polls < 3 ? { track, loading: true, playing: false, fault: null } : { track, loading: false, playing: false, fault: "audio" }
  }
  await assert.rejects(play.run({ call, source: "user", via: "cli" }, { query: "song" }), /No sound: no audio device found\. Check that PipeWire or PulseAudio is running, then ytm retry/)
  // The TUI shows faults as a state: no wait there.
  polls = 0
  await play.run({ call, source: "user", via: "tui" }, { query: "song" })
  assert.equal(polls, 0)
})

test("Now Playing H3: agents can't change Arcade's keys without userAsked, nor at all with DJ off", async () => {
  const { loadArcade } = await import("../src/arcade/store.ts")
  const before = loadArcade().keys
  const unasked = ytm(["arcade", "keys", "wasd", "--agent", "--json"])
  assert.equal(unasked.code, 1)
  assert.equal(JSON.parse(unasked.stdout).data.error, "user-asked-required")
  assert.equal(loadArcade().keys, before, "nothing written")
  assert.equal(ytm(["dj", "off"]).code, 0)
  try {
    const off = ytm(["arcade", "keys", "hjkl", "--agent", "--user-asked", "--json"])
    assert.equal(JSON.parse(off.stdout).data.error, "dj-off")
    assert.equal(loadArcade().keys, before, "nothing written")
  } finally {
    ytm(["dj", "on"])
  }
  // Asked by the user, it goes through; the user's own CLI always does.
  assert.equal(ytm(["arcade", "keys", "hjkl", "--agent", "--user-asked"]).code, 0)
  assert.equal(loadArcade().keys, "hjkl")
  assert.equal(ytm(["arcade", "keys", before]).code, 0)
  assert.equal(loadArcade().keys, before)
})

test("flows M3: library paging ends: `next` is null at the end, and total is what can be read", async () => {
  const { ACTIONS } = await import("../src/actions/registry.ts")
  const library = ACTIONS.find((a) => a.id === "library")!
  // YouTube says "200" liked songs but hands out 185.
  const all = Array.from({ length: 185 }, (_, i) => ({ id: `v${i}`, title: `Song ${i}`, artists: "A", album: "", duration: 100, thumb: "", year: "" }))
  const call = async (method: string, p: Record<string, unknown> = {}) => (method === "playlist" ? { name: "Liked", count: "200", tracks: all.slice(0, Number(p.limit)) } : null)
  const run = (offset: number, limit: number) => library.run({ call, source: "agent", via: "mcp" }, { what: "likes", offset, limit }) as Promise<{ total: number; next: number | null; items: unknown[] }>
  const whole = await run(0, 200)
  assert.deepEqual([whole.items.length, whole.total, whole.next], [185, 185, null])
  const past = await run(195, 10)
  assert.deepEqual([past.items.length, past.next], [0, null])
  // An agent following `next` from the start reads 185 songs and stops.
  let offset: number | null = 0
  let read = 0
  for (let pages = 0; offset !== null; pages++) {
    assert.ok(pages < 10, "it ends")
    const p = await run(offset, 50)
    read += p.items.length
    offset = p.next
  }
  assert.equal(read, 185)
})

test("harness: with YTM_VOLUME set, `ytm theme` saves what it says it saved", async () => {
  const config = mkdtempSync(join(tmpdir(), "ytm-theme-"))
  dirs.push(config)
  const e: NodeJS.ProcessEnv = { ...process.env, XDG_CONFIG_HOME: config, YTM_VOLUME: "0" }
  delete e.YTM_STATE
  const r = spawnSync(YTM, ["theme", "cyan", "--bg", "deepBlue"], { env: e, encoding: "utf8", timeout: 60_000 })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /Theme saved/)
  const { readFileSync } = await import("node:fs")
  const saved = JSON.parse(readFileSync(join(config, "ytm", "state.json"), "utf8")) as { ui: { accent: unknown; bg: unknown } }
  const { colorOf } = await import("../src/ui/settings.ts")
  assert.equal(saved.ui.accent, colorOf("cyan", "accent"))
  assert.equal(saved.ui.bg, colorOf("deepBlue", "bg"))
})

test("lows in the same code: a queued playlist says how many songs (flows L9); 1 track, not 1 tracks (Now Playing L13)", async () => {
  const { ACTIONS } = await import("../src/actions/registry.ts")
  const of = (id: string) => ACTIONS.find((a) => a.id === id)!.format!
  const track = { id: "a", title: "Harder, Better, Faster, Stronger", artists: "Daft Punk", duration: 224 }
  assert.equal(of("play")({ when: "queue", queued: 6, track }, {}), "Queued: 6 songs, from Harder, Better, Faster, Stronger · Daft Punk  3:44")
  assert.equal(of("play")({ when: "queue", queued: 1, track }, {}), "Queued: Harder, Better, Faster, Stronger · Daft Punk  3:44")
  assert.match(of("mood.set")({ mood: "coding", when: "next", added: 1, tracks: [] }, {}), /^Mood coding: 1 track up next$/)
})
