/**
 * The browser profiles on this computer and whether each holds a YouTube sign-in
 * (docs/qa-round/login-picker.md §1), without decrypting anything: Chromium's `Cookies` and
 * Firefox's `cookies.sqlite` keep a cookie's host and name in plain text. Each database is copied
 * to a temp dir first (the browser may hold a lock on it) and the copy opened read-only. Nothing
 * here reads a cookie's value, a password or a key.
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join, posix, win32 } from "node:path"
import type { BrowserId, Candidate } from "./model.ts"

export interface DetectEnv {
  platform: string
  env: NodeJS.ProcessEnv
  home: string
  /** Unix seconds (a sign-in cookie past its expiry doesn't count). */
  now: number
}

const here = (): DetectEnv => ({ platform: process.platform, env: process.env, home: homedir(), now: Date.now() / 1000 })

/** The sign-in cookies: SAPISID on .youtube.com (as ytm's own check, auth.ts). */
const SIGN_IN = ["SAPISID", "__Secure-3PAPISID"]

/** Where each Chromium browser keeps its user data dir (yt-dlp's list, plus Linux's snap and flatpak builds). */
export function chromiumRoots(d: DetectEnv): [BrowserId, string][] {
  const { platform, env, home } = d
  if (platform === "win32") {
    const local = env.LOCALAPPDATA || win32.join(home, "AppData", "Local")
    const roaming = env.APPDATA || win32.join(home, "AppData", "Roaming")
    return [
      ["chrome", win32.join(local, "Google", "Chrome", "User Data")],
      ["chromium", win32.join(local, "Chromium", "User Data")],
      ["edge", win32.join(local, "Microsoft", "Edge", "User Data")],
      ["brave", win32.join(local, "BraveSoftware", "Brave-Browser", "User Data")],
      ["vivaldi", win32.join(local, "Vivaldi", "User Data")],
      ["opera", win32.join(roaming, "Opera Software", "Opera Stable")],
    ]
  }
  if (platform === "darwin") {
    const support = posix.join(home, "Library", "Application Support")
    return [
      ["chrome", posix.join(support, "Google", "Chrome")],
      ["chromium", posix.join(support, "Chromium")],
      ["edge", posix.join(support, "Microsoft Edge")],
      ["brave", posix.join(support, "BraveSoftware", "Brave-Browser")],
      ["vivaldi", posix.join(support, "Vivaldi")],
      ["opera", posix.join(support, "com.operasoftware.Opera")],
    ]
  }
  const config = env.XDG_CONFIG_HOME || posix.join(home, ".config")
  return [
    ["chrome", posix.join(config, "google-chrome")],
    ["chrome", posix.join(home, ".var", "app", "com.google.Chrome", "config", "google-chrome")],
    ["chromium", posix.join(config, "chromium")],
    ["chromium", posix.join(home, "snap", "chromium", "common", "chromium")],
    ["chromium", posix.join(home, ".var", "app", "org.chromium.Chromium", "config", "chromium")],
    ["edge", posix.join(config, "microsoft-edge")],
    ["brave", posix.join(config, "BraveSoftware", "Brave-Browser")],
    ["brave", posix.join(home, ".var", "app", "com.brave.Browser", "config", "BraveSoftware", "Brave-Browser")],
    ["vivaldi", posix.join(config, "vivaldi")],
    ["opera", posix.join(config, "opera")],
  ]
}

/** Where Firefox keeps profiles.ini (yt-dlp's list). */
export function firefoxRoots(d: DetectEnv): string[] {
  const { platform, env, home } = d
  if (platform === "win32") {
    const roaming = env.APPDATA || win32.join(home, "AppData", "Roaming")
    const local = env.LOCALAPPDATA || win32.join(home, "AppData", "Local")
    return [win32.join(roaming, "Mozilla", "Firefox"), win32.join(local, "Packages", "Mozilla.Firefox_n80bbvh6b1yt2", "LocalCache", "Roaming", "Mozilla", "Firefox")]
  }
  if (platform === "darwin") return [posix.join(home, "Library", "Application Support", "Firefox")]
  const config = env.XDG_CONFIG_HOME || posix.join(home, ".config")
  return [
    posix.join(config, "mozilla", "firefox"),
    posix.join(home, ".mozilla", "firefox"),
    posix.join(home, ".var", "app", "org.mozilla.firefox", "config", "mozilla", "firefox"),
    posix.join(home, ".var", "app", "org.mozilla.firefox", ".mozilla", "firefox"),
    posix.join(home, "snap", "firefox", "common", ".mozilla", "firefox"),
  ]
}

