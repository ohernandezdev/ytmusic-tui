/**
 * `ytm doctor` repairs (src/repair.ts): orphan sockets and pidfiles go, an extra daemon on the
 * runtime dir is found by its argv and stopped, a daemon from another checkout is named, cookies
 * that don't work offer a new sign-in; `ytm help <cmd>` answers at once with the real flags, and
 * without a terminal doctor says "no terminal (agent mode)".
 */
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { sleep, waitFor, YTM } from "./helpers.ts"

const root = mkdtempSync(join(tmpdir(), "ytm-repair-"))
after(() => rmSync(root, { recursive: true, force: true }))

/** A pid that's surely gone. */
function deadPid(): number {
  const p = spawnSync("sh", ["-c", "echo $$"], { encoding: "utf8" })
  return Number(p.stdout.trim())
}

test("orphans: a dead daemon's pidfile and socket, and a dead mpv's socket, are found and removed", async () => {
  const { orphans } = await import("../src/repair.ts")
  const dir = join(root, "orphans")
  mkdirSync(dir)
  const pid = deadPid()
  writeFileSync(join(dir, "ytm.pid"), String(pid))
  // A real socket file left by a killed listener.
  const listener = spawn(process.execPath, ["-e", `require("net").createServer().listen(${JSON.stringify(join(dir, "ytm.sock"))}, () => console.log("up"))`], { stdio: ["ignore", "pipe", "ignore"] })
  await new Promise<void>((r) => listener.stdout!.once("data", () => r()))
  listener.kill("SIGKILL")
  await sleep(200)
  writeFileSync(join(dir, `ytm-${pid}.sock`), "")
  writeFileSync(join(dir, `ytm-${process.pid}.sock`), "")
  const found = orphans(dir, dir)
  assert.equal(found.length, 3, found.map((f) => f.text).join("\n"))
  for (const f of found) await f.apply!()
  assert.deepEqual(readdirSync(dir).sort(), [`ytm-${process.pid}.sock`], "only the live process's socket stays")
})

test("daemons: one from another checkout on the runtime dir is found by its argv; an extra one is stopped", async () => {
  const { daemons, daemonFindings } = await import("../src/repair.ts")
  const dir = join(root, "run")
  mkdirSync(dir)
  const fake = join(root, "other-checkout", "src")
  mkdirSync(fake, { recursive: true })
  writeFileSync(join(fake, "main.ts"), "setInterval(() => {}, 1000)\n")
  const proc = spawn(process.execPath, [join(fake, "main.ts"), "daemon"], { env: { ...process.env, YTM_RUNTIME_DIR: dir }, stdio: "ignore" })
  try {
    await waitFor(async () => daemons().some((d) => d.pid === proc.pid), 5000, "the fake daemon seen")
    const seen = daemons().find((d) => d.pid === proc.pid)!
    assert.equal(seen.root, join(root, "other-checkout"))
    assert.equal(seen.runtime, dir)
    // The pidfile names it: a warning, nothing stopped.
    writeFileSync(join(dir, "ytm.pid"), String(proc.pid))
    const named = daemonFindings(dir)
    assert.equal(named[0]?.id, "foreign-daemon")
    assert.equal(named[0]?.apply, undefined)
    assert.match(named[0]!.text, /another checkout/)
    // The pidfile names another: it's an extra, and --fix stops it.
    writeFileSync(join(dir, "ytm.pid"), String(process.pid))
    const extra = daemonFindings(dir)
    assert.equal(extra[0]?.id, "extra-daemon")
    await extra[0]!.apply!()
    await waitFor(async () => proc.exitCode !== null || proc.signalCode !== null, 5000, "the extra daemon stopped")
  } finally {
    proc.kill("SIGKILL")
  }
})

test("cookies that don't work: plain words and a new sign-in with the last browser", async () => {
  const config = join(root, "config")
  mkdirSync(join(config, "ytm"), { recursive: true })
  writeFileSync(join(config, "ytm", "cookies.txt"), "# Netscape HTTP Cookie File\n")
  const saved = process.env.XDG_CONFIG_HOME
  process.env.XDG_CONFIG_HOME = config
  try {
    const { cookieFinding } = await import("../src/repair.ts")
    let relogged = false
    const f = await cookieFinding(
      () => Promise.reject(new Error("Request failed with status code 401")),
      () => Promise.resolve(206),
      "firefox",
      async () => {
        relogged = true
      },
    )
    assert.ok(f)
    assert.match(f.text, /not signed in \(401\)/)
    assert.equal(f.fix, "sign in again: ytm login --browser firefox")
    await f.apply!()
    assert.equal(relogged, true)
    const stream = await cookieFinding(() => Promise.resolve("Name"), () => Promise.resolve(403), "chrome", async () => undefined)
    assert.match(stream!.text, /refuses the stream with them \(403\)/)
    assert.equal(await cookieFinding(() => Promise.resolve("Name"), () => Promise.resolve(206), "chrome", async () => undefined), null)
  } finally {
    if (saved === undefined) delete process.env.XDG_CONFIG_HOME
    else process.env.XDG_CONFIG_HOME = saved
  }
})

test("ytm help <cmd> and ytm <cmd> --help: at once, the real flags, no daemon", () => {
  const run = join(root, "help-run")
  mkdirSync(run)
  const env = { ...process.env, YTM_RUNTIME_DIR: run }
  for (const argv of [["help", "play"], ["play", "--help"]]) {
    const t0 = Date.now()
    const r = spawnSync(process.execPath, [YTM, ...argv], { env, encoding: "utf8", timeout: 10_000 })
    assert.ok(Date.now() - t0 < 3000, `${argv.join(" ")} took ${Date.now() - t0} ms`)
    assert.equal(r.status, 0, r.stderr)
    for (const flag of ["--id", "--playlist", "--next|--queue", "--user-asked", "--reason"]) assert.ok(r.stdout.includes(flag), `${argv.join(" ")}: ${flag}\n${r.stdout}`)
  }
  assert.equal(existsSync(join(run, "ytm.sock")), false, "no daemon started")
})

test("doctor without a terminal says so (agent mode)", () => {
  const dir = mkdtempSync(join(root, "doc-"))
  const env = { ...process.env, YTM_RUNTIME_DIR: join(dir, "run"), XDG_CONFIG_HOME: join(dir, "config"), XDG_STATE_HOME: join(dir, "state"), XDG_CACHE_HOME: join(dir, "cache"), YTM_LANG: "en" }
  const r = spawnSync(process.execPath, [YTM, "doctor", "--json"], { env, encoding: "utf8", timeout: 60_000 })
  const out = JSON.parse(r.stdout)
  const term = out.checks.find((c: { name: string }) => c.name === "terminal")
  assert.equal(term.detail, "no terminal (agent mode)")
  assert.ok(Array.isArray(out.findings))
})
