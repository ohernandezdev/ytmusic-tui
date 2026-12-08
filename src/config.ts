import { execFileSync } from "node:child_process"
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, posix, win32 } from "node:path"
import { appData, guardRoot } from "./paths.ts"

/**
 * `${XDG_CONFIG_HOME:-~/.config}/ytm`, macOS included (docs/PLATFORMS.md P4); Windows:
 * `%APPDATA%\ytm` (roams with the account). For any system: the sign-in's confirm step names it.
 */
export function configDirFor(platform: string, env: NodeJS.ProcessEnv, home: string): string {
  const path = platform === "win32" ? win32 : posix
  const base = env.XDG_CONFIG_HOME || (platform === "win32" ? env.APPDATA || path.join(home, "AppData", "Roaming") : path.join(home, ".config"))
  return path.join(base, "ytm")
}

export function configDir(): string {
  return guardRoot(configDirFor(process.platform, process.env, homedir()))
}

/** Where the sign-in's cookies live, for any system (`cookiesPath()` is this one's). */
export function cookiesPathFor(platform: string, env: NodeJS.ProcessEnv, home: string): string {
  return (platform === "win32" ? win32 : posix).join(configDirFor(platform, env, home), "cookies.txt")
}

export function cookiesPath(): string {
  return join(configDir(), "cookies.txt")
}

/** A path as the user reads it: `~` for the home directory (not on Windows, where it means nothing). */
export function displayPath(path: string, platform: string = process.platform, home: string = homedir()): string {
  if (platform === "win32" || !home) return path
  return path === home ? "~" : path.startsWith(home + "/") ? "~" + path.slice(home.length) : path
}

export function statePath(): string {
  return process.env.YTM_STATE || join(configDir(), "state.json")
}

/** The language saved in Settings (state.json's ui.lang), unchecked; undefined without one. */
export function savedLang(): unknown {
  try {
    return (JSON.parse(readFileSync(statePath(), "utf8")) as { ui?: { lang?: unknown } }).ui?.lang
  } catch {
    return undefined
  }
}

export function ensureConfigDir(): void {
  mkdirSync(configDir(), { recursive: true, mode: 0o700 })
}

export interface State {
  volume: number
  /** The visualizer mode: 0 Bars, 1 Scope, 2 Plasma. */
  mode: number
  /** The skin: 0 Classic, 1 Amber, 2 Ice, 3 Album. */
  skin: number
  eq: EqState
  /** Keyboard media keys (src/mediakeys.ts); on unless turned off. */
  mediaKeys?: boolean
}

export interface EqState {
  on: boolean
  auto: boolean
  preset: string
  /** Preamp, then the 10 bands, in dB (−12…12). */
  gains: number[]
  /** −1 (left) … 1 (right). */
  balance: number
}

export const EQ_DEFAULT: EqState = { on: true, auto: false, preset: "Flat", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], balance: 0 }

function eqOf(raw: unknown): EqState {
  const e = (raw ?? {}) as Partial<EqState>
  const gains = Array.isArray(e.gains) && e.gains.length === 11 && e.gains.every((g) => typeof g === "number") ? e.gains.map((g) => Math.max(-12, Math.min(12, g))) : EQ_DEFAULT.gains.slice()
  return {
    on: typeof e.on === "boolean" ? e.on : EQ_DEFAULT.on,
    auto: typeof e.auto === "boolean" ? e.auto : EQ_DEFAULT.auto,
    preset: typeof e.preset === "string" ? e.preset : EQ_DEFAULT.preset,
    gains,
    balance: typeof e.balance === "number" ? Math.max(-1, Math.min(1, e.balance)) : 0,
  }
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
  const skin = typeof raw.skin === "number" && raw.skin >= 0 && raw.skin <= 3 ? Math.floor(raw.skin) : 0
  const env = process.env.YTM_VOLUME
  if (env !== undefined && env !== "" && Number.isFinite(Number(env))) volume = clampVolume(Number(env))
  return { volume, mode, skin, eq: eqOf(raw.eq), ...(typeof raw.mediaKeys === "boolean" ? { mediaKeys: raw.mediaKeys } : {}) }
}

/**
 * Merges `patch` into state.json. `YTM_VOLUME` only sets the volume (QA r3 harness: it also made
 * state.json read-only, so `ytm theme` said "saved" and saved nothing); the tests keep off the
 * user's state.json with roots of their own (test/guard.ts).
 */
export function saveState(patch: Partial<State>): void {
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
  restrictToUser(path)
}

