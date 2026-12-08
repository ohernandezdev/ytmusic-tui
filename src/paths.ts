import { createHash } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, rmSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { delimiter, join, resolve, sep } from "node:path"

/**
 * Windows has no Unix sockets in the file system: the daemon and mpv listen on named pipes
 * (`\\.\pipe\<name>`), which Node's net module and mpv's `--input-ipc-server` take as a path.
 * A pipe exists only while its server runs: nothing to stat, chmod or remove.
 */
export const PIPE_DIR = "\\\\.\\pipe\\"

/** Whether a socket path is a Windows named pipe. */
export const isPipe = (path: string) => path.startsWith(PIPE_DIR)

/** Removes a Unix socket file; a named pipe goes away with its server. */
export function removeSocket(path: string): void {
  if (!isPipe(path)) rmSync(path, { force: true })
}

/**
 * Windows' per-user dirs (P4 in docs/PLATFORMS.md): `%APPDATA%` roams with the account (settings,
 * cookies), `%LOCALAPPDATA%` stays on the machine (state, cache, ytm's own tools). An `XDG_*`
 * variable still wins, as on Linux (Git Bash, MSYS2 and the tests set them).
 */
export function appData(env: NodeJS.ProcessEnv = process.env): string {
  return env.APPDATA || join(homedir(), "AppData", "Roaming")
}
export function localAppData(env: NodeJS.ProcessEnv = process.env): string {
  return env.LOCALAPPDATA || join(homedir(), "AppData", "Local")
}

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

/** `${XDG_CACHE_HOME:-~/.cache}/ytm` (Windows: `%LOCALAPPDATA%\ytm\cache`): art, icons, YouTube's session and probes (not created here). */
export function cacheDir(): string {
  if (!process.env.XDG_CACHE_HOME && process.platform === "win32") return guardRoot(join(localAppData(), "ytm", "cache"))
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
 * - on Windows, `%LOCALAPPDATA%\ytm\run` (the daemon listens on a named pipe: socketPath);
 * - `$TMPDIR/ytm-<uid>/ytm`, and `/tmp/ytm-<uid>/ytm` when that path is too long for a socket.
 */
export function runtimeCandidates(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string[] {
  if (env.YTM_RUNTIME_DIR) return [env.YTM_RUNTIME_DIR]
  const out: string[] = []
  if (env.XDG_RUNTIME_DIR) out.push(join(env.XDG_RUNTIME_DIR, "ytm"))
  if (platform === "darwin") out.push(join(env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "ytm", "run"))
  // Windows: the pidfile and the cookies' working copy; the socket itself is a named pipe.
  if (platform === "win32") out.push(join(localAppData(env), "ytm", "run"))
  out.push(join(tmpdir(), `ytm-${uid()}`, "ytm"))
  if (platform !== "win32") out.push(join("/tmp", `ytm-${uid()}`, "ytm"))
  return out
}

/** The first candidate whose socket path fits `sun_path` (the last one when none does). */
export function pickRuntimeDir(candidates: string[], max = SOCKET_PATH_MAX, platform = process.platform): string {
  if (platform === "win32") return candidates[0]!
  return candidates.find((dir) => socketFits(join(dir, "ytm.sock"), max)) ?? candidates[candidates.length - 1]!
}

/** The daemon's runtime dir (see runtimeCandidates), mode 0700. */
export function runtimeDir(): string {
  const dir = guardRoot(pickRuntimeDir(runtimeCandidates()))
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  return dir
}

/**
 * The daemon's socket. Windows: a named pipe per user and runtime dir (a test's own
 * YTM_RUNTIME_DIR gets its own daemon), `\\.\pipe\ytm-<hash>.daemon`.
 */
export function socketPath(): string {
  if (process.platform === "win32") return daemonPipe(runtimeDir())
  return join(runtimeDir(), "ytm.sock")
}

/** The daemon's named pipe for a runtime dir (Windows). */
export function daemonPipe(dir: string): string {
  return `${PIPE_DIR}ytm-${createHash("sha256").update(resolve(dir).toLowerCase()).digest("hex").slice(0, 16)}.daemon`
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
export function ipcDir(name: string, env: NodeJS.ProcessEnv = process.env, platform = process.platform): string {
  // Windows: mpv's pipe, \\.\pipe\ytm-<pid>.sock (the pid keeps a test's mpv apart from the user's).
  if (platform === "win32") return PIPE_DIR
  if (env.YTM_RUNTIME_DIR && socketFits(join(env.YTM_RUNTIME_DIR, name))) return guardRoot(env.YTM_RUNTIME_DIR, env)
  const dir = env.XDG_RUNTIME_DIR || tmpdir()
  if (socketFits(join(dir, name))) return guardRoot(dir, env)
  return guardRoot("/tmp", env)
}

/** `${XDG_STATE_HOME:-~/.local/state}/ytm` (Windows: `%LOCALAPPDATA%\ytm\state`): history and taste. */
export function stateRoot(): string {
  if (!process.env.XDG_STATE_HOME && process.platform === "win32") return join(localAppData(), "ytm", "state")
  return join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "ytm")
}

export function stateDir(): string {
  const dir = guardRoot(stateRoot())
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}
