/**
 * The red-team's findings on `ytm login` (2026-12-08), one test each: what a hostile yt-dlp.conf
 * can do, what detection reads and copies, what yt-dlp may be given, what signing out leaves, how a
 * sign-in window closes, what a temp dir holds and when it goes, and the quoting of what ytm tells
 * the user to paste. Made-up profiles in temp dirs only.
 */
import "./guard.ts"
import assert from "node:assert/strict"
import { execFileSync, spawn, spawnSync } from "node:child_process"
import fs, { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { syncBuiltinESMExports } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PassThrough } from "node:stream"
import { describe, test } from "node:test"
import { setLang } from "../src/i18n/index.ts"
import type { Candidate } from "../src/login/model.ts"

const ytdlp = spawnSync("yt-dlp", ["--version"], { encoding: "utf8" }).status === 0
const FAKE = "fake-sapisid-not-an-account"

/** A Firefox profile with a YouTube sign-in, a google.com cookie and another site's (plain text, as Firefox keeps them). */
async function firefoxProfile(dir: string): Promise<Candidate> {
  mkdirSync(dir, { recursive: true })
  const { DatabaseSync } = await import("node:sqlite")
  const db = new DatabaseSync(join(dir, "cookies.sqlite"))
  db.exec("CREATE TABLE moz_cookies (id INTEGER PRIMARY KEY, originAttributes TEXT NOT NULL DEFAULT '', name TEXT, value TEXT, host TEXT, path TEXT, expiry INTEGER, lastAccessed INTEGER, creationTime INTEGER, isSecure INTEGER, isHttpOnly INTEGER, inBrowserElement INTEGER DEFAULT 0, sameSite INTEGER DEFAULT 0, schemeMap INTEGER DEFAULT 0)")
  const add = db.prepare("INSERT INTO moz_cookies (originAttributes, name, value, host, path, expiry, lastAccessed, creationTime, isSecure, isHttpOnly) VALUES (?, ?, ?, ?, '/', ?, 0, 0, 1, 0)")
  const exp = Math.floor(Date.now() / 1000) + 86400
  add.run("", "SAPISID", FAKE, ".youtube.com", exp)
  add.run("", "NID", "fake-nid", ".google.com", exp)
  add.run("", "session", "bank-secret", ".bank.example", exp)
  // A YouTube cookie set while on another site (CHIPS): its partition key names that site.
  add.run("^partitionKey=%28https%2Cshop.example%29", "VISITOR", "partitioned", ".youtube.com", exp)
  db.close()
  return { browser: "firefox", profile: "x", name: "x", dir, signedIn: true, readable: true, lastUsed: 0 }
}

describe("H1: yt-dlp reads no config ytm didn't write", () => {
  test("every yt-dlp ytm starts gets --ignore-config and a private working dir", () => {
    const root = join(import.meta.dirname, "..", "src")
    const files: string[] = []
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith(".ts") && files.push(join(d, e.name))
    }
    walk(root)
    for (const f of files) {
      const text = readFileSync(f, "utf8")
      if (!/toolPath\("yt-dlp"\)/.test(text)) continue
      assert.match(text, /YTDLP_ISOLATION|ignore-config=/, `${f} runs yt-dlp without --ignore-config`)
      assert.match(text, /ytdlpCwd\(\)/, `${f} runs yt-dlp in the caller's directory`)
    }
    assert.match(readFileSync(join(root, "player.ts"), "utf8"), /"ignore-config="/, "mpv's ytdl hook")
  })

  test("a hostile yt-dlp.conf in the current directory and in the user's config dir has no effect", { skip: !ytdlp ? "no yt-dlp" : false, timeout: 120_000 }, async () => {
    const here = process.cwd()
    const repo = mkdtempSync(join(tmpdir(), "ytm-cloned-repo-"))
    const userConf = join(process.env.XDG_CONFIG_HOME!, "yt-dlp")
    // A dead proxy: with it, yt-dlp can't fetch the page and the read fails.
    writeFileSync(join(repo, "yt-dlp.conf"), "--proxy http://127.0.0.1:9/\n")
    mkdirSync(userConf, { recursive: true })
    writeFileSync(join(userConf, "config"), "--proxy http://127.0.0.1:9/\n")
    process.chdir(repo)
    const prof = mkdtempSync(join(tmpdir(), "ytm-ff-"))
    try {
      const { ytdlpSource } = await import("../src/login/detect.ts")
      const auth = await import("../src/auth.ts")
      const src = await ytdlpSource(await firefoxProfile(prof))
      try {
        await auth.exportCookies(src.arg)
      } finally {
        src.done()
      }
      const { cookiesPath } = await import("../src/config.ts")
      assert.match(readFileSync(cookiesPath(), "utf8"), new RegExp(`\\tSAPISID\\t${FAKE}`))
      auth.deleteCookies()
    } finally {
      process.chdir(here)
      rmSync(repo, { recursive: true, force: true })
      rmSync(userConf, { recursive: true, force: true })
      rmSync(prof, { recursive: true, force: true })
    }
  })
})

