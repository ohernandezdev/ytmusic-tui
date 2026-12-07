/**
 * Keyboard media keys, end to end against the real session bus and a real daemon (demo mode,
 * volume 0, songs from a local HTTP server): the daemon is an MPRIS2 player, and `busctl` (what
 * GNOME and KDE send for a media key, as playerctl does) drives play/pause, next, previous, stop,
 * seek and the settings; Metadata, Position and PropertiesChanged say what the daemon does; a
 * media key is the user's (an agent doesn't resume a paused song on its own; Next changes the music, which
 * starts the agent lock, a pause doesn't: QA r2 Now Playing M2). Then mpv's own media keys (macOS and
 * Windows): a PLAYPAUSE key pressed in mpv toggles the daemon through the IPC binding.
 *
 * Skipped without a D-Bus session bus or busctl (SSH, CI containers).
 */
import assert from "node:assert/strict"
import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process"
import { createReadStream, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs"
import { createServer } from "node:http"
import { connect } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { isolate, sleep, waitFor } from "./helpers.ts"
import { ipcDir } from "../src/paths.ts"

const busctl = spawnSync("busctl", ["--version"]).status === 0
const skip = process.platform !== "linux" || !process.env.DBUS_SESSION_BUS_ADDRESS || !busctl ? "needs Linux, a D-Bus session bus and busctl" : false

const NAME = `org.mpris.MediaPlayer2.ytm.test${process.pid}`
const PATH = "/org/mpris/MediaPlayer2"
const PLAYER = "org.mpris.MediaPlayer2.Player"

const audio = mkdtempSync(join(tmpdir(), "ytm-keys-audio-"))
const song = join(audio, "song.webm")
let server: ReturnType<typeof createServer> | null = null
let monitor: ChildProcess | null = null
let signals = ""
let env: { cleanup: () => Promise<void> } | null = null

after(async () => {
  monitor?.kill("SIGKILL")
  await env?.cleanup()
  if (process.env.XDG_CACHE_HOME?.includes("ytm-keys-cache-")) rmSync(process.env.XDG_CACHE_HOME, { recursive: true, force: true })
  server?.close()
  rmSync(audio, { recursive: true, force: true })
})

/** A Player method over the session bus, as a desktop's media key sends it. */
function press(method: string, signature = "", ...args: string[]): void {
  execFileSync("busctl", ["--user", "call", NAME, PATH, PLAYER, method, ...(signature ? [signature, ...args] : [])], { encoding: "utf8", timeout: 5000 })
}
function prop(name: string, iface = PLAYER): any {
  return JSON.parse(execFileSync("busctl", ["--user", "--json=short", "get-property", NAME, PATH, iface, name], { encoding: "utf8", timeout: 5000 })).data
}
function setProp(name: string, signature: string, value: string): void {
  execFileSync("busctl", ["--user", "set-property", NAME, PATH, PLAYER, name, signature, value], { encoding: "utf8", timeout: 5000 })
}
function busNames(): string[] {
  const out = execFileSync("busctl", ["--user", "--json=short", "call", "org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "ListNames"], { encoding: "utf8" })
  return JSON.parse(out).data[0] as string[]
}

const track = (n: number, title: string, artists: string) => ({ id: `mediakey-${n}`, title, artists, album: "Test Album", duration: 300, thumb: "", year: "" })

test("media keys: MPRIS on the session bus drives the daemon as the user; mpv's keys too", { skip, timeout: 120_000 }, async () => {
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "anoisesrc=color=pink:amplitude=0.25:duration=300", "-c:a", "libopus", "-b:a", "96k", song])
  const cover = join(audio, "cover.png")
  execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x39ff6a:s=64x64", "-frames:v", "1", cover])
  const size = statSync(song).size
  server = createServer((req, res) => {
    if (req.url === "/cover.png") {
      res.writeHead(200, { "Content-Type": "image/png" })
      return void createReadStream(cover).pipe(res)
    }
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "")
    const start = m ? Number(m[1]) : 0
    const end = m && m[2] ? Number(m[2]) : size - 1
    res.writeHead(m ? 206 : 200, { "Content-Type": "audio/webm", "Content-Length": end - start + 1, "Accept-Ranges": "bytes", ...(m ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}) })
    createReadStream(song, { start, end }).pipe(res)
  })
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r))
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  process.env.YTM_TEST_STREAM_URL = `${base}/song.webm`
  // The cover cache of its own (MPRIS' artUrl points into it).
  process.env.XDG_CACHE_HOME = mkdtempSync(join(tmpdir(), "ytm-keys-cache-"))
  process.env.YTM_DEMO = "1"
  // Tests keep media keys off unless asked (the owner's desktop must not see test daemons).
  process.env.YTM_MEDIA_KEYS = "1"
  process.env.YTM_MPRIS_NAME = NAME
  env = isolate("mediakeys")
  const { Client } = await import("../src/client.ts")
  const c = await Client.connect(true)

  await waitFor(() => busNames().includes(NAME), 10_000, `${NAME} on the session bus`)
  assert.equal(prop("Identity", "org.mpris.MediaPlayer2"), "ytm")
  assert.equal(prop("CanQuit", "org.mpris.MediaPlayer2"), true)
  assert.equal(prop("PlaybackStatus"), "Stopped")
  monitor = spawn("gdbus", ["monitor", "--session", "--dest", NAME], { stdio: ["ignore", "pipe", "ignore"] })
  monitor.stdout!.on("data", (d: Buffer) => (signals += d.toString()))
  await sleep(300)

  const playing = async (id: string) =>
    waitFor(async () => {
      const st = await c.call("status")
      const pos = (await c.call("debug.mpv", { property: "time-pos" }).catch(() => 0)) as number
      // Not loading: right after a skip, mpv's time-pos still describes the old file.
      return st.track?.id === id && !st.paused && !st.loading && typeof pos === "number" && pos > 0
    }, 15_000, `${id} playing`, 50)

  await c.call("play", { tracks: [{ ...track(1, "Song One", "Artist A, Artist B"), thumb: `${base}/cover.png` }, track(2, "Song Two", "Artist C"), track(3, "Song Three", "Artist D")] })
  await playing("mediakey-1")
  await waitFor(() => prop("PlaybackStatus") === "Playing", 5000, "PlaybackStatus Playing")
  const meta = prop("Metadata")
  assert.equal(meta["xesam:title"].data, "Song One")
  assert.deepEqual(meta["xesam:artist"].data, ["Artist A", "Artist B"])
  assert.equal(meta["xesam:album"].data, "Test Album")
  assert.equal(meta["mpris:length"].data, 300_000_000)
  assert.equal(meta["mpris:trackid"].data, `${PATH}/ytm/track/${Buffer.from("mediakey-1").toString("hex")}`)
  assert.equal(meta["xesam:url"].data, "https://music.youtube.com/watch?v=mediakey-1")
  // mpv's own title (macOS' Now Playing, Windows' overlay): the song, not the stream's file name.
  assert.equal(await c.call("debug.mpv", { property: "media-title" }), "Song One — Artist A, Artist B")
  // The cover, from the art cache, once downloaded.
  const art = (await waitFor(() => prop("Metadata")["mpris:artUrl"]?.data as string | undefined, 5000, "mpris:artUrl"))!
  assert.ok(art.startsWith(`file://${process.env.XDG_CACHE_HOME}/ytm/art/`), art)
  assert.ok(statSync(art.slice("file://".length)).size > 0, "the cover file exists")
  assert.equal(prop("CanGoNext"), true)
  assert.equal(prop("Volume"), 0, "volume 0 (tests)")

  // A media key is the user's. QA r3 motion M11 / r2 Now Playing M2: only changing the music locks
  // agents out for 20 min; a pause doesn't, but an agent can't resume what the user paused.
  await c.call("debug.advance", { ms: 21 * 60_000 })
  press("PlayPause")
  await waitFor(async () => (await c.call("status")).paused === true, 5000, "paused by PlayPause")
  assert.equal(prop("PlaybackStatus"), "Paused")
  await assert.rejects(c.call("resume", { source: "agent" }), /only when the user asked/, "the user paused: an agent doesn't resume on its own")
  const added = await c.call("queue.add", { tracks: [track(9, "Agent pick", "X")], source: "agent", reason: "focus music" })
  assert.equal(added.queued, 1, "a pause doesn't lock the agent out")
  await c.call("queue.undo")

  press("PlayPause")
  await waitFor(async () => (await c.call("status")).paused === false, 5000, "playing again")
  assert.equal(prop("PlaybackStatus"), "Playing")

  press("Next")
  await playing("mediakey-2")
  await waitFor(() => prop("Metadata")["xesam:title"].data === "Song Two", 5000, "Metadata of Song Two")
  // Next changed the music: that starts the lock.
  await assert.rejects(c.call("queue.add", { tracks: [track(9, "Agent pick", "X")], source: "agent", reason: "focus music" }), (e: Error & { data?: { error?: string } }) => e.data?.error === "user-picked", "the Next key started the agent lock")
  press("Previous")
  await playing("mediakey-1")

  // Position, SetPosition and Seek (microseconds).
  press("SetPosition", "ox", `${PATH}/ytm/track/${Buffer.from("mediakey-1").toString("hex")}`, "30000000")
  await waitFor(async () => Math.abs((await c.call("status")).position - 30) < 2, 5000, "at 0:30")
  const pos = prop("Position")
  assert.ok(Math.abs(pos / 1e6 - 30) < 2, `Position ${pos}`)
  press("Seek", "x", "10000000")
  await waitFor(async () => Math.abs((await c.call("status")).position - 40) < 2, 5000, "at 0:40")

  press("Stop")
  await waitFor(() => prop("PlaybackStatus") === "Stopped", 5000, "Stopped")
  const stopped = await c.call("status")
  assert.equal(stopped.paused, true)
  assert.ok(stopped.position < 2, `stopped at ${stopped.position}`)
  press("Play")
  await waitFor(() => prop("PlaybackStatus") === "Playing", 5000, "Playing after Play")
  assert.equal((await c.call("status")).paused, false)

  setProp("Shuffle", "b", "true")
  setProp("LoopStatus", "s", "Playlist")
  const st = await c.call("status")
  assert.equal(st.shuffle, true)
  assert.equal(st.repeat, true)
  assert.equal(prop("LoopStatus"), "Playlist")

  // The desktop hears every change.
  await sleep(300)
  assert.match(signals, /PropertiesChanged \('org\.mpris\.MediaPlayer2\.Player', \{[^}]*'PlaybackStatus': <'Paused'>/)
  assert.match(signals, /'xesam:title': <'Song Two'>/)
  assert.match(signals, /Seeked \(int64 \d+/)

  // The setting: off drops the bus name, on brings it back.
  assert.deepEqual(await c.call("mediakeys", { on: false }), { mediaKeys: false, via: null })
  await waitFor(() => !busNames().includes(NAME), 5000, "the name released")
  assert.equal((await c.call("status")).mediaKeys, false)
  const on = await c.call("mediakeys", { on: true })
  assert.equal(on.via, NAME)
  await waitFor(() => busNames().includes(NAME), 5000, "the name back")

  // macOS / Windows path: mpv receives the key (here pressed over its IPC) and the daemon acts.
  const pid = readFileSync(join(process.env.YTM_RUNTIME_DIR!, "ytm.pid"), "utf8").trim()
  const mpvSocket = join(ipcDir(`ytm-${pid}.sock`), `ytm-${pid}.sock`)
  const keypress = (key: string) =>
    new Promise<void>((resolve, reject) => {
      const s = connect(mpvSocket)
      s.on("error", reject)
      s.on("connect", () => s.end(JSON.stringify({ command: ["keypress", key] }) + "\n", () => resolve()))
    })
  await keypress("PLAYPAUSE")
  await waitFor(async () => (await c.call("status")).paused === true, 5000, "paused by mpv's PLAYPAUSE")
  await keypress("PLAYPAUSE")
  await waitFor(async () => (await c.call("status")).paused === false, 5000, "playing by mpv's PLAYPAUSE")
  await keypress("NEXT")
  await waitFor(async () => (await c.call("status")).track?.id !== "mediakey-1", 5000, "next by mpv's NEXT")

  // Quit (CanQuit): the daemon stops.
  execFileSync("busctl", ["--user", "call", NAME, PATH, "org.mpris.MediaPlayer2", "Quit"], { timeout: 5000 })
  await waitFor(() => !busNames().includes(NAME), 5000, "gone after Quit")
  c.close()
})

