import { chmodSync, mkdirSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"

/**
 * `$XDG_RUNTIME_DIR/ytm`, mode 0700: the daemon's socket and pidfile. `YTM_RUNTIME_DIR` replaces
 * it (tests run their own daemon there without touching XDG_RUNTIME_DIR, which mpv needs for audio).
 */
export function runtimeDir(): string {
  const dir = process.env.YTM_RUNTIME_DIR || join(process.env.XDG_RUNTIME_DIR || join(tmpdir(), `ytm-${process.getuid?.() ?? "user"}`), "ytm")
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

/** `${XDG_STATE_HOME:-~/.local/state}/ytm`: history and taste. */
export function stateDir(): string {
  const dir = join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "ytm")
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}
