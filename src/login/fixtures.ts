/**
 * The picker's states with made-up profiles, for the screen spec's sheet
 * (docs/qa-round/login-picker.md): `YTM_DEV_LOGIN=<state> ytm` draws one over the player.
 */
import { explainLoginError } from "../auth.ts"
import { getLang, t } from "../i18n/index.ts"
import { cliConfirm, cliList, lastUsedOf, osPromptLine, sortCandidates, sourceLabel, type BrowserId, type Candidate, type PathOf } from "./model.ts"
import type { LoginState } from "./view.ts"

const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 8, 15, 0)
const c = (browser: BrowserId, profile: string, name: string, signedIn: boolean | null, readable = true, ago = 5): Candidate => ({ browser, profile, name, dir: `/home/you/.config/${browser}/${profile}`, signedIn, readable, lastUsed: NOW - ago * DAY })

const LINUX = [c("chrome", "Default", "Personal", true, true, 0.1), c("chrome", "Profile 2", "Work", true, true, 2), c("firefox", "abcd1234.default-release", "default-release", true, true, 9), c("chrome", "Profile 3", "Guest", false, true, 30)]
const MANY = [
  ...LINUX,
  c("chromium", "Default", "Default", true, true, 40),
  c("brave", "Default", "Personal", true, true, 12),
  c("brave", "Profile 2", "Crypto", false, true, 60),
  c("edge", "Default", "Personal", true, true, 20),
  c("vivaldi", "Default", "Default", true, true, 80),
  c("firefox", "wxyz9876.dev-edition-default", "dev-edition-default", true, true, 15),
]
const WINDOWS = [c("firefox", "k2j4.default-release", "default-release", true, true, 0.2), c("chrome", "Default", "Personal", null, false, 0.1), c("edge", "Default", "Personal", null, false, 3)]

/** Made-up computers: their cookie paths come from the code that writes them (config.ts). */
const ON_LINUX: PathOf = { platform: "linux", env: {}, home: "/home/you" }
const ON_MAC: PathOf = { platform: "darwin", env: {}, home: "/Users/you" }
const ON_WINDOWS: PathOf = { platform: "win32", env: { APPDATA: "C:\\Users\\you\\AppData\\Roaming" }, home: "C:\\Users\\you" }
const list = (candidates: Candidate[], more: Partial<Extract<LoginState, { phase: "list" }>> = {}): LoginState => ({ phase: "list", candidates, query: "", searchFocused: false, selected: 0, top: 0, windowBrowser: "Chrome", ...more })

/** The state for a sheet name, or null. */
export function devLoginState(name: string): LoginState | null {
  const chrome = LINUX[0]!
  switch (name) {
    case "detecting":
      return { phase: "detecting" }
    case "list":
      return list(LINUX)
    case "list-second":
      return list(LINUX, { selected: 1 })
    case "list-file":
      return list(LINUX, { selected: 4 })
    case "list-many":
      return list(MANY, { selected: 2 })
    case "list-search":
      return list(MANY, { query: "work", searchFocused: true, lastKey: Date.now() })
    case "list-nomatch":
      return list(MANY, { query: "safari", searchFocused: true, lastKey: Date.now(), selected: 0 })
    case "list-windows":
      return list(WINDOWS, { windowBrowser: "Firefox" })
    case "list-busy":
      // Firefox open: its database locked, its sign-in can't be checked before the read.
      return list(LINUX.map((x) => (x.browser === "firefox" ? { ...x, signedIn: null, busy: true } : x)))
    case "list-empty":
      return list([], { selected: 0 })
    case "confirm":
      return { phase: "confirm", candidate: chrome, osLine: "", focus: 0, reading: false, of: ON_LINUX }
    case "confirm-mac":
      return { phase: "confirm", candidate: chrome, osLine: osPromptLine(chrome, "darwin"), focus: 0, reading: false, of: ON_MAC }
    case "confirm-keyring":
      return { phase: "confirm", candidate: chrome, osLine: osPromptLine(chrome, "linux", true), focus: 0, reading: false, of: ON_LINUX }
    case "confirm-windows":
      return { phase: "confirm", candidate: WINDOWS[0]!, osLine: "", focus: 0, reading: false, of: ON_WINDOWS }
    case "confirm-busy":
      // The busy Firefox of list-busy, picked: the confirmation says the file is copied a moment.
      return { phase: "confirm", candidate: { ...LINUX.find((x) => x.browser === "firefox")!, signedIn: null, busy: true }, osLine: "", focus: 0, reading: false, of: ON_LINUX }
    case "reading":
      return { phase: "confirm", candidate: chrome, osLine: osPromptLine(chrome, "darwin"), focus: 0, reading: true, of: ON_MAC }
    case "window":
      return { phase: "window", browser: "Chrome", focus: 0, waiting: false, of: ON_LINUX }
    case "window-waiting":
      return { phase: "window", browser: "Chrome", focus: 0, waiting: true, of: ON_LINUX }
    case "not-signed-in":
      return { phase: "notSignedIn", candidate: LINUX[1]! }
    case "file":
      return { phase: "file", value: "~/Downloads/music.youtube.com_cookies.txt" }
    case "window-error":
      return { phase: "windowError", browser: "Chrome", message: t("login.windowNoSignIn") }
    case "error":
      return { phase: "error", candidate: chrome, message: explainLoginError("chrome", `could not find chrome cookies database in "/home/you/.config/google-chrome/Profile 9"`, "linux"), focus: 0 }
  }
  return null
}

