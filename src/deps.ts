/**
 * mpv, yt-dlp and ffmpeg without installing them by hand (docs/PROVISIONING.md). Per tool: the
 * system's copy when it's recent enough, else ytm's own verified copy in `<bin>`, else (only through
 * `ensureTools`) a download pinned by the manifest's size and SHA-256, unpacked in a temporary dir
 * and renamed into place. A system copy is never touched.
 */
import { execFileSync, spawn } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { chmodSync, closeSync, constants, cpSync, existsSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, normalize, relative, sep } from "node:path"
import { rootCertificates } from "node:tls"
import { crc32, gunzipSync, inflateRawSync } from "node:zlib"
import { findExecutable, installHint } from "./doctor.ts"
import { type Asset, MANIFEST, type Platform, PROBES, type Tool } from "./deps-manifest.ts"
import { cacheDir } from "./paths.ts"

export type { Tool } from "./deps-manifest.ts"
export const TOOLS: Tool[] = ["mpv", "yt-dlp", "ffmpeg"]

const MARKER = ".ytm-install.json"

/** `${XDG_DATA_HOME:-~/.local/share}/ytm` (Linux and macOS: P4 in docs/PLATFORMS.md), `%LOCALAPPDATA%\ytm` on Windows. */
export function dataRoot(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string {
  if (platform === "win32") return join(env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "ytm")
  return join(env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "ytm")
}

/** Where ytm's own copies live. */
export function binDir(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string {
  return join(dataRoot(env, platform), "bin")
}

let platformMemo: Platform | null | undefined

/** This system's manifest key, or null when ytm has no builds for it. */
export function platformKey(platform = process.platform, arch = process.arch, musl = isMusl()): Platform | null {
  if (platform === "linux" && (arch === "x64" || arch === "arm64")) return `linux-${arch}${musl ? "-musl" : ""}` as Platform
  if (platform === "darwin" && (arch === "x64" || arch === "arm64")) return `darwin-${arch}`
  if (platform === "win32" && arch === "x64") return "win32-x64"
  return null
}

function isMusl(): boolean {
  if (process.platform !== "linux") return false
  const report = process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined
  return !report?.header?.glibcVersionRuntime
}

function currentPlatform(): Platform | null {
  if (platformMemo === undefined) platformMemo = platformKey()
  return platformMemo
}

/** The manifest's build for this system. */
export function assetFor(tool: Tool, platform = currentPlatform()): Asset | null {
  return platform ? (MANIFEST[tool].assets[platform] ?? null) : null
}

/** The version ytm's copy of a tool has on this system: the build's own when it differs (Windows' ffmpeg). */
export function toolVersion(tool: Tool, platform = currentPlatform()): string {
  return (platform ? MANIFEST[tool].assets[platform]?.version : undefined) ?? MANIFEST[tool].version
}

/** Numeric dotted versions: 1 when a > b, -1 when a < b, 0 when equal. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number.parseInt(n, 10) || 0)
  const pb = b.split(".").map((n) => Number.parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d > 0 ? 1 : -1
  }
  return 0
}

// ---------------------------------------------------------------------------------------------
// Probes of system copies, cached by path, size, mtime and inode.

interface Probe {
  key: string
  version: string | null
  libraries: string
}

function cacheFile(): string {
  return join(cacheDir(), "probes.json")
}

let probeCache: Record<string, Probe> | null = null

function loadProbes(): Record<string, Probe> {
  if (probeCache) return probeCache
  try {
    // Only from a dir no one else can write (a planted cache could vouch for an old system copy).
    if (privateDir(dirname(cacheFile()))) throw new Error("not private")
    probeCache = JSON.parse(readFileSync(cacheFile(), "utf8")) as Record<string, Probe>
  } catch {
    probeCache = {}
  }
  return probeCache
}

function saveProbes(): void {
  try {
    const file = cacheFile()
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    if (privateDir(dirname(file))) return
    // A fresh name, created exclusively: a symlink planted at it fails the write.
    const tmp = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`
    writeFileSync(tmp, JSON.stringify(probeCache), { mode: 0o600, flag: "wx" })
    renameSync(tmp, file)
  } catch {
    // A cache: the next run probes again.
  }
}

function runProbe(path: string, tool: Tool, env?: NodeJS.ProcessEnv): string {
  try {
    return execFileSync(path, PROBES[tool].args, { encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "pipe"], env, windowsHide: true })
  } catch (error) {
    // yt-dlp exits 2 on the empty URL after printing its header.
    const e = error as { stdout?: string; stderr?: string }
    return `${e.stdout ?? ""}${e.stderr ?? ""}`
  }
}

/** A binary's version (and yt-dlp's optional libraries), probed once per file. */
export function probe(path: string, tool: Tool): Probe {
  let key = path
  try {
    const st = statSync(path)
    key = `${path}:${st.size}:${st.mtimeMs}:${st.ino}`
  } catch {
    // Gone: probe anyway (it fails).
  }
  const cache = loadProbes()
  const hit = cache[path]
  if (hit && hit.key === key) return hit
  const out = runProbe(path, tool)
  const found: Probe = { key, version: out.match(PROBES[tool].version)?.[1] ?? null, libraries: out.match(/Optional libraries: (.*)/)?.[1]?.trim() ?? "" }
  cache[path] = found
  saveProbes()
  return found
}

// ---------------------------------------------------------------------------------------------
// Resolution.

export interface Resolved {
  tool: Tool
  path: string | null
  source: "system" | "ytm" | null
  version: string | null
  /** yt-dlp's optional libraries (yt_dlp_ejs, secretstorage). */
  libraries: string
  /** A system copy that wasn't used, and why. */
  skipped?: string
  /** Why ytm's own copy isn't usable (when one exists). */
  managedProblem?: string
}

const resolved = new Map<Tool, Resolved>()

/** Forget what was resolved (after a download, or a test changing PATH). */
export function forgetResolved(): void {
  resolved.clear()
}

/** Why a system copy is too old to use, or null when it's fine. */
export function systemProblem(tool: Tool, found: { version: string | null; libraries: string }): string | null {
  const min = MANIFEST[tool].min
  // A version ytm can't read (a git build: "N-123-g…") is taken as recent.
  if (found.version && compareVersions(found.version, min) < 0) return `${found.version} is older than ${min}`
  if (tool === "yt-dlp" && !/yt_dlp_ejs/.test(found.libraries)) return `${found.version ?? "?"} has no yt-dlp-ejs (YouTube's JavaScript challenges)`
  return null
}

/** The install dir of ytm's own copy for this system. */
export function installDir(tool: Tool, platform = currentPlatform(), root = binDir()): string | null {
  if (!platform) return null
  return join(root, tool, `${toolVersion(tool, platform)}-${platform}`)
}

interface Marker {
  tool: Tool
  version: string
  platform: Platform
  url: string
  sha256: string
  bin: string
  exe: { size: number; mtimeMs: number; ino: number }
  /** SHA-256 over every file of the install (path, mode, content), checked by `ytm doctor`. */
  tree: string
}

const uid = () => process.getuid?.() ?? -1

/** A dir only this user can change: a real directory, owned by them, no group/other write bit. */
function privateDir(path: string): string | null {
  let st
  try {
    st = lstatSync(path)
  } catch {
    return `${path} is missing`
  }
  if (st.isSymbolicLink()) return `${path} is a symlink`
  if (!st.isDirectory()) return `${path} is not a directory`
  if (process.platform === "win32") return null
  if (st.uid !== uid()) return `${path} belongs to another user`
  if (st.mode & 0o022) return `${path} is writable by other users`
  return null
}

/**
 * The dirs above `path` (resolved): each owned by this user or root, and none writable by others
 * unless it's root's sticky dir (/tmp). Group-writable is fine for the user's own group (umask 002).
 */
export function ancestorsProblem(path: string): string | null {
  if (process.platform === "win32") return null
  let dir: string
  try {
    dir = realpathSync(path)
  } catch {
    return `${path} is missing`
  }
  const gid = process.getgid?.() ?? -1
  for (;;) {
    const st = lstatSync(dir)
    if (st.uid !== uid() && st.uid !== 0) return `${dir} belongs to another user`
    const sticky = (st.mode & 0o1000) !== 0 && st.uid === 0
    if (st.mode & 0o002 && !sticky) return `${dir} is writable by every user`
    if (st.mode & 0o020 && st.gid !== gid && st.uid !== 0) return `${dir} is writable by its group`
    const up = dirname(dir)
    if (up === dir) return null
    dir = up
  }
}

/**
 * Whether `<bin>/<tool>` may be trusted (and changed): the dirs above `<data>/ytm` safe, and
 * `<data>/ytm`, `<bin>` and `<bin>/<tool>` real private directories, never symlinks.
 */
export function chainProblem(root: string, tool?: Tool): string | null {
  for (const d of [dirname(root), root, ...(tool ? [join(root, tool)] : [])]) {
    const problem = privateDir(d)
    if (problem) return problem
  }
  return ancestorsProblem(dirname(dirname(root)))
}

/** Whether ytm's copy is in place and unchanged since it was verified (cheap: stat, not hash). */
export function managedCopy(tool: Tool, root = binDir()): { path: string | null; problem?: string } {
  const asset = assetFor(tool)
  const dir = installDir(tool, currentPlatform(), root)
  if (!asset || !dir) return { path: null }
  if (!existsSync(dir)) return { path: null }
  const problem = chainProblem(root, tool) ?? privateDir(dir)
  if (problem) return { path: null, problem }
  let marker: Marker
  try {
    marker = JSON.parse(readFileSync(join(dir, MARKER), "utf8")) as Marker
  } catch {
    return { path: null, problem: `${dir} has no install record` }
  }
  if (marker.sha256 !== asset.sha256 || marker.version !== toolVersion(tool) || marker.bin !== asset.bin) return { path: null, problem: `${dir} holds another build` }
  const exe = join(dir, asset.bin)
  try {
    const st = lstatSync(exe)
    if (!st.isFile()) return { path: null, problem: `${exe} is not a regular file` }
    if (process.platform !== "win32" && (st.uid !== uid() || st.mode & 0o022)) return { path: null, problem: `${exe} can be changed by another user` }
    if (st.size !== marker.exe.size || st.mtimeMs !== marker.exe.mtimeMs || st.ino !== marker.exe.ino) return { path: null, problem: `${exe} changed after ytm verified it` }
  } catch {
    return { path: null, problem: `${exe} is missing` }
  }
  return { path: exe }
}

/** Where a tool comes from now: a recent-enough system copy, else ytm's own verified copy. */
export function resolveTool(tool: Tool): Resolved {
  const hit = resolved.get(tool)
  // ytm's copy is checked again (stat only) each time: a daemon runs for days.
  if (hit && (hit.source !== "ytm" || managedCopy(tool).path === hit.path)) return hit
  resolved.delete(tool)
  let skipped: string | undefined
  const system = findExecutable(tool)
  if (system) {
    const found = probe(system, tool)
    const problem = systemProblem(tool, found)
    if (!problem) {
      const r: Resolved = { tool, path: system, source: "system", version: found.version, libraries: found.libraries }
      resolved.set(tool, r)
      return r
    }
    skipped = `${system}: ${problem}`
  }
  const managed = managedCopy(tool)
  const r: Resolved = managed.path
    ? { tool, path: managed.path, source: "ytm", version: toolVersion(tool), libraries: tool === "yt-dlp" ? "yt_dlp_ejs, secretstorage" : "", ...(skipped ? { skipped } : {}) }
    : { tool, path: null, source: null, version: null, libraries: "", ...(skipped ? { skipped } : {}), ...(managed.problem ? { managedProblem: managed.problem } : {}) }
  // A missing tool isn't remembered: a download (or another process's) may bring it.
  if (r.path) resolved.set(tool, r)
  return r
}

/** The tool's executable, or null. */
export function toolPath(tool: Tool): string | null {
  return resolveTool(tool).path
}

/** The system's CA bundle, where the distributions keep it. */
// platform-ok: read only on Linux (caFile checks process.platform).
const SYSTEM_CA = ["/etc/ssl/certs/ca-certificates.crt", "/etc/pki/tls/certs/ca-bundle.crt", "/etc/ssl/ca-bundle.pem", "/etc/ssl/cert.pem"]

/**
 * The CA certificates for ytm's own mpv or ffmpeg, or null for a system copy (it knows its own).
 * Their TLS libraries look in their build's paths, not this system's: the system's bundle when
 * there is one (it has any CA the user added), else Node's roots, written at install.
 */
export function caFile(tool: Tool, path: string | null = toolPath(tool)): string | null {
  if (tool === "yt-dlp" || !path) return null
  const dir = installDir(tool)
  if (!dir || !path.startsWith(dir + sep)) return null
  if (process.platform === "linux") for (const file of SYSTEM_CA) if (existsSync(file)) return file
  const own = join(dir, "cacert.pem")
  return existsSync(own) ? own : null
}

/** The environment for ytm's ffmpeg: `SSL_CERT_FILE` (caFile). Otherwise undefined (inherit). */
export function toolEnv(tool: Tool, path: string | null = toolPath(tool)): NodeJS.ProcessEnv | undefined {
  if (tool !== "ffmpeg" || process.env.SSL_CERT_FILE) return undefined
  const ca = caFile(tool, path)
  return ca ? { ...process.env, SSL_CERT_FILE: ca } : undefined
}

/**
 * yt-dlp's `--js-runtimes`: the Node running ytm, by path (yt-dlp enables only Deno by default, and
 * a PATH without `node` still works). A native build of ytm isn't Node: `node` from PATH then.
 */
export function jsRuntimes(execPath = process.execPath): string {
  const isNode = /^node(\d+)?(\.exe)?$/i.test(execPath.split(/[\\/]/).pop() ?? "")
  const node = isNode ? execPath : findExecutable("node")
  // mpv's --ytdl-raw-options splits on commas and `=`: a path with those goes by name.
  return node && /^[\w./:\\@+ -]+$/.test(node) && !node.includes(",") ? `node:${node}` : "node"
}

// ---------------------------------------------------------------------------------------------
// Download, verify, unpack.

export class DepsError extends Error {
  readonly tool: Tool
  readonly kind: "offline" | "checksum" | "unsupported" | "broken" | "disabled"
  constructor(message: string, tool: Tool, kind: DepsError["kind"]) {
    super(message)
    this.tool = tool
    this.kind = kind
  }
}

const MB = (n: number) => `${(n / 1e6).toFixed(1)} MB`

function host(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/** The system's install command for a tool (the manual alternative). */
export function systemHint(tool: Tool): string {
  if (tool === "yt-dlp") return process.platform === "darwin" ? "brew install yt-dlp" : process.platform === "win32" ? installHint("yt-dlp") : "pipx install yt-dlp && pipx inject yt-dlp yt-dlp-ejs"
  return installHint(tool)
}

export interface DownloadOptions {
  /** Bytes so far (for the progress line). */
  onBytes?: (n: number) => void
  /** Aborts when no byte arrives for this long. */
  stallMs?: number
}

/**
 * Streams `asset.url` (HTTPS only, redirects too) into `file`, hashing as it goes. Throws a
 * DepsError when the size or the SHA-256 differs; the caller deletes the file.
 */
export async function download(tool: Tool, asset: Pick<Asset, "url" | "size" | "sha256">, file: string, options: DownloadOptions = {}): Promise<void> {
  const label = `${tool} ${MANIFEST[tool] ? toolVersion(tool) : ""}`.trim()
  let url = asset.url
  let response: Response | null = null
  const controller = new AbortController()
  const stall = options.stallMs ?? 30_000
  let timer = setTimeout(() => controller.abort(), stall)
  const touch = () => {
    clearTimeout(timer)
    timer = setTimeout(() => controller.abort(), stall)
  }
  try {
    for (let hop = 0; hop < 6; hop++) {
      if (new URL(url).protocol !== "https:") throw new DepsError(`ytm: refused the ${label} download: ${url} is not HTTPS. Nothing was installed.`, tool, "checksum")
      try {
        response = await fetch(url, { redirect: "manual", signal: controller.signal, headers: { "user-agent": "ytm" } })
      } catch (error) {
        const cause = (error as { cause?: { code?: string; message?: string } }).cause
        const why = controller.signal.aborted ? "no answer for 30 s" : (cause?.code ?? cause?.message ?? (error as Error).message)
        throw new DepsError(`ytm: can't download ${label} (${why} from ${host(url)}).`, tool, "offline")
      }
      if (response.status >= 300 && response.status < 400) {
        const next = response.headers.get("location")
        await response.body?.cancel()
        if (!next) break
        url = new URL(next, url).toString()
        continue
      }
      break
    }
    if (!response || !response.ok || !response.body) throw new DepsError(`ytm: can't download ${label} (HTTP ${response?.status ?? "?"} from ${host(url)}).`, tool, "offline")
    const hash = createHash("sha256")
    const fd = openSync(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600)
    let bytes = 0
    try {
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        touch()
        bytes += chunk.length
        if (bytes > asset.size) {
          controller.abort()
          throw new DepsError(`ytm: refused the ${label} download: it is bigger than the expected ${asset.size} bytes. Nothing was installed. Run ytm deps update to try again; if it happens again, something between you and ${host(asset.url)} is changing the file.`, tool, "checksum")
        }
        hash.update(chunk)
        for (let off = 0; off < chunk.length; ) off += writeSync(fd, chunk, off, chunk.length - off)
        options.onBytes?.(bytes)
      }
      fsyncSync(fd)
    } catch (error) {
      if (error instanceof DepsError) throw error
      throw new DepsError(`ytm: can't download ${label} (${controller.signal.aborted ? "no data for 30 s" : (error as Error).message} from ${host(url)}).`, tool, "offline")
    } finally {
      closeSync(fd)
    }
    const sha = hash.digest("hex")
    if (bytes !== asset.size || sha !== asset.sha256) {
      throw new DepsError(`ytm: refused the ${label} download: its SHA-256 is ${sha} (${bytes} bytes), the expected one is ${asset.sha256} (${asset.size} bytes). Nothing was installed. Run ytm deps update to try again; if it happens again, something between you and ${host(asset.url)} is changing the file.`, tool, "checksum")
    }
  } finally {
    clearTimeout(timer)
  }
}

/** A path inside an archive that may be written: relative, no `..`, no drive, no backslash tricks. */
function safeEntry(name: string): string | null {
  if (!name || name.includes("\0") || name.includes("\\") || isAbsolute(name) || /^[a-zA-Z]:/.test(name)) return null
  const clean = normalize(name)
  if (clean.startsWith("..") || clean.split(/[\\/]/).includes("..")) return null
  return clean
}

/**
 * Unpacks a zip into `dir`: stored and deflate entries, files and directories only. Any other
 * entry (a symlink, an absolute path, `..`, zip64, encryption) rejects the whole archive.
 */
export function unzip(buffer: Buffer, dir: string): string[] {
  const fail = (why: string): never => {
    throw new Error(`bad zip: ${why}`)
  }
  let eocd = -1
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 0xffff); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) fail("no end of central directory")
  const count = buffer.readUInt16LE(eocd + 10)
  const cdSize = buffer.readUInt32LE(eocd + 12)
  let at = buffer.readUInt32LE(eocd + 16)
  if (count === 0xffff || at === 0xffffffff || cdSize === 0xffffffff || at + cdSize > buffer.length) fail("zip64 or truncated")
  const written: string[] = []
  for (let n = 0; n < count; n++) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) fail("bad central directory")
    const madeBy = buffer.readUInt16LE(at + 4) >> 8
    const flags = buffer.readUInt16LE(at + 8)
    const method = buffer.readUInt16LE(at + 10)
    const crc = buffer.readUInt32LE(at + 16)
    const compSize = buffer.readUInt32LE(at + 20)
    const size = buffer.readUInt32LE(at + 24)
    const nameLen = buffer.readUInt16LE(at + 28)
    const extraLen = buffer.readUInt16LE(at + 30)
    const commentLen = buffer.readUInt16LE(at + 32)
    const attrs = buffer.readUInt32LE(at + 38)
    const local = buffer.readUInt32LE(at + 42)
    const name = buffer.toString("utf8", at + 46, at + 46 + nameLen)
    at += 46 + nameLen + extraLen + commentLen
    if (flags & 0x1) fail(`${name} is encrypted`)
    const mode = madeBy === 3 ? attrs >>> 16 : 0
    const type = mode & 0o170000
    const isDir = name.endsWith("/")
    if (type && type !== 0o100000 && type !== 0o040000) fail(`${name} is not a file or a directory`)
    const clean = safeEntry(isDir ? name.slice(0, -1) : name)
    if (!clean) fail(`unsafe path ${JSON.stringify(name)}`)
    const target = join(dir, clean!)
    if (relative(dir, target).startsWith("..")) fail(`unsafe path ${JSON.stringify(name)}`)
    if (isDir) {
      mkdirSync(target, { recursive: true, mode: 0o755 })
      continue
    }
    if (buffer.readUInt32LE(local) !== 0x04034b50) fail(`bad local header for ${name}`)
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28)
    if (start + compSize > buffer.length) fail(`${name} is truncated`)
    const raw = buffer.subarray(start, start + compSize)
    const data = method === 0 ? raw : method === 8 ? inflateRawSync(raw) : fail(`${name}: compression ${method}`)
    if (data.length !== size || crc32(data) !== crc) fail(`${name}: CRC or size mismatch`)
    mkdirSync(dirname(target), { recursive: true, mode: 0o755 })
    writeFileSync(target, data, { flag: "wx", mode: mode & 0o111 ? 0o755 : 0o644 })
    written.push(clean!)
  }
  return written
}