/** icacls' arguments that leave only the user `sid` on a file (no inherited entries). */
export function userOnlyAcl(path: string, sid: string): string[] {
  return [path, "/inheritance:r", "/grant:r", `*${sid}:F`]
}

let userSid = ""
/** The current user's SID (`whoami /user`): a name with WORKGROUP\ or a domain doesn't always map (icacls 1332). */
export function currentSid(run: (cmd: string, args: string[]) => string = (c, a) => execFileSync(c, a, { encoding: "utf8", windowsHide: true })): string {
  if (userSid) return userSid
  const sid = /"(S-1-[\d-]+)"/.exec(run("whoami", ["/user", "/fo", "csv", "/nh"]))?.[1]
  if (!sid) throw new Error("can't tell this user's SID (whoami /user)")
  return (userSid = sid)
}

/** The same for a directory: what's created in it inherits only the user (Windows; N4). */
export function restrictDirToUser(dir: string, platform = process.platform): void {
  if (platform !== "win32") return
  execFileSync("icacls", [dir, "/inheritance:r", "/grant:r", `*${currentSid()}:(OI)(CI)F`], { stdio: "ignore", windowsHide: true })
}

let aclChecked: string | null | undefined
/**
 * Why files can't be made the user's alone here (Windows: icacls or whoami failing), or null. Signing
 * in is off then (the cookies would be readable by others): `ytm doctor` and `ytm login` say why.
 */
export function aclProblem(platform = process.platform): string | null {
  if (platform !== "win32") return null
  if (aclChecked !== undefined) return aclChecked
  try {
    ensureConfigDir()
    const probe = join(configDir(), ".acl-probe")
    writeFileSync(probe, "")
    try {
      execFileSync("icacls", userOnlyAcl(probe, currentSid()), { stdio: "ignore", windowsHide: true })
    } finally {
      rmSync(probe, { force: true })
    }
    aclChecked = null
  } catch (error) {
    aclChecked = `can't make files readable by you alone (icacls: ${(error as Error).message.split("\n")[0]})`
  }
  return aclChecked
}

/**
 * "Only you can read it", on Windows too (red-team): chmod is a no-op there, so the file's ACL
 * drops what it inherits (SYSTEM, Administrators, anything on the folder) and grants the user
 * alone. Fails closed: a file whose ACL couldn't be set is deleted, and the error says why.
 */
export function restrictToUser(path: string, platform = process.platform): void {
  if (platform !== "win32") return
  try {
    execFileSync("icacls", userOnlyAcl(path, currentSid()), { stdio: "ignore", windowsHide: true })
  } catch (error) {
    rmSync(path, { force: true })
    // The same words as ytm doctor's (aclProblem).
    throw new Error(`can't make files readable by you alone (icacls: ${(error as Error).message.split("\n")[0]})`)
  }
}

export function hasCookies(): boolean {
  return existsSync(cookiesPath())
}

/**
 * A private copy of the cookies for one yt-dlp run (red-team N2): yt-dlp writes its cookie jar
 * back into the file it's given when it exits, so a shared copy came back with the session after
 * a sign-out. Each run gets its own 0700 dir in the runtime dir with a 0600 copy (only the user on
 * Windows), deleted by `done()` when that process has exited; a write-back lands there and goes.
 */
export function runCookies(src: string, root: string): { path: string; dir: string; done: () => void } {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const dir = mkdtempSync(join(root, "ytdlp-"))
  chmodSync(dir, 0o700)
  restrictDirToUser(dir)
  const dest = join(dir, "cookies.txt")
  copyFileSync(src, dest)
  chmodSync(dest, 0o600)
  restrictToUser(dest)
  return { path: dest, dir, done: () => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
}

/** The per-run copies a crash left in the runtime dir (the daemon's start): their processes are gone. */
export function sweepRunCookies(root: string): void {
  try {
    for (const e of readdirSync(root)) if (e.startsWith("ytdlp-") || e === "cookies.tools.txt") rmSync(join(root, e), { recursive: true, force: true })
  } catch {
    // No runtime dir yet.
  }
}

/**
 * Runs `spawn` with umask 077: every file the child creates (yt-dlp's cookie jar, if the file
 * it was given is gone) is 0600. A spawn takes the umask at that moment; it's put back at once.
 */
export function spawnPrivate<T>(spawn: () => T): T {
  if (process.platform === "win32") return spawn()
  const old = process.umask(0o077)
  try {
    return spawn()
  } finally {
    process.umask(old)
  }
}
