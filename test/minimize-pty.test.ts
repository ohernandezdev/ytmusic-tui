/**
 * QA r3 flows H4 / first run M1: minimizing (q q) in a real terminal prints "ytm keeps playing…"
 * after the alternate screen closes and turns focus reporting off (?1004l): tui's exit() ended the
 * process before either, and the message was read after the connection had closed (empty). The
 * player runs in a pseudo-terminal (`script`), offline (test/offline.ts), its bytes recorded.
 */
import assert from "node:assert/strict"
import { type ChildProcess, spawn } from "node:child_process"
import { join } from "node:path"
import { after, test } from "node:test"
import { offline } from "./offline.ts"
import { ptyCommand, ROOT, sleep, waitFor } from "./helpers.ts"

const env = await offline("minimize")
const { Client } = await import("../src/client.ts")
let tui: ChildProcess | null = null
after(async () => {
  tui?.kill("SIGKILL")
  await env.cleanup()
})

/** The player in a 100×30 pty; its output, and a way to type. */
function player(): { out: () => string; type: (s: string) => void; exited: Promise<number | null> } {
  const [pty, args] = ptyCommand(`stty cols 100 rows 30; exec node ${join(ROOT, "src", "main.ts")}`)
  tui = spawn(pty, args, { env: process.env, stdio: ["pipe", "pipe", "ignore"] })
  const chunks: Buffer[] = []
  tui.stdout!.on("data", (d: Buffer) => chunks.push(d))
  const out = () => Buffer.concat(chunks).toString("utf8")
  const exited = new Promise<number | null>((r) => tui!.once("exit", (code) => r(code)))
  return { out, type: (s) => tui!.stdin!.write(s), exited }
}

test("q q: the shell gets back focus reporting off and the line that says the music keeps playing", { skip: process.platform !== "linux" && "util-linux script" }, async () => {
  const c = await Client.connect()
  await c.call("play", { query: "get lucky", when: "now" })
  await waitFor(async () => (await c.call("status")).playing === true, 20_000, "playing")
  const p = player()
  // The player drew the playing song.
  await waitFor(() => p.out().includes("Get Lucky"), 20_000, "the player on screen")
  await sleep(500)
  p.type("q")
  await sleep(300)
  p.type("q")
  const code = await Promise.race([p.exited, sleep(10_000).then(() => "hung")])
  assert.equal(code, 0, "the player exited by itself")
  const out = p.out()
  const left = out.lastIndexOf("\x1b[?1049l")
  assert.ok(left >= 0, "the alternate screen closed")
  const after = out.slice(left)
  assert.ok(after.includes("\x1b[?1004l"), `focus reporting off after the UI: ${JSON.stringify(after)}`)
  assert.match(after, /ytm keeps playing · ytm to come back · ytm stop to stop it/)
  assert.equal((await c.call("status")).playing, true, "the music still plays")
  c.close()
})
