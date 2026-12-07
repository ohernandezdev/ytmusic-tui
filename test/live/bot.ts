/**
 * Signed out (test/guard.ts: no test has the account), YouTube may answer a stream with its bot check
 * ("Sign in to confirm you're not a bot"). A live test that meets it is skipped with that reason,
 * never passed: found in the daemon's own log (yt-dlp's error) or its `blocked` fault.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"

export const BOT_CHECK = /confirm you.?re not a bot|Sign in to confirm/i

/** The reason to skip when this test's daemon met the bot check, else null. */
export function botChecked(status?: { fault?: string | null } | null, stateHome = process.env.XDG_STATE_HOME): string | null {
  let log = ""
  try {
    log = readFileSync(join(stateHome ?? "", "ytm", "daemon.log"), "utf8")
  } catch {
    // No log yet.
  }
  if (status?.fault === "blocked" || BOT_CHECK.test(log)) return "signed out, YouTube's bot check refused the stream (the daemon's blocked fault or yt-dlp's error in its log)"
  return null
}

/** yt-dlp asked for a song's stream right now, signed out: the bot check's reason, else null. */
export async function streamBotChecked(videoId: string): Promise<string | null> {
  const { HLS_FORMAT, Streams } = await import("../../src/stream.ts")
  try {
    await new Streams(null, null, () => HLS_FORMAT).url(videoId)
    return null
  } catch (error) {
    return BOT_CHECK.test(String((error as Error).message)) ? `signed out, YouTube's bot check refused yt-dlp a stream (${videoId})` : null
  }
}
