/**
 * The red-team's second pass on `ytm login` (2026-12-08): a sign-out a running yt-dlp undid, a
 * Firefox open with its lock, leftovers after a SIGKILL, Windows quoting, the ownership of a
 * window's profile, Firefox rows that name other sites, errors that printed paths, an agent at
 * the picker. Made-up profiles and a fake yt-dlp only.
 */
import "./guard.ts"
import assert from "node:assert/strict"
import { execFile, spawn } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"
import { setLang } from "../src/i18n/index.ts"

const FAKE = "fake-sapisid-not-an-account"
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Every file under `dir` whose text holds `needle`. */
function holding(dir: string, needle: string): string[] {
  const out: string[] = []
  const walk = (d: string) => {
    let entries: import("node:fs").Dirent[] = []
    try {
      entries = readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else {
        try {
          if (readFileSync(p, "utf8").includes(needle)) out.push(p)
        } catch {
          // Gone meanwhile.
        }
      }
    }
  }
  walk(dir)
  return out
}

describe("N2: a sign-out stays signed out", () => {
  test("a yt-dlp still running at sign-out can't write the session back anywhere", { skip: process.platform === "win32" ? "a POSIX fake yt-dlp" : false, timeout: 30_000 }, async () => {
    const bin = mkdtempSync(join(tmpdir(), "ytm-fake-ytdlp-"))
    // yt-dlp's exit: its jar written back into the --cookies file (yt-dlp: open(file, "w")).
    const fake = join(bin, "yt-dlp")
    const ranFile = join(bin, "ran.txt")
    writeFileSync(fake, `#!${process.execPath}
const fs = require("fs")
const at = process.argv.indexOf("--cookies")
fs.appendFileSync(${JSON.stringify(ranFile)}, at > 0 ? fs.readFileSync(process.argv[at + 1], "utf8") : "no cookies")
setTimeout(() => {
  if (at > 0) try { fs.writeFileSync(process.argv[at + 1], ".youtube.com\\tTRUE\\t/\\tTRUE\\t0\\tSAPISID\\t${FAKE}\\n") } catch {}
  console.log("https://example.invalid/audio")
}, 700)
`)
    chmodSync(fake, 0o755)
    try {
      const auth = await import("../src/auth.ts")
      const { cookiesPath } = await import("../src/config.ts")
      const { runtimeDir } = await import("../src/paths.ts")
      const { Streams } = await import("../src/stream.ts")
      auth.saveCookieText(`.youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\t${FAKE}\n`, { kind: "file" })
      const streams = new Streams(cookiesPath())
      ;(streams as unknown as { ytdlp: string }).ytdlp = fake
      const pending = streams.url("abcdefghijk").catch(() => "")
      await sleep(150)
      // ytm logout + the daemon's auth.reload.
      await auth.signOut()
      await streams.setCookies(null)
      await pending
      await sleep(1200)
      const ranText = existsSync(ranFile) ? readFileSync(ranFile, "utf8") : "(did not run)"
      assert.match(ranText, new RegExp(`SAPISID\\t${FAKE}`), `the fake yt-dlp ran, with the session: ${ranText}`)
      assert.deepEqual(holding(runtimeDir(), FAKE), [], "the session came back in the runtime dir")
      assert.equal(existsSync(cookiesPath()), false)
    } finally {
      rmSync(bin, { recursive: true, force: true })
    }
  })

  test("a file a child creates is the user's alone (umask 077 at spawn)", { skip: process.platform === "win32" ? "POSIX modes" : false }, async () => {
    const { spawnPrivate } = await import("../src/config.ts")
    const dir = mkdtempSync(join(tmpdir(), "ytm-umask-"))
    try {
      await new Promise((done) => spawnPrivate(() => execFile("sh", ["-c", `echo x > ${JSON.stringify(join(dir, "jar.txt"))}`], done)))
      assert.equal(statSync(join(dir, "jar.txt")).mode & 0o777, 0o600)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

/**
 * Firefox while it runs: its cookies.sqlite in WAL mode with an exclusive lock held by another
 * process, and the sign-in only in the -wal (not checkpointed yet). Returns the writer to stop.
 */
async function firefoxOpen(dir: string): Promise<{ stop: () => Promise<void> }> {
  mkdirSync(dir, { recursive: true })
  const db = join(dir, "cookies.sqlite")
  const script = `const { DatabaseSync } = require("node:sqlite")
const d = new DatabaseSync(${JSON.stringify(db)})
d.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE moz_cookies (id INTEGER PRIMARY KEY, originAttributes TEXT NOT NULL DEFAULT '', name TEXT, value TEXT, host TEXT, path TEXT, expiry INTEGER, lastAccessed INTEGER, creationTime INTEGER, isSecure INTEGER, isHttpOnly INTEGER); INSERT INTO moz_cookies (name, value, host, path, expiry, lastAccessed, creationTime, isSecure, isHttpOnly) VALUES ('PREF', 'x', '.youtube.com', '/', 9999999999, 0, 0, 1, 0); PRAGMA wal_checkpoint(TRUNCATE);")
d.exec("PRAGMA locking_mode=EXCLUSIVE")
d.prepare("INSERT INTO moz_cookies (name, value, host, path, expiry, lastAccessed, creationTime, isSecure, isHttpOnly) VALUES ('SAPISID', ?, '.youtube.com', '/', 9999999999, 0, 1, 1, 0)").run(${JSON.stringify(FAKE)})
console.log("ready")
setInterval(() => {}, 1000)`
  const child = spawn(process.execPath, ["-e", script], { stdio: ["ignore", "pipe", "inherit"] })
  await new Promise<void>((ok) => child.stdout!.on("data", (b) => String(b).includes("ready") && ok()))
  return {
    stop: () =>
      new Promise<void>((ok) => {
        child.once("exit", () => ok())
        child.kill("SIGKILL")
      }),
  }
}

describe("N1: Firefox open (an exclusive lock, the sign-in in the -wal)", () => {
  test("detection says it can't tell (pickable), not 'not signed in'; the read after the yes gets the sign-in", async () => {
    setLang("en")
    const home = mkdtempSync(join(tmpdir(), "ytm-home-"))
    const root = join(home, ".mozilla", "firefox")
    const ff = await firefoxOpen(join(root, "a.default-release"))
    writeFileSync(join(root, "profiles.ini"), "[Profile0]\nName=default-release\nIsRelative=1\nPath=a.default-release\n")
    try {
      const { detectCandidates, ytdlpSource } = await import("../src/login/detect.ts")
      const { pickable, listWarnings } = await import("../src/login/model.ts")
      const [c] = await detectCandidates({ platform: "linux", env: { XDG_CONFIG_HOME: join(home, ".config") }, home, now: Date.now() / 1000 })
      assert.ok(c)
      assert.notEqual(c.signedIn, false, "a profile Firefox holds was shown as not signed in")
      assert.equal(c.busy, true)
      assert.equal(pickable(c), true)
      assert.match(listWarnings([c])[0]!, /^Firefox is open, so ytm can't check it for a sign-in now; you can still pick it\.$/)
      // Before the yes nothing was copied; after it, the copy yt-dlp reads holds the sign-in.
      const src = await ytdlpSource(c)
      const { DatabaseSync } = await import("node:sqlite")
      const copy = new DatabaseSync(join(src.arg.slice("firefox:".length), "cookies.sqlite"))
      const names = (copy.prepare("SELECT name FROM moz_cookies ORDER BY name").all() as { name: string }[]).map((r) => r.name)
      copy.close()
      assert.deepEqual(names, ["PREF", "SAPISID"])
      const rawLeft = existsSync(join(src.arg.slice("firefox:".length), "..", "raw"))
      src.done()
      assert.equal(rawLeft, false, "the raw copy (every site's cookies) outlived the read")
    } finally {
      await ff.stop()
      rmSync(home, { recursive: true, force: true })
    }
  })
})

describe("N5 and H2's residue: leftovers belong to a living ytm or go", () => {
  test("another ytm's live window and temp dir survive a sign-out and a sweep; after its SIGKILL they go", async () => {
    const { cacheDir } = await import("../src/paths.ts")
    const window = join(cacheDir(), "login-window-other")
    mkdirSync(join(window, "Default"), { recursive: true })
    const owner = join(import.meta.dirname, "..", "src", "login", "owner.ts")
    const temp = join(import.meta.dirname, "..", "src", "login", "temp.ts")
    // Another ytm: it owns the window and a private temp dir with a filtered cookie database.
    const script = `import { claim } from ${JSON.stringify(owner)}
import { privateTemp } from ${JSON.stringify(temp)}
import { writeFileSync } from "node:fs"
claim(${JSON.stringify(window)})
const dir = privateTemp("ytm-read-")
writeFileSync(dir + "/cookies.sqlite", "filtered")
console.log(dir)
setInterval(() => {}, 1000)`
    const child = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: ["ignore", "pipe", "inherit"], env: process.env })
    const dir = await new Promise<string>((ok) => child.stdout!.once("data", (b) => ok(String(b).trim())))
    const { sweepWindowProfiles } = await import("../src/login/window.ts")
    const { sweepPrivateTemps } = await import("../src/login/temp.ts")
    const auth = await import("../src/auth.ts")
    await auth.signOut()
    await sweepPrivateTemps()
    assert.equal(existsSync(window), true, "sign-out deleted another running ytm's window")
    assert.equal(existsSync(dir), true, "a sweep deleted a living ytm's temp dir")
    // SIGKILL: no exit hook runs; its pid may be reused, its socket can't be.
    await new Promise<void>((ok) => {
      child.once("exit", () => ok())
      child.kill("SIGKILL")
    })
    await sweepWindowProfiles()
    await sweepPrivateTemps()
    assert.equal(existsSync(window), false, "a crashed ytm's window stayed")
    assert.equal(existsSync(dir), false, "a crashed ytm's temp dir (a cookie database) stayed")
  })
})

describe("N6: Firefox rows that name another site, and hosts with a hidden suffix", () => {
  test("only rows with no origin attributes and an exact youtube.com/google.com host reach yt-dlp", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ytm-ff-"))
    try {
      const { DatabaseSync } = await import("node:sqlite")
      const db = new DatabaseSync(join(dir, "cookies.sqlite"))
      db.exec("CREATE TABLE moz_cookies (id INTEGER PRIMARY KEY, originAttributes TEXT NOT NULL DEFAULT '', name TEXT, value TEXT, host TEXT, path TEXT, expiry INTEGER, lastAccessed INTEGER, creationTime INTEGER, isSecure INTEGER, isHttpOnly INTEGER)")
      const add = db.prepare("INSERT INTO moz_cookies (originAttributes, name, value, host, path, expiry, lastAccessed, creationTime, isSecure, isHttpOnly) VALUES (?, ?, 'v', ?, '/', 9999999999, 0, ?, 1, 0)")
      let n = 0
      add.run("", "SAPISID", ".youtube.com", n++)
      add.run("", "NID", "accounts.google.com", n++)
      add.run("^firstPartyDomain=shop.example", "FPD", ".youtube.com", n++)
      add.run("^userContextId=2", "CONTAINER", ".youtube.com", n++)
      add.run("^partitionKey=%28https%2Cshop.example%29", "CHIPS", ".youtube.com", n++)
      add.run("", "NUL", ".youtube.com\u0000.evil.com", n++)
      add.run("", "LOOKALIKE", ".notyoutube.com", n++)
      add.run("", "UPPER", ".YouTube.com\u000a", n++)
      db.close()
      const { ytdlpSource, keepHost } = await import("../src/login/detect.ts")
      const src = await ytdlpSource({ browser: "firefox", profile: "x", name: "x", dir, signedIn: true, readable: true, lastUsed: 0 })
      const copy = new DatabaseSync(join(src.arg.slice("firefox:".length), "cookies.sqlite"))
      const names = (copy.prepare("SELECT name FROM moz_cookies ORDER BY name").all() as { name: string }[]).map((r) => r.name)
      copy.close()
      const bytes = readFileSync(join(src.arg.slice("firefox:".length), "cookies.sqlite"))
      src.done()
      assert.deepEqual(names, ["NID", "SAPISID"])
      assert.ok(!bytes.includes("shop.example") && !bytes.includes("evil.com"))
      assert.equal(keepHost(".youtube.com\u0000.evil.com"), false)
      assert.equal(keepHost("music.youtube.com"), true)
      assert.equal(keepHost("youtube.com.evil.net"), false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("third pass: what a SIGKILL or a broken copy leaves", () => {
  test("C3: a SIGKILLed ytm's owner socket is swept at the next start; a living one stays", { skip: process.platform === "win32" ? "named pipes go with their process" : false }, async () => {
    const owner = join(import.meta.dirname, "..", "src", "login", "owner.ts")
    const child = spawn(process.execPath, ["--input-type=module", "-e", `import { ownerToken } from ${JSON.stringify(owner)}\nconsole.log(ownerToken())\nsetInterval(() => {}, 1000)`], { stdio: ["ignore", "pipe", "inherit"] })
    const sock = await new Promise<string>((ok) => child.stdout!.once("data", (b) => ok(String(b).trim())))
    const { ownerToken, sweepOwnerSockets } = await import("../src/login/owner.ts")
    const mine = ownerToken()
    await sweepOwnerSockets()
    assert.equal(existsSync(sock), true, "a living ytm's socket was swept")
    await new Promise<void>((ok) => {
      child.once("exit", () => ok())
      child.kill("SIGKILL")
    })
    assert.equal(existsSync(sock), true, "the socket file outlives a SIGKILL (the point of the sweep)")
    await sweepOwnerSockets()
    assert.equal(existsSync(sock), false)
    assert.equal(existsSync(mine), true, "this process's own socket was swept")
  })

  test("P1: a cookie copy that can't be made private stops the run with its reason, never a run without cookies", { skip: process.platform === "win32" || process.getuid?.() === 0 ? "POSIX permissions" : false }, async () => {
    const auth = await import("../src/auth.ts")
    const { cookiesPath } = await import("../src/config.ts")
    const { runtimeDir } = await import("../src/paths.ts")
    const { Streams } = await import("../src/stream.ts")
    auth.saveCookieText(`.youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\t${FAKE}\n`, { kind: "file" })
    const ran = join(mkdtempSync(join(tmpdir(), "ytm-ran-")), "ran")
    const bin = mkdtempSync(join(tmpdir(), "ytm-fake-ytdlp-"))
    writeFileSync(join(bin, "yt-dlp"), `#!${process.execPath}\nrequire("fs").writeFileSync(${JSON.stringify(ran)}, "")\nconsole.log("https://example.invalid/a")\n`)
    chmodSync(join(bin, "yt-dlp"), 0o755)
    void runtimeDir
    const streams = new Streams(cookiesPath())
    ;(streams as unknown as { ytdlp: string }).ytdlp = join(bin, "yt-dlp")
    // The copy can't be made (an unreadable file stands in for Windows' icacls failing).
    chmodSync(cookiesPath(), 0o000)
    try {
      await assert.rejects(streams.url("abcdefghijk"), /EACCES|permission denied/i)
      assert.equal(existsSync(ran), false, "yt-dlp ran without the cookies")
    } finally {
      chmodSync(cookiesPath(), 0o600)
      auth.deleteCookies()
      rmSync(bin, { recursive: true, force: true })
    }
  })

  test("P3: ytm logout with no daemon running deletes every per-run cookie copy (an orphaned mpv's too)", async () => {
    const { runtimeDir } = await import("../src/paths.ts")
    const { ytm } = await import("./helpers.ts")
    const copy = join(runtimeDir(), "ytdlp-orphan")
    mkdirSync(copy, { recursive: true })
    writeFileSync(join(copy, "cookies.txt"), `.youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\t${FAKE}\n`)
    const r = ytm(["logout"])
    assert.equal(r.code, 0, r.stderr)
    assert.equal(existsSync(copy), false)
  })
})
