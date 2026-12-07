import { execFile } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { configDir, cookiesPath, hasCookies, writePrivate } from "./config.ts"
import { jsRuntimes, systemHint, toolPath } from "./deps.ts"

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

const CHROMIUM_DIRS: Record<string, string> =
  process.platform === "darwin"
    ? { chrome: "Google/Chrome", chromium: "Chromium", brave: "BraveSoftware/Brave-Browser", edge: "Microsoft Edge" }
    : { chrome: "google-chrome", chromium: "chromium", brave: "BraveSoftware/Brave-Browser", edge: "microsoft-edge" }

/**
 * yt-dlp reads Chrome's `Default` profile unless told otherwise: a bare `chrome` means the profile
 * Chrome last used instead, which is the one the owner browses with.
 */
export function resolveBrowser(browser: string): string {
  if (browser.includes(":")) return browser
  const dir = CHROMIUM_DIRS[browser]
  if (!dir) return browser
  try {
    const root = process.platform === "darwin" ? join(homedir(), "Library", "Application Support") : process.env.XDG_CONFIG_HOME || join(homedir(), ".config")
    const base = join(root, dir)
    const local = JSON.parse(readFileSync(join(base, "Local State"), "utf8")) as { profile?: { last_used?: string } }
    const last = local.profile?.last_used
    if (last) return `${browser}:${last}`
  } catch {
    // No Local State: yt-dlp's default profile.
  }
  return browser
}

const CHROMIUM = new Set(Object.keys(CHROMIUM_DIRS))
const browserName = (browser: string) => browser.split(":")[0]!.toLowerCase()
const LABELS: Record<string, string> = { chrome: "Chrome", chromium: "Chromium", brave: "Brave", edge: "Microsoft Edge", safari: "Safari", firefox: "Firefox" }
const labelOf = (name: string) => LABELS[name] ?? name

/**
 * What `ytm login` says before reading the cookies. On macOS, Chromium browsers keep their cookie
 * key in the Keychain ("Chrome Safe Storage"): yt-dlp asks `security` for it, and macOS shows a
 * prompt for the login password the first time.
 */
export function loginNotice(browser: string, platform = process.platform): string {
  const name = browserName(browser)
  if (platform === "darwin" && CHROMIUM.has(name)) return "macOS may ask for your login password so yt-dlp can read the browser's cookie key from the Keychain: choose Always Allow (or Allow).\n"
  if (platform === "darwin" && name === "safari") return "Safari's cookies need Full Disk Access for this terminal (System Settings › Privacy & Security › Full Disk Access).\n"
  return ""
}

/** A yt-dlp cookie error, with what fixes it on this system. */
export function explainLoginError(browser: string, message: string, platform = process.platform): string {
  const name = browserName(browser)
  if (platform === "darwin" && name === "safari" && /Operation not permitted|PermissionError|Errno 1\b/i.test(message))
    return `${message}\nGive your terminal app Full Disk Access (System Settings › Privacy & Security › Full Disk Access), quit and reopen it, then run ytm login --browser safari again.`
  if (platform === "darwin" && CHROMIUM.has(name) && /keychain|Safe Storage|encryption key/i.test(message))
    return `${message}\nRun ytm login again and choose Allow when macOS asks for the Keychain item "${labelOf(name)} Safe Storage".`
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
  browser = resolveBrowser(browser)
  const ytdlp = toolPath("yt-dlp")
  if (!ytdlp) throw new Error(`yt-dlp not found: run ytm doctor (or install it: ${systemHint("yt-dlp")})`)
  const dir = mkdtempSync(join(tmpdir(), "ytm-login-"))
  const tmp = join(dir, "cookies.txt")
  try {
    await new Promise<void>((resolve, reject) => {
      execFile(
        ytdlp,
        [
          "--cookies-from-browser", browser,
          "--cookies", tmp,
          "--skip-download", "--simulate", "--no-warnings",
          "--js-runtimes", jsRuntimes(),
          "https://music.youtube.com/",
        ],
        { timeout: 120_000 },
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
    // `ytm doctor` signs in again with the same browser when the cookies stop working.
    writePrivate(join(configDir(), "login-browser"), browser)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The browser the last `ytm login` read (chrome when there was none). */
export function lastBrowser(): string {
  try {
    return readFileSync(join(configDir(), "login-browser"), "utf8").trim() || "chrome"
  } catch {
    return "chrome"
  }
}

export function deleteCookies(): void {
  rmSync(cookiesPath(), { force: true })
}

/** Reads the browser's cookies and checks them: the account's name, or "" when not signed in. */
export async function signIn(browser = "chrome"): Promise<{ name: string; signedIn: boolean }> {
  await exportCookies(browser)
  const cookie = cookieHeader()
  if (!cookie.includes("SAPISID=") && !cookie.includes("__Secure-3PAPISID=")) return { name: "", signedIn: false }
  const { YTMusic } = await import("./ytmusic.ts")
  try {
    return { name: await new YTMusic(cookie).accountName(), signedIn: true }
  } catch {
    return { name: "", signedIn: false }
  }
}
