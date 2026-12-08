/**
 * `ytm login --window` (docs/qa-round/login-picker.md §2.2): a browser window on a new, empty
 * profile of ytm's own. The user signs in there and closes it; ytm keeps that profile's
 * youtube.com and google.com cookies and deletes the profile. The user's own profiles aren't read.
 *
 * No automation flags (Google refuses sign-ins from automated browsers): the window is the
 * browser as the user knows it. The profile's cookie key is one ytm chose, not the system's:
 * Chromium with `--password-store=basic` (Linux, the fixed key "peanuts") or `--use-mock-keychain`
 * (macOS, "mock_password"), so reading it asks no keyring and no Keychain. Firefox keeps cookies
 * in plain text; on Windows it's the only choice (Chrome's app-bound encryption, yt-dlp#10927).
 */
import { type ChildProcess, spawn } from "node:child_process"
import { createDecipheriv, pbkdf2Sync } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { basename, join } from "node:path"
import { findExecutable } from "../doctor.ts"
import { cacheDir } from "../paths.ts"
import { sqlite } from "./detect.ts"
import { BROWSER_LABEL, type BrowserId } from "./model.ts"

export interface WindowBrowser {
  browser: BrowserId
  exe: string
}

const LINUX_EXES: [BrowserId, string][] = [
  ["chrome", "google-chrome-stable"],
  ["chrome", "google-chrome"],
  ["chromium", "chromium"],
  ["chromium", "chromium-browser"],
  ["edge", "microsoft-edge-stable"],
  ["edge", "microsoft-edge"],
  ["brave", "brave-browser"],
  ["brave", "brave"],
  ["vivaldi", "vivaldi-stable"],
  ["firefox", "firefox"],
]
const MAC_APPS: [BrowserId, string][] = [
  ["chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
  ["chromium", "/Applications/Chromium.app/Contents/MacOS/Chromium"],
  ["edge", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"],
  ["brave", "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"],
  ["vivaldi", "/Applications/Vivaldi.app/Contents/MacOS/Vivaldi"],
  ["firefox", "/Applications/Firefox.app/Contents/MacOS/firefox"],
]

/** The installed browsers the window can open, in order of preference. */
export function windowBrowsers(platform = process.platform, env = process.env): WindowBrowser[] {
  if (platform === "win32") {
    const dirs = [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA].filter(Boolean) as string[]
    return dirs.map((d) => join(d, "Mozilla Firefox", "firefox.exe")).filter((f) => existsSync(f)).slice(0, 1).map((exe) => ({ browser: "firefox" as const, exe }))
  }
  const list: WindowBrowser[] = []
  const seen = new Set<BrowserId>()
  const add = (browser: BrowserId, exe: string | null) => {
    if (exe && !seen.has(browser)) {
      seen.add(browser)
      list.push({ browser, exe })
    }
  }
  if (platform === "darwin") for (const [b, f] of MAC_APPS) add(b, existsSync(f) ? f : null)
  else for (const [b, name] of LINUX_EXES) add(b, findExecutable(name))
  return list
}

/** The browser for the window: the one the user signs in with most (the last used), else the first installed. */
export function windowBrowser(prefer?: BrowserId, platform = process.platform): WindowBrowser | null {
  const all = windowBrowsers(platform)
  return all.find((w) => w.browser === prefer) ?? all[0] ?? null
}

/**
 * Where the window's profile lives: ytm's cache dir, or the snap's own dir for a snap build (a
 * snap can't write to hidden dirs in the home).
 */
function profileParent(exe: string): string {
  let real = exe
  try {
    real = realpathSync(exe)
  } catch {
    // As given.
  }
  if (real.startsWith("/snap/") || exe.startsWith("/snap/bin/")) {
    const dir = join(homedir(), "snap", basename(exe), "common")
    if (existsSync(dir)) return dir
  }
  return cacheDir()
}

/** The window's command line: a new profile, the sign-in page, nothing else. */
export function windowArgs(w: WindowBrowser, profile: string, platform = process.platform, url = "https://music.youtube.com/"): string[] {
  if (w.browser === "firefox") return ["-no-remote", "-new-instance", "-profile", profile, url]
  return [`--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", ...(platform === "darwin" ? ["--use-mock-keychain"] : ["--password-store=basic"]), url]
}

/** The window's profile dir: made empty and private (0700). Leftovers of earlier windows go first. */
export function newWindowProfile(w: WindowBrowser): string {
  const parent = profileParent(w.exe)
  mkdirSync(parent, { recursive: true, mode: 0o700 })
  try {
    for (const e of readdirSync(parent)) if (e.startsWith("login-window-")) dropWindowProfile(join(parent, e))
  } catch {
    // Nothing to clean.
  }
  return mkdtempSync(join(parent, "login-window-"))
}

/**
 * Deletes a window's profile; never throws. On Windows the browser's last processes hold its files
 * for a moment after the window closes (EPERM, measured with Firefox on Windows 11): retried, and
 * what's still held is left for the next window to delete.
 */
export function dropWindowProfile(dir: string): void {
  if (!dir) return
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  } catch {
    // Held: the next newWindowProfile deletes it.
  }
}

/** Opens the window and resolves when the user closes it (the browser exits). `extra`: more arguments (tests). */
export function openWindow(w: WindowBrowser, profile: string, o: { extra?: string[]; url?: string; onSpawn?: (child: ChildProcess) => void } = {}): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const child = spawn(w.exe, [...(o.extra ?? []), ...windowArgs(w, profile, process.platform, o.url)], { stdio: "ignore", windowsHide: false })
    o.onSpawn?.(child)
    child.on("error", reject)
    child.on("exit", (code) => resolve(code))
  })
}

// ── Reading the window's profile ─────────────────────────────────────────────────────────────

/** Chromium's v10 key for a profile ytm made: the fixed password its options choose (os_crypt). */
function chromiumKey(platform: string): Buffer {
  return platform === "darwin" ? pbkdf2Sync("mock_password", "saltysalt", 1003, 16, "sha1") : pbkdf2Sync("peanuts", "saltysalt", 1, 16, "sha1")
}

/** One v10 value (AES-128-CBC, IV of 16 spaces); DB version 24 on adds a 32-byte hash of the host first. */
export function decryptV10(enc: Uint8Array, key: Buffer, hashPrefix: boolean): string | null {
  const buf = Buffer.from(enc)
  if (buf.subarray(0, 3).toString("latin1") !== "v10") return null
  try {
    const d = createDecipheriv("aes-128-cbc", key, Buffer.alloc(16, 0x20))
    const plain = Buffer.concat([d.update(buf.subarray(3)), d.final()])
    return (hashPrefix ? plain.subarray(32) : plain).toString("utf8")
  } catch {
    return null
  }
}

const KEEP = /(^|\.)(youtube\.com|google\.com)$/i
const line = (host: string, path: string, secure: boolean, httpOnly: boolean, expiry: number, name: string, value: string) =>
  `${httpOnly ? "#HttpOnly_" : ""}${host}\t${host.startsWith(".") ? "TRUE" : "FALSE"}\t${path}\t${secure ? "TRUE" : "FALSE"}\t${Math.max(0, Math.floor(expiry))}\t${name}\t${value}`

async function openCopy<T>(db: string, read: (conn: import("node:sqlite").DatabaseSync) => T): Promise<T> {
  const mod = await sqlite()
  if (!mod) throw new Error("this Node has no node:sqlite (ytm needs Node 24)")
  const { DatabaseSync } = mod
  const dir = mkdtempSync(join(tmpdir(), "ytm-window-"))
  try {
    const copy = join(dir, "db.sqlite")
    copyFileSync(db, copy)
    for (const ext of ["-wal", "-journal"]) if (existsSync(db + ext)) copyFileSync(db + ext, copy + ext)
    const conn = new DatabaseSync(copy)
    try {
      return read(conn)
    } finally {
      conn.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * The youtube.com and google.com cookies of a profile the window used, as a Netscape cookies.txt.
 * Throws when the profile has no cookie database (the window closed before a page loaded).
 */
export async function readWindowCookies(browser: BrowserId, profile: string, platform = process.platform): Promise<string> {
  const lines = ["# Netscape HTTP Cookie File", ""]
  if (browser === "firefox") {
    const db = join(profile, "cookies.sqlite")
    if (!existsSync(db)) throw new Error("the window closed before it saved any cookies")
    const rows = await openCopy(db, (c) => c.prepare("SELECT host, path, isSecure, isHttpOnly, expiry, name, value FROM moz_cookies").all() as Record<string, unknown>[])
    for (const r of rows) {
      const host = String(r.host)
      if (!KEEP.test(host.replace(/^\./, ""))) continue
      const expiry = Number(r.expiry)
      lines.push(line(host, String(r.path), !!r.isSecure, !!r.isHttpOnly, expiry > 1e11 ? expiry / 1000 : expiry, String(r.name), String(r.value)))
    }
  } else {
    const db = [join(profile, "Default", "Network", "Cookies"), join(profile, "Default", "Cookies")].find((f) => existsSync(f))
    if (!db) throw new Error("the window closed before it saved any cookies")
    const key = chromiumKey(platform)
    const { rows, version } = await openCopy(db, (c) => ({
      rows: c.prepare("SELECT host_key, path, is_secure, is_httponly, expires_utc / 1000000 - 11644473600 AS expiry, expires_utc = 0 AS session, name, value, encrypted_value FROM cookies").all() as Record<string, unknown>[],
      version: Number((c.prepare("SELECT value FROM meta WHERE key = 'version'").get() as { value?: unknown } | undefined)?.value ?? 0),
    }))
    for (const r of rows) {
      const host = String(r.host_key)
      if (!KEEP.test(host.replace(/^\./, ""))) continue
      const enc = r.encrypted_value as Uint8Array | null
      const value = enc && enc.length ? decryptV10(enc, key, version >= 24) : String(r.value ?? "")
      if (value === null) throw new Error(`${BROWSER_LABEL[browser]} encrypted the window's cookies with a key ytm doesn't know`)
      lines.push(line(host, String(r.path), !!r.is_secure, !!r.is_httponly, Number(r.session) ? 0 : Number(r.expiry), String(r.name), value))
    }
  }
  return lines.join("\n") + "\n"
}