test("D-Bus wire format: messages round-trip, with alignment, variants, dicts and int64", async () => {
  const { decodeMessage, encodeMessage, messageLength, socketOf, splitSignature } = await import("../src/dbus.ts")
  assert.deepEqual(splitSignature("sa{sv}as(ix)y"), ["s", "a{sv}", "as", "(ix)", "y"])
  const body = ["org.mpris.MediaPlayer2.Player", { PlaybackStatus: ["s", "Playing"], Volume: ["d", 0.5], Position: ["x", 12_345_678_901], CanSeek: ["b", true], Artists: ["as", ["A", "B"]] }, ["Metadata"]]
  const raw = encodeMessage({ type: 4, flags: 1, serial: 7, path: "/org/mpris/MediaPlayer2", interface: "org.freedesktop.DBus.Properties", member: "PropertiesChanged", signature: "sa{sv}as", body })
  assert.equal(messageLength(raw.subarray(0, raw.length - 1)), 0, "incomplete")
  assert.equal(messageLength(Buffer.concat([raw, Buffer.alloc(3)])), raw.length)
  const m = decodeMessage(raw)
  assert.equal(m.member, "PropertiesChanged")
  assert.equal(m.serial, 7)
  assert.equal(m.signature, "sa{sv}as")
  assert.equal(m.body[0], "org.mpris.MediaPlayer2.Player")
  assert.deepEqual(Object.fromEntries(m.body[1] as [string, unknown][]), { PlaybackStatus: "Playing", Volume: 0.5, Position: 12_345_678_901, CanSeek: true, Artists: ["A", "B"] })
  assert.deepEqual(m.body[2], ["Metadata"])
  assert.equal(socketOf("unix:path=/run/user/1000/bus"), "/run/user/1000/bus")
  assert.equal(socketOf("tcp:host=x;unix:abstract=/tmp/dbus-AbC,guid=1"), "\0/tmp/dbus-AbC")
  assert.equal(socketOf(""), null)
})