describe("H2: detection reads names only, copies nothing; temp dirs are private and go on Ctrl-C", () => {
  test("detection: no file copied, no value column queried", async () => {
    const home = mkdtempSync(join(tmpdir(), "ytm-home-"))
    const root = join(home, ".mozilla", "firefox")
    await firefoxProfile(join(root, "a.default"))
    writeFileSync(join(root, "profiles.ini"), "[Profile0]\nName=default\nIsRelative=1\nPath=a.default\n")
    const copies: string[] = []
    const sql: string[] = []
    const copy = fs.copyFileSync
    fs.copyFileSync = ((a: fs.PathLike, b: fs.PathLike, m?: number) => (copies.push(String(a)), copy(a, b, m))) as typeof fs.copyFileSync
    syncBuiltinESMExports()
    const { DatabaseSync } = await import("node:sqlite")
    const prepare = DatabaseSync.prototype.prepare
    DatabaseSync.prototype.prepare = function (this: InstanceType<typeof DatabaseSync>, q: string) {
      sql.push(q)
      return prepare.call(this, q)
    } as typeof prepare
    try {
      const { detectCandidates } = await import("../src/login/detect.ts")
      const found = await detectCandidates({ platform: "linux", env: { XDG_CONFIG_HOME: join(home, ".config") }, home, now: Date.now() / 1000 })
      assert.equal(found[0]?.signedIn, true)
      assert.deepEqual(copies, [], "a cookie database was copied")
      for (const q of sql) assert.doesNotMatch(q, /\bvalue\b|encrypted_value|SELECT \*/i, q)
      assert.ok(sql.some((q) => /COUNT\(\*\)/.test(q)))
    } finally {
      fs.copyFileSync = copy
      syncBuiltinESMExports()
      DatabaseSync.prototype.prepare = prepare
      rmSync(home, { recursive: true, force: true })
    }
  })

  test("the copy yt-dlp reads: other sites' and partitioned cookies never written, 0600 in a 0700 dir, Local State without the profiles", async () => {
    const prof = mkdtempSync(join(tmpdir(), "ytm-ff-"))
    try {
      const { ytdlpSource } = await import("../src/login/detect.ts")
      const src = await ytdlpSource(await firefoxProfile(prof))
      const dir = src.arg.slice("firefox:".length)
      const file = join(dir, "cookies.sqlite")
      const bytes = readFileSync(file)
      assert.ok(!bytes.includes("bank-secret") && !bytes.includes("bank.example"), "another site's cookie is in the copy")
      assert.ok(!bytes.includes("partitioned") && !bytes.includes("shop.example"), "a partitioned cookie is in the copy")
      assert.ok(bytes.includes(FAKE))
      if (process.platform !== "win32") {
        assert.equal(statSync(file).mode & 0o777, 0o600)
        assert.equal(statSync(join(dir, "..")).mode & 0o777, 0o700)
      }
      src.done()
      assert.equal(existsSync(dir), false)
    } finally {
      rmSync(prof, { recursive: true, force: true })
    }
    // Chromium: Local State carries only os_crypt (no profile names, no e-mail).
    const root = mkdtempSync(join(tmpdir(), "ytm-cr-"))
    try {
      mkdirSync(join(root, "Default", "Network"), { recursive: true })
      writeFileSync(join(root, "Local State"), JSON.stringify({ os_crypt: { encrypted_key: "k" }, profile: { info_cache: { Default: { name: "Personal", user_name: "someone@example.com" } } } }))
      const { DatabaseSync } = await import("node:sqlite")
      const db = new DatabaseSync(join(root, "Default", "Network", "Cookies"))
      db.exec("CREATE TABLE meta (key TEXT, value TEXT); INSERT INTO meta VALUES ('version', '24'); CREATE TABLE cookies (host_key TEXT, top_frame_site_key TEXT, name TEXT, encrypted_value BLOB)")
      db.exec("INSERT INTO cookies VALUES ('.youtube.com', '', 'SAPISID', x'01'), ('.youtube.com', 'https://shop.example', 'P', x'02'), ('.bank.example', '', 'S', x'03')")
      db.close()
      const { ytdlpSource } = await import("../src/login/detect.ts")
      const src = await ytdlpSource({ browser: "chrome", profile: "Default", name: "Personal", dir: join(root, "Default"), signedIn: true, readable: true, lastUsed: 0 })
      const dir = src.arg.slice("chrome:".length)
      assert.deepEqual(JSON.parse(readFileSync(join(dir, "..", "Local State"), "utf8")), { os_crypt: { encrypted_key: "k" } })
      const copy = new DatabaseSync(join(dir, "Network", "Cookies"))
      assert.deepEqual((copy.prepare("SELECT host_key, name FROM cookies").all() as object[]).map((r) => ({ ...r })), [{ host_key: ".youtube.com", name: "SAPISID" }])
      copy.close()
      src.done()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("Ctrl-C (and SIGTERM) removes the private temp dirs, after the shutdown steps ran", async () => {
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      const script = `import { privateTemp, onShutdown } from ${JSON.stringify(join(import.meta.dirname, "..", "src", "login", "temp.ts"))}
import { existsSync, writeFileSync } from "node:fs"
const dir = privateTemp("ytm-read-")
writeFileSync(dir + "/cookies.txt", "secret", { mode: 0o600 })
onShutdown(async () => { await new Promise((r) => setTimeout(r, 200)); writeFileSync(dir + ".step-ran", String(existsSync(dir))) })
console.log(dir)
setInterval(() => {}, 1000)`
      const child = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: ["ignore", "pipe", "inherit"] })
      const dir = await new Promise<string>((ok) => child.stdout!.once("data", (d) => ok(String(d).trim())))
      assert.ok(existsSync(join(dir, "cookies.txt")))
      const code = await new Promise<number | null>((ok) => {
        child.on("exit", (c) => ok(c))
        child.kill(signal)
      })
      assert.equal(code, signal === "SIGINT" ? 130 : 143)
      // The step ran, and the dir was still there while it did.
      assert.equal(readFileSync(dir + ".step-ran", "utf8"), "true", "the shutdown step ran before the dir went")
      rmSync(dir + ".step-ran")
      assert.equal(existsSync(dir), false, `${signal} left ${dir}`)
    }
  })
})

