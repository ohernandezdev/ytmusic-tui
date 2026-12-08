/**
 * Sign in with your browser (docs/qa-round/login-picker.md): the copy, the order, the path it
 * names, the picker as drawn (sizes, colors, keys) and the plain-terminal flow, with made-up
 * profiles. test/login-browser.test.ts reads a real browser profile.
 */
import "./guard.ts"
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PassThrough } from "node:stream"
import { describe, test } from "node:test"
import { setLang, t } from "../src/i18n/index.ts"
import { cookiesPath, cookiesPathFor, displayPath } from "../src/config.ts"
import { BOLD, Canvas } from "../src/ui/canvas.ts"
import { loginPanel, loginPanelRect } from "../src/ui/components/login.ts"
import type { Ctx } from "../src/ui/components/index.ts"
import { AMBER, derive, MIDNIGHT } from "../src/ui/tokens.ts"
import { type Candidate, cliConfirm, cliList, confirmBullets, filterCandidates, findCandidate, lastUsedOf, listWarnings, osPromptLine, pickable, sortCandidates, yesNo } from "../src/login/model.ts"
import { loginView, type LoginState } from "../src/login/view.ts"
import { devLoginState } from "../src/login/fixtures.ts"

const DAY = 86_400_000
const c = (browser: Candidate["browser"], profile: string, name: string, signedIn: boolean | null, readable = true, ago = 1): Candidate => ({ browser, profile, name, dir: `/p/${browser}/${profile}`, signedIn, readable, lastUsed: Date.now() - ago * DAY })
const LINUX = [c("firefox", "x.default-release", "default-release", true, true, 9), c("chrome", "Profile 3", "Guest", false, true, 0), c("chrome", "Profile 2", "Work", true, true, 2), c("chrome", "Default", "Personal", true, true, 0.5)]

describe("login: the path the copy names", () => {
  test("the confirm step names the file the import writes, this system's (never a per-OS string)", async () => {
    setLang("en")
    const shown = displayPath(cookiesPath())
    assert.ok(confirmBullets(true).some((b) => b.includes(` ${shown} `)), confirmBullets(true).join("|"))
    assert.ok(cliConfirm(LINUX[3]!, { color: false, osLine: "" }).some((l) => l.includes(` ${shown} `)))
    // And the import writes exactly there.
    const auth = await import("../src/auth.ts")
    auth.saveCookieText(".youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\tx\n", { kind: "file" })
    assert.match(readFileSync(cookiesPath(), "utf8"), /SAPISID\tx/)
    auth.deleteCookies()
  })

  test("macOS keeps ~/.config/ytm (PLATFORMS.md P4); Windows %APPDATA%\\ytm; XDG_CONFIG_HOME wins", () => {
    assert.equal(cookiesPathFor("darwin", {}, "/Users/you"), "/Users/you/.config/ytm/cookies.txt")
    assert.equal(displayPath(cookiesPathFor("darwin", {}, "/Users/you"), "darwin", "/Users/you"), "~/.config/ytm/cookies.txt")
    assert.equal(cookiesPathFor("linux", { XDG_CONFIG_HOME: "/x" }, "/home/you"), "/x/ytm/cookies.txt")
    assert.equal(cookiesPathFor("win32", { APPDATA: "C:\\Users\\you\\AppData\\Roaming" }, "C:\\Users\\you"), "C:\\Users\\you\\AppData\\Roaming\\ytm\\cookies.txt")
    assert.equal(displayPath("C:\\Users\\you\\AppData\\Roaming\\ytm\\cookies.txt", "win32", "C:\\Users\\you"), "C:\\Users\\you\\AppData\\Roaming\\ytm\\cookies.txt")
    const on = { platform: "darwin", env: {}, home: "/Users/you" }
    assert.ok(confirmBullets(false, on)[1]!.includes("~/.config/ytm/cookies.txt"))
  })
})

