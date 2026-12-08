/**
 * The browser profiles on this computer and whether each holds a YouTube sign-in
 * (docs/qa-round/login-picker.md §1), without decrypting anything: Chromium's `Cookies` and
 * Firefox's `cookies.sqlite` keep a cookie's host and name in plain text. Each database is copied
 * to a temp dir first (the browser may hold a lock on it) and the copy opened read-only. Nothing
 * here reads a cookie's value, a password or a key.
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, posix, win32 } from "node:path"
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
 * A browser's cookie database opened read-only where it is: no copy (red-team H2). `mode=ro` sees
 * the -wal (a running browser's last writes); when the file is locked (Windows), `immutable=1`
 * reads the main file alone. Null when neither opens.
 */
export async function openReadOnly(db: string): Promise<{ conn: import("node:sqlite").DatabaseSync; partial: boolean } | null> {
  const mod = await sqlite()
  if (!mod) return null
  const { pathToFileURL } = await import("node:url")
  for (const q of [{ mode: "ro" }, { mode: "ro", immutable: "1" }]) {
    const url = pathToFileURL(db)
    for (const [k, v] of Object.entries(q)) url.searchParams.set(k, v)
    try {
      const conn = new mod.DatabaseSync(url, { readOnly: true })
      // Opening is lazy: a first read says whether it works.
      conn.prepare("SELECT 1 FROM sqlite_master LIMIT 1").get()
      // immutable: the main file alone, without the -wal a browser holding the database (Firefox
      // locks it exclusively while it runs) keeps its latest writes in (red-team N1).
      return { conn, partial: "immutable" in q }
    } catch {
      // Locked, or no -shm to share: the next way.
    }
  }
  return null
}

/**
 * A COUNT(*) on a cookie database read-only (names and hosts only: no value column), or null.
 * `partial`: read without the -wal (the browser holds the file): a zero then means "can't tell".
 */
async function countIn(db: string, query: string, params: (string | number)[]): Promise<{ count: number; partial: boolean } | null> {
  const open = await openReadOnly(db)
  if (!open) return null
  try {
    const row = open.conn.prepare(query).get(...params) as { n?: number } | undefined
    return { count: Number(row?.n ?? 0), partial: open.partial }
  } catch {
    return null
  } finally {
    open.conn.close()
  }
}

/**
 * What a count says about a sign-in: found, none, or unknown (null). A zero read without the -wal
 * is unknown, not "not signed in": the browser is open and may hold a recent sign-in there (N1).
 */
