import { chmodSync, mkdirSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"

/**
 * The longest path a Unix socket takes, in bytes: `sun_path` is 108 bytes on Linux and 104 on macOS
 * and the BSDs, with the terminating NUL. Longer paths fail to bind with an unclear error.
 */
export const SOCKET_PATH_MAX = process.platform === "linux" ? 107 : 103

/** Whether a Unix socket can live at `path`. */
export function socketFits(path: string, max = SOCKET_PATH_MAX): boolean {
  return Buffer.byteLength(path) <= max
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
  const dir = pickRuntimeDir(runtimeCandidates())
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
  if (env.YTM_RUNTIME_DIR && socketFits(join(env.YTM_RUNTIME_DIR, name))) return env.YTM_RUNTIME_DIR
  const dir = env.XDG_RUNTIME_DIR || tmpdir()
  if (socketFits(join(dir, name)) || process.platform === "win32") return dir
  return "/tmp"
}

/** `${XDG_STATE_HOME:-~/.local/state}/ytm`: history and taste. */
export function stateDir(): string {
  const dir = join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "ytm")
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}
