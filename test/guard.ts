/**
 * Loaded first by every test file (test/helpers.ts and test/offline.ts import it; the static test
 * checks that each test file does): the owner's own ytm is off limits to the tests.
 *
 * - Every test process, and everything it starts, gets a config, state, cache and runtime root of
 *   its own: no cookies (signed out unless a test uses the demo account), no state.json, no daemon.
 *   `npm run test:live` (YTM_LIVE=1) alone gets a copy of the account's cookies there.
 * - `YTM_TEST_FORBID` names the real roots (his config, state, cache and runtime dirs, from the
 *   environment the tests started in and from the home directory's defaults): src/paths.ts stops any
 *   process that resolves a ytm path inside one (exit 70, before it reads or writes there), so a test
 *   that points a variable back at them fails instead of liking a song on his account or finding his
 *   daemon.
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { delimiter, join, resolve } from "node:path"

/** The roots a test must never reach, from an environment and the home directory's defaults. */
export function realRoots(env: NodeJS.ProcessEnv, home = homedir()): string[] {
  const uid = process.getuid?.() ?? "user"
  const roots = [
    join(env.XDG_CONFIG_HOME || join(home, ".config"), "ytm"),
    join(home, ".config", "ytm"),
    join(env.XDG_STATE_HOME || join(home, ".local", "state"), "ytm"),
    join(home, ".local", "state", "ytm"),
    join(env.XDG_CACHE_HOME || join(home, ".cache"), "ytm"),
    join(home, ".cache", "ytm"),
    // The runtime dir holds his daemon's socket and his mpv's (ytm-<pid>.sock beside it): all of it.
    ...(env.XDG_RUNTIME_DIR ? [env.XDG_RUNTIME_DIR] : []),
    ...(env.YTM_RUNTIME_DIR ? [env.YTM_RUNTIME_DIR] : []),
    join(tmpdir(), `ytm-${uid}`),
    join("/tmp", `ytm-${uid}`),
  ]
  return [...new Set(roots.map((r) => resolve(r)))]
}

/** Inherited by what the tests start: set once, from the environment the test run began in. */
if (!process.env.YTM_TEST_FORBID) process.env.YTM_TEST_FORBID = realRoots(process.env).join(delimiter)

// npm run test:live (YTM_LIVE=1) signs in: with a copy of the account's cookies in the test's own
// config (the way yt-dlp gets one), read once from the config the run started with.
const liveCookies = process.env.YTM_LIVE === "1" ? join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "ytm", "cookies.txt") : null

const root = mkdtempSync(join(tmpdir(), "ytm-guard-"))
for (const [name, dir] of [
  ["XDG_CONFIG_HOME", "config"],
  ["XDG_STATE_HOME", "state"],
  ["XDG_CACHE_HOME", "cache"],
  ["YTM_RUNTIME_DIR", "run"],
] as const) {
  mkdirSync(join(root, dir), { recursive: true, mode: 0o700 })
  process.env[name] = join(root, dir)
}
if (liveCookies && existsSync(liveCookies)) {
  mkdirSync(join(root, "config", "ytm"), { recursive: true, mode: 0o700 })
  copyFileSync(liveCookies, join(root, "config", "ytm", "cookies.txt"))
  chmodSync(join(root, "config", "ytm", "cookies.txt"), 0o600)
}
// A settings file named outside the roots (an owner's YTM_STATE) is not the tests' either.
delete process.env.YTM_STATE
process.on("exit", () => rmSync(root, { recursive: true, force: true }))

export const GUARD_ROOT = root
