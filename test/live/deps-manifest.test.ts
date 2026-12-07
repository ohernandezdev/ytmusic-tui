/**
 * Every build in the manifest, for every platform (macOS and Windows too): downloaded over HTTPS by
 * ytm's own downloader, checked against its size and SHA-256, and unpacked the way an install
 * would, with the executable where the manifest says. Downloads are kept by SHA-256 in
 * ~/.cache/ytm-dev/deps (about 575 MB the first time; later runs re-hash them). Skipped offline.
 * Running a build is left to the install on its own system (Linux here: test/deps.test.ts and the
 * Docker acceptance in docs/PROVISIONING.md).
 */
import "../guard.ts"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { download, unpack } from "../../src/deps.ts"
import { type Asset, MANIFEST, PLATFORMS, type Tool } from "../../src/deps-manifest.ts"

const CACHE = join(homedir(), ".cache", "ytm-dev", "deps")

async function sha256(file: string): Promise<string> {
  const hash = createHash("sha256")
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer)
  return hash.digest("hex")
}

async function online(): Promise<boolean> {
  try {
    await fetch("https://github.com", { method: "HEAD", signal: AbortSignal.timeout(8000) })
    return true
  } catch {
    return false
  }
}

const builds = new Map<string, { tool: Tool; asset: Asset; platforms: string[] }>()
for (const tool of Object.keys(MANIFEST) as Tool[]) {
  for (const platform of PLATFORMS) {
    const asset = MANIFEST[tool].assets[platform]
    if (!asset) continue
    const key = `${tool}:${asset.sha256}`
    if (builds.has(key)) builds.get(key)!.platforms.push(platform)
    else builds.set(key, { tool, asset, platforms: [platform] })
  }
}

test("every manifest build downloads with its size and SHA-256, and unpacks to its executable", { timeout: 30 * 60_000 }, async (t) => {
  if (!(await online())) return t.skip("offline")
  mkdirSync(CACHE, { recursive: true })
  for (const { tool, asset, platforms } of builds.values()) {
    await t.test(`${tool} ${platforms.join(", ")}`, async () => {
      const cached = join(CACHE, asset.sha256)
      if (existsSync(cached)) assert.equal(await sha256(cached), asset.sha256, "the cached copy still matches")
      else {
        const part = `${cached}.${process.pid}.part`
        rmSync(part, { force: true })
        await download(tool, asset, part)
        renameSync(part, cached)
      }
      // An AppImage unpacks by running itself: only this machine's architecture.
      const foreign = asset.unpack === "appimage" && !(process.platform === "linux" && asset.url.includes(process.arch === "x64" ? "x86_64" : "aarch64"))
      if (foreign) return
      const dir = mkdtempSync(join(tmpdir(), "ytm-unpack-"))
      try {
        const payload = join(dir, "payload")
        mkdirSync(payload)
        const file = join(dir, "download")
        // unpack() may move the file: a copy of the cache's.
        copyFileSync(cached, file)
        await unpack(tool, asset, file, payload, dir)
        assert.ok(existsSync(join(payload, asset.bin)), `${asset.bin} is in the unpacked build`)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    })
  }
})
