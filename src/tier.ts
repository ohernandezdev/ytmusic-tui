import { readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { cookiesPath } from "./config.ts"
import { stateDir } from "./paths.ts"
import type { YTMusic } from "./ytmusic.ts"

/** The account's tier: what the library, the DJ's taste and the stream quality can be. */
export type Tier = "premium" | "free" | "signed-out"

/** Premium-only audio: 256 kbps Opus (774) and 256 kbps AAC (141). */
export const PREMIUM_ITAGS = [774, 141]
/** The same preference for yt-dlp's `-f`. */
export const PREMIUM_FORMAT = "774/141/bestaudio"
/** A song every account can play, to see which formats this one is offered (Daft Punk, Get Lucky). */
const PROBE_ID = "5NV6Rdv1a3I"
const DAY = 24 * 3600_000

export interface TierInfo {
  tier: Tier
  /** How it was decided: "premium formats", "premium offered", "no cookies", "demo". */
  via: string
  /** ISO time of the check. */
  checked: string
}

interface Cached extends TierInfo {
  /** The cookie file's mtime when checked: a new login checks again. */
  cookies: number
}

function cachePath(): string {
  return join(stateDir(), "tier.json")
}

function cookiesMtime(): number {
  try {
    return statSync(cookiesPath()).mtimeMs
  } catch {
    return 0
  }
}

function readCache(): Cached | null {
  try {
    const cached = JSON.parse(readFileSync(cachePath(), "utf8")) as Cached
    if (Date.now() - Date.parse(cached.checked) < DAY && cached.cookies === cookiesMtime()) return cached
  } catch {
    // None yet.
  }
  return null
}

/**
 * Signed out without cookies. Signed in: Premium when the premium-only 256 kbps formats are offered
 * for a known song; otherwise Free when the account menu offers Premium. Cached for 24 h (and until
 * the next login).
 */
export async function detectTier(music: YTMusic, options: { refresh?: boolean; demo?: boolean } = {}): Promise<TierInfo> {
  const now = new Date().toISOString()
  // The demo library plays without an account: Free quality, whatever it shows.
  // Screenshots set YTM_DEMO_TIER=premium to show the reference's Premium account.
  if (options.demo) return { tier: process.env.YTM_DEMO_TIER === "premium" ? "premium" : "free", via: "demo", checked: now }
  if (!music.signedIn) return { tier: "signed-out", via: "no cookies", checked: now }
  if (!options.refresh) {
    const cached = readCache()
    if (cached) return { tier: cached.tier, via: cached.via, checked: cached.checked }
  }
  let info: TierInfo
  const formats = await music.audioItags(PROBE_ID).catch(() => null)
  if (formats?.some((f) => PREMIUM_ITAGS.includes(f.itag))) info = { tier: "premium", via: "premium formats", checked: now }
  else if (formats) info = { tier: "free", via: "no premium formats", checked: now }
  else {
    // The format check failed: the account menu decides.
    const offered = await music.premiumOffered().catch(() => null)
    if (offered === null) throw new Error("could not reach YouTube Music")
    info = offered ? { tier: "free", via: "premium offered", checked: now } : { tier: "premium", via: "premium not offered", checked: now }
  }
  try {
    writeFileSync(cachePath(), JSON.stringify({ ...info, cookies: cookiesMtime() } satisfies Cached))
  } catch {
    // Not cached: checked again next time.
  }
  return info
}