/** SHA-256 over every file and symlink below `dir` (sorted paths, modes, contents), skipping the marker. */
export function treeHash(dir: string): string {
  const hash = createHash("sha256")
  const walk = (rel: string) => {
    const entries = readdirSync(join(dir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    for (const e of entries) {
      const path = rel ? `${rel}/${e.name}` : e.name
      if (path === MARKER) continue
      const st = lstatSync(join(dir, path))
      if (st.isSymbolicLink()) {
        hash.update(`l ${path} ${readlinkSync(join(dir, path))}\0`)
      } else if (st.isDirectory()) {
        hash.update(`d ${path}\0`)
        walk(path)
      } else if (st.isFile()) {
        hash.update(`f ${path} ${st.mode & 0o777}\0`)
        hash.update(readFileSync(join(dir, path)))
      }
    }
  }
  walk("")
  return hash.digest("hex")
}

function run(file: string, args: string[], cwd: string, timeoutMs: number, env?: NodeJS.ProcessEnv): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(file, args, { cwd, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, env })
    let out = ""
    child.stdout.on("data", (d: Buffer) => (out = (out + d.toString("utf8")).slice(-4000)))
    child.stderr.on("data", (d: Buffer) => (out = (out + d.toString("utf8")).slice(-4000)))
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs)
    child.on("error", (error) => {
      clearTimeout(timer)
      resolve({ code: -1, out: error.message })
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      resolve({ code, out })
    })
  })
}

