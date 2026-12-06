import { execFile } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { cookiesPath, hasCookies, writePrivate } from "./config.ts"
import { findExecutable } from "./doctor.ts"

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

/** Exports the browser's cookies with yt-dlp and saves the YouTube/Google ones. */
export async function exportCookies(browser: string): Promise<void> {
  browser = resolveBrowser(browser)
  const ytdlp = findExecutable("yt-dlp")
  if (!ytdlp) throw new Error("yt-dlp not found: install it (pipx install yt-dlp)")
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
          "--js-runtimes", "node",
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
          else reject(new Error(errors[0]?.replace(/^ERROR:\s*/, "") || error?.message || "yt-dlp could not read the browser's cookies"))
        },
      )
    })
    writePrivate(cookiesPath(), filterCookies(readFileSync(tmp, "utf8")))
  } finally {
    rmSync(dir, { recursive: true, force: true })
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
