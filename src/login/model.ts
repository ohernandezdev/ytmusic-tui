/**
 * Sign in with your browser (docs/qa-round/login-picker.md): the browser profiles ytm can reuse a
 * YouTube sign-in from, in the order the picker shows them, and the plain-terminal copy. Pure: the
 * detection that fills `Candidate` lives in detect.ts.
 */
import { cookiesPath, cookiesPathFor, displayPath } from "../config.ts"
import { t } from "../i18n/index.ts"

export type BrowserId = "chrome" | "chromium" | "edge" | "brave" | "vivaldi" | "opera" | "firefox" | "safari"

/** One browser profile on this computer. */
export interface Candidate {
  browser: BrowserId
  /** The profile as yt-dlp takes it: Chromium's directory (`Default`, `Profile 2`), Firefox's directory name; "" for Safari. */
  profile: string
  /** Its name as the browser shows it ("Personal", "default-release"); "" for Safari. */
  name: string
  /** The profile's directory, what ytm hands yt-dlp (a path, so snap and flatpak builds work too); "" for Safari. */
  dir: string
  /** A YouTube sign-in in its cookies (SAPISID on .youtube.com); null when it can't be checked (Safari). */
  signedIn: boolean | null
  /** The browser holds its cookie database (Firefox while it runs): whether it's signed in can't be told before a read. */
  busy?: boolean
  /** yt-dlp can read its cookies here (not Chrome or Edge on Windows: app-bound encryption, yt-dlp#10927). */
  readable: boolean
  /** When it was last used (ms since the epoch; 0 unknown). */
  lastUsed: number
}

export const BROWSER_ORDER: BrowserId[] = ["chrome", "chromium", "edge", "brave", "vivaldi", "opera", "firefox", "safari"]
export const BROWSER_LABEL: Record<BrowserId, string> = { chrome: "Chrome", chromium: "Chromium", edge: "Edge", brave: "Brave", vivaldi: "Vivaldi", opera: "Opera", firefox: "Firefox", safari: "Safari" }
/** The browser's dot in the picker. */
export const BROWSER_COLOR: Record<BrowserId, number> = { chrome: 0x4285f4, chromium: 0x5a8dee, edge: 0x1fa9e8, brave: 0xfb542b, vivaldi: 0xef3939, opera: 0xff1b2d, firefox: 0xff7139, safari: 0x1c9bf0 }
export const CHROMIUM_FAMILY = new Set<BrowserId>(["chrome", "chromium", "edge", "brave", "vivaldi", "opera"])

/** Whether the picker lets you choose it: readable, and signed in (or not checkable). */
export const pickable = (c: Candidate) => c.readable && c.signedIn !== false

/** `Chrome · Personal` (Safari: `Safari`). */
export const sourceLabel = (c: Candidate) => (c.name || c.profile ? `${BROWSER_LABEL[c.browser]} · ${c.name || c.profile}` : BROWSER_LABEL[c.browser])
/** `Chrome · profile "Personal"`, the confirm step's source. */
export const sourceLong = (c: Candidate) => (c.name || c.profile ? t("login.source", { browser: BROWSER_LABEL[c.browser], profile: c.name || c.profile }) : BROWSER_LABEL[c.browser])
/** What yt-dlp's `--cookies-from-browser` gets: the browser and the profile's directory. */
export const ytdlpArg = (c: Candidate) => (c.dir ? `${c.browser}:${c.dir}` : c.profile ? `${c.browser}:${c.profile}` : c.browser)

/**
 * The candidate a `--browser` value names: `chrome` (its last-used profile), `chrome:Default`
 * (the directory), `chrome:Personal` (the name), or `chrome:/path/to/profile`; any case.
 */
export function findCandidate(cs: Candidate[], spec: string): Candidate | undefined {
  const at = spec.indexOf(":")
  const browser = (at < 0 ? spec : spec.slice(0, at)).toLowerCase()
  const profile = at < 0 ? "" : spec.slice(at + 1).replace(/^"|"$/g, "")
  const mine = sortCandidates(cs.filter((c) => c.browser === browser))
  if (!profile) return mine.find(pickable) ?? mine[0]
  const p = profile.toLowerCase()
  // The id first, exactly (it's one to one), then the directory, then the name.
  return mine.find((c) => profileId(c) === profile) ?? mine.find((c) => c.profile.toLowerCase() === p || c.dir === profile) ?? mine.find((c) => c.name.toLowerCase() === p)
}

const rank = (c: Candidate) => (pickable(c) ? 0 : c.readable ? 1 : 2)

/** The newest pickable candidate: the "Last used" one. */
export function lastUsedOf(cs: Candidate[]): Candidate | undefined {
  let best: Candidate | undefined
  for (const c of cs) if (pickable(c) && c.lastUsed > 0 && (!best || c.lastUsed > best.lastUsed)) best = c
  return best
}