/**
 * `renameSync` that survives Windows holding a file it just saw: Defender and the search indexer
 * open a freshly written or just-run executable for a moment, and a rename of it (or of the dir
 * it's in) fails with EPERM, EACCES or EBUSY (the first `ytm doctor` on a fresh Windows 11:
 * ffmpeg into %LOCALAPPDATA%\ytm\bin). Retries with backoff for up to ~6 s, then copies and
 * removes the source. Elsewhere a rename failing is a real error: thrown at once.
 */
export function renameRobust(from: string, to: string, o: { platform?: string; rename?: (a: string, b: string) => void; copy?: (a: string, b: string) => void; waits?: number[] } = {}): void {
  const rename = o.rename ?? renameSync
  if ((o.platform ?? process.platform) !== "win32") return rename(from, to)
  const waits = o.waits ?? [50, 100, 200, 400, 800, 1500, 3000]
  let last: unknown
  for (let i = 0; i <= waits.length; i++) {
    try {
      return rename(from, to)
    } catch (error) {
      last = error
      if (!/^(EPERM|EACCES|EBUSY)$/.test((error as NodeJS.ErrnoException).code ?? "")) throw error
      if (i < waits.length) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waits[i]!)
    }
  }
  // Still held: a copy needs only read access to the source; the source goes when it can.
  const copy = o.copy ?? ((a: string, b: string) => cpSync(a, b, { recursive: true, errorOnExist: true, force: false }))
  try {
    copy(from, to)
  } catch {
    // Nothing half-copied stays in place.
    rmSync(to, { recursive: true, force: true })
    throw last
  }
  try {
    rmSync(from, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  } catch {
    // A leftover in a temp dir that's removed later anyway.
  }
}

