/**
 * docs/PLATFORMS.md: the macOS (and future Windows) branches, checked from Linux with the platform
 * passed in, and `npm run check:macos`, the guard against new Linux-only calls.
 */
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { setLang } from "../src/i18n/index.ts"
import { checkPlatform, scanSource } from "../scripts/check-platform.ts"
import { explainLoginError, notSignedInHelp } from "../src/auth.ts"
import { osPromptLine } from "../src/login/model.ts"
import { childPath, extraBinDirs, fixCommand, installHint, optionAsAltHint, toolHint, ytdlpHint } from "../src/doctor.ts"
import { isNode } from "../src/launch.ts"
import { pickRuntimeDir, runtimeCandidates, socketFits } from "../src/paths.ts"
import { processTable, ptyCommand, ROOT, rssMb } from "./helpers.ts"

test("check:macos passes on the runtime code", () => {
  const { findings, stale } = checkPlatform(ROOT)
  assert.deepEqual(findings.map((f) => `${f.file}:${f.line} [${f.rule}] ${f.text}`), [])
  assert.deepEqual(stale, [])
  const r = spawnSync(process.execPath, [join(ROOT, "scripts", "check-platform.ts")], { encoding: "utf8" })
  assert.equal(r.status, 0, r.stdout + r.stderr)
})

test("check:macos bites on Linux-only calls and lets platform branches through", () => {
  const hits = (src: string) => scanSource("x.ts", src).map((f) => f.rule)
  assert.deepEqual(hits(`readFileSync("/proc/self/status")`), ["procfs"])
  assert.deepEqual(hits(`spawn("xdg-open", [url])`), ["xdg-tools"])
  assert.deepEqual(hits(`spawn("pgrep", ["-f", x])`), ["proc-tools"])
  assert.deepEqual(hits(`const ffmpeg = "/usr/bin/ffmpeg"`), ["linux-paths"])
  assert.deepEqual(hits(`const uid = process.getuid()`), ["posix-ids"])
  assert.deepEqual(hits(`import("dbus-next")`), ["dbus"])
  assert.deepEqual(hits(`execSync("sed -i s/a/b/ f")`), ["gnu-flags"])
  assert.deepEqual(hits(`process.on("SIGUSR1", f)`), ["signals"])
  // Guarded, marked, commented or Windows-safe: no hit.
  assert.deepEqual(hits(`if (process.platform === "linux") {\n  readFileSync("/proc/self/status")\n}`), [])
  assert.deepEqual(hits(`readFileSync("/proc/self/status") // platform-ok: Linux-only bench`), [])
  assert.deepEqual(hits(`// reads /proc like "/proc/x"\n/** "/proc/" in JSDoc */`), [])
  assert.deepEqual(hits(`const uid = process.getuid?.() ?? 0`), [])
  assert.deepEqual(hits(`// platform-only: linux\nreadFileSync("/proc/self/status")`), [])
  assert.deepEqual(hits(`fetch("https://example.com/proc/x")`), [])
})

test("paths: the macOS runtime dir avoids $TMPDIR, and every socket path fits sun_path", () => {
  const home = homedir()
  assert.deepEqual(runtimeCandidates({ YTM_RUNTIME_DIR: "/r" }, "darwin"), ["/r"])
  // Linux: exactly as before (XDG_RUNTIME_DIR, then the temp dir).
  assert.equal(runtimeCandidates({ XDG_RUNTIME_DIR: "/run/user/1000" }, "linux")[0], "/run/user/1000/ytm")
  assert.equal(pickRuntimeDir(runtimeCandidates({ XDG_RUNTIME_DIR: "/run/user/1000" }, "linux")), "/run/user/1000/ytm")
  assert.equal(pickRuntimeDir(runtimeCandidates({}, "linux")), join(tmpdir(), `ytm-${process.getuid?.() ?? "user"}`, "ytm"))
  // macOS: no XDG_RUNTIME_DIR; state dir first, not $TMPDIR (dirhelper deletes 3-day-old files).
  const mac = runtimeCandidates({}, "darwin")
  assert.equal(mac[0], join(home, ".local", "state", "ytm", "run"))
  assert.equal(runtimeCandidates({ XDG_STATE_HOME: "/s" }, "darwin")[0], "/s/ytm/run")
  // A home too deep for the 104-byte sun_path: the next candidate that fits.
  const deep = `/Users/${"x".repeat(90)}`
  assert.equal(pickRuntimeDir([join(deep, "ytm", "run"), "/tmp/ytm-501/ytm"], 103), "/tmp/ytm-501/ytm")
  assert.ok(socketFits("/tmp/ytm-501/ytm/ytm.sock", 103))
  assert.ok(!socketFits(`/${"a".repeat(103)}`, 103))
  assert.equal(runtimeCandidates({}, "win32").includes("/tmp/ytm-user/ytm"), false)
})