/** The picker's order: pickable (the last-used first), then not signed in, then unreadable; by browser, then name. */
export function sortCandidates(cs: Candidate[]): Candidate[] {
  const last = lastUsedOf(cs)
  return [...cs].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      Number(b === last) - Number(a === last) ||
      BROWSER_ORDER.indexOf(a.browser) - BROWSER_ORDER.indexOf(b.browser) ||
      (a.name || a.profile).localeCompare(b.name || b.profile),
  )
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

/** The candidates whose browser + profile name match `query` (case- and accent-insensitive). */
export function filterCandidates(cs: Candidate[], query: string): Candidate[] {
  const q = fold(query.trim())
  if (!q) return cs
  return cs.filter((c) => fold(`${BROWSER_LABEL[c.browser]} ${c.name} ${c.profile}`).includes(q))
}

/** The lines under the list: why some rows can't be picked. */
export function listWarnings(cs: Candidate[], tui = true): string[] {
  const out: string[] = []
  const locked = [...new Set(cs.filter((c) => !c.readable).map((c) => BROWSER_LABEL[c.browser]))]
  if (locked.length === 1) out.push(t(tui ? "login.lockedOne" : "login.lockedOneCli", { browser: locked[0]! }))
  else if (locked.length > 1) out.push(t(tui ? "login.lockedTwo" : "login.lockedTwoCli", { a: locked.slice(0, -1).join(", "), b: locked.at(-1)! }))
  // One such profile: named (the cursor may be on another row); several: one line for them all.
  const out1 = cs.filter((c) => c.readable && c.signedIn === false)
  if (out1.length === 1) out.push(t(tui ? "login.signedOutOne" : "login.signedOutOneCli", { source: sourceLabel(out1[0]!) }))
  else if (out1.length > 1) out.push(t(tui ? "login.signedOutHelp" : "login.signedOutHelpCli"))
  // A browser holding its database (Firefox while it runs): pickable, the read tells (N1).
  const busy = [...new Set(cs.filter((c) => c.busy).map((c) => BROWSER_LABEL[c.browser]))]
  if (busy.length) out.push(t("login.busyNote", { browser: busy.join(", ") }))
  return out
}

/** The line naming the OS prompt the read is about to show, or "" when there is none. */
export function osPromptLine(c: Candidate, platform: string = process.platform, keyringLocked = false): string {
  const browser = BROWSER_LABEL[c.browser]
  const chromium = CHROMIUM_FAMILY.has(c.browser)
  // macOS names the Keychain item after the browser: "Chrome Safe Storage", "Brave Safe Storage", "Microsoft Edge Safe Storage".
  if (platform === "darwin" && chromium) return t("login.os.mac", { browser: c.browser === "edge" ? "Microsoft Edge" : browser })
  if (platform === "darwin" && c.browser === "safari") return t("login.os.safari")
  if (platform === "linux" && chromium && keyringLocked) return t("login.os.keyring", { browser })
  if (platform === "win32" && chromium && c.readable) return t("login.os.close", { browser })
  return ""
}

/** Where a system keeps the cookies, as the copy names it: the path the code writes to (config.ts). */
export interface PathOf {
  platform: string
  env: NodeJS.ProcessEnv
  home: string
}
/** This system's cookie file as the confirm step names it. */
export function cookiesShown(of?: PathOf): string {
  return of ? displayPath(cookiesPathFor(of.platform, of.env, of.home), of.platform, of.home) : displayPath(cookiesPath())
}

/**
 * The confirm step's three bullets (`tui`: "Sign out deletes them" instead of `ytm logout`). The
 * path is `cookiesPath()`, where the import writes: never a string per system. `of`: another
 * system's (the spec's sheet).
 */
export function confirmBullets(tui: boolean, of?: PathOf, browser?: BrowserId, held = false): string[] {
  // Safari's cookie file can't be cut down to two sites before yt-dlp reads it: said so.
  if (browser === "safari") return [t("login.readsSafari"), t("login.saves", { path: cookiesShown(of) }), t(tui ? "login.neverSafariTui" : "login.neverSafari")]
  // Chromium browsers encrypt their cookies: yt-dlp unlocks them with the browser's cookie key (the
  // Keychain's or keyring's "Safe Storage", Local State on Windows), said so. Firefox keeps them plain.
  const reads = browser && CHROMIUM_FAMILY.has(browser) ? t("login.readsKey") : t("login.reads")
  // The browser holds its database (Firefox while it runs): the read copies the whole file for a
  // moment (detect.ts ytdlpSource raw/), said so before the yes.
  const copy = held && browser ? [t("login.heldCopy", { browser: BROWSER_LABEL[browser] })] : []
  return [reads, ...copy, t("login.saves", { path: cookiesShown(of) }), t(tui ? "login.neverTui" : "login.never")]
}

