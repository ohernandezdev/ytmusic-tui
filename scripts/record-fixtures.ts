/**
 * `npm run fixtures:record`: records what `npm test` asks of the network, to replay it offline.
 * Runs the deterministic suite with YTM_FIXTURES=record (network on, signed out, the demo account,
 * the local test songs: test/helpers.ts) into a fresh test/fixtures/http, then replays it once with
 * the network blocked when bwrap is there, and lists any request the replay missed.
 */
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { gunzipSync } from "node:zlib"
import { loadPatterns } from "./audit-public.ts"
import { FIXTURES } from "../test/helpers.ts"

const root = join(import.meta.dirname, "..")
const misses = join(FIXTURES, "..", "misses.log")
const tests = readdirSync(join(root, "test")).filter((f) => f.endsWith(".test.ts")).map((f) => join("test", f))
const run = (mode: string, offline: boolean) => {
  rmSync(misses, { force: true })
  const node = [process.execPath, "--test", "--import", "./test/guard.ts", "--test-concurrency=1", ...tests]
  const command = offline ? ["bwrap", "--dev-bind", "/", "/", "--unshare-net", "--", ...node] : node
  return spawnSync(command[0]!, command.slice(1), { cwd: root, stdio: "inherit", env: { ...process.env, YTM_FIXTURES: mode } }).status ?? 1
}

const old = `${FIXTURES}.old`
rmSync(old, { recursive: true, force: true })
if (existsSync(FIXTURES)) renameSync(FIXTURES, old)
const recorded = run("record", false)
const files = existsSync(FIXTURES) ? readdirSync(FIXTURES).filter((f) => f.endsWith(".gz")) : []
const mb = files.reduce((s, f) => s + statSync(join(FIXTURES, f)).size, 0) / 1024 / 1024
process.stdout.write(`\nrecorded ${files.length} responses, ${mb.toFixed(1)} MB (the suite exited ${recorded})\n`)
if (!files.length) {
  // Nothing recorded (no network?): the last recordings stay.
  rmSync(FIXTURES, { recursive: true, force: true })
  if (existsSync(old)) renameSync(old, FIXTURES)
  process.stdout.write("nothing was recorded: the previous recordings are kept\n")
  process.exit(1)
}
// A test that failed while recording still recorded what it asked: the replay below says more.
rmSync(old, { recursive: true, force: true })

// The recordings are gzipped: release:check's text scan can't read them. Their text, here: what only
// an account's answer holds (refused while recording too), and the private list's patterns (hits
// named by number, never the text: a public credit can match a private word; look before ignoring).
const ACCOUNT = /"accountName"|"accountItem"|activeAccountHeaderRenderer|SAPISID|__Secure-3PSID|[A-Za-z0-9._%+-]+@(gmail|googlemail|hotmail|outlook)\./i
const list = process.env.YTM_AUDIT_PATTERNS || join(homedir(), ".local", "share", "ytm-public-release", "audit-patterns.txt")
const privatePatterns = existsSync(list) ? loadPatterns(list) : []
const flagged: string[] = []
for (const f of readdirSync(FIXTURES).filter((n) => n.endsWith(".gz"))) {
  const text = gunzipSync(readFileSync(join(FIXTURES, f))).toString("utf8") + readFileSync(join(FIXTURES, f.replace(/\.gz$/, ".json")), "utf8")
  if (ACCOUNT.test(text)) flagged.push(`${f}: account data`)
  privatePatterns.forEach((p, i) => {
    if (p.test(text)) flagged.push(`${f}: private pattern #${i + 1}`)
  })
}
process.stdout.write(`scanned the recordings' text: ${flagged.length ? flagged.join("\n") : "nothing account-shaped or on the private list"}\n`)
if (flagged.some((f) => f.endsWith("account data"))) process.exit(1)
const bwrap = spawnSync("bwrap", ["--version"]).status === 0
const replayed = run("replay", bwrap)
const missed = existsSync(misses) ? readFileSync(misses, "utf8").trim().split("\n").filter(Boolean) : []
process.stdout.write(`replay${bwrap ? " (network blocked)" : ""}: exited ${replayed}, ${missed.length} requests without a recording\n${missed.slice(0, 20).join("\n")}\n`)
process.exit(replayed === 0 && missed.length === 0 ? 0 : 1)
