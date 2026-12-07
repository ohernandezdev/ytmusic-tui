/**
 * yt-dlp writes its cookie jar back into the file it's given; YouTube's answers can expire the
 * session cookies in it. The daemon gives it a private copy, so a stream lookup never signs the
 * account out (the owner's cookies.txt lost SID/SAPISID/__Secure-1PSID this way, 2026-12-06).
 */
import "./guard.ts"
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { toolCookies } from "../src/config.ts"

test("yt-dlp gets a private copy of the cookies; the real file is never rewritten", () => {
  const dir = mkdtempSync(join(tmpdir(), "ytm-cookies-"))
  try {
    const src = join(dir, "cookies.txt")
    writeFileSync(src, "# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\tone\n")
    const copy = toolCookies(src, dir)
    assert.notEqual(copy, src)
    assert.equal(readFileSync(copy, "utf8"), readFileSync(src, "utf8"))
    // yt-dlp dumps its jar (YouTube expired SAPISID): only the copy changes.
    writeFileSync(copy, "# Netscape HTTP Cookie File\n")
    assert.match(readFileSync(src, "utf8"), /SAPISID\tone/)
    // A new sign-in replaces the real file: the next lookup copies it again.
    writeFileSync(src, "# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\ttwo\n")
    utimesSync(src, new Date(), new Date(Date.now() + 2000))
    assert.match(readFileSync(toolCookies(src, dir), "utf8"), /SAPISID\ttwo/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