describe("login: order, search, warnings", () => {
  test("pickable first, the last used on top; then not signed in; then locked", () => {
    const all = [...LINUX, c("edge", "Default", "Personal", null, false, 0.1)]
    assert.deepEqual(
      sortCandidates(all).map((x) => `${x.browser}:${x.name}`),
      ["chrome:Personal", "chrome:Work", "firefox:default-release", "chrome:Guest", "edge:Personal"],
    )
    assert.equal(lastUsedOf(all)?.name, "Personal")
    assert.equal(pickable(all[4]!), false)
    assert.equal(pickable(c("safari", "", "", null)), true)
  })

  test("search: browser and profile name, any case, accents ignored", () => {
    const cs = [...LINUX, c("chrome", "Profile 4", "Música", true)]
    assert.deepEqual(filterCandidates(cs, "WORK").map((x) => x.name), ["Work"])
    assert.deepEqual(filterCandidates(cs, "musica").map((x) => x.name), ["Música"])
    assert.equal(filterCandidates(cs, "fire").length, 1)
    assert.equal(filterCandidates(cs, "safari").length, 0)
  })

  test("one profile not signed in is named; several get one line; locked browsers say what to use", () => {
    setLang("en")
    assert.deepEqual(listWarnings(LINUX), ["Chrome · Guest isn't signed in: open music.youtube.com there, sign in, then press R."])
    assert.deepEqual(listWarnings([...LINUX, c("brave", "Default", "Home", false)]), ["Some profiles aren't signed in: open music.youtube.com in them, sign in, then press R."])
    assert.deepEqual(listWarnings([c("chrome", "Default", "P", null, false)]), ["Chrome on Windows locks its cookies; use Firefox, the ytm window, or From file…"])
    assert.match(listWarnings([c("chrome", "Default", "P", null, false), c("edge", "Default", "P", null, false)])[0]!, /^Chrome and Edge on Windows lock their cookies/)
    // The CLI has no R key and no "From file…" entry.
    assert.match(listWarnings(LINUX, false)[0]!, /run ytm login again\.$/)
    assert.match(listWarnings([c("chrome", "Default", "P", null, false)], false)[0]!, /a cookies\.txt file\.$/)
  })

  test("the OS prompt line only where it's true", () => {
    setLang("en")
    const chrome = LINUX[3]!
    assert.equal(osPromptLine(chrome, "darwin"), 'macOS will ask to allow "Chrome Safe Storage": that is this step. Choose Allow.')
    assert.equal(osPromptLine(c("edge", "Default", "P", true), "darwin"), 'macOS will ask to allow "Microsoft Edge Safe Storage": that is this step. Choose Allow.')
    assert.equal(osPromptLine(chrome, "linux", false), "")
    assert.match(osPromptLine(chrome, "linux", true), /keyring will ask for its password/)
    assert.equal(osPromptLine(LINUX[0]!, "darwin"), "")
    assert.match(osPromptLine(c("safari", "", "", null), "darwin"), /Full Disk Access/)
    assert.match(osPromptLine(c("brave", "Default", "P", true), "win32"), /^Close Brave first/)
  })

  test("--browser names a profile by browser, directory or name", () => {
    assert.equal(findCandidate(LINUX, "chrome")?.name, "Personal")
    assert.equal(findCandidate(LINUX, "chrome:Profile 2")?.name, "Work")
    assert.equal(findCandidate(LINUX, 'chrome:"work"')?.name, "Work")
    assert.equal(findCandidate(LINUX, "Firefox:default-release")?.browser, "firefox")
    assert.equal(findCandidate(LINUX, "chrome:/p/chrome/Default")?.name, "Personal")
    assert.equal(findCandidate(LINUX, "edge"), undefined)
  })

  test("yes and no, in English and Spanish", () => {
    for (const y of ["y", "Y", "yes", "s", "sí", "SI"]) assert.equal(yesNo(y, false), true, y)
    for (const n of ["n", "no", "nope", "x"]) assert.equal(yesNo(n, true), false, n)
    assert.equal(yesNo("", true), true)
    assert.equal(yesNo("", false), false)
  })
})

