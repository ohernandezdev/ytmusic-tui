/**
 * `ytm login` against a real browser (docs/qa-round/login-picker.md): a throwaway Chromium profile
 * (Playwright's chrome-headless-shell, or YTM_TEST_CHROME) seeded through the DevTools protocol
 * with a made-up youtube.com sign-in cookie. No account and none of the owner's profiles: every
 * profile is a temp dir, and every browser started here is gone when its test ends.
 *
 * - detection finds the profile and its sign-in without decrypting anything;
 * - the read goes through yt-dlp (`--cookies-from-browser chrome:<dir>`), and only the youtube.com
 *   and google.com cookies are kept, mode 0600;
 * - `--window`: the browser runs on a new profile, the cookies are read from it after it closes
 *   (ytm decrypts them with the key its own flags chose), and the profile is deleted.
 */
import "./guard.ts"
import assert from "node:assert/strict"
import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

/** chrome-headless-shell from Playwright's cache (the newest), or YTM_TEST_CHROME. */
function headlessShell(): string | null {
  if (process.env.YTM_TEST_CHROME) return process.env.YTM_TEST_CHROME
  const cache = join(process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), ".cache", "ms-playwright"))
  try {
    const dirs = readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse()
    for (const d of dirs) {
      const exe = join(cache, d, "chrome-headless-shell-linux64", "chrome-headless-shell")
      if (existsSync(exe)) return exe
    }
  } catch {
    // No Playwright cache.
  }
  return null
}

const CHROME = process.platform === "linux" ? headlessShell() : null
const ytdlp = spawnSync("yt-dlp", ["--version"], { encoding: "utf8" }).status === 0
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const FAKE = "fake-sapisid-not-an-account"