test("media keys: the same actions everywhere, off in tests unless asked", async () => {
  const { callOf, keyBindings, mediaKeysEnabled } = await import("../src/mediakeys.ts")
  const { metadataOf, trackPath } = await import("../src/mpris.ts")
  assert.deepEqual(callOf("playpause"), ["toggle", {}])
  assert.deepEqual(callOf("rewind"), ["seek", { seconds: -10, relative: true }])
  assert.equal(callOf("stop"), null, "stop is the caller's (pause at 0)")
  assert.deepEqual(keyBindings(true).find((b) => b[1] === "NEXT"), ["keybind", "NEXT", "script-message ytm-key next"])
  assert.ok(keyBindings(false).every((b) => b[2] === "ignore"))
  assert.equal(mediaKeysEnabled(undefined, {}), true)
  assert.equal(mediaKeysEnabled(false, {}), false)
  assert.equal(mediaKeysEnabled(true, { YTM_TEST_CLOCK: "1" }), false)
  assert.equal(mediaKeysEnabled(false, { YTM_MEDIA_KEYS: "1" }), true)
  assert.match(trackPath("a-b_c"), /^\/org\/mpris\/MediaPlayer2\/ytm\/track\/[0-9a-f]+$/)
  const meta = metadataOf({ id: "x", title: "T", artists: "A & B", album: "", duration: 0 }, "/c/a.img")
  assert.deepEqual(meta["xesam:artist"], ["as", ["A", "B"]])
  assert.equal(meta["mpris:length"], undefined)
  assert.equal(meta["xesam:album"], undefined)
  assert.deepEqual(meta["mpris:artUrl"], ["s", "file:///c/a.img"])
})