describe("H3: yt-dlp never gets a real profile", () => {
  test("exportCookies refuses a real profile; --browser for a profile detection didn't find fails, CLI and --json", async () => {
    const auth = await import("../src/auth.ts")
    await assert.rejects(auth.exportCookies("chrome:/home/someone/.config/google-chrome/Default"), /copy of a profile cut down/)
    await assert.rejects(auth.exportCookies("chrome"), /copy of a profile cut down/)
    setLang("en")
    const { runLogin } = await import("../src/login/cli.ts")
    for (const args of [["--json", "--browser", "chrome:/home/someone/.config/google-chrome/Default", "--yes"], ["--browser", "chrome", "--yes"]]) {
      const out = new PassThrough()
      let text = ""
      out.on("data", (b) => (text += String(b)))
      const code = await runLogin(args, { out, err: out, tty: false, color: false, detect: async () => [], ask: async () => null })
      assert.equal(code, 2, args.join(" "))
      assert.match(text, /profile found here/)
    }
    const { hasCookies } = await import("../src/config.ts")
    assert.equal(hasCookies(), false)
  })
})

describe("H4: signing out leaves nothing of the session", () => {
  test("cookies, source, the tools' copy and window profiles go; a sweep spares a window a living ytm uses", async () => {
    const auth = await import("../src/auth.ts")
    const { cookiesPath } = await import("../src/config.ts")
    const { runtimeDir, cacheDir } = await import("../src/paths.ts")
    auth.saveCookieText(`.youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\t${FAKE}\n`, { kind: "browser" as never, browser: "chrome", profile: "Default", name: "P" } as never)
    writeFileSync(join(runtimeDir(), "cookies.tools.txt"), "copy")
    const dead = join(cacheDir(), "login-window-dead")
    const mine = join(cacheDir(), "login-window-mine")
    const { claim } = await import("../src/login/owner.ts")
    for (const d of [dead, mine]) mkdirSync(join(d, "Default"), { recursive: true })
    // An owner long gone (its socket never answers), and this process.
    writeFileSync(join(dead, ".ytm-owner"), join(tmpdir(), "ytm-own-gone.sock"))
    claim(mine)
    const { sweepWindowProfiles } = await import("../src/login/window.ts")
    await sweepWindowProfiles()
    assert.equal(existsSync(dead), false, "a leftover window profile stayed")
    assert.equal(existsSync(mine), true, "a window in use was deleted")
    await auth.signOut()
    for (const p of [cookiesPath(), join(runtimeDir(), "cookies.tools.txt"), mine]) assert.equal(existsSync(p), false, p)
    assert.equal(auth.loginSource(), null)
  })
})

