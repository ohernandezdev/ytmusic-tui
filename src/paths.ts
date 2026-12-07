import { chmodSync, existsSync, mkdirSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { delimiter, join, resolve, sep } from "node:path"

/**
 * The longest path a Unix socket takes, in bytes: `sun_path` is 108 bytes on Linux and 104 on macOS
 * and the BSDs, with the terminating NUL. Longer paths fail to bind with an unclear error.
 */
export const SOCKET_PATH_MAX = process.platform === "linux" ? 107 : 103

/** Whether a Unix socket can live at `path`. */
export function socketFits(path: string, max = SOCKET_PATH_MAX): boolean {
  return Buffer.byteLength(path) <= max
}

/**
 * Tests (test/guard.ts) name the owner's real roots in `YTM_TEST_FORBID` (config, state, cache,
 * runtime): a path inside one stops the process (exit 70) before anything there is read or written,
 * so no test can sign in with his cookies, read his settings or reach his daemon and its mpv. Under
 * `node --test` without that guard, any ytm path stops the process too.
 */
export function guardRoot(dir: string, env: NodeJS.ProcessEnv = process.env): string {
  const forbid = env.YTM_TEST_FORBID
  if (!forbid) {
    // Fail closed: under `node --test` (and what a test starts) without the guard, nothing runs:
    // in a checkout (it has test/guard.ts), never in an installed ytm another project's tests run.
    if (env.NODE_TEST_CONTEXT && existsSync(join(import.meta.dirname, "..", "test", "guard.ts"))) {
      process.stderr.write(`ytm test isolation: ${dir} from a test that didn't load test/guard.ts\n`)
      process.exit(70)
    }
    return dir
  }
  const path = resolve(dir)
  for (const root of forbid.split(delimiter)) {
    if (!root) continue
    const r = resolve(root)
    if (path === r || path.startsWith(r + sep)) {
      process.stderr.write(`ytm test isolation: ${path} is inside the user's own ${r}; a test must use its own roots (test/guard.ts)\n`)
      process.exit(70)
    }
  }
  return dir
}

/** `${XDG_CACHE_HOME:-~/.cache}/ytm`: art, icons, YouTube's session and probes (not created here). */
export function cacheDir(): string {
  return guardRoot(join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "ytm"))
}

const uid = () => process.getuid?.() ?? "user"

/**
 * Where the daemon's socket and pidfile go, best first:
 * - `$YTM_RUNTIME_DIR` (tests run their own daemon there without touching XDG_RUNTIME_DIR, which
 *   mpv needs for audio);
 * - `$XDG_RUNTIME_DIR/ytm` (Linux sets it);
 * - on macOS, `${XDG_STATE_HOME:-~/.local/state}/ytm/run`: `$TMPDIR` is per user, but macOS's
 *   dirhelper deletes files there that nobody opened for 3 days, the socket of a running daemon
 *   included, and then every client would start a second daemon;
 * - `$TMPDIR/ytm-<uid>/ytm`, and `/tmp/ytm-<uid>/ytm` when that path is too long for a socket.
 */
export function runtimeCandidates(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string[] {
  if (env.YTM_RUNTIME_DIR) return [env.YTM_RUNTIME_DIR]
  const out: string[] = []
  if (env.XDG_RUNTIME_DIR) out.push(join(env.XDG_RUNTIME_DIR, "ytm"))
  if (platform === "darwin") out.push(join(env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "ytm", "run"))
  out.push(join(tmpdir(), `ytm-${uid()}`, "ytm"))
  if (platform !== "win32") out.push(join("/tmp", `ytm-${uid()}`, "ytm"))
  return out
}

/** The first candidate whose socket path fits `sun_path` (the last one when none does). */
export function pickRuntimeDir(candidates: string[], max = SOCKET_PATH_MAX): string {
  return candidates.find((dir) => socketFits(join(dir, "ytm.sock"), max)) ?? candidates[candidates.length - 1]!
}

/** The daemon's runtime dir (see runtimeCandidates), mode 0700. */
export function runtimeDir(): string {
  const dir = guardRoot(pickRuntimeDir(runtimeCandidates()))
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  return dir
}

export function socketPath(): string {
  return join(runtimeDir(), "ytm.sock")
}

export function pidPath(): string {
  return join(runtimeDir(), "ytm.pid")
}

/**
 * Where mpv's IPC socket goes: `$YTM_RUNTIME_DIR` (a test's or a second daemon's own root: nothing
 * of it lands beside the user's daemon), `$XDG_RUNTIME_DIR`, else `$TMPDIR` (macOS: per user, and
 * the daemon keeps its connection open, so dirhelper deleting the file later doesn't matter), else
 * `/tmp` when the socket name wouldn't fit.
 */
export function ipcDir(name: string, env: NodeJS.ProcessEnv = process.env): string {
  if (env.YTM_RUNTIME_DIR && socketFits(join(env.YTM_RUNTIME_DIR, name))) return guardRoot(env.YTM_RUNTIME_DIR, env)
  const dir = env.XDG_RUNTIME_DIR || tmpdir()
  if (socketFits(join(dir, name)) || process.platform === "win32") return guardRoot(dir, env)
  return guardRoot("/tmp", env)
}

/** `${XDG_STATE_HOME:-~/.local/state}/ytm`: history and taste. */
export function stateDir(): string {
  const dir = guardRoot(join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "ytm"))
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}