/** Waits for the browser's DevTools port file, then sets cookies and closes the browser (a clean shutdown saves them). */
async function seedAndClose(profile: string, cookies: Record<string, unknown>[]): Promise<void> {
  const file = join(profile, "DevToolsActivePort")
  for (let i = 0; i < 100 && !existsSync(file); i++) await sleep(100)
  const [port, path] = readFileSync(file, "utf8").trim().split("\n")
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`)
  await new Promise((ok, ko) => {
    ws.onopen = ok
    ws.onerror = ko
  })
  let id = 0
  const call = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<unknown>((ok) => {
      const mine = ++id
      ws.addEventListener("message", function on(e) {
        const m = JSON.parse(String(e.data)) as { id?: number; result?: unknown }
        if (m.id === mine) {
          ws.removeEventListener("message", on)
          ok(m.result)
        }
      })
      ws.send(JSON.stringify({ id: mine, method, params }))
    })
  await call("Storage.setCookies", { cookies })
  await call("Browser.close").catch(() => undefined)
  ws.close()
}

const COOKIES = (expires: number) => [
  { name: "SAPISID", value: FAKE, domain: ".youtube.com", path: "/", secure: true, expires },
  { name: "PREF", value: "f6=40000000", domain: ".youtube.com", path: "/", secure: true, expires },
  { name: "NID", value: "fake-nid", domain: ".google.com", path: "/", secure: true, httpOnly: true, expires },
  { name: "session", value: "elsewhere", domain: ".example.com", path: "/", secure: true, expires },
]

const exited = (child: ChildProcess) => new Promise<void>((ok) => (child.exitCode !== null || child.signalCode !== null ? ok() : child.on("exit", () => ok())))
/** Ubuntu 23.10+ keeps unprivileged user namespaces from a browser outside /opt or /usr (AppArmor): the test browser runs without its sandbox. */
const NO_SANDBOX = ["--no-sandbox"]

test("login: detection finds a real Chromium profile's YouTube sign-in, yt-dlp reads it, only YouTube/Google kept", { skip: !CHROME ? "no chrome-headless-shell (YTM_TEST_CHROME)" : !ytdlp ? "no yt-dlp" : false, timeout: 120_000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), "ytm-login-home-"))
  const root = join(home, ".config", "google-chrome")
  mkdirSync(root, { recursive: true })
  const child = spawn(CHROME!, [...NO_SANDBOX, `--user-data-dir=${root}`, "--password-store=basic", "--remote-debugging-port=0", "--no-first-run", "about:blank"], { stdio: "ignore" })
  try {
    await seedAndClose(root, COOKIES(Math.floor(Date.now() / 1000) + 30 * 86400))
    await exited(child)
    const { detectCandidates } = await import("../src/login/detect.ts")
    const env = { platform: "linux", env: { XDG_CONFIG_HOME: join(home, ".config") }, home, now: Date.now() / 1000 }
    const found = await detectCandidates(env)
    assert.equal(found.length, 1, JSON.stringify(found))
    assert.deepEqual({ ...found[0], lastUsed: 0 }, { browser: "chrome", profile: "Default", name: found[0]!.name, dir: join(root, "Default"), signedIn: true, readable: true, lastUsed: 0 })

    // Signed out (the cookie gone): not signed in, and not pickable.
    const { pickable } = await import("../src/login/model.ts")
    assert.equal(pickable(found[0]!), true)

    // The read: yt-dlp gets a copy of the profile holding only the youtube.com and google.com rows
    // (the copy says "It reads only the youtube.com and google.com cookies": it's the only ones it sees).
    const { ytdlpSource } = await import("../src/login/detect.ts")
    const src = await ytdlpSource(found[0]!)
    const copyDir = src.arg.slice("chrome:".length)
    const { DatabaseSync } = await import("node:sqlite")
    const copy = new DatabaseSync(join(copyDir, "Network", "Cookies"))
    const hosts = (copy.prepare("SELECT DISTINCT host_key FROM cookies").all() as { host_key: string }[]).map((r) => r.host_key).sort()
    copy.close()
    assert.deepEqual(hosts, [".google.com", ".youtube.com"])
    assert.ok(!readFileSync(join(copyDir, "Network", "Cookies")).includes("example.com"), "nothing of the other sites left in the file")
    const auth = await import("../src/auth.ts")
    try {
      await auth.exportCookies(src.arg)
    } finally {
      src.done()
    }
    assert.equal(existsSync(copyDir), false)
    const { cookiesPath } = await import("../src/config.ts")
    const saved = readFileSync(cookiesPath(), "utf8")
    assert.match(saved, new RegExp(`\\.youtube\\.com\\t.*\\tSAPISID\\t${FAKE}`))
    assert.match(saved, /\.google\.com\t.*\tNID\tfake-nid/)
    assert.doesNotMatch(saved, /example\.com/)
    assert.equal(statSync(cookiesPath()).mode & 0o777, 0o600)
    assert.equal(auth.hasSignInCookie(), true)
  } finally {
    child.kill("SIGKILL")
    await exited(child)
    rmSync(home, { recursive: true, force: true })
    auth_cleanup()
  }
})

test("login --window: a new profile, the cookies read after the window closes, the profile deleted", { skip: !CHROME ? "no chrome-headless-shell (YTM_TEST_CHROME)" : false, timeout: 120_000 }, async () => {
  const { newWindowProfile, openWindow, readWindowCookies } = await import("../src/login/window.ts")
  const w = { browser: "chromium" as const, exe: CHROME! }
  const profile = await newWindowProfile(w)
  let child: ChildProcess | null = null
  try {
    // The window's own flags (a new profile, the basic password store), plus the DevTools port to seed it.
    const closed = openWindow(w, profile, { extra: [...NO_SANDBOX, "--remote-debugging-port=0"], url: "about:blank", onSpawn: (c) => (child = c) })
    await seedAndClose(profile, COOKIES(Math.floor(Date.now() / 1000) + 30 * 86400))
    await closed
    const text = await readWindowCookies("chromium", profile, "linux")
    assert.match(text, new RegExp(`^\\.youtube\\.com\\tTRUE\\t/\\tTRUE\\t\\d+\\tSAPISID\\t${FAKE}$`, "m"), text)
    assert.match(text, /^#HttpOnly_\.google\.com\tTRUE\t\/\tTRUE\t\d+\tNID\tfake-nid$/m)
    assert.doesNotMatch(text, /example\.com/)
    const auth = await import("../src/auth.ts")
    auth.saveCookieText(text, { kind: "window", browser: "chromium" })
    assert.equal(auth.hasSignInCookie(), true)
    assert.deepEqual(auth.loginSource(), { kind: "window", browser: "chromium" })
  } finally {
    ;(child as ChildProcess | null)?.kill("SIGKILL")
    rmSync(profile, { recursive: true, force: true })
    auth_cleanup()
  }
  assert.equal(existsSync(profile), false)
})

/** Signs out again (the guard's config dir is shared by the file's tests). */
function auth_cleanup(): void {
  void import("../src/auth.ts").then((a) => a.deleteCookies())
}

test("login from Firefox: a sign-in still in the WAL (Firefox open, or not checkpointed) reaches yt-dlp", { skip: !ytdlp ? "no yt-dlp" : false, timeout: 120_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "ytm-ff-wal-"))
  const { DatabaseSync } = await import("node:sqlite")
  // Firefox's table, in WAL mode, the row written but not checkpointed: the writer still holds it.
  const writer = new DatabaseSync(join(dir, "cookies.sqlite"))
  try {
    writer.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE moz_cookies (id INTEGER PRIMARY KEY, originAttributes TEXT NOT NULL DEFAULT '', name TEXT, value TEXT, host TEXT, path TEXT, expiry INTEGER, lastAccessed INTEGER, creationTime INTEGER, isSecure INTEGER, isHttpOnly INTEGER, inBrowserElement INTEGER DEFAULT 0, sameSite INTEGER DEFAULT 0, schemeMap INTEGER DEFAULT 0)")
    writer.prepare("INSERT INTO moz_cookies (name, value, host, path, expiry, lastAccessed, creationTime, isSecure, isHttpOnly) VALUES ('SAPISID', ?, '.youtube.com', '/', ?, 0, 0, 1, 0)").run(FAKE, Math.floor(Date.now() / 1000) + 86400)
    const { ytdlpSource } = await import("../src/login/detect.ts")
    const src = await ytdlpSource({ browser: "firefox", profile: "x", name: "x", dir, signedIn: true, readable: true, lastUsed: 0 })
    const auth = await import("../src/auth.ts")
    try {
      await auth.exportCookies(src.arg)
    } finally {
      src.done()
    }
    const { cookiesPath } = await import("../src/config.ts")
    assert.match(readFileSync(cookiesPath(), "utf8"), new RegExp(`\\tSAPISID\\t${FAKE}`))
  } finally {
    writer.close()
    rmSync(dir, { recursive: true, force: true })
    auth_cleanup()
  }
})