function signedInFrom(r: { count: number; partial: boolean } | null): { signedIn: boolean | null; busy?: true } {
  if (!r) return { signedIn: null }
  if (r.count > 0) return { signedIn: true }
  return r.partial ? { signedIn: null, busy: true } : { signedIn: false }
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
export function chromiumSignedIn(db: string, now: number): Promise<{ count: number; partial: boolean } | null> {
  return countIn(db, `SELECT COUNT(*) AS n FROM cookies WHERE host_key = '.youtube.com' AND name IN (?, ?) AND (expires_utc = 0 OR expires_utc / 1000000 - 11644473600 > ?)`, [...SIGN_IN, Math.floor(now)])
}

/**
 * Whether a Firefox cookie DB holds a live YouTube sign-in. `expiry` is in seconds, and in
 * milliseconds from Firefox 142 (schema 16): a value past 10^11 is milliseconds (seconds reach
 * that in the year 5138).
 */
export function firefoxSignedIn(db: string, now: number): Promise<{ count: number; partial: boolean } | null> {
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
    out.push({ browser, profile: path.basename(p.dir), name: p.name, dir: p.dir, ...signedInFrom(n), readable: !locked, lastUsed: Math.max(p.active, mtime(db)) })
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
    out.push({ browser: "firefox", profile: path.basename(p.dir), name: p.name, dir: p.dir, ...signedInFrom(n), readable: true, lastUsed: mtime(db) })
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

/** A cookie host yt-dlp may see: youtube.com or google.com, or a subdomain, in plain host characters only. */
export function keepHost(host: string): boolean {
  if (!/^\.?[a-z0-9.-]+$/.test(host)) return false
  const h = host.replace(/^\./, "")
  return ["youtube.com", "google.com"].some((d) => h === d || h.endsWith(`.${d}`))
}

/** The rows yt-dlp may see: youtube.com and google.com, and their subdomains (never "notyoutube.com"). */
const KEEP_SQL = (col: string) => `(${col} IN ('youtube.com', '.youtube.com', 'google.com', '.google.com') OR ${col} LIKE '%.youtube.com' OR ${col} LIKE '%.google.com')`

/**
 * What yt-dlp reads for a candidate (docs/qa-round/login-picker.md: "It reads only the youtube.com
 * and google.com cookies"). yt-dlp reads and decrypts every cookie of the profile it's given, so it
 * never gets a real profile (red-team H3): ytm builds a new database in a private temp dir
 * (temp.ts) holding only the youtube.com and google.com rows, read from the profile's database
 * opened read-only (the -wal counts: a sign-in Firefox hasn't checkpointed reaches yt-dlp, which
 * its own copy misses). Other sites' cookies aren't written to the copy yt-dlp gets, and
 * partitioned rows (CHIPS: their partition key names the site they were set under) are left out.
 * One exception, after the yes only: a database the browser holds (Firefox while it runs) is first
 * copied whole, with its -wal and -shm, into `raw/` in the same private dir (0700, files 0600) to
 * be read; `raw/` goes as soon as the filtered database is built (and with the dir at exit, on a
 * signal, or at the next start's sweep after a SIGKILL). Chromium gets a
 * `Local State` with only its `os_crypt` (yt-dlp takes the Windows key from it; no profile names
 * or e-mail). Safari's file can't be cut down: it goes as it is (its confirmation says so).
 * `done()` removes the copy.
 */
export async function ytdlpSource(c: Candidate): Promise<{ arg: string; done: () => void }> {
  const { dropTemp, privateTemp } = await import("./temp.ts")
  // Errors name the profile as the user knows it, never its path (the user name in it, also in --json).
  const { sourceLabel: label } = await import("./model.ts")
  if (c.browser === "safari") return { arg: "safari", done: () => undefined }
  if (!c.dir) throw new Error(`no profile directory for ${c.browser}: ytm reads only a profile it found (ytm login lists them)`)
  const firefox = c.browser === "firefox"
  const path = process.platform === "win32" ? win32 : posix
  const db = firefox ? path.join(c.dir, "cookies.sqlite") : chromiumCookieDb(c.dir, path)
  const mod = await sqlite()
  if (!mod || !db || !existsSync(db)) throw new Error(`no cookie database in ${label(c)}`)
  const opened = await openReadOnly(db)
  if (!opened) throw new Error(`can't open the cookie database of ${label(c)}`)
  const root = privateTemp("ytm-read-")
  const done = () => dropTemp(root)
  let src = opened.conn
  try {
    if (opened.partial) {
      // The browser holds the file (Firefox while it runs): the user said yes, so a private copy
      // of the database with its -wal and -shm (0600, in this 0700 dir, gone with it) gives the
      // latest rows, which the main file alone may not have (red-team N1).
      opened.conn.close()
      const raw = join(root, "raw")
      mkdirSync(raw, { mode: 0o700 })
      const copy = join(raw, "cookies.sqlite")
      for (const ext of ["", "-wal", "-shm"]) {
        if (!existsSync(db + ext)) continue
        copyFileSync(db + ext, copy + ext)
        chmodSync(copy + ext, 0o600)
      }
      src = new mod.DatabaseSync(copy)
    }
    // Chromium: <root>/Local State and <root>/<profile>/Network/Cookies (yt-dlp: browser_dir = the
    // profile's parent; Opera keeps one profile in its root, so Local State goes beside it too).
    const profile = join(root, firefox ? "profile" : path.basename(c.dir))
    const copy = firefox ? join(profile, "cookies.sqlite") : join(profile, "Network", "Cookies")
    mkdirSync(dirname(copy), { recursive: true, mode: 0o700 })
    const table = firefox ? "moz_cookies" : "cookies"
    const host = firefox ? "host" : "host_key"
    const out = new mod.DatabaseSync(copy)
    try {
      const schema = src.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name IN ('meta', ?)").all(table) as { name: string; sql: string }[]
      for (const t of schema) out.exec(t.sql)
      out.exec(`PRAGMA user_version = ${Math.floor(Number((src.prepare("PRAGMA user_version").get() as { user_version?: number }).user_version ?? 0))}`)
      // Big integers as they are (Chromium's µs-since-1601 times pass 2^53).
      const all = (sql: string) => {
        const st = src.prepare(sql)
        st.setReadBigInts(true)
        return st.all() as Record<string, never>[]
      }
      if (schema.some((t) => t.name === "meta")) for (const r of all("SELECT * FROM meta")) insert(out, "meta", r)
      const cols = (src.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((r) => r.name)
      // CHIPS: a partitioned cookie's key is the site it was set under.
      // Rows that name no other site: Chromium's unpartitioned ones (CHIPS), Firefox's with no
      // origin attributes at all (a partition key, a first-party domain or a container all say
      // where the cookie was set: red-team N6).
      const plain = firefox ? (cols.includes("originAttributes") ? ` AND originAttributes = ''` : "") : cols.includes("top_frame_site_key") ? ` AND (top_frame_site_key IS NULL OR top_frame_site_key = '')` : ""
      for (const r of all(`SELECT * FROM ${table} WHERE ${KEEP_SQL(host)}${plain}`)) {
        // The host checked exactly too (the LIKE lets ".youtube.com\0.evil.com" through).
        if (keepHost(String(r[host as never] ?? ""))) insert(out, table, r)
      }
    } finally {
      out.close()
      src.close()
      // The whole-database copy (a held database's) goes now, before yt-dlp even starts (C2).
      rmSync(join(root, "raw"), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
    chmodSync(copy, 0o600)
    if (!firefox) {
      for (const state of [path.join(path.dirname(c.dir), "Local State"), path.join(c.dir, "Local State")]) {
        if (!existsSync(state)) continue
        let osCrypt: unknown = {}
        try {
          osCrypt = (JSON.parse(readFileSync(state, "utf8")) as { os_crypt?: unknown }).os_crypt ?? {}
        } catch {
          // Unreadable: yt-dlp goes without (Linux and macOS don't need it).
        }
        const text = JSON.stringify({ os_crypt: osCrypt })
        writeFileSync(join(root, "Local State"), text, { mode: 0o600 })
        writeFileSync(join(profile, "Local State"), text, { mode: 0o600 })
        break
      }
    }
    return { arg: `${c.browser}:${profile}`, done }
  } catch (error) {
    done()
    throw error
  }
}

function insert(db: import("node:sqlite").DatabaseSync, table: string, row: Record<string, never>): void {
  const cols = Object.keys(row)
  db.prepare(`INSERT INTO ${table} (${cols.map((c) => `"${c}"`).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).run(...cols.map((c) => row[c]))
}