/**
 * How every yt-dlp ytm starts runs (red-team H1): `--ignore-config`, so no yt-dlp.conf it didn't
 * write applies (one in the current directory, a cloned repo's, the user's or the system's could
 * add `--proxy` or `--no-check-certificates` and send the signed-in cookies through it), and a
 * private working directory of ytm's.
 */
export const YTDLP_ISOLATION = ["--ignore-config"]
export function ytdlpCwd(): string {
  const dir = join(cacheDir(), "yt-dlp-cwd")
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}

/** Makes `<bin>` (and the data dir above it) private, or says why it can't be used. */
export function prepareBin(root = binDir()): void {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  for (const d of [dirname(root), root]) {
    const st = lstatSync(d)
    if (!st.isSymbolicLink() && st.isDirectory() && process.platform !== "win32" && st.uid === uid() && st.mode & 0o022) chmodSync(d, st.mode & ~0o022)
    const problem = privateDir(d)
    if (problem) throw new DepsError(`ytm: won't install tools in ${root}: ${problem}.`, "mpv", "broken")
  }
  const above = ancestorsProblem(dirname(dirname(root)))
  if (above) throw new DepsError(`ytm: won't install tools in ${root}: ${above}.`, "mpv", "broken")
}

/**
 * Turns a verified download into the install dir's files (`payload`); `tmp` is scratch space. Runs
 * only after the file's SHA-256 matched: the AppImage runs itself to unpack.
 */