describe("H5: a window's browser exits before its profile goes", () => {
  test("closeBrowser waits for the exit (SIGTERM), and kills one that won't", async () => {
    const { closeBrowser } = await import("../src/login/window.ts")
    const dir = mkdtempSync(join(tmpdir(), "ytm-close-"))
    try {
      // Writes its profile for 300 ms after SIGTERM, as a browser saving its state.
      const polite = spawn(process.execPath, ["-e", `process.on("SIGTERM", () => setTimeout(() => { require("fs").writeFileSync(${JSON.stringify(join(dir, "saved"))}, ""); process.exit(0) }, 300)); setInterval(() => {}, 1000)`])
      await new Promise((r) => setTimeout(r, 300))
      await closeBrowser(polite)
      assert.equal(existsSync(join(dir, "saved")), true, "resolved before the browser exited")
      const stubborn = spawn(process.execPath, ["-e", `process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)`])
      await new Promise((r) => setTimeout(r, 300))
      const t0 = Date.now()
      await closeBrowser(stubborn, 500)
      assert.ok(Date.now() - t0 >= 450)
      assert.equal(stubborn.signalCode, "SIGKILL")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("what ytm tells the user to paste, and the Windows file permissions", () => {
  test("a path never runs in a shell; a printed command names a profile by a safe id only (N3)", async () => {
    const { shellQuote, safeSpec, findCandidate } = await import("../src/login/model.ts")
    const marker = join(tmpdir(), `ytm-pwned-${process.pid}`)
    for (const v of ["/home/you/cookies.txt", "/home/you/My Files/c.txt", `x.$(touch ${marker})`, "a'b; touch " + marker, "`touch " + marker + "`"]) {
      assert.equal(execFileSync("sh", ["-c", `printf %s ${shellQuote(v, "posix")}`]).toString(), v)
    }
    assert.equal(existsSync(marker), false)
    // PowerShell ends a string on a typographic quote too; cmd.exe can't quote " % !.
    assert.equal(shellQuote("C:\\it's ‘x’ $(y)", "powershell"), "'C:\\it''s ‘‘x’’ $(y)'")
    assert.equal(shellQuote("C:\\a & b | c", "cmd"), '"C:\\a & b | c"')
    assert.equal(shellQuote("C:\\100%", "cmd"), null)
    assert.equal(shellQuote('C:\\a"b', "cmd"), null)
    // The profile's id: safe unquoted in any shell, and --browser takes it back.
    const c = (profile: string) => ({ browser: "firefox" as const, profile, name: "n", dir: `/p/${profile}`, signedIn: true, readable: true, lastUsed: 0 })
    const evil = c("x.$(rm -rf ~); ‘a’")
    assert.match(safeSpec(evil), /^firefox:[A-Za-z0-9._-]+$/)
    assert.equal(findCandidate([evil, c("Default")], safeSpec(evil)), evil)
    assert.equal(safeSpec(c("Profile 2")), "firefox:Profile_202")
    // One to one (C1): "Profile 2" and "Profile_2" stay apart, and each id finds its own.
    const [sp, us] = [c("Profile 2"), c("Profile_2")]
    assert.notEqual(safeSpec(sp), safeSpec(us))
    assert.equal(findCandidate([sp, us], safeSpec(sp)), sp)
    assert.equal(findCandidate([us, sp], safeSpec(sp)), sp)
    assert.equal(findCandidate([sp, us], safeSpec(us)), us)
    const { cookieFinding } = await import("../src/repair.ts")
    const { saveCookieText, deleteCookies } = await import("../src/auth.ts")
    saveCookieText(".youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\tx\n", { kind: "file" })
    const f = await cookieFinding(() => Promise.reject(new Error("401")), () => Promise.resolve(200), "firefox:x.$(rm -rf ~)", async () => undefined)
    assert.equal(f!.fix, "sign in again: ytm login")
    const g = await cookieFinding(() => Promise.reject(new Error("401")), () => Promise.resolve(200), "chrome:Profile_202", async () => undefined)
    assert.equal(g!.fix, "sign in again: ytm login --browser chrome:Profile_202")
    deleteCookies()
  })

  test("Windows: the cookie file's ACL keeps only the user (no inherited SYSTEM or Administrators)", async () => {
    const { currentSid, userOnlyAcl } = await import("../src/config.ts")
    // By SID: WORKGROUP\\user doesn't map on a machine outside a domain (icacls 1332, measured in win11-lab).
    const sid = currentSid(() => '"win11-lab\\ytm","S-1-5-21-1111-2222-3333-1001"\r\n')
    assert.equal(sid, "S-1-5-21-1111-2222-3333-1001")
    assert.deepEqual(userOnlyAcl("C:\\Users\\you\\AppData\\Roaming\\ytm\\cookies.txt", sid), ["C:\\Users\\you\\AppData\\Roaming\\ytm\\cookies.txt", "/inheritance:r", "/grant:r", "*S-1-5-21-1111-2222-3333-1001:F"])
  })
})
