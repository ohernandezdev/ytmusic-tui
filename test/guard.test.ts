/**
 * QA r3 motion L4: the tests never reach the owner's account or files. Every test process runs on
 * roots of its own (test/guard.ts), and a process pointed back at his config, state, cache or
 * runtime dir stops before it reads anything there (src/paths.ts guardRoot, exit 70).
 */
import { GUARD_ROOT, realRoots } from "./guard.ts"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { delimiter, join } from "node:path"
import { test } from "node:test"
import { ROOT, YTM } from "./helpers.ts"

const forbidden = () => process.env.YTM_TEST_FORBID!.split(delimiter)

test("the real roots are named: config, state, cache and the runtime dir", () => {
  const roots = forbidden()
  for (const dir of [join(homedir(), ".config", "ytm"), join(homedir(), ".local", "state", "ytm"), join(homedir(), ".cache", "ytm")]) assert.ok(roots.includes(dir), dir)
  const env = { XDG_RUNTIME_DIR: "/run/user/1000", XDG_CONFIG_HOME: "/x/conf" }
  const r = realRoots(env, "/home/u")
  assert.ok(r.includes("/run/user/1000") && r.includes("/x/conf/ytm") && r.includes("/home/u/.config/ytm"), r.join(" "))
})

test("a test process's ytm paths are its own", async () => {
  const { configDir, cookiesPath } = await import("../src/config.ts")
  const { cacheDir, runtimeDir, stateDir, ipcDir } = await import("../src/paths.ts")
  for (const dir of [configDir(), cookiesPath(), stateDir(), runtimeDir(), cacheDir(), ipcDir("ytm-1.sock")]) {
    assert.ok(!forbidden().some((r) => dir === r || dir.startsWith(r + "/")), `${dir} is a real root`)
  }
  assert.ok(configDir().startsWith(GUARD_ROOT), configDir())
})

// Each of these would reach the owner's files or daemon without the guard: they must stop first
// (exit 70). Should the guard ever break, the worst each does is read (no write, no account call).
const node = (code: string) => [process.execPath, ["--input-type=module", "-e", code]] as const
const pointedBack: [string, Record<string, string | undefined>, readonly [string, readonly string[]]][] = [
  ["his config (cookies)", { XDG_CONFIG_HOME: join(homedir(), ".config") }, node(`const c = await import(${JSON.stringify(join(ROOT, "src", "config.ts"))}); c.hasCookies()`)],
  ["his state", { XDG_STATE_HOME: join(homedir(), ".local", "state") }, node(`const p = await import(${JSON.stringify(join(ROOT, "src", "paths.ts"))}); p.stateDir()`)],
  ["his cache", { XDG_CACHE_HOME: join(homedir(), ".cache") }, node(`const p = await import(${JSON.stringify(join(ROOT, "src", "paths.ts"))}); p.cacheDir()`)],
  ["his runtime dir (his daemon)", { YTM_RUNTIME_DIR: undefined }, [YTM, ["now", "--json"]]],
]
for (const [what, change, [file, args]] of pointedBack) {
  test(`a process pointed at ${what} stops before reading it`, () => {
    const env: Record<string, string | undefined> = { ...process.env, ...change }
    for (const [k, v] of Object.entries(change)) if (v === undefined) delete env[k]
    const r = spawnSync(file, args, { env: env as NodeJS.ProcessEnv, encoding: "utf8", timeout: 30_000 })
    assert.equal(r.status, 70, r.stdout + r.stderr)
    assert.match(r.stderr, /ytm test isolation: .* is inside the user's own/)
  })
}

test("npm test loads the guard into every test process; a test without it stops", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> }
  assert.match(pkg.scripts.test!, /--import \.\/test\/guard\.ts/)
  const env: Record<string, string | undefined> = { ...process.env, NODE_TEST_CONTEXT: "child-v8" }
  delete env.YTM_TEST_FORBID
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", `const p = await import(${JSON.stringify(join(ROOT, "src", "paths.ts"))}); p.stateDir()`], { env: env as NodeJS.ProcessEnv, encoding: "utf8", timeout: 30_000 })
  assert.equal(r.status, 70, r.stdout + r.stderr)
  assert.match(r.stderr, /didn't load test\/guard\.ts/)
})