export async function unpack(tool: Tool, asset: Asset, file: string, payload: string, tmp: string): Promise<void> {
  const label = `${tool} ${toolVersion(tool)}`
  const exe = join(payload, asset.bin)
  switch (asset.unpack) {
    case "file":
      renameRobust(file, exe)
      break
    case "gz":
      writeFileSync(exe, gunzipSync(readFileSync(file)), { flag: "wx", mode: 0o755 })
      break
    case "zip":
      unzip(readFileSync(file), payload)
      break
    case "zip+tar": {
      const inner = join(tmp, "inner")
      mkdirSync(inner)
      const names = unzip(readFileSync(file), inner)
      const tarball = names.find((n) => /\.tar\.gz$|\.tgz$/.test(n))
      if (!tarball) throw new DepsError(`ytm: the ${label} download holds no .tar.gz.`, tool, "broken")
      // macOS's own tar (bsdtar keeps the .app's code signature); a PATH lookup elsewhere (tests).
      const r = await run(process.platform === "darwin" ? "/usr/bin/tar" : "tar", ["-xzf", join(inner, tarball), "-C", payload], tmp, 120_000)
      if (r.code !== 0) throw new DepsError(`ytm: couldn't unpack ${label} (tar: ${r.out.trim().split("\n").pop()}).`, tool, "broken")
      break
    }
    case "appimage": {
      const image = join(tmp, "image.AppImage")
      renameRobust(file, image)
      chmodSync(image, 0o700)
      // The AppImage's runtime unpacks itself: no FUSE needed, here or when mpv runs later.
      // A bare environment: the AppImage runtime obeys variables (TARGET_APPIMAGE, URUNTIME_*,
      // LD_*) that would make it unpack another file than the one just verified.
      const r = await run(image, ["--appimage-extract"], payload, 120_000, { PATH: "/usr/bin:/bin", HOME: tmp, LANG: "C.UTF-8" })
      if (r.code !== 0) throw new DepsError(`ytm: couldn't unpack ${label} (${r.out.trim().split("\n").pop() ?? `exit ${r.code}`}).`, tool, "broken")
      // The AppImage's own launcher scripts (AppRun) aren't used: ytm runs bin/mpv directly.
      rmSync(join(payload, "squashfs-root"), { force: true })
      break
    }
  }
  linksInside(payload)
}

