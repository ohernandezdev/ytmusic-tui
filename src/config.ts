import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export function configDir(): string {
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), ".config")
  return join(base, "ytm")
}

export function cookiesPath(): string {
  return join(configDir(), "cookies.txt")
}

export function statePath(): string {
  return join(configDir(), "state.json")
}

export function ensureConfigDir(): void {
  mkdirSync(configDir(), { recursive: true, mode: 0o700 })
}

export interface State {
  volume: number
}

export function clampVolume(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)))
}

export function loadState(): State {
  let volume = 80
  try {
    const raw = JSON.parse(readFileSync(statePath(), "utf8")) as Partial<State>
    if (typeof raw.volume === "number" && Number.isFinite(raw.volume)) volume = clampVolume(raw.volume)
  } catch {
    // No state yet: defaults.
  }
  const env = process.env.YTM_VOLUME
  if (env !== undefined && env !== "" && Number.isFinite(Number(env))) volume = clampVolume(Number(env))
  return { volume }
}

export function saveState(state: State): void {
  try {
    ensureConfigDir()
    writeFileSync(statePath(), JSON.stringify({ volume: clampVolume(state.volume) }) + "\n")
  } catch {
    // Volume persistence is best effort.
  }
}

export function writePrivate(path: string, contents: string): void {
  ensureConfigDir()
  writeFileSync(path, contents, { mode: 0o600 })
  chmodSync(path, 0o600)
}

export function hasCookies(): boolean {
  return existsSync(cookiesPath())
}
