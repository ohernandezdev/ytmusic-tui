/**
 * `ytm fonts install` for real: the symbols font downloaded from the Nerd Fonts release, installed
 * into a data dir on another filesystem than the temp dir (EXDEV on a plain rename), registered
 * with fontconfig (its cache in a temp dir too), found by fc-list; icons = nerd only after that.
 */
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { isolate, YTM } from "./helpers.ts"

const env = isolate("fonts")

test("ytm fonts install: across filesystems, registered with fontconfig, then icons = nerd", async (t) => {
  // The data and cache dirs under ~/.cache (the home filesystem), the temp dir elsewhere.
  const base = mkdtempSync(join(homedir(), ".cache", "ytm-fonts-test-"))
  t.after(async () => {
    rmSync(base, { recursive: true, force: true })
    await env.cleanup()
  })
  const sameFs = statSync(base).dev === statSync(tmpdir()).dev
  if (sameFs) t.diagnostic("the temp dir and home are on one filesystem here: EXDEV can't happen")
  const run = { ...process.env, XDG_DATA_HOME: join(base, "data"), XDG_CACHE_HOME: join(base, "cache") }
  const r = spawnSync(YTM, ["fonts", "install"], { env: run, encoding: "utf8", timeout: 120_000 })
  assert.equal(r.status, 0, `exit 0\n${r.stdout}\n${r.stderr}`)
  const dir = join(base, "data", "fonts", "ytm-nerd-symbols")
  assert.ok(readdirSync(dir).some((f) => /SymbolsNerdFont/i.test(f)), "the font files are in place")
  assert.ok(!readdirSync(join(base, "data", "fonts")).some((f) => f.startsWith(".ytm-fonts-")), "no work dir left")
  const list = spawnSync("fc-list", [":", "family", "file"], { env: run, encoding: "utf8" }).stdout
  assert.ok(list.split("\n").some((l) => l.includes(dir) && l.includes("Symbols Nerd Font")), "fc-list finds it")
  const state = JSON.parse(readFileSync(process.env.YTM_STATE!, "utf8"))
  assert.equal(state.ui?.icons, "nerd")
})

test("ytm fonts install fails with a non-zero exit and the reason when the download fails", () => {
  const data = mkdtempSync(join(tmpdir(), "ytm-fonts-fail-"))
  const r = spawnSync(YTM, ["fonts", "install"], { env: { ...process.env, XDG_DATA_HOME: data, YTM_NERD_URL: "http://127.0.0.1:9/none.tar.xz" }, encoding: "utf8", timeout: 60_000 })
  rmSync(data, { recursive: true, force: true })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /Error: /)
})

test("macOS: the font goes straight into ~/Library/Fonts, found without fontconfig", async (t) => {
  const { installNerdSymbols, nerdFontInstalled, fontsDir } = await import("../src/fonts.ts")
  const home = mkdtempSync(join(homedir(), ".cache", "ytm-fonts-mac-"))
  const saved = process.env.HOME
  process.env.HOME = home
  t.after(() => {
    process.env.HOME = saved
    rmSync(home, { recursive: true, force: true })
  })
  const env = { ...process.env, YTM_NERD_FONT: "", TERM: "xterm-256color", TERM_PROGRAM: "Apple_Terminal" }
  assert.equal(nerdFontInstalled(env, "darwin"), false, "nothing installed yet")
  const dir = await installNerdSymbols(undefined, "darwin")
  assert.equal(dir, join(home, "Library", "Fonts"))
  assert.equal(fontsDir("darwin"), dir)
  assert.ok(readdirSync(dir).some((f) => /^SymbolsNerdFont/i.test(f)), "the files are in ~/Library/Fonts itself")
  assert.ok(!readdirSync(join(home, "Library")).some((f) => f.startsWith(".ytm-fonts-")), "no work dir left")
  assert.equal(nerdFontInstalled(env, "darwin"), true)
})

test("Ghostty, kitty and WezTerm ship the Nerd symbols: icons = nerd works there without an install", async () => {
  const { nerdFontInstalled } = await import("../src/fonts.ts")
  const none = { YTM_NERD_FONT: "", PATH: "/nonexistent" }
  assert.equal(nerdFontInstalled({ ...none, TERM: "xterm-ghostty" }, "darwin"), true)
  assert.equal(nerdFontInstalled({ ...none, TERM: "xterm-kitty" }, "linux"), true)
  assert.equal(nerdFontInstalled({ ...none, TERM: "xterm-256color", TERM_PROGRAM: "WezTerm" }, "darwin"), true)
  assert.equal(nerdFontInstalled({ ...none, TERM: "xterm-256color", TERM_PROGRAM: "iTerm.app", HOME: "/nonexistent" }, "win32"), false)
})