/** Every symlink in an unpacked build: relative, and pointing inside it. Anything else rejects it. */
function linksInside(root: string, dir = root): void {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name)
    if (e.isSymbolicLink()) {
      const target = readlinkSync(path)
      if (isAbsolute(target) || relative(root, join(dirname(path), target)).startsWith("..")) throw new Error(`bad build: ${relative(root, path)} points outside it (${target})`)
    } else if (e.isDirectory()) linksInside(root, path)
  }
}

export interface InstallOptions extends DownloadOptions {
  root?: string
  /** Tests only: another build than the manifest's (a wrong SHA-256, to see it refused). */
  asset?: Asset
}

/**
 * Downloads, verifies, unpacks and probes ytm's copy of a tool, then renames it into place. On
 * any failure the temporary dir is deleted and nothing changes. Returns the executable.
 */
export async function installTool(tool: Tool, options: InstallOptions = {}): Promise<string> {
  const root = options.root ?? binDir()
  const platform = currentPlatform()
  const asset = options.asset ?? assetFor(tool, platform)
  const label = `${tool} ${toolVersion(tool)}`
  if (!asset || !platform) throw new DepsError(`ytm has no ${tool} build for this system (${process.platform}-${process.arch}): install: ${systemHint(tool)}`, tool, "unsupported")
  prepareBin(root)
  const toolDir = join(root, tool)
  mkdirSync(toolDir, { recursive: true, mode: 0o700 })
  const problem = privateDir(toolDir)
  if (problem) throw new DepsError(`ytm: won't install ${tool} in ${toolDir}: ${problem}.`, tool, "broken")
  // In <bin>, so the final rename stays on one filesystem (atomic).
  const tmp = mkdtempSync(join(root, `.tmp-${tool}-`))
  try {
    const payload = join(tmp, "payload")
    mkdirSync(payload, { mode: 0o755 })
    const file = join(tmp, "download")
    await download(tool, asset, file, options)
    // Verified: only now is anything of it unpacked or run.
    const exe = join(payload, asset.bin)
    await unpack(tool, asset, file, payload, tmp)
    rmSync(file, { force: true })
    if (!existsSync(exe)) throw new DepsError(`ytm: the ${label} download has no ${asset.bin}.`, tool, "broken")
    chmodSync(exe, 0o755)
    if (tool !== "yt-dlp") writeFileSync(join(payload, "cacert.pem"), rootCertificates.join("\n") + "\n", { mode: 0o644 })
    // No dir in the install may be writable by others (archives can carry odd modes).
    if (process.platform !== "win32") tighten(payload)
    const probed = await run(exe, PROBES[tool].args, payload, 60_000)
    const version = probed.out.match(PROBES[tool].version)?.[1]
    if (version !== toolVersion(tool, platform)) {
      throw new DepsError(`ytm: ${label} doesn't run on this system (${version ? `it says ${version}` : (probed.out.trim().split("\n").pop()?.slice(0, 160) ?? `exit ${probed.code}`)}): install: ${systemHint(tool)}`, tool, "broken")
    }
    const st = lstatSync(exe)
    const marker: Marker = { tool, version: toolVersion(tool, platform), platform, url: asset.url, sha256: asset.sha256, bin: asset.bin, exe: { size: st.size, mtimeMs: st.mtimeMs, ino: st.ino }, tree: treeHash(payload) }
    writeFileSync(join(payload, MARKER), JSON.stringify(marker, null, 2) + "\n", { mode: 0o644 })
    chmodSync(payload, 0o700)
    const final = join(toolDir, `${toolVersion(tool, platform)}-${platform}`)
    if (existsSync(final)) {
      const old = join(root, `.old-${tool}-${randomBytes(4).toString("hex")}`)
      renameRobust(final, old)
      rmSync(old, { recursive: true, force: true })
    }
    renameRobust(payload, final)
    forgetResolved()
    return join(final, asset.bin)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

function tighten(dir: string): void {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name)
    if (e.isSymbolicLink()) continue
    const st = lstatSync(path)
    if (st.mode & 0o022) chmodSync(path, st.mode & ~0o022)
    if (e.isDirectory()) tighten(path)
  }
}

