/**
 * docs/PROVISIONING.md: the manifest, the archive reader, a tampered download (real HTTPS, wrong
 * SHA-256: refused, nothing left), and ytm's own copy refused once it changes or sits behind a
 * symlink. Every manifest entry (all platforms) downloaded and verified: test/deps-manifest.test.ts.
 */
import "./guard.ts"
import assert from "node:assert/strict"
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { crc32, deflateRawSync } from "node:zlib"
import { ancestorsProblem, chainProblem, compareVersions, DepsError, download, installTool, jsRuntimes, managedCopy, platformKey, removeInstall, staleInstalls, systemProblem, treeHash, unpack, unzip } from "../src/deps.ts"
import { MANIFEST, PLATFORMS, type Tool } from "../src/deps-manifest.ts"

/** A zip, written by hand: each entry's name, data and unix mode (0o120777 is a symlink). */
function makeZip(entries: { name: string; data?: string; mode?: number }[]): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const e of entries) {
    const data = Buffer.from(e.data ?? "")
    const comp = deflateRawSync(data)
    const name = Buffer.from(e.name)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(crc32(data), 14)
    local.writeUInt32LE(comp.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE((3 << 8) | 20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(8, 10)
    central.writeUInt32LE(crc32(data), 16)
    central.writeUInt32LE(comp.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(((e.mode ?? 0o100644) << 16) >>> 0, 38)
    central.writeUInt32LE(offset, 42)
    locals.push(local, name, comp)
    centrals.push(central, name)
    offset += 30 + name.length + comp.length
  }
  const cd = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, end])
}