export const DEV_LOGIN_STATES = ["detecting", "list", "list-second", "list-file", "list-many", "list-search", "list-nomatch", "list-windows", "list-busy", "list-empty", "confirm", "confirm-mac", "confirm-keyring", "confirm-windows", "confirm-busy", "reading", "window", "window-waiting", "not-signed-in", "error", "file", "window-error"]

/**
 * `ytm dev login-cli <name>`: what `ytm login` prints for a made-up computer, the answers typed
 * in (the spec's sheet of the plain-terminal list). Built from the same functions `ytm login` uses.
 */
export function devLoginCli(name: string, color: boolean): string | null {
  const dim = (s: string) => (color ? `\x1b[2m${s}\x1b[0m` : s)
  const cmd = (s: string) => dim("$ ") + s
  const out: string[] = []
  const pick = (cs: Candidate[], n: number, os = "", of: PathOf = ON_LINUX) => {
    const l = cliList(cs, { color, window: true })
    out.push(t("login.detecting"), "", ...l.lines, "", `${t("login.which", { n: l.defaultChoice })} ${n}`, "")
    const choice = l.choices[n - 1]
    if (choice?.kind === "profile") out.push(...cliConfirm(choice.candidate, { color, osLine: os, of }), "")
    return choice
  }
  const yes = getLang() === "es" ? "s" : "y"
  const done = (cand: Candidate) => out.push(`${t("login.ask")} ${yes}`, t("login.reading", { source: sourceLabel(cand) }), t("login.done", { name: "You", tier: "Premium", source: sourceLabel(cand) }))
  switch (name) {
    case "linux":
      out.push(cmd("ytm login"))
      pick(LINUX, 1)
      done(LINUX[0]!)
      break
    case "one": {
      // macOS, one Chrome profile: no list.
      const only = [c("chrome", "Default", "Personal", true, true, 0.1)]
      out.push(cmd("ytm login"), t("login.detecting"), "", ...cliConfirm(only[0]!, { color, osLine: osPromptLine(only[0]!, "darwin"), of: ON_MAC }), "")
      done(only[0]!)
      break
    }
    case "windows":
      out.push(cmd("ytm login"))
      pick(WINDOWS, 1, "", ON_WINDOWS)
      done(WINDOWS[0]!)
      break
    case "busy": {
      // Firefox open: tagged "can't check now", still pickable; the confirmation says the copy.
      const cs = LINUX.map((x) => (x.browser === "firefox" ? { ...x, signedIn: null, busy: true } : x))
      out.push(cmd("ytm login"))
      const ch = pick(cs, cliList(cs, { color: false, window: true }).choices.findIndex((x) => x.kind === "profile" && x.candidate.browser === "firefox") + 1)
      if (ch?.kind === "profile") done(ch.candidate)
      break
    }
    case "no":
      out.push(cmd("ytm login"))
      pick(LINUX, 2)
      out.push(`${t("login.ask")} n`, t("login.notNow"), `${t("login.askWindow")} `)
      break
    case "none":
      out.push(cmd("ytm login"), t("login.detecting"), "", t("login.empty"), `${t("login.askWindowNone")} `)
      break
    case "pipe": {
      const l = cliList(LINUX, { color: false, window: true })
      out.push(cmd("ytm login < /dev/null"), t("login.detecting"), "", ...l.lines, "", t("login.pickHint"), dim("(exit 2)"))
      break
    }
    case "json":
      out.push(
        cmd("ytm login --json"),
        JSON.stringify({ candidates: sortCandidates(LINUX).map((x) => ({ browser: x.browser, profile: x.profile, name: x.name, label: sourceLabel(x), signedIn: x.signedIn, readable: x.readable, lastUsed: x === lastUsedOf(LINUX) })), next: "ytm login --json --browser chrome:Default --yes" }),
        "",
        cmd("ytm login --json --browser chrome:Default --yes"),
        JSON.stringify({ signedIn: true, name: "You", tier: "premium", source: "Chrome · Personal" }),
      )
      break
    default:
      return null
  }
  return out.join("\n") + "\n"
}

export const DEV_LOGIN_CLI = ["linux", "one", "windows", "busy", "no", "none", "pipe", "json"]
