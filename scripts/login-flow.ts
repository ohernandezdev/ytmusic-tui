/**
 * `node scripts/login-flow.ts [out-dir]`: the sign-in picker's real flow on Linux, in a real
 * Ghostty, against throwaway browser profiles (docs/qa-round/login-picker.md). A made-up home
 * holds a Chrome profile seeded (DevTools protocol, chrome-headless-shell) with a fake youtube.com
 * sign-in cookie and a second one without it; ytm runs there with Ctrl+L → the list → Enter → the
 * confirmation → Enter → the read through yt-dlp → YouTube says the fake cookie signs nobody in.
 * Then the sign-in window: Google Chrome on a new profile, closed without a sign-in. No account, none
 * of the owner's profiles; every browser and X server it starts is closed.
 */
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { build, demoEnv, MAIN, ROOT } from "./demo-env.ts"
import { ghosttyShot } from "./ghostty.ts"

const out = resolve(process.argv[2] ?? join(ROOT, "docs", "qa-round", "login-picker"))
mkdirSync(out, { recursive: true })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function headlessShell(): string {
  const cache = join(homedir(), ".cache", "ms-playwright")
  for (const d of readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse()) {
    const exe = join(cache, d, "chrome-headless-shell-linux64", "chrome-headless-shell")
    if (existsSync(exe)) return exe
  }
  throw new Error("no chrome-headless-shell in ~/.cache/ms-playwright")
}

/** A Chrome user data dir with profiles (`Local State` names them), each seeded with `cookies`. */
async function seedProfile(root: string, profile: string, cookies: Record<string, unknown>[]): Promise<void> {
  const child = spawn(headlessShell(), ["--no-sandbox", `--user-data-dir=${root}`, `--profile-directory=${profile}`, "--password-store=basic", "--remote-debugging-port=0", "--no-first-run", "about:blank"], { stdio: "ignore" })
  const file = join(root, "DevToolsActivePort")
  rmSync(file, { force: true })
  for (let i = 0; i < 100 && !existsSync(file); i++) await sleep(100)
  const [port, path] = readFileSync(file, "utf8").trim().split("\n")
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`)
  await new Promise((ok, ko) => ((ws.onopen = ok), (ws.onerror = ko)))
  let id = 0
  const call = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<void>((ok) => {
      const mine = ++id
      ws.addEventListener("message", function on(e) {
        if ((JSON.parse(String(e.data)) as { id?: number }).id === mine) {
          ws.removeEventListener("message", on)
          ok()
        }
      })
      ws.send(JSON.stringify({ id: mine, method, params }))
    })
  if (cookies.length) await call("Storage.setCookies", { cookies })
  await call("Browser.close").catch(() => undefined)
  ws.close()
  await new Promise<void>((ok) => (child.exitCode !== null || child.signalCode !== null ? ok() : child.on("exit", () => ok())))
}

const home = mkdtempSync(join(tmpdir(), "ytm-flow-home-"))
const config = join(home, ".config")
const root = join(config, "google-chrome")
mkdirSync(root, { recursive: true })
const expires = Math.floor(Date.now() / 1000) + 30 * 86400
await seedProfile(root, "Default", [{ name: "SAPISID", value: "fake-sapisid-not-an-account", domain: ".youtube.com", path: "/", secure: true, expires }, { name: "PREF", value: "f6=40000000", domain: ".youtube.com", path: "/", secure: true, expires }])
// A second profile without the sign-in (chrome-headless-shell has one profile: made apart, moved in).
{
  const other = mkdtempSync(join(tmpdir(), "ytm-flow-other-"))
  await seedProfile(other, "Default", [{ name: "PREF", value: "f6=40000000", domain: ".youtube.com", path: "/", secure: true, expires }])
  const { renameSync } = await import("node:fs")
  renameSync(join(other, "Default"), join(root, "Profile 3"))
  rmSync(other, { recursive: true, force: true })
}
// The names Chrome shows (its Local State): what the picker lists.
{
  type LocalState = { profile?: { info_cache?: Record<string, { name?: string; active_time?: number }> } }
  let state: LocalState = {}
  try {
    state = JSON.parse(readFileSync(join(root, "Local State"), "utf8")) as LocalState
  } catch {
    // chrome-headless-shell keeps no Local State: Chrome's, written here.
  }
  state.profile ??= {}
  state.profile.info_cache = { Default: { name: "Personal", active_time: Date.now() / 1000 }, "Profile 3": { name: "Guest", active_time: Date.now() / 1000 - 86400 } }
  const { writeFileSync } = await import("node:fs")
  writeFileSync(join(root, "Local State"), JSON.stringify(state))
}

const { env, ytm, cleanup } = await demoEnv()
const display = 93
const xenv = { ...process.env, DISPLAY: `:${display}` }
const key = (...keys: string[]) => {
  const id = spawnSync("xdotool", ["search", "--onlyvisible", "--class", "ghostty"], { encoding: "utf8", env: xenv }).stdout.trim().split("\n").at(-1)
  for (const k of keys) spawnSync("xdotool", ["key", ...(id ? ["--window", id] : []), k], { env: xenv })
}
const lang = process.env.YTM_LANG === "es" ? "es" : "en"
try {
  build()
  ytm("daemon", "--detach")
  ytm("play", "daft punk get lucky")
  await sleep(3000)
  // ytm in the made-up home (Ghostty sets its own XDG_CONFIG_HOME: set again inside).
  const cmd = ["env", `HOME=${home}`, `XDG_CONFIG_HOME=${config}`, process.execPath, MAIN]
  await ghosttyShot({
    cmd,
    cols: 160,
    rows: 48,
    display,
    env: { ...env, YTM_LANG: lang },
    out: join(out, `flow-1-list-${lang}.png`),
    waitMs: 8000,
    keys: ["ctrl+l"],
    steps: [
      { name: "down", run: () => key("Down"), waitMs: 800 },
      { name: "up", run: () => key("Up"), waitMs: 800 },
      { name: "confirm", run: () => key("Return"), waitMs: 2000 },
      { name: "read", run: () => key("Return"), waitMs: 25_000 },
      { name: "back", run: () => key("Return"), waitMs: 1500 },
      // The sign-in window: New sign-in window… (a row down: Guest can't be picked), Open window, then close it unsigned.
      { name: "window", run: () => key("Down"), waitMs: 800 },
      { name: "window-confirm", run: () => key("Return"), waitMs: 1500 },
      {
        name: "window-open",
        run: () => key("Return"),
        waitMs: 12_000,
      },
      {
        name: "window-closed",
        run: async () => {
          // The user closes the window (no sign-in): every Chrome window on this display.
          // The user quits the window's Chrome (no sign-in): its main process, by the window's profile
          // (SIGTERM is Chrome's own clean shutdown, as closing its last window).
          const main = spawnSync("pgrep", ["-f", "user-data-dir=.*login-window-"], { encoding: "utf8" })
            .stdout.trim()
            .split("\n")
            .filter(Boolean)
            .filter((pid) => !readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("--type="))
          console.log("closing the window's Chrome:", main.join(" ") || "none")
          for (const pid of main) process.kill(Number(pid), "SIGTERM")
          await sleep(500)
        },
        waitMs: 6000,
      },
    ],
  })
} finally {
  await cleanup()
  rmSync(home, { recursive: true, force: true })
}
// Every step's capture is named flow-1-list-<lang>-<step>.png.
console.log("flow captured in", out)
process.exit(0)