/** What a number in the plain-terminal list picks. */
export type CliChoice = { kind: "profile"; candidate: Candidate } | { kind: "window" } | { kind: "file" }

const SGR = (on: boolean, code: string, s: string) => (on ? `\x1b[${code}m${s}\x1b[0m` : s)
const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - [...s].length))

/**
 * `ytm login`'s list (§3): numbered pickable rows, the unpickable ones dim and unnumbered with
 * their tag, then the window and file entries and the warnings. `color`: SGR dim/bold.
 */
export function cliList(cs: Candidate[], o: { color: boolean; window: boolean }): { lines: string[]; choices: CliChoice[]; defaultChoice: number } {
  const sorted = sortCandidates(cs)
  const last = lastUsedOf(cs)
  const bw = Math.max(0, ...sorted.map((c) => BROWSER_LABEL[c.browser].length))
  const pw = Math.max(0, ...sorted.map((c) => [...(c.name || c.profile)].length))
  const choices: CliChoice[] = []
  const lines: string[] = []
  const numW = String(sorted.filter(pickable).length + 2).length
  for (const c of sorted) {
    const ok = pickable(c)
    const tag = c.busy ? t("login.busy") : c === last ? t("login.lastUsedCli") : !c.readable ? t("login.locked") : c.signedIn === false ? t("login.notSignedIn") : ""
    const num = ok ? String(choices.push({ kind: "profile", candidate: c })) : ""
    const row = `  ${num.padStart(numW)}  ${pad(BROWSER_LABEL[c.browser], bw)}  ${tag ? pad(c.name || c.profile, pw) + "  " + tag : c.name || c.profile}`.trimEnd()
    lines.push(ok ? row : SGR(o.color, "2", row))
  }
  if (o.window) lines.push(`  ${String(choices.push({ kind: "window" })).padStart(numW)}  ${t("login.cliWindow")}`)
  lines.push(`  ${String(choices.push({ kind: "file" })).padStart(numW)}  ${t("login.cliFile")}`)
  const warnings = listWarnings(cs, false)
  if (warnings.length) lines.push("", ...warnings)
  return { lines, choices, defaultChoice: 1 }
}

/** The confirm step in a plain terminal: the lead, the bullets, the OS line, then the question. */
export function cliConfirm(c: Candidate, o: { color: boolean; osLine: string; of?: PathOf }): string[] {
  const source = sourceLong(c)
  const lead = t("login.lead", { source: SGR(o.color, "1", source) })
  const lines = [lead, ...confirmBullets(false, o.of, c.browser, !!c.busy).map((b) => `• ${b}`)]
  if (o.osLine) lines.push("", o.osLine)
  return lines
}

/** A yes/no answer: y, s, yes, sí, si (any case); "" takes the default. */
export function yesNo(answer: string, byDefault: boolean): boolean {
  const a = fold(answer.trim())
  if (!a) return byDefault
  return ["y", "yes", "s", "si"].includes(a)
}

export type Shell = "posix" | "powershell" | "cmd"

/**
 * A path as a shell takes it whole, never run (red-team: `$(…)`, `;`, backticks). POSIX: single
 * quotes. PowerShell: single quotes, every quote doubled, the typographic ones (‘ ’ ‚ ‛) too, which
 * PowerShell also takes as quotes (N3). cmd.exe: double quotes, where & | < > ^ are plain; null
 * for what cmd can't hold quoted (" % !): such a value isn't printed as a command at all.
 */
export function shellQuote(s: string, shell: Shell = process.platform === "win32" ? "powershell" : "posix"): string | null {
  if (/^[\w.:/@+,=-]+$/.test(s)) return s
  if (/[\0\r\n]/.test(s)) return null
  if (shell === "posix") return `'${s.replace(/'/g, `'\\''`)}'`
  if (shell === "powershell") return `'${s.replace(/['\u2018\u2019\u201a\u201b]/g, (q) => q + q)}'`
  return /["%!]/.test(s) ? null : `"${s}"`
}

/**
 * A profile directory as an id safe in any shell (N3: no free-form profile name in a printed
 * command), one to one (C1: "Profile 2" and "Profile_2" stay apart): [A-Za-z0-9.-] as is, any
 * other UTF-8 byte (`_` too) as `_` and two hex digits ("Profile 2" → "Profile_202").
 */
export const encodeProfile = (dir: string) => [...Buffer.from(dir, "utf8")].map((b) => (/[A-Za-z0-9.-]/.test(String.fromCharCode(b)) && b < 0x80 ? String.fromCharCode(b) : `_${b.toString(16).padStart(2, "0")}`)).join("")
export const profileId = (c: Candidate) => encodeProfile(c.profile)
/** `chrome:Default`, `chrome:Profile_202`: what `--browser` takes, safe unquoted. */
export const safeSpec = (c: Candidate) => (c.profile ? `${c.browser}:${profileId(c)}` : c.browser)