/** node:sqlite without its "experimental" warning on Node 24 (it is the same module on 26). */
export async function sqlite(): Promise<typeof import("node:sqlite") | null> {
  const emit = process.emitWarning
  process.emitWarning = ((w: string | Error, ...rest: unknown[]) => {
    if (!String(typeof w === "string" ? w : w.message).includes("SQLite")) (emit as (...a: unknown[]) => void).call(process, w, ...rest)
  }) as typeof process.emitWarning
  try {
    return await import("node:sqlite")
  } catch {
    return null
  } finally {
    process.emitWarning = emit
  }
}

/**
 * Runs `query` on a copy of the database at `db` (with its -wal and -journal, so a running
 * browser's last writes count): the count it returns, or null when the file can't be copied or
 * read (Windows locks Chrome's while it runs).
 */
async function countIn(db: string, query: string, params: (string | number)[]): Promise<number | null> {
  const mod = await sqlite()
  if (!mod) return null
  const dir = mkdtempSync(join(tmpdir(), "ytm-detect-"))
  try {
    const copy = join(dir, "db.sqlite")
    copyFileSync(db, copy)
    for (const ext of ["-wal", "-journal"]) if (existsSync(db + ext)) copyFileSync(db + ext, copy + ext)
    const conn = new mod.DatabaseSync(copy)
    try {
      const row = conn.prepare(query).get(...params) as { n?: number } | undefined
      return Number(row?.n ?? 0)
    } finally {
      conn.close()
    }
  } catch {
    return null
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const mtime = (p: string) => {
  try {
    return statSync(p).mtimeMs
  } catch {
    return 0
  }
}

/** A Chromium profile's cookie database (Network/Cookies since Chrome 96, Cookies before). */
export function chromiumCookieDb(dir: string, path = posix): string | null {
  for (const f of [path.join(dir, "Network", "Cookies"), path.join(dir, "Cookies")]) if (existsSync(f)) return f
  return null
}

/** Whether a Chromium cookie DB holds a live YouTube sign-in (expires_utc: µs since 1601). */
export function chromiumSignedIn(db: string, now: number): Promise<number | null> {
  return countIn(db, `SELECT COUNT(*) AS n FROM cookies WHERE host_key = '.youtube.com' AND name IN (?, ?) AND (expires_utc = 0 OR expires_utc / 1000000 - 11644473600 > ?)`, [...SIGN_IN, Math.floor(now)])
}

/**
 * Whether a Firefox cookie DB holds a live YouTube sign-in. `expiry` is in seconds, and in
 * milliseconds from Firefox 142 (schema 16): a value past 10^11 is milliseconds (seconds reach
 * that in the year 5138).
 */
export function firefoxSignedIn(db: string, now: number): Promise<number | null> {
  return countIn(db, `SELECT COUNT(*) AS n FROM moz_cookies WHERE host = '.youtube.com' AND name IN (?, ?) AND (expiry = 0 OR (CASE WHEN expiry > 100000000000 THEN expiry / 1000 ELSE expiry END) > ?)`, [...SIGN_IN, Math.floor(now)])
}

/**
 * Chrome and Edge on Windows bind their cookie key to the browser (app-bound encryption,
 * yt-dlp#10927): yt-dlp can't read them, so the picker lists them as locked.
 */
export const unreadable = (browser: BrowserId, platform: string) => platform === "win32" && (browser === "chrome" || browser === "edge")

interface ProfileInfo {
  name?: string
  active_time?: number
}

async function chromiumProfiles(browser: BrowserId, root: string, d: DetectEnv): Promise<Candidate[]> {
  const path = d.platform === "win32" ? win32 : posix
  if (!existsSync(root)) return []
  // Opera keeps one profile in the root itself.
  const dirs: { dir: string; name: string; active: number }[] = []
  if (browser === "opera") dirs.push({ dir: root, name: "", active: 0 })
  else {
    let cache: Record<string, ProfileInfo> = {}
    try {
      cache = (JSON.parse(readFileSync(path.join(root, "Local State"), "utf8")) as { profile?: { info_cache?: Record<string, ProfileInfo> } }).profile?.info_cache ?? {}
    } catch {
      // No Local State: the profile dirs on disk.
    }
    const names = new Set(Object.keys(cache))
    try {
      for (const e of readdirSync(root)) if (e === "Default" || /^Profile \d+$/.test(e)) names.add(e)
    } catch {
      return []
    }
    for (const e of names) dirs.push({ dir: path.join(root, e), name: cache[e]?.name ?? e, active: (cache[e]?.active_time ?? 0) * 1000 })
  }
  const out: Candidate[] = []
  for (const p of dirs) {
    const db = chromiumCookieDb(p.dir, path)
    if (!db) continue
    const locked = unreadable(browser, d.platform)
    // Windows keeps Chrome's database locked while it runs, and its key is unreadable anyway: not opened.
    const n = locked ? null : await chromiumSignedIn(db, d.now)
    out.push({ browser, profile: path.basename(p.dir), name: p.name, dir: p.dir, signedIn: n === null ? null : n > 0, readable: !locked, lastUsed: Math.max(p.active, mtime(db)) })
  }
  return out
}

/** The [Profile…] sections of a profiles.ini: name and directory. */
export function parseProfilesIni(text: string, root: string, path = posix): { name: string; dir: string }[] {
  const out: { name: string; dir: string }[] = []
  for (const block of text.split(/^\s*\[/m)) {
    if (!/^Profile\d*\]/i.test(block)) continue
    const get = (k: string) => new RegExp(`^${k}=(.*)$`, "mi").exec(block)?.[1]?.trim()
    const rel = get("Path")
    if (!rel) continue
    const relative = get("IsRelative") !== "0"
    out.push({ name: get("Name") ?? path.basename(rel), dir: relative ? path.join(root, ...rel.split(/[\\/]/)) : rel })
  }
  return out
}

async function firefoxProfiles(root: string, d: DetectEnv, seen: Set<string>): Promise<Candidate[]> {
  const path = d.platform === "win32" ? win32 : posix
  let ini = ""
  try {
    ini = readFileSync(path.join(root, "profiles.ini"), "utf8")
  } catch {
    return []
  }
  const out: Candidate[] = []
  for (const p of parseProfilesIni(ini, root, path)) {
    const db = path.join(p.dir, "cookies.sqlite")
    if (seen.has(db) || !existsSync(db)) continue
    seen.add(db)
    const n = await firefoxSignedIn(db, d.now)
    out.push({ browser: "firefox", profile: path.basename(p.dir), name: p.name, dir: p.dir, signedIn: n === null ? null : n > 0, readable: true, lastUsed: mtime(db) })
  }
  return out
}

/** Safari (macOS): its cookie file needs Full Disk Access, so only whether it's there; a sign-in can't be checked. */
function safari(d: DetectEnv): Candidate[] {
  if (d.platform !== "darwin") return []
  for (const f of [posix.join(d.home, "Library", "Containers", "com.apple.Safari", "Data", "Library", "Cookies", "Cookies.binarycookies"), posix.join(d.home, "Library", "Cookies", "Cookies.binarycookies")]) {
    try {
      const st = statSync(f)
      return [{ browser: "safari", profile: "", name: "", dir: "", signedIn: null, readable: true, lastUsed: st.mtimeMs }]
    } catch (error) {
      // Without Full Disk Access, macOS says EPERM: the file is there.
      if ((error as NodeJS.ErrnoException).code === "EPERM") return [{ browser: "safari", profile: "", name: "", dir: "", signedIn: null, readable: true, lastUsed: 0 }]
    }
  }
  return []
}

/** Every browser profile on this computer (order: see model.ts `sortCandidates`). */
export async function detectCandidates(d: DetectEnv = here()): Promise<Candidate[]> {
  const out: Candidate[] = []
  for (const [browser, root] of chromiumRoots(d)) out.push(...(await chromiumProfiles(browser, root, d)))
  const seen = new Set<string>()
  for (const root of firefoxRoots(d)) out.push(...(await firefoxProfiles(root, d, seen)))
  out.push(...safari(d))
  return out
}

/**
 * Whether the Secret Service's default collection is locked (Linux): reading a Chromium browser's
 * cookie key then shows the keyring's unlock prompt. False when there's no answer (no busctl, KDE
 * without the service): the confirm step then names no prompt rather than a wrong one.
 */
export async function keyringLocked(): Promise<boolean> {
  const { execFile } = await import("node:child_process")
  return new Promise((done) => {
    execFile("busctl", ["--user", "get-property", "org.freedesktop.secrets", "/org/freedesktop/secrets/aliases/default", "org.freedesktop.Secret.Collection", "Locked"], { timeout: 2000 }, (error, stdout) => done(!error && /^b\s+true/.test(String(stdout).trim())))
  })
}

/** The rows yt-dlp may see: youtube.com and google.com, and their subdomains (never "notyoutube.com"). */
const KEEP_SQL = (col: string) => `(${col} IN ('youtube.com', '.youtube.com', 'google.com', '.google.com') OR ${col} LIKE '%.youtube.com' OR ${col} LIKE '%.google.com')`

/**
 * What yt-dlp reads for a candidate (docs/qa-round/login-picker.md: "It reads only the youtube.com
 * and google.com cookies"). yt-dlp reads and decrypts every cookie of a profile; ytm hands it a
 * private copy of the profile's cookie database holding only the youtube.com and google.com rows
 * (the rest deleted unread, then VACUUM so nothing of them stays in the file), so those are the
 * only cookies it reads and decrypts. Chromium's `Local State` goes with it (yt-dlp takes the
 * Windows key from it). The copy also folds in the -wal file, which yt-dlp's own copy misses: a
 * sign-in Firefox hasn't checkpointed (Firefox open, a crash) reaches it (measured on Windows 11,
 * Firefox 146). Safari's file can't be filtered: it goes as it is (its copy says so). `done()`
 * removes the copy.
 */
export async function ytdlpSource(c: Candidate, platform: string = process.platform): Promise<{ arg: string; done: () => void }> {
  const { ytdlpArg } = await import("./model.ts")
  if (!c.dir) return { arg: ytdlpArg(c), done: () => undefined }
  const path = platform === "win32" ? win32 : posix
  const firefox = c.browser === "firefox"
  const db = firefox ? path.join(c.dir, "cookies.sqlite") : chromiumCookieDb(c.dir, path)
  const mod = await sqlite()
  if (!mod || !db || !existsSync(db)) throw new Error(`no cookie database in ${c.dir}`)
  const root = mkdtempSync(join(tmpdir(), "ytm-read-"))
  const done = () => rmSync(root, { recursive: true, force: true })
  try {
    // Chromium: <root>/Local State and <root>/<profile>/Network/Cookies (yt-dlp: browser_dir = the
    // profile's parent; Opera keeps one profile in its root, so Local State goes beside it too).
    const profile = path.join(root, firefox ? "profile" : path.basename(c.dir))
    const copy = firefox ? path.join(profile, "cookies.sqlite") : path.join(profile, "Network", "Cookies")
    mkdirSync(path.dirname(copy), { recursive: true })
    copyFileSync(db, copy)
    for (const ext of ["-wal", "-journal"]) if (existsSync(db + ext)) copyFileSync(db + ext, copy + ext)
    if (!firefox) {
      for (const state of [path.join(path.dirname(c.dir), "Local State"), path.join(c.dir, "Local State")]) {
        if (existsSync(state)) {
          copyFileSync(state, path.join(root, "Local State"))
          copyFileSync(state, path.join(profile, "Local State"))
          break
        }
      }
    }
    const conn = new mod.DatabaseSync(copy)
    try {
      conn.exec("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE;")
      conn.exec(firefox ? `DELETE FROM moz_cookies WHERE NOT ${KEEP_SQL("host")}` : `DELETE FROM cookies WHERE NOT ${KEEP_SQL("host_key")}`)
      conn.exec("VACUUM")
    } finally {
      conn.close()
    }
    return { arg: `${c.browser}:${profile}`, done }
  } catch (error) {
    done()
    throw error
  }
}
