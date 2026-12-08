/**
 * The picker's states with made-up profiles, for the screen spec's sheet
 * (docs/qa-round/login-picker.md): `YTM_DEV_LOGIN=<state> ytm` draws one over the player.
 */
import { explainLoginError } from "../auth.ts"
import { getLang, t } from "../i18n/index.ts"
import { cliConfirm, cliList, lastUsedOf, osPromptLine, sortCandidates, sourceLabel, type BrowserId, type Candidate } from "./model.ts"
import type { LoginState } from "./view.ts"

const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 8, 15, 0)
const c = (browser: BrowserId, profile: string, name: string, signedIn: boolean | null, readable = true, ago = 5): Candidate => ({ browser, profile, name, signedIn, readable, lastUsed: NOW - ago * DAY })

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

/** A made-up computer's path (the screenshots run in temp dirs). */
const LINUX_PATH = "~/.config/ytm/cookies.txt"
const list = (candidates: Candidate[], more: Partial<Extract<LoginState, { phase: "list" }>> = {}): LoginState => ({ phase: "list", candidates, query: "", searchFocused: false, selected: 0, top: 0, windowBrowser: "Chrome", ...more })

/** The state for a sheet name, or null. */
export function devLoginState(name: string): LoginState | null {
  const path = LINUX_PATH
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
    case "list-empty":
      return list([], { selected: 0 })
    case "confirm":
      return { phase: "confirm", candidate: chrome, path, osLine: "", focus: 0, reading: false }
    case "confirm-mac":
      return { phase: "confirm", candidate: chrome, path: "~/Library/Application Support/ytm/cookies.txt", osLine: osPromptLine(chrome, "darwin"), focus: 0, reading: false }
    case "confirm-keyring":
      return { phase: "confirm", candidate: chrome, path, osLine: osPromptLine(chrome, "linux", true), focus: 0, reading: false }
    case "confirm-windows":
      return { phase: "confirm", candidate: WINDOWS[0]!, path: "C:\\Users\\you\\AppData\\Roaming\\ytm\\cookies.txt", osLine: "", focus: 0, reading: false }
    case "reading":
      return { phase: "confirm", candidate: chrome, path: "~/Library/Application Support/ytm/cookies.txt", osLine: osPromptLine(chrome, "darwin"), focus: 0, reading: true }
    case "window":
      return { phase: "window", browser: "Chrome", path, focus: 0, waiting: false }
    case "window-waiting":
      return { phase: "window", browser: "Chrome", path, focus: 0, waiting: true }
    case "not-signed-in":
      return { phase: "notSignedIn", candidate: LINUX[1]! }
    case "error":
      return { phase: "error", candidate: chrome, message: explainLoginError("chrome", `could not find chrome cookies database in "/home/you/.config/google-chrome/Profile 9"`, "linux"), focus: 0 }
  }
  return null
}

export const DEV_LOGIN_STATES = ["detecting", "list", "list-second", "list-file", "list-many", "list-search", "list-nomatch", "list-windows", "list-empty", "confirm", "confirm-mac", "confirm-keyring", "confirm-windows", "reading", "window", "window-waiting", "not-signed-in", "error"]

/**
 * `ytm dev login-cli <name>`: what `ytm login` prints for a made-up computer, the answers typed
 * in (the spec's sheet of the plain-terminal list). Built from the same functions `ytm login` uses.
 */
export function devLoginCli(name: string, color: boolean): string | null {
  const dim = (s: string) => (color ? `\x1b[2m${s}\x1b[0m` : s)
  const cmd = (s: string) => dim("$ ") + s
  const path = LINUX_PATH
  const out: string[] = []
  const pick = (cs: Candidate[], n: number, os = "", p = path) => {
    const l = cliList(cs, { color, window: true })
    out.push(t("login.detecting"), "", ...l.lines, "", `${t("login.which", { n: l.defaultChoice })} ${n}`, "")
    const choice = l.choices[n - 1]
    if (choice?.kind === "profile") out.push(...cliConfirm(choice.candidate, p, { color, osLine: os }), "")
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
      out.push(cmd("ytm login"), t("login.detecting"), "", ...cliConfirm(only[0]!, "~/Library/Application Support/ytm/cookies.txt", { color, osLine: osPromptLine(only[0]!, "darwin") }), "")
      done(only[0]!)
      break
    }
    case "windows":
      out.push(cmd("ytm login"))
      pick(WINDOWS, 1, "", "C:\\Users\\you\\AppData\\Roaming\\ytm\\cookies.txt")
      done(WINDOWS[0]!)
      break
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

export const DEV_LOGIN_CLI = ["linux", "one", "windows", "no", "none", "pipe", "json"]