/** Re-hashes ytm's copy of a tool against its install record (`ytm doctor`, `ytm deps update`). */
export function verifyManaged(tool: Tool, root = binDir()): { ok: boolean; path: string | null; problem?: string } {
  const dir = installDir(tool, currentPlatform(), root)
  if (!dir || !existsSync(dir)) return { ok: false, path: null, problem: "not installed" }
  const quick = managedCopy(tool, root)
  if (!quick.path) return { ok: false, path: null, problem: quick.problem ?? "not installed" }
  try {
    const marker = JSON.parse(readFileSync(join(dir, MARKER), "utf8")) as Marker
    if (treeHash(dir) !== marker.tree) return { ok: false, path: quick.path, problem: `files in ${dir} changed after ytm verified them` }
  } catch (error) {
    return { ok: false, path: quick.path, problem: (error as Error).message }
  }
  return { ok: true, path: quick.path }
}

/** Versions of ytm's copies the manifest no longer names (left by an older ytm). */
export function staleInstalls(root = binDir()): string[] {
  const out: string[] = []
  const platform = currentPlatform()
  for (const tool of TOOLS) {
    // Never through a symlink or a dir someone else can change: only ytm's own installs go.
    if (!existsSync(join(root, tool)) || chainProblem(root, tool)) continue
    for (const name of readdirSync(join(root, tool))) {
      if (name === `${toolVersion(tool, platform)}-${platform}` || !/^\d[\w.]*-(linux|darwin|win32)-[\w-]+$/.test(name)) continue
      const path = join(root, tool, name)
      const st = lstatSync(path)
      if (st.isDirectory() && !st.isSymbolicLink() && existsSync(join(path, MARKER))) out.push(path)
    }
  }
  return out
}

/** Deletes ytm's install of a tool, only when every dir down to it is ytm's own (never a symlink). */
export function removeInstall(tool: Tool, root = binDir()): string | null {
  const dir = installDir(tool, currentPlatform(), root)
  if (!dir || !existsSync(dir)) return null
  const problem = chainProblem(root, tool) ?? privateDir(dir)
  if (problem) return problem
  rmSync(dir, { recursive: true, force: true })
  forgetResolved()
  return null
}

// ---------------------------------------------------------------------------------------------
// The lock: two ytm processes never download at once.

function alive(pid: number): boolean {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as { code?: string }).code === "EPERM"
  }
}

async function withLock<T>(root: string, onWait: () => void, fn: () => Promise<T>): Promise<T> {
  prepareBin(root)
  const lock = join(root, ".lock")
  let waited = false
  for (const started = Date.now(); ; ) {
    try {
      mkdirSync(lock, { mode: 0o700 })
      writeFileSync(join(lock, "pid"), String(process.pid))
      break
    } catch (error) {
      if ((error as { code?: string }).code !== "EEXIST") throw error
      let pid = 0
      try {
        pid = Number(readFileSync(join(lock, "pid"), "utf8")) || 0
      } catch {
        // Being written, or left empty by a crash.
      }
      let age = 0
      try {
        age = Date.now() - statSync(lock).mtimeMs
      } catch {
        continue
      }
      if ((pid && !alive(pid)) || (!pid && age > 10_000)) {
        rmSync(lock, { recursive: true, force: true })
        continue
      }
      if (Date.now() - started > 15 * 60_000) throw new DepsError(`ytm: another ytm (pid ${pid}) has been downloading for 15 minutes; remove ${lock} if it's gone.`, "mpv", "broken")
      if (!waited) onWait()
      waited = true
      await new Promise((r) => setTimeout(r, 250))
    }
  }
  try {
    return await fn()
  } finally {
    rmSync(lock, { recursive: true, force: true })
  }
}

// ---------------------------------------------------------------------------------------------
// ensureTools: what the entry points call.

export interface EnsureOptions {
  /** One line of progress; `done` when it's the last one for this run. */
  progress?: (line: string, done: boolean) => void
  root?: string
}

export interface EnsureResult {
  /** Tools still missing, each with its message (offline, refused, no build, downloads off). */
  missing: { tool: Tool; message: string; kind: DepsError["kind"] }[]
  installed: Tool[]
}

export const fetchOff = (env: NodeJS.ProcessEnv = process.env) => env.YTM_NO_DOWNLOAD === "1"

/**
 * Makes each tool available: a system copy, ytm's copy, or a download (in parallel, one progress
 * line). Never throws: what's still missing comes back with a message for the user.
 */
