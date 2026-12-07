/**
 * Live (npm run test:live): a tampered download over real HTTPS (wrong SHA-256: refused, nothing
 * left behind). The rest of docs/PROVISIONING.md's checks run offline in test/deps.test.ts.
 */
import "../guard.ts"
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { DepsError, download, installTool } from "../../src/deps.ts"
import { MANIFEST } from "../../src/deps-manifest.ts"

// yt-dlp's checksum file: small, real, over HTTPS (GitHub's redirect to its CDN included).
const SUMS = { url: "https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.06/SHA2-256SUMS", size: 1595, sha256: "" }

async function online(): Promise<boolean> {
  try {
    await fetch("https://github.com", { method: "HEAD", signal: AbortSignal.timeout(8000) })
    return true
  } catch {
    return false
  }
}

test("a tampered download (wrong SHA-256) is refused with a clear message, and nothing is left behind", async (t) => {
  if (!(await online())) return t.skip("offline")
  const root = join(mkdtempSync(join(tmpdir(), "ytm-tamper-")), "ytm", "bin")
  try {
    const wrong = { ...MANIFEST["yt-dlp"].assets["linux-x64"]!, url: SUMS.url, size: SUMS.size, sha256: "0".repeat(64) }
    await assert.rejects(installTool("yt-dlp", { root, asset: wrong }), (error: unknown) => {
      assert.ok(error instanceof DepsError)
      assert.equal(error.kind, "checksum")
      assert.match(error.message, /^ytm: refused the yt-dlp 2026\.12\.06 download: its SHA-256 is [0-9a-f]{64} \(1595 bytes\), the expected one is 0{64} \(1595 bytes\)\. Nothing was installed\. Run ytm deps update to try again; if it happens again, something between you and github\.com is changing the file\.$/)
      return true
    })
    // Nothing installed, no temporary dir, no lock: <bin> holds only the empty yt-dlp dir.
    assert.deepEqual(readdirSync(root), ["yt-dlp"])
    assert.deepEqual(readdirSync(join(root, "yt-dlp")), [])
    // Too many bytes: stopped as they arrive.
    await assert.rejects(installTool("yt-dlp", { root, asset: { ...wrong, size: 100 } }), /bigger than the expected 100 bytes/)
    assert.deepEqual(readdirSync(join(root, "yt-dlp")), [])
    // Plain HTTP: refused before any request.
    const file = join(root, "plain")
    await assert.rejects(download("yt-dlp", { ...wrong, url: "http://github.com/yt-dlp/yt-dlp/releases/download/2026.12.06/SHA2-256SUMS" }, file), /is not HTTPS/)
    assert.ok(!existsSync(file))
  } finally {
    rmSync(join(root, "..", ".."), { recursive: true, force: true })
  }
})