test("PATH: Homebrew's bin on macOS, Linux's PATH untouched", () => {
  assert.deepEqual(extraBinDirs({}, "linux"), [join(homedir(), ".local", "bin")])
  assert.deepEqual(extraBinDirs({ YTM_PATH_ONLY: "1" }, "darwin"), [])
  const mac = extraBinDirs({}, "darwin")
  assert.ok(mac.includes("/opt/homebrew/bin") && mac.includes("/usr/local/bin"))
  assert.equal(extraBinDirs({ HOMEBREW_PREFIX: "/hb" }, "darwin")[1], "/hb/bin")
  assert.equal(childPath({ PATH: "/usr/bin:/bin" }, "linux", "/usr/bin/node"), "/usr/bin:/bin")
  // A GUI-launched agent's PATH: Homebrew, ~/.local/bin and Node's own dir appended once.
  const gui = childPath({ PATH: "/usr/bin:/bin:/usr/sbin:/sbin" }, "darwin", "/Users/o/.fnm/node-v24/bin/node")!.split(":")
  assert.deepEqual(gui.slice(0, 4), ["/usr/bin", "/bin", "/usr/sbin", "/sbin"])
  for (const d of ["/opt/homebrew/bin", "/usr/local/bin", join(homedir(), ".local", "bin"), "/Users/o/.fnm/node-v24/bin"]) assert.equal(gui.filter((x) => x === d).length, 1, d)
  assert.equal(childPath({ PATH: "/opt/homebrew/bin:/usr/bin" }, "darwin", "/opt/homebrew/bin/node")!.split(":").filter((x) => x === "/opt/homebrew/bin").length, 1)
})

test("doctor hints: brew on macOS, no secretstorage there, uv from Homebrew when missing", () => {
  assert.equal(installHint("mpv", "brew"), "brew install mpv")
  assert.equal(installHint("mpv", "apt"), "sudo apt install mpv")
  assert.equal(installHint("ffmpeg", "dnf"), "sudo dnf install ffmpeg-free")
  assert.match(ytdlpHint("linux"), /--with yt-dlp-ejs --with secretstorage/)
  assert.doesNotMatch(ytdlpHint("darwin", true), /secretstorage|brew/)
  assert.match(ytdlpHint("darwin", false), /^brew install uv && uv tool install yt-dlp --with yt-dlp-ejs /)
})

test("doctor on macOS: how to make Option send Alt, per terminal", () => {
  assert.match(optionAsAltHint({ TERM_PROGRAM: "Apple_Terminal" })!, /Use Option as Meta key/)
  assert.match(optionAsAltHint({ TERM_PROGRAM: "iTerm.app" })!, /Left Option key: Esc\+/)
  assert.match(optionAsAltHint({ TERM_PROGRAM: "ghostty", TERM: "xterm-ghostty" })!, /macos-option-as-alt = left/)
  assert.match(optionAsAltHint({ TERM: "xterm-kitty" })!, /macos_option_as_alt left/)
  assert.equal(optionAsAltHint({ TERM_PROGRAM: "WezTerm" }), null)
})

test("login on macOS: Keychain and Full Disk Access say what to do", () => {
  setLang("en")
  const at = (browser: "chrome" | "safari" | "firefox") => ({ browser, profile: "", name: "", dir: "", signedIn: true, readable: true, lastUsed: 0 })
  assert.match(osPromptLine(at("chrome"), "darwin"), /"Chrome Safe Storage"/)
  assert.match(osPromptLine(at("safari"), "darwin"), /Full Disk Access/)
  assert.equal(osPromptLine(at("chrome"), "linux"), "")
  assert.equal(osPromptLine(at("firefox"), "darwin"), "")
  const fda = explainLoginError("safari", "[Errno 1] Operation not permitted: '/Users/o/Library/Cookies/Cookies.binarycookies'", "darwin")
  assert.match(fda, /Full Disk Access/)
  assert.match(explainLoginError("chrome", "cannot extract encryption key", "darwin"), /Chrome Safe Storage/)
  assert.equal(explainLoginError("safari", "Operation not permitted", "linux"), "Operation not permitted")
  assert.match(notSignedInHelp("safari", "darwin"), /in Safari,/)
  assert.match(notSignedInHelp("chrome", "darwin"), /Keychain/)
  assert.equal(notSignedInHelp("chrome", "linux"), "Not signed in: open music.youtube.com in Chrome, sign in, and run ytm login again.")
})

test("launch: Node is recognised on every platform, a native build isn't", () => {
  for (const p of ["/usr/bin/node", "/opt/homebrew/bin/node", "C:\\Program Files\\nodejs\\node.exe", "node"]) assert.ok(isNode(p.split("\\").join("/")), p)
  for (const p of ["/usr/local/bin/ytm", "/x/nodejs-ytm"]) assert.ok(!isNode(p), p)
})

test("test helpers: script's syntax per platform, and the process table without /proc", () => {
  assert.deepEqual(ptyCommand("ls", "linux"), ["script", ["-qfec", "ls", "/dev/null"]])
  assert.deepEqual(ptyCommand("ls", "darwin"), ["script", ["-q", "/dev/null", "sh", "-c", "ls"]])
  // The ps path (macOS's) agrees with /proc here.
  const viaPs = processTable("darwin")
  const me = viaPs.get(process.pid)
  assert.ok(me, "ps lists this process")
  assert.equal(me.ppid, process.ppid)
  assert.equal(processTable("linux").get(process.pid)?.ppid, process.ppid)
  const a = rssMb(process.pid, "linux")
  const b = rssMb(process.pid, "darwin")
  assert.ok(a > 10 && Math.abs(a - b) / a < 0.5, `${a} vs ${b}`)
})

test("a missing tool's fix needs no root when ytm has its own copy; the system package only without one", () => {
  for (const tool of ["mpv", "ffmpeg", "yt-dlp"] as const) {
    assert.equal(fixCommand(tool, true), "ytm doctor")
    assert.match(toolHint(tool, true), /^run ytm doctor again when online/)
    assert.doesNotMatch(toolHint(tool, true), /sudo|apt|dnf|pacman/)
  }
  // No ytm build here (ffmpeg on Alpine, mpv on an old macOS): the system's package, opt-in.
  assert.equal(fixCommand("ffmpeg", false), installHint("ffmpeg"))
  assert.equal(toolHint("yt-dlp", false), ytdlpHint())
})
