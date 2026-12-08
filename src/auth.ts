import { execFile } from "node:child_process"
import { readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { configDir, cookiesPath, hasCookies, writePrivate } from "./config.ts"
import { runtimeDir } from "./paths.ts"
import { jsRuntimes, systemHint, toolPath, YTDLP_ISOLATION, ytdlpCwd } from "./deps.ts"

const KEEP = ["youtube.com", "google.com"]

/** A Netscape cookie line's domain, without the `#HttpOnly_` marker or a leading dot. */
function domainOf(line: string): string | null {
  let rest = line
  if (rest.startsWith("#HttpOnly_")) rest = rest.slice("#HttpOnly_".length)
  else if (rest.startsWith("#") || !rest.trim()) return null
  const domain = rest.split("\t")[0] ?? ""
  return domain.replace(/^\./, "").toLowerCase()
}

function endsWithDomain(domain: string, suffix: string): boolean {
  return domain === suffix || domain.endsWith("." + suffix)
}

/** Keeps only youtube.com and google.com cookies of a Netscape cookie file. */
export function filterCookies(contents: string): string {
  const kept = ["# Netscape HTTP Cookie File", ""]
  for (const line of contents.split(/\r?\n/)) {
    const domain = domainOf(line)
    if (domain && KEEP.some((suffix) => endsWithDomain(domain, suffix))) kept.push(line)
  }
  return kept.join("\n") + "\n"
}

/** The `Cookie` header from the saved youtube.com cookies, or "" when there are none. */
export function cookieHeader(): string {
  if (!hasCookies()) return ""
  const pairs: string[] = []
  const now = Date.now() / 1000
  for (const line of readFileSync(cookiesPath(), "utf8").split(/\r?\n/)) {
    const domain = domainOf(line)
    if (!domain || !endsWithDomain(domain, "youtube.com")) continue
    const fields = (line.startsWith("#HttpOnly_") ? line.slice(10) : line).split("\t")
    if (fields.length < 7) continue
    const expiry = Number(fields[4])
    if (expiry > 0 && expiry < now) continue
    pairs.push(`${fields[5]}=${fields[6]}`)
  }
  return pairs.join("; ")
}

/** The Chromium browsers yt-dlp reads (their errors get a Keychain or Windows hint). */
const CHROMIUM = new Set(["chrome", "chromium", "brave", "edge", "vivaldi", "opera"])

/**
 * The browser `ytm login --browser` means without a profile: Chrome, but Firefox on Windows:
 * Chrome (127+) and Edge there bind their cookie key to the browser (yt-dlp#10927; measured on
 * Windows 11 with Edge 158, "Failed to decrypt with DPAPI"). login/detect.ts lists them as locked.
 */
export function defaultBrowser(platform = process.platform): string {
  return platform === "win32" ? "firefox" : "chrome"
}
const browserName = (browser: string) => browser.split(":")[0]!.toLowerCase()
const LABELS: Record<string, string> = { chrome: "Chrome", chromium: "Chromium", brave: "Brave", edge: "Microsoft Edge", safari: "Safari", firefox: "Firefox" }
const labelOf = (name: string) => LABELS[name] ?? name

/** A yt-dlp cookie error, with what fixes it on this system. */
export function explainLoginError(browser: string, message: string, platform = process.platform): string {
  const name = browserName(browser)
  if (platform === "darwin" && name === "safari" && /Operation not permitted|PermissionError|Errno 1\b/i.test(message))
    return `${message}\nGive your terminal app Full Disk Access (System Settings › Privacy & Security › Full Disk Access), quit and reopen it, then run ytm login --browser safari again.`
  if (platform === "darwin" && CHROMIUM.has(name) && /keychain|Safe Storage|encryption key/i.test(message))
    return `${message}\nRun ytm login again and choose Allow when macOS asks for the Keychain item "${labelOf(name)} Safe Storage".`
  // yt-dlp#10927: Chrome's app-bound encryption (Windows, Chrome 127+) can't be read from outside it.
  if (platform === "win32" && CHROMIUM.has(name) && /DPAPI|app.bound|10927|decrypt/i.test(message))
    return `${message}\n${labelOf(name)} encrypts its cookies with app-bound encryption on Windows, which yt-dlp can't read. Sign in to music.youtube.com in Firefox and run ytm login --browser firefox, or export the site's cookies as cookies.txt (a browser extension) and run ytm login --cookies <file>.`
  if (platform === "win32" && CHROMIUM.has(name) && /could not copy|permission denied|being used by another process|locked/i.test(message))
    return `${message}\nClose ${labelOf(name)} completely (also in the tray: Settings › System › "Continue running background apps" off) and run ytm login again.`
  return message
}

/** What to do when the cookies were read but YouTube says nobody is signed in. */
export function notSignedInHelp(browser: string, platform = process.platform): string {
  const name = browserName(browser)
  const label = labelOf(name)
  const keychain = platform === "darwin" && CHROMIUM.has(name) ? " If you chose Deny on the Keychain prompt, run it again and choose Allow." : ""
  return `Not signed in: open music.youtube.com in ${label}, sign in, and run ytm login again.${keychain}`
}

/** Exports the browser's cookies with yt-dlp and saves the YouTube/Google ones. */
export async function exportCookies(browser: string): Promise<void> {
  // Never a real profile (red-team H3): yt-dlp reads and decrypts every cookie of what it gets, so
  // it gets the cut-down copy login/detect.ts ytdlpSource made (Safari, which can't be cut, aside).
  const { dropTemp, inPrivateTemp, privateTemp } = await import("./login/temp.ts")
  const at = browser.indexOf(":")
  if (browser !== "safari" && (at < 0 || !inPrivateTemp(browser.slice(at + 1)))) throw new Error(`ytm reads only a copy of a profile cut down to youtube.com and google.com (ytm login): not ${browser}`)
  const ytdlp = toolPath("yt-dlp")
  if (!ytdlp) throw new Error(`yt-dlp not found: run ytm doctor (or install it: ${systemHint("yt-dlp")})`)
  const dir = privateTemp("ytm-login-")
  const tmp = join(dir, "cookies.txt")
  try {
    await new Promise<void>((resolve, reject) => {
      execFile(
        ytdlp,
        [
          ...YTDLP_ISOLATION,
          "--cookies-from-browser", browser,
          "--cookies", tmp,
          "--skip-download", "--simulate", "--no-warnings",
          "--js-runtimes", jsRuntimes(),
          "https://music.youtube.com/",
        ],
        { timeout: 120_000, windowsHide: true, cwd: ytdlpCwd() },
        (error, _stdout, stderr) => {
          // The URL itself is "unsupported" (it's not a video): yt-dlp still saves the cookies then.
          // Any other error (no keyring, locked database) leaves a partial file: refuse it.
          const errors = String(stderr ?? "")
            .split("\n")
            .filter((line) => line.startsWith("ERROR:") && !line.includes("Unsupported URL"))
          let written = false
          try {
            readFileSync(tmp)
            written = true
          } catch {
            // Nothing written.
          }
          if (written && errors.length === 0) resolve()
          else reject(new Error(explainLoginError(browser, errors[0]?.replace(/^ERROR:\s*/, "") || error?.message || "yt-dlp could not read the browser's cookies")))
        },
      )
    })
    writePrivate(cookiesPath(), filterCookies(readFileSync(tmp, "utf8")))
  } finally {
    dropTemp(dir)
  }
}

/** The browser the last `ytm login` read (the default browser when there was none). */
export function lastBrowser(): string {
  try {
    return readFileSync(join(configDir(), "login-browser"), "utf8").trim() || defaultBrowser()
  } catch {
    return defaultBrowser()
  }
}

/**
 * `ytm login --cookies <file>`: a Netscape cookies.txt exported from the browser (where yt-dlp
 * can't read the browser itself: Chrome and Edge on Windows). Only the YouTube/Google cookies stay.
 */
export function importCookies(file: string): void {
  try {
    saveCookieText(readFileSync(file, "utf8"), { kind: "file" })
  } catch (error) {
    throw new Error(`${file}: ${(error as Error).message}`)
  }
}

// ── Where the sign-in came from (docs/qa-round/login-picker.md §2.3) ─────────────────────────

export { type LoginSource, loginSource, saveSource } from "./login/source.ts"
import { type LoginSource, saveSource, sourceFile } from "./login/source.ts"

/** `Chrome · Personal`, `a ytm window`… as Settings and doctor say it: `From {this}`. */
export function sourceText(source: LoginSource | null): string {
  if (!source) return ""
  if (source.kind === "file") return "a cookies.txt file"
  const label = labelOf(source.browser)
  if (source.kind === "window") return `a ${label} window of ytm's`
  return source.name || source.profile ? `${label} · ${source.name || source.profile}` : label
}

/** Saves a Netscape cookies.txt's youtube.com and google.com lines as the sign-in. */
export function saveCookieText(text: string, source: LoginSource): void {
  const kept = filterCookies(text)
  if (!/\t/.test(kept)) throw new Error("no youtube.com or google.com cookies in it (a Netscape cookies.txt, exported while signed in to music.youtube.com)")
  writePrivate(cookiesPath(), kept)
  saveSource(source)
  // `ytm doctor` signs in again from the same browser profile only: not from a file or a window.
  if (source.kind !== "browser") rmSync(join(configDir(), "login-browser"), { force: true })
}

/** Whether the saved cookies hold a sign-in (SAPISID), before asking YouTube. */
export function hasSignInCookie(): boolean {
  const cookie = cookieHeader()
  return cookie.includes("SAPISID=") || cookie.includes("__Secure-3PAPISID=")
}

/** Asks YouTube who the saved cookies sign in: the account's name and tier, or not signed in. */
export async function account(): Promise<{ signedIn: boolean; name: string; tier: "premium" | "free" | null }> {
  if (!hasSignInCookie()) return { signedIn: false, name: "", tier: null }
  const { YTMusic } = await import("./ytmusic.ts")
  const { detectTier } = await import("./tier.ts")
  try {
    const music = new YTMusic(cookieHeader())
    const name = await music.accountName()
    const info = await detectTier(music, { refresh: true }).catch(() => null)
    return { signedIn: true, name, tier: info?.tier === "premium" ? "premium" : info?.tier === "free" ? "free" : null }
  } catch {
    return { signedIn: false, name: "", tier: null }
  }
}

/**
 * Signs out: the cookies, where they came from, the browser doctor signs in again with, and the
 * copies that hold the session too (red-team H4): the tools' copy in the runtime dir
 * (cookies.tools.txt: it lasts on macOS and Windows) and any sign-in window's profile left
 * behind. Retried where Windows holds a file. The daemon still has the session in memory: callers
 * send it `auth.reload`.
 */
export function deleteCookies(): void {
  const gone = (path: string) => rmSync(path, { force: true, maxRetries: 10, retryDelay: 100 })
  gone(cookiesPath())
  gone(sourceFile())
  gone(join(configDir(), "login-browser"))
  gone(join(runtimeDir(), "cookies.tools.txt"))
}

/**
 * Sign out, all of it: deleteCookies, this process's sign-in window profiles and any a gone ytm
 * left. A window another running ytm owns is its own (N5): that ytm deletes it when it closes.
 */
export async function signOut(): Promise<void> {
  deleteCookies()
  ;await (await import("./login/window.ts")).sweepWindowProfiles(true)
}