export async function ensureTools(tools: Tool[] = TOOLS, options: EnsureOptions = {}): Promise<EnsureResult> {
  const result: EnsureResult = { missing: [], installed: [] }
  const need = tools.filter((t) => !resolveTool(t).path)
  if (!need.length) return result
  const progress = options.progress ?? (() => undefined)
  if (fetchOff()) {
    for (const tool of need) result.missing.push({ tool, kind: "disabled", message: `${tool} is missing (YTM_NO_DOWNLOAD=1: not downloading). Install: ${systemHint(tool)}` })
    return result
  }
  const unsupported = need.filter((t) => !assetFor(t))
  for (const tool of unsupported) result.missing.push({ tool, kind: "unsupported", message: `ytm has no ${tool} build for this system (${process.platform}-${process.arch}). Install: ${systemHint(tool)}` })
  const todo = need.filter((t) => assetFor(t))
  if (!todo.length) return result
  const root = options.root ?? binDir()
  try {
    await withLock(
      root,
      () => progress("ytm: waiting for another ytm to finish downloading…", false),
      async () => {
        forgetResolved()
        const still = todo.filter((t) => !resolveTool(t).path)
        if (!still.length) return
        const total = still.reduce((n, t) => n + assetFor(t)!.size, 0)
        const names = still.map((t) => `${t} ${toolVersion(t)}`).join(", ")
        const got = new Map<Tool, number>()
        const started = Date.now()
        let last = 0
        progress(`ytm: downloading ${names} (${MB(total)})… 0%`, false)
        await Promise.all(
          still.map(async (tool) => {
            try {
              await installTool(tool, {
                root,
                onBytes: (n) => {
                  got.set(tool, n)
                  const pct = Math.floor((100 * [...got.values()].reduce((a, b) => a + b, 0)) / total)
                  if (pct !== last) {
                    last = pct
                    progress(`ytm: downloading ${names} (${MB(total)})… ${pct}%`, false)
                  }
                },
              })
              result.installed.push(tool)
            } catch (error) {
              const e = error instanceof DepsError ? error : new DepsError(`ytm: couldn't install ${tool}: ${(error as Error).message}`, tool, "broken")
              // The default path never suggests root: ytm's own copy comes once the network is back.
              const message = e.kind === "offline" ? `${e.message} Connect and run ytm again.` : e.message
              result.missing.push({ tool, kind: e.kind, message })
            }
          }),
        )
        const seconds = ((Date.now() - started) / 1000).toFixed(1)
        if (result.installed.length) progress(`ytm: ${result.installed.map((t) => `${t} ${toolVersion(t)}`).join(", ")} ready (${MB(result.installed.reduce((n, t) => n + assetFor(t)!.size, 0))} in ${seconds} s)`, true)
        else progress("", true)
      },
    )
  } catch (error) {
    const message = error instanceof DepsError ? error.message : `ytm: couldn't prepare ${root}: ${(error as Error).message}`
    for (const tool of todo) if (!result.missing.some((m) => m.tool === tool) && !resolveTool(tool).path) result.missing.push({ tool, kind: "broken", message })
  }
  forgetResolved()
  return result
}

/**
 * The progress printer for a stream: a terminal rewrites one line in place; a pipe or a file gets
 * the first and the last line only.
 */
export function progressPrinter(stream: NodeJS.WriteStream = process.stderr): (line: string, done: boolean) => void {
  let printedFirst = false
  // A closed pipe (`ytm doctor | head`) must not end the install half-way.
  if (!quiet.has(stream)) {
    quiet.add(stream)
    stream.on("error", () => undefined)
  }
  return (line, done) => {
    if (stream.isTTY) {
      stream.write(`\r\x1b[2K${line}${done && line ? "\n" : ""}`)
      return
    }
    if (done) {
      if (line) stream.write(`${line}\n`)
    } else if (!printedFirst || /waiting/.test(line)) {
      printedFirst = true
      stream.write(`${line.replace(/… \d+%$/, "…")}\n`)
    }
  }
}

const quiet = new WeakSet<NodeJS.WriteStream>()

/** Prints what `ensureTools` couldn't bring, one line each. */
export function reportMissing(result: EnsureResult, stream: NodeJS.WriteStream = process.stderr): void {
  for (const m of result.missing) if (m.kind !== "disabled") stream.write(`${m.message}\n`)
}

/** `ytm deps update`: re-verify ytm's copies, reinstall what's broken or missing, drop stale ones. */
export async function updateTools(options: EnsureOptions = {}): Promise<{ lines: string[]; ok: boolean }> {
  const root = options.root ?? binDir()
  const lines: string[] = []
  let ok = true
  for (const tool of TOOLS) {
    const r = resolveTool(tool)
    if (r.source === "system") {
      lines.push(`ok  ${tool} ${r.version ?? ""} (system: ${r.path})`)
      continue
    }
    const check = verifyManaged(tool, root)
    if (check.ok) {
      lines.push(`ok  ${tool} ${toolVersion(tool)} (ytm's copy, verified)`)
      continue
    }
    if (check.problem !== "not installed") {
      const refused = removeInstall(tool, root)
      if (refused) {
        ok = false
        lines.push(`!!  ${tool}: ${check.problem}; ytm won't touch it (${refused}): fix or remove ${root} by hand`)
        continue
      }
      lines.push(`!!  ${tool}: ${check.problem}: downloading it again`)
    }
  }
  const result = await ensureTools(TOOLS, { ...options, root })
  for (const tool of result.installed) lines.push(`ok  ${tool} ${toolVersion(tool)} (downloaded and verified)`)
  for (const m of result.missing) {
    ok = false
    lines.push(`missing  ${m.message}`)
  }
  for (const stale of staleInstalls(root)) {
    rmSync(stale, { recursive: true, force: true })
    lines.push(`removed  ${stale} (a version this ytm no longer uses)`)
  }
  return { lines, ok }
}

/** An entry point's call: the tools, with the progress line and any problem on `stream`. */
export async function prepareTools(stream: NodeJS.WriteStream = process.stderr, tools: Tool[] = TOOLS): Promise<EnsureResult> {
  const result = await ensureTools(tools, { progress: progressPrinter(stream) })
  reportMissing(result, stream)
  return result
}