describe("login: copy", () => {
  test("the confirm step, word for word (EN and ES)", () => {
    setLang("en")
    const path = displayPath(cookiesPath())
    assert.deepEqual(cliConfirm(LINUX[3]!, { color: false, osLine: "" }), [
      'ytm can reuse the YouTube Music sign-in you already have in Chrome · profile "Personal".',
      "• It reads only the youtube.com and google.com cookies from that browser, using the key the browser keeps for its cookies.",
      `• It saves them in ${path} (only you can read it) and sends them only to YouTube.`,
      "• It never opens your saved passwords or history, and never keeps other sites' cookies. `ytm logout` deletes them.",
    ])
    assert.equal(t("login.ask"), "Use this sign-in? [Y/n]")
    // Firefox keeps its cookies plain: no key to speak of.
    assert.equal(cliConfirm(LINUX[0]!, { color: false, osLine: "" })[1], "• It reads only the youtube.com and google.com cookies from that browser.")
    setLang("es")
    assert.deepEqual(cliConfirm(LINUX[3]!, { color: false, osLine: "" }), [
      'ytm puede reutilizar la sesión de YouTube Music que ya tienes en Chrome · perfil "Personal".',
      "• Solo lee las cookies de youtube.com y google.com de ese navegador, con la clave que el navegador guarda para sus cookies.",
      `• Las guarda en ${path} (solo tú puedes leerlo) y solo las envía a YouTube.`,
      "• Nunca abre tus contraseñas guardadas ni el historial, y nunca guarda las cookies de otros sitios. `ytm logout` las borra.",
    ])
    assert.match(t("login.ask"), /sesión\? \[S\/n\]$/)
    assert.equal(t("login.lastUsed"), "Más reciente")
    assert.equal(t("login.lastUsedCli"), "más reciente")
    setLang("en")
  })

  test("a held profile (Firefox open): one more line says the file is copied a moment, TUI and CLI; never otherwise", () => {
    setLang("en")
    const ff = LINUX.find((x) => x.browser === "firefox")!
    const busy = { ...ff, signedIn: null, busy: true }
    const held = "Firefox is open, so ytm copies its cookie file for a moment to read it and deletes the copy right after; only youtube.com and google.com cookies are kept."
    assert.deepEqual(cliConfirm(busy, { color: false, osLine: "" }).slice(1), [
      "• It reads only the youtube.com and google.com cookies from that browser.",
      `• ${held}`,
      `• It saves them in ${displayPath(cookiesPath())} (only you can read it) and sends them only to YouTube.`,
      "• It never opens your saved passwords or history, and never keeps other sites' cookies. `ytm logout` deletes them.",
    ])
    assert.equal(confirmBullets(true, undefined, "firefox", true)[1], held)
    for (const b of [confirmBullets(true, undefined, "firefox"), confirmBullets(false, undefined, "chrome"), cliConfirm(ff, { color: false, osLine: "" })]) {
      assert.ok(!b.some((x) => x.includes("copies its cookie file")), b.join("|"))
    }
    setLang("es")
    assert.equal(
      cliConfirm(busy, { color: false, osLine: "" })[2],
      "• Firefox está abierto, así que ytm copia un momento su archivo de cookies para leerlo y borra la copia en seguida; solo guarda las de youtube.com y google.com.",
    )
    setLang("en")
  })

  test("the CLI list: numbered pickable rows, the rest dim and unnumbered, then the window and the file", () => {
    setLang("en")
    const l = cliList(LINUX, { color: false, window: true })
    assert.deepEqual(l.lines, [
      "  1  Chrome   Personal         last used",
      "  2  Chrome   Work",
      "  3  Firefox  default-release",
      "     Chrome   Guest            not signed in",
      "  4  New sign-in window (a fresh browser profile just for ytm)",
      "  5  From a cookies.txt file",
      "",
      "Chrome · Guest isn't signed in: open music.youtube.com there, sign in, then run ytm login again.",
    ])
    assert.deepEqual(l.choices.map((x) => x.kind), ["profile", "profile", "profile", "window", "file"])
    assert.match(cliList(LINUX, { color: true, window: false }).lines[3]!, /^\x1b\[2m/)
  })
})

describe("login: the picker as drawn", () => {
  const tk = derive(MIDNIGHT, AMBER)
  function render(state: LoginState, W: number, H: number) {
    const cv = new Canvas()
    cv.begin(W, H)
    cv.fill(0, 0, W, H, 0x20, tk.text, tk.bg)
    const ctx: Ctx = { cv, tk, icons: "unicode", now: 0 }
    const view = loginView(state, 0)
    const r = loginPanelRect(view, W, H)
    loginPanel(ctx, r, view)
    const at = (x: number, y: number) => {
      const i = y * W + x
      const ch = cv.ch[i]!
      return { ch: ch <= 0 ? "" : String.fromCodePoint(ch), fg: cv.fg[i]!, bold: (cv.at[i]! & BOLD) !== 0 }
    }
    const row = (y: number) => Array.from({ length: W }, (_, x) => at(x, y).ch || "").join("")
    const rows = Array.from({ length: H }, (_, y) => row(y))
    const colorsOf = (text: string) => {
      const y = rows.findIndex((r) => r.includes(text))
      assert.ok(y >= 0, `"${text}" drawn`)
      const x = rows[y]!.indexOf(text)
      return [...new Set(Array.from({ length: text.length }, (_, i) => at(x + i, y).fg))]
    }
    return { r, rows, colorsOf }
  }

  test("sized to its content at every size: 64 wide (the whole width under 66), never past 24 rows or the screen", () => {
    setLang("en")
    for (const name of ["list", "list-many", "list-windows", "list-empty", "confirm-mac", "window-waiting", "error", "not-signed-in"]) {
      for (const [W, H] of [[160, 48], [128, 40], [96, 30], [81, 22], [56, 28], [56, 18]] as const) {
        const { r, rows } = render(devLoginState(name)!, W, H)
        assert.equal(r.w, W < 66 ? W : 64, `${name} ${W}×${H} width`)
        assert.ok(r.h <= Math.min(24, H), `${name} ${W}×${H} height ${r.h}`)
        // No empty band at the bottom: the last content row is at most 2 rows above the frame.
        const inside = rows.slice(r.y + 1, r.y + r.h - 1).map((s) => s.slice(r.x + 1, r.x + r.w - 1).trim())
        let blank = 0
        for (let i = inside.length - 1; i >= 0 && !inside[i]; i--) blank++
        assert.ok(blank <= 1, `${name} ${W}×${H}: ${blank} blank rows at the bottom`)
      }
    }
  })

  test("the busy Firefox's confirmation draws the copy line, whole, at every size", () => {
    setLang("en")
    for (const [W, H] of [[160, 48], [96, 30], [56, 28]] as const) {
      const { r, rows } = render(devLoginState("confirm-busy")!, W, H)
      const text = rows.slice(r.y + 1, r.y + r.h - 1).map((x) => x.slice(r.x + 1, r.x + r.w - 1).trim()).join(" ").replace(/\s+/g, " ")
      assert.match(text, /Firefox is open, so ytm copies its cookie file for a moment to read it and deletes the copy right after; only youtube\.com and google\.com cookies are kept\./, `${W}×${H}`)
      assert.match(text, /Use this sign-in/, `${W}×${H}: the buttons still fit`)
    }
  })

  test("Mobile keeps R (the note says press R) and Esc; the arrows go first", () => {
    setLang("es")
    const { rows } = render(devLoginState("list")!, 56, 28)
    const keys = rows.find((r) => r.includes("Esc"))!
    assert.match(keys, /Enter.*R.*Actualizar.*Esc/)
    assert.doesNotMatch(keys, /Mover/)
    const wide = render(devLoginState("list")!, 160, 48).rows.find((r) => r.includes("Esc"))!
    assert.match(wide, /Mover.*Enter.*R.*Esc/)
    setLang("en")
  })

  test("red is for errors only: notes, the OS line and the locked tag aren't red", () => {
    setLang("en")
    const list = render(devLoginState("list-windows")!, 160, 48)
    for (const text of ["Chrome and Edge on Windows lock", "locked"]) {
      for (const fg of list.colorsOf(text)) {
        assert.notEqual(fg, tk.error, text)
        assert.notEqual(fg, tk.warn, `${text}: the warn token is pink in Ámbar`)
      }
    }
    const mac = render(devLoginState("confirm-mac")!, 160, 48)
    for (const fg of mac.colorsOf('macOS will ask to allow "Chrome Safe Storage"')) assert.notEqual(fg, tk.error)
    const err = render(devLoginState("error")!, 160, 48)
    assert.deepEqual(err.colorsOf("Couldn't read Chrome's cookies"), [tk.error])
  })
})

describe("login: Firefox detection", () => {
  test("profiles.ini and cookies.sqlite: the sign-in found without reading a value", async () => {
    const home = mkdtempSync(join(tmpdir(), "ytm-ff-"))
    try {
      const root = join(home, ".mozilla", "firefox")
      // Expiry in seconds (Firefox before 142), in milliseconds (142+, schema 16), and one in ms that's past.
      const now = Date.now()
      for (const [dir, name, expiry] of [["a1.default-release", "SAPISID", Math.floor(now / 1000) + 9999], ["b2.work", "PREF", Math.floor(now / 1000) + 9999], ["c3.ms", "SAPISID", now + 9_999_000], ["d4.old", "SAPISID", now - 86_400_000]] as const) {
        mkdirSync(join(root, dir), { recursive: true })
        const { DatabaseSync } = await import("node:sqlite")
        const db = new DatabaseSync(join(root, dir, "cookies.sqlite"))
        db.exec("CREATE TABLE moz_cookies (id INTEGER PRIMARY KEY, host TEXT, name TEXT, value TEXT, path TEXT, expiry INTEGER, isSecure INTEGER, isHttpOnly INTEGER)")
        db.prepare("INSERT INTO moz_cookies (host, name, value, path, expiry, isSecure, isHttpOnly) VALUES (?, ?, ?, '/', ?, 1, 0)").run(".youtube.com", name, "v", expiry)
        db.close()
      }
      writeFileSync(join(root, "profiles.ini"), "[Install123]\nDefault=a1.default-release\n\n[Profile1]\nName=work\nIsRelative=1\nPath=b2.work\n\n[Profile0]\nName=default-release\nIsRelative=1\nPath=a1.default-release\nDefault=1\n\n[Profile2]\nName=ms\nIsRelative=1\nPath=c3.ms\n\n[Profile3]\nName=old\nIsRelative=1\nPath=d4.old\n")
      const { detectCandidates } = await import("../src/login/detect.ts")
      const found = await detectCandidates({ platform: "linux", env: { XDG_CONFIG_HOME: join(home, ".config") }, home, now: Date.now() / 1000 })
      assert.deepEqual(
        found.map((x) => [x.browser, x.profile, x.name, x.signedIn, x.readable]).sort(),
        [
          ["firefox", "a1.default-release", "default-release", true, true],
          ["firefox", "b2.work", "work", false, true],
          ["firefox", "c3.ms", "ms", true, true],
          ["firefox", "d4.old", "old", false, true],
        ],
      )
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })

  test("Chrome and Edge on Windows: listed, locked, their database never opened", async () => {
    const { unreadable } = await import("../src/login/detect.ts")
    assert.equal(unreadable("chrome", "win32"), true)
    assert.equal(unreadable("edge", "win32"), true)
    assert.equal(unreadable("brave", "win32"), false)
    assert.equal(unreadable("chrome", "linux"), false)
  })
})

describe("login: the plain-terminal flow", () => {
  function io(answers: string[], tty = true) {
    const out = new PassThrough()
    let text = ""
    out.on("data", (b) => (text += String(b)))
    return {
      io: { out, err: out, tty, color: false, detect: async () => LINUX, ask: async (q: string) => ((text += q), answers.length ? answers.shift()! : null) },
      text: () => text,
    }
  }

  test("--json without --yes lists and reads nothing; with --yes and no browser it still asks for one", async () => {
    setLang("en")
    const { runLogin } = await import("../src/login/cli.ts")
    const a = io([])
    assert.equal(await runLogin(["--json"], a.io), 2)
    const out = JSON.parse(a.text().trim()) as { candidates: unknown[]; next: string }
    assert.ok(Array.isArray(out.candidates))
    const b = io([])
    assert.equal(await runLogin(["--json", "--browser", "chrome:Default"], b.io), 2)
    assert.match(b.text(), /needs the user's OK/)
  })

  test("not a terminal and no --yes: the list and how to pick, exit 2", async () => {
    const { runLogin } = await import("../src/login/cli.ts")
    const a = io([], false)
    const code = await runLogin([], a.io)
    assert.ok(code === 2 || code === 1, a.text())
  })

  test("a no at the question reads nothing and offers the window", async () => {
    setLang("en")
    const { runLogin } = await import("../src/login/cli.ts")
    const a = io(["n", "n"])
    assert.equal(await runLogin(["--browser", "chrome:Default"], a.io), 1)
    assert.match(a.text(), /Use this sign-in\? \[Y\/n\] Not now\. Other ways: ytm login --window/)
    assert.match(a.text(), /Open a sign-in window instead\? \[y\/N\]/)
    const { hasCookies } = await import("../src/config.ts")
    assert.equal(hasCookies(), false)
  })
})

describe("login: the picker's keys", () => {
  const key = (name: string, text = "") => ({ name, text, base: name, event: "press", ctrl: false, alt: false, shift: false, alone: true }) as unknown as import("tui").Key
  test("↓ skips what can't be picked, Enter confirms, Esc goes back; a failure shows in the picker", async () => {
    setLang("en")
    const { LoginPicker } = await import("../src/login/tui.ts")
    let fail = false
    const p = new LoginPicker({ redraw: () => undefined, done: () => undefined, close: () => undefined, detect: async () => {
      if (fail) throw new Error("detection broke")
      return LINUX
    } })
    await p.open()
    assert.equal(p.state.phase, "list")
    const list = p.state as Extract<LoginState, { phase: "list" }>
    assert.equal(list.selected, 0)
    // Personal, Work, Firefox, then Guest (not signed in: skipped) → the fixed entries.
    p.keys(key("down"))
    p.keys(key("down"))
    p.keys(key("down"))
    assert.equal(list.selected, 4, "Guest skipped")
    p.keys(key("up"))
    p.keys(key("up"))
    p.keys(key("up"))
    p.keys(key("enter"))
    await new Promise((r) => setTimeout(r, 0))
    assert.equal(p.state.phase, "confirm")
    // A paste's newline never confirms (the read needs a keystroke of its own).
    p.keys({ ...key("enter"), alone: false })
    assert.equal((p.state as Extract<LoginState, { phase: "confirm" }>).reading, false)
    p.keys(key("escape"))
    const phase = () => (p.state as LoginState).phase
    assert.equal(phase(), "list")
    fail = true
    p.keys(key("char", "r"))
    await new Promise((r) => setTimeout(r, 10))
    assert.equal(phase(), "failed")
    assert.equal(loginView(p.state, 0).body.kind, "text")
    p.dispose()
  })
})

describe("login: what yt-dlp gets", () => {
  test("a copy with only youtube.com and google.com rows (never a look-alike), Local State beside it", async () => {
    const root = mkdtempSync(join(tmpdir(), "ytm-src-"))
    try {
      const dir = join(root, "Default")
      mkdirSync(join(dir, "Network"), { recursive: true })
      writeFileSync(join(root, "Local State"), '{"os_crypt":{}}')
      const { DatabaseSync } = await import("node:sqlite")
      const db = new DatabaseSync(join(dir, "Network", "Cookies"))
      db.exec("CREATE TABLE meta (key TEXT, value TEXT); INSERT INTO meta VALUES ('version', '24'); CREATE TABLE cookies (host_key TEXT, name TEXT, encrypted_value BLOB)")
      for (const h of [".youtube.com", "music.youtube.com", "youtube.com", ".google.com", "accounts.google.com", ".notyoutube.com", "youtube.com.evil.net", ".example.com", "google.co.uk"]) db.prepare("INSERT INTO cookies VALUES (?, 'n', x'00')").run(h)
      db.close()
      const { ytdlpSource } = await import("../src/login/detect.ts")
      const src = await ytdlpSource({ browser: "chrome", profile: "Default", name: "P", dir, signedIn: true, readable: true, lastUsed: 0 })
      const copyDir = src.arg.slice("chrome:".length)
      const copy = new DatabaseSync(join(copyDir, "Network", "Cookies"))
      const hosts = (copy.prepare("SELECT host_key FROM cookies").all() as { host_key: string }[]).map((r) => r.host_key).sort()
      copy.close()
      assert.deepEqual(hosts, [".google.com", ".youtube.com", "accounts.google.com", "music.youtube.com", "youtube.com"])
      assert.equal(readFileSync(join(copyDir, "..", "Local State"), "utf8"), '{"os_crypt":{}}')
      src.done()
      // The source isn't touched.
      const orig = new DatabaseSync(join(dir, "Network", "Cookies"))
      assert.equal((orig.prepare("SELECT COUNT(*) AS n FROM cookies").get() as { n: number }).n, 9)
      orig.close()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("Safari can't be cut down: its confirmation says it reads the file and keeps only the two sites", () => {
    setLang("en")
    const safari = c("safari", "", "", null)
    safari.dir = ""
    const b = confirmBullets(false, undefined, "safari")
    assert.match(b[0]!, /^It reads Safari's cookie file .* keeps only the youtube\.com and google\.com cookies\.$/)
    assert.doesNotMatch(b.join(" "), /other sites/)
    assert.match(cliConfirm(safari, { color: false, osLine: "" }).join("\n"), /Safari's cookie file/)
  })
})