test("the manifest: every tool for every platform (ffmpeg on musl aside), HTTPS, a size and a SHA-256", () => {
  for (const tool of Object.keys(MANIFEST) as Tool[]) {
    const m = MANIFEST[tool]
    assert.match(m.version, /^\d+(\.\d+)+$/)
    assert.equal(compareVersions(m.version, m.min), 1, `${tool}: the pinned version is newer than the minimum`)
    for (const platform of PLATFORMS) {
      const asset = m.assets[platform]
      if (tool === "ffmpeg" && platform.endsWith("-musl")) {
        assert.equal(asset, undefined)
        continue
      }
      assert.ok(asset, `${tool} ${platform}`)
      assert.match(asset.url, /^https:\/\//, `${tool} ${platform}`)
      assert.match(asset.sha256, /^[0-9a-f]{64}$/, `${tool} ${platform}`)
      assert.ok(asset.size > 1_000_000, `${tool} ${platform}`)
      assert.ok(!asset.bin.startsWith("/") && !asset.bin.split("/").includes(".."), `${tool} ${platform}: ${asset.bin}`)
      if (platform === "win32-x64") assert.match(asset.bin, /\.exe$/)
    }
  }
})

test("platform keys and versions", () => {
  assert.equal(platformKey("linux", "x64", false), "linux-x64")
  assert.equal(platformKey("linux", "arm64", true), "linux-arm64-musl")
  assert.equal(platformKey("darwin", "arm64", false), "darwin-arm64")
  assert.equal(platformKey("win32", "x64", false), "win32-x64")
  assert.equal(platformKey("linux", "ia32", false), null)
  assert.equal(compareVersions("0.41.0", "0.34"), 1)
  assert.equal(compareVersions("2025.11.12", "2025.11.12"), 0)
  assert.equal(compareVersions("4.4.2", "5.0"), -1)
  // A system copy: too old, or yt-dlp without yt-dlp-ejs, isn't used; an unreadable version is.
  assert.match(systemProblem("mpv", { version: "0.32.0", libraries: "" }) ?? "", /older than 0\.34/)
  assert.equal(systemProblem("mpv", { version: null, libraries: "" }), null)
  assert.match(systemProblem("yt-dlp", { version: "2026.11.23", libraries: "secretstorage-3.5.0" }) ?? "", /no yt-dlp-ejs/)
  assert.equal(systemProblem("yt-dlp", { version: "2026.11.23", libraries: "yt_dlp_ejs-0.8.0" }), null)
  // yt-dlp gets the Node running ytm by path.
  assert.equal(jsRuntimes("/opt/node/bin/node"), "node:/opt/node/bin/node")
  assert.equal(jsRuntimes("/opt/a,b/node"), "node")
})

test("the zip reader: files and modes; a traversal, an absolute path or a symlink rejects the archive", () => {
  const dir = mkdtempSync(join(tmpdir(), "ytm-zip-"))
  try {
    const ok = makeZip([{ name: "bin/", mode: 0o040755 }, { name: "bin/tool", data: "#!/bin/sh\necho hi\n", mode: 0o100755 }, { name: "README", data: "x" }])
    assert.deepEqual(unzip(ok, join(dir, "ok")), ["bin/tool", "README"])
    assert.equal(lstatSync(join(dir, "ok", "bin", "tool")).mode & 0o777, 0o755)
    assert.equal(lstatSync(join(dir, "ok", "README")).mode & 0o777, 0o644)
    for (const [why, entries] of [
      ["..", [{ name: "../escape", data: "x" }]],
      ["nested ..", [{ name: "a/../../escape", data: "x" }]],
      ["absolute", [{ name: "/tmp/escape", data: "x" }]],
      ["drive", [{ name: "C:/escape", data: "x" }]],
      ["backslash", [{ name: "..\\escape", data: "x" }]],
      ["symlink", [{ name: "link", data: "/etc/passwd", mode: 0o120777 }]],
    ] as const) {
      const target = join(dir, why.replace(/\W/g, "_"))
      assert.throws(() => unzip(makeZip([...entries]), target), /bad zip/, why)
      assert.ok(!existsSync(join(dir, "escape")), why)
    }
    // A corrupted byte fails the CRC.
    const bad = makeZip([{ name: "f", data: "hello world, hello world" }])
    bad[30 + 1 + 2] ^= 0xff
    assert.throws(() => unzip(bad, join(dir, "crc")), /bad zip|invalid|incorrect/i)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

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

test("offline: a clear one-line reason, never a stack trace", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ytm-offline-"))
  try {
    await assert.rejects(download("mpv", { url: "https://nonexistent.invalid/mpv", size: 10, sha256: "0".repeat(64) }, join(dir, "f")), (error: unknown) => {
      assert.ok(error instanceof DepsError)
      assert.equal(error.kind, "offline")
      assert.match(error.message, /^ytm: can't download mpv 0\.42\.0 \((ENOTFOUND|EAI_AGAIN) from nonexistent\.invalid\)\.$/)
      return true
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("ytm's own copy: used only while unchanged, in private dirs, never through a symlink", (t) => {
  const platform = platformKey()
  if (!platform) return t.skip("no builds for this system")
  const base = mkdtempSync(join(tmpdir(), "ytm-managed-"))
  try {
    const root = join(base, "ytm", "bin")
    const asset = MANIFEST.ffmpeg.assets[platform]
    if (!asset) return t.skip("no ffmpeg build for this system")
    const dir = join(root, "ffmpeg", `${MANIFEST.ffmpeg.version}-${platform}`)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    for (const d of [join(base, "ytm"), root, join(root, "ffmpeg")]) chmodSync(d, 0o700)
    const exe = join(dir, asset.bin)
    writeFileSync(exe, "#!/bin/sh\n", { mode: 0o755 })
    const write = () => {
      const st = lstatSync(exe)
      writeFileSync(join(dir, ".ytm-install.json"), JSON.stringify({ tool: "ffmpeg", version: MANIFEST.ffmpeg.version, platform, url: asset.url, sha256: asset.sha256, bin: asset.bin, exe: { size: st.size, mtimeMs: st.mtimeMs, ino: st.ino }, tree: "" }))
    }
    write()
    assert.equal(managedCopy("ffmpeg", root).path, exe)
    // Changed after it was verified (same size, new mtime).
    utimesSync(exe, new Date(), new Date(Date.now() + 5000))
    assert.match(managedCopy("ffmpeg", root).problem ?? "", /changed after ytm verified it/)
    write()
    // Writable by others.
    chmodSync(exe, 0o777)
    assert.match(managedCopy("ffmpeg", root).problem ?? "", /can be changed by another user/)
    chmodSync(exe, 0o755)
    write()
    chmodSync(join(root, "ffmpeg"), 0o777)
    assert.match(managedCopy("ffmpeg", root).problem ?? "", /writable by other users/)
    chmodSync(join(root, "ffmpeg"), 0o700)
    assert.equal(managedCopy("ffmpeg", root).path, exe)
    // <bin> behind a symlink: refused.
    const link = join(base, "link-bin")
    symlinkSync(root, link)
    assert.match(managedCopy("ffmpeg", link).problem ?? "", /is a symlink/)
    // The executable replaced by a symlink: refused.
    rmSync(exe)
    symlinkSync("/bin/sh", exe)
    assert.match(managedCopy("ffmpeg", root).problem ?? "", /not a regular file/)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test("red team: deps update never deletes through a symlink, and a dir others can write is refused", (t) => {
  const platform = platformKey()
  if (!platform) return t.skip("no builds for this system")
  const base = mkdtempSync(join(tmpdir(), "ytm-rt-"))
  try {
    const root = join(base, "data", "ytm", "bin")
    mkdirSync(root, { recursive: true, mode: 0o700 })
    chmodSync(join(base, "data"), 0o700)
    chmodSync(join(base, "data", "ytm"), 0o700)
    // <bin>/mpv → a victim dir holding a file and an old-looking install.
    const victim = join(base, "victim")
    mkdirSync(join(victim, "0.1.0-linux-x64"), { recursive: true })
    writeFileSync(join(victim, "0.1.0-linux-x64", ".ytm-install.json"), "{}")
    writeFileSync(join(victim, "notes.txt"), "keep me")
    mkdirSync(join(victim, `${MANIFEST.mpv.version}-${platform}`))
    symlinkSync(victim, join(root, "mpv"))
    assert.deepEqual(staleInstalls(root), [])
    assert.match(removeInstall("mpv", root) ?? "", /is a symlink/)
    assert.ok(existsSync(join(victim, "notes.txt")) && existsSync(join(victim, "0.1.0-linux-x64")) && existsSync(join(victim, `${MANIFEST.mpv.version}-${platform}`)))
    // A real old install of ytm's own goes; a stray file or dir without a record stays.
    rmSync(join(root, "mpv"))
    mkdirSync(join(root, "mpv", "0.1.0-linux-x64"), { recursive: true, mode: 0o700 })
    chmodSync(join(root, "mpv"), 0o700)
    writeFileSync(join(root, "mpv", "0.1.0-linux-x64", ".ytm-install.json"), "{}")
    mkdirSync(join(root, "mpv", "mine"))
    assert.deepEqual(staleInstalls(root), [join(root, "mpv", "0.1.0-linux-x64")])
    // An ancestor every user can write (not root's sticky /tmp): refused.
    chmodSync(join(base, "data"), 0o777)
    assert.match(ancestorsProblem(join(base, "data")) ?? "", /writable by every user/)
    assert.match(chainProblem(root, "mpv") ?? "", /writable by other users|writable by every user/)
    assert.equal(ancestorsProblem(tmpdir()), null)
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})

test("red team: a build whose symlink points outside it is refused; the tree hash covers link targets", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ytm-links-"))
  try {
    const payload = join(dir, "payload")
    mkdirSync(join(payload, "lib"), { recursive: true })
    writeFileSync(join(payload, "lib", "a.so"), "x")
    symlinkSync("a.so", join(payload, "lib", "b.so"))
    const before = treeHash(payload)
    rmSync(join(payload, "lib", "b.so"))
    symlinkSync("../lib/a.so", join(payload, "lib", "b.so"))
    assert.notEqual(treeHash(payload), before, "a new link target changes the hash")
    // unpack() of a zip build checks its links: plant one pointing out, through a "file" build.
    const file = join(dir, "download")
    writeFileSync(file, "#!/bin/sh\n")
    symlinkSync("/etc/passwd", join(payload, "lib", "evil.so"))
    await assert.rejects(unpack("yt-dlp", { url: "https://x", size: 1, sha256: "", unpack: "file", bin: "yt-dlp" }, file, payload, dir), /points outside it/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
