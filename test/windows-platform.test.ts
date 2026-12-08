/**
 * docs/PLATFORMS.md §4: the Windows branches, checked from Linux with the platform passed in. What
 * only a real Windows proves (named pipes, mpv, the terminals) is `npm run test:windows`, in a VM.
 */
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { setLang } from "../src/i18n/index.ts"
import { defaultBrowser, explainLoginError } from "../src/auth.ts"
import { unreadable } from "../src/login/detect.ts"
import { osPromptLine } from "../src/login/model.ts"
import { dataRoot, renameRobust, toolVersion } from "../src/deps.ts"
import { MANIFEST } from "../src/deps-manifest.ts"
import { candidates, installHint, nodeHint, powershellPolicy, ytdlpHint } from "../src/doctor.ts"
import { daemonPipe, ipcDir, isPipe, PIPE_DIR, pickRuntimeDir, runtimeCandidates } from "../src/paths.ts"
import { systemInstall } from "../src/repair.ts"

test("named pipes: one per runtime dir for the daemon, mpv's by pid; never a file to remove", () => {
  assert.equal(PIPE_DIR, "\\\\.\\pipe\\")
  const a = daemonPipe("C:\\Users\\ytm\\AppData\\Local\\ytm\\run")
  assert.match(a, /^\\\\\.\\pipe\\ytm-[0-9a-f]{16}\.daemon$/)
  assert.equal(daemonPipe("C:\\Users\\ytm\\AppData\\Local\\ytm\\run"), a, "stable")
  assert.equal(daemonPipe("c:\\users\\YTM\\appdata\\local\\ytm\\run"), a, "case doesn't matter on Windows")
  assert.notEqual(daemonPipe("C:\\tmp\\ytm-test\\run"), a, "a test's runtime dir gets its own daemon")
  assert.ok(isPipe(a) && !isPipe("/run/user/1000/ytm/ytm.sock"))
  assert.equal(ipcDir("ytm-42.sock", {}, "win32"), PIPE_DIR)
  // The stray-mpv scan (repair.ts) matches mpv's pipe by the same name as the Unix socket.
  assert.match(`${PIPE_DIR}ytm-42.sock`.slice(PIPE_DIR.length), /^ytm-(\d+)(-\d+)?\.sock$/)
})

test("Windows dirs: %APPDATA% for settings, %LOCALAPPDATA% for the rest; XDG still wins", () => {
  const env = { APPDATA: "C:\\Users\\u\\AppData\\Roaming", LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local" }
  assert.equal(runtimeCandidates(env, "win32")[0], join(env.LOCALAPPDATA, "ytm", "run"))
  assert.equal(pickRuntimeDir(runtimeCandidates(env, "win32"), 107, "win32"), join(env.LOCALAPPDATA, "ytm", "run"), "no sun_path limit for a pipe")
  assert.equal(dataRoot(env, "win32"), join(env.LOCALAPPDATA, "ytm"))
  assert.equal(runtimeCandidates({ ...env, YTM_RUNTIME_DIR: "/r" }, "win32")[0], "/r")
})

test("PATHEXT lookup: never the bare npm shell script beside ytm.cmd", () => {
  assert.deepEqual(candidates("ytm", "win32", ".COM;.EXE;.BAT;.CMD"), ["ytm.com", "ytm.exe", "ytm.bat", "ytm.cmd"])
  assert.deepEqual(candidates("node.exe", "win32", ".COM;.EXE"), ["node.exe"])
  assert.deepEqual(candidates("ytm", "linux"), ["ytm"])
})

test("manifest: Windows' builds run on a clean Windows 11 (MinGW mpv, ffmpeg 6.1.1 under its own version)", () => {
  const mpv = MANIFEST.mpv.assets["win32-x64"]!
  assert.match(mpv.url, /x86_64-w64-mingw32/, "the MSVC build needs vcruntime140.dll (exit 0xC0000135)")
  assert.equal(toolVersion("ffmpeg", "win32-x64"), "6.1.1")
  assert.equal(toolVersion("ffmpeg", "linux-x64"), MANIFEST.ffmpeg.version)
  assert.equal(toolVersion("mpv", "win32-x64"), MANIFEST.mpv.version)
})

test("Windows hints: scoop (per user, no admin), never sudo or brew", () => {
  assert.match(installHint("mpv", "scoop"), /^scoop install mpv/)
  assert.match(ytdlpHint("win32"), /^scoop install yt-dlp/)
  assert.match(nodeHint("scoop"), /nodejs\.org/)
  assert.equal(systemInstall("ffmpeg", "scoop", () => true), "scoop install ffmpeg")
  assert.equal(systemInstall("ffmpeg", "scoop", () => false), null, "no scoop: nothing to run, the hint says how")
  assert.equal(powershellPolicy("linux"), null)
})

test("login on Windows: Chrome and Edge's app-bound encryption said plainly; Firefox by default", () => {
  setLang("en")
  assert.equal(defaultBrowser("win32"), "firefox")
  assert.equal(defaultBrowser("linux"), "chrome")
  // The picker lists Chrome and Edge as locked (never a pick that then fails); Brave is asked to close first.
  assert.equal(unreadable("chrome", "win32"), true)
  assert.equal(unreadable("edge", "win32"), true)
  const at = (browser: "brave" | "firefox") => ({ browser, profile: "Default", name: "P", dir: "", signedIn: true, readable: true, lastUsed: 0 })
  assert.match(osPromptLine(at("brave"), "win32"), /Close Brave first/)
  assert.equal(osPromptLine(at("firefox"), "win32"), "")
  const dpapi = "Failed to decrypt with DPAPI. See  https://github.com/yt-dlp/yt-dlp/issues/10927  for more info"
  assert.match(explainLoginError("edge", dpapi, "win32"), /app-bound.*--browser firefox.*--cookies/s)
  assert.match(explainLoginError("chrome", "Could not copy Chrome cookie database", "win32"), /Close Chrome completely/)
  assert.equal(explainLoginError("chrome", dpapi, "linux"), dpapi)
})

test("a rename Windows holds for a moment (Defender, the indexer) is retried, then copied; elsewhere it fails at once", () => {
  const eperm = () => Object.assign(new Error("EPERM: operation not permitted, rename"), { code: "EPERM" })
  // Held twice, then free: renamed, after two waits.
  let tries = 0
  const moved: string[] = []
  renameRobust("a", "b", { platform: "win32", waits: [0, 0, 0], rename: (x, y) => (++tries < 3 ? (() => { throw eperm() })() : moved.push(`${x}->${y}`)) })
  assert.equal(tries, 3)
  assert.deepEqual(moved, ["a->b"])
  // Held all along: copied (the source is removed when it can be).
  const dir = mkdtempSync(join(tmpdir(), "ytm-rename-"))
  try {
    mkdirSync(join(dir, "payload"))
    writeFileSync(join(dir, "payload", "ffmpeg.exe"), "x")
    renameRobust(join(dir, "payload"), join(dir, "final"), { platform: "win32", waits: [0], rename: () => { throw eperm() } })
    assert.equal(readFileSync(join(dir, "final", "ffmpeg.exe"), "utf8"), "x")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  // Another error, or another system: thrown at once.
  let calls = 0
  assert.throws(() => renameRobust("a", "b", { platform: "win32", waits: [0, 0], rename: () => { calls++; throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }) } }), /ENOENT/)
  assert.equal(calls, 1)
  assert.throws(() => renameRobust("a", "b", { platform: "linux", rename: () => { throw eperm() } }), /EPERM/)
})
