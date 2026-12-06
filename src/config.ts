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
  /** The visualizer mode: 0 Bars, 1 Scope, 2 Plasma. */
  mode: number
}

/** With `YTM_VOLUME` set (tests), state.json is only read, never written. */
export function stateWritable(): boolean {
  return process.env.YTM_VOLUME === undefined || process.env.YTM_VOLUME === ""
}

function readRaw(): Partial<State> {
  try {
    return JSON.parse(readFileSync(statePath(), "utf8")) as Partial<State>
  } catch {
    return {}
  }
}

export function clampVolume(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)))
}

export function loadState(): State {
  const raw = readRaw()
  let volume = typeof raw.volume === "number" && Number.isFinite(raw.volume) ? clampVolume(raw.volume) : 80
  const mode = typeof raw.mode === "number" && raw.mode >= 0 && raw.mode <= 2 ? Math.floor(raw.mode) : 0
  const env = process.env.YTM_VOLUME
  if (env !== undefined && env !== "" && Number.isFinite(Number(env))) volume = clampVolume(Number(env))
  return { volume, mode }
}

/** Merges `patch` into state.json. */
export function saveState(patch: Partial<State>): void {
  if (!stateWritable()) return
  try {
    ensureConfigDir()
    const next = { ...readRaw(), ...patch }
    if (typeof next.volume === "number") next.volume = clampVolume(next.volume)
    writeFileSync(statePath(), JSON.stringify(next) + "\n")
  } catch {
    // Persistence is best effort.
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
