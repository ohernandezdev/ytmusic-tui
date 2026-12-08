/**
 * yt-dlp writes its cookie jar back into the file it's given when it exits; YouTube's answers can
 * expire the session cookies in it (the owner's cookies.txt lost SID/SAPISID/__Secure-1PSID this
 * way, 2026-12-06), and a write-back after a sign-out brought the session back (red-team N2). So
 * each run gets its own private copy, which goes with it: the real file is never rewritten.
 */
import "./guard.ts"
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { runCookies } from "../src/config.ts"

test("each yt-dlp run gets its own private copy; the real file is never rewritten", () => {
  const dir = mkdtempSync(join(tmpdir(), "ytm-cookies-"))
  try {
    const src = join(dir, "cookies.txt")
    writeFileSync(src, "# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\tone\n")
    const a = runCookies(src, join(dir, "run"))
    const b = runCookies(src, join(dir, "run"))
    assert.notEqual(a.path, b.path)
    assert.equal(readFileSync(a.path, "utf8"), readFileSync(src, "utf8"))
    if (process.platform !== "win32") {
      assert.equal(statSync(a.path).mode & 0o777, 0o600)
      assert.equal(statSync(a.dir).mode & 0o777, 0o700)
    }
    // yt-dlp dumps its jar (YouTube expired SAPISID): only that run's copy changes, then goes.
    writeFileSync(a.path, "# Netscape HTTP Cookie File\n")
    assert.match(readFileSync(src, "utf8"), /SAPISID\tone/)
    a.done()
    assert.equal(existsSync(a.dir), false)
    // A new sign-in replaces the real file: the next run copies it.
    writeFileSync(src, "# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tSAPISID\ttwo\n")
    const c = runCookies(src, join(dir, "run"))
    assert.match(readFileSync(c.path, "utf8"), /SAPISID\ttwo/)
    b.done()
    c.done()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
