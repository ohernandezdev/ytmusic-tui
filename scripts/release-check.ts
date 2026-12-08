/**
 * `npm run release:check`: is this tree ready to publish? Exit 1 on any problem.
 *
 * 1. Package: `npm pack` (prepare builds dist/; it also runs on a git install); the tarball holds only what runs.
 * 2. Fresh install: the tarball installed with `npm i -g` into a temporary prefix with a temporary
 *    HOME, nothing of this checkout on PATH. `ytm --version`, `--help` and `doctor` answer; the
 *    player opens in a pseudo-terminal (signed out, demo library, volume 0) and quits; `ytm mcp`
 *    answers `tools/list`. Its daemon runs in a runtime dir of its own, media keys off (no MPRIS
 *    name on the user's session bus): the user's daemon, ~/.config/ytm and $XDG_RUNTIME_DIR/ytm
 *    are never touched.
 * 3. Secrets and personal data, in the tracked tree and in the tarball: generic patterns (cookies,
 *    tokens, keys, emails, home paths, files that hold a user's data), the private list
 *    (YTM_AUDIT_PATTERNS, default ~/.local/share/ytm-public-release/audit-patterns.txt; hits name
 *    the pattern's number, never the text) and gitleaks when it's installed. The history is
 *    reported, not judged: it's rewritten once, at go-public time, by the release kit.
 *
 * Not here, run it too before a release: `npm run test:live`, the end-to-end tests against the real
 * account and today's YouTube Music (they need `ytm login`; `npm test` replays recorded answers).
 *
 * Flags: --keep leaves the temporary dir. YTM_RELEASE_NO_PRIVATE=1 skips the private list (a
 * contributor doesn't have it).
 */
import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { delimiter, join, relative, resolve } from "node:path"
import { loadPatterns, scanFiles } from "./audit-public.ts"

const ROOT = resolve(import.meta.dirname, "..")
const PKG = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { name: string; version: string }
const keep = process.argv.includes("--keep")
const problems: string[] = []

function ok(text: string): void {
  process.stdout.write(`ok    ${text}\n`)
}
function fail(text: string): void {
  problems.push(text)
  process.stdout.write(`FAIL  ${text}\n`)
}
function info(text: string): void {
  process.stdout.write(`      ${text}\n`)
}
function section(title: string): void {
  process.stdout.write(`\n== ${title}\n`)
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} kB`

/** Every file under `dir`, relative to it. */
function walk(dir: string, skip: (rel: string) => boolean = () => false, base = dir): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    const rel = relative(base, full)
    if (skip(rel)) continue
    if (entry.isDirectory()) out.push(...walk(full, skip, base))
    else if (entry.isFile()) out.push(rel)
  }
  return out
}

/** An executable on the user's PATH, resolved (so a symlink to it works from anywhere). */
function which(name: string): string | undefined {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    const path = join(dir, name)
    try {
      if (statSync(path).isFile()) return realpathSync(path)
    } catch {
      // Not here.
    }
  }
  return undefined
}

// Short: the daemon's socket lives under it (a Unix socket path has ~104 bytes).
const work = mkdtempSync(join(tmpdir(), "ytm-rc-"))

// ---------------------------------------------------------------------------------------------
section("1. Package contents")
const ALLOWED = /^(bin\/ytm|dist\/[\w/-]+\.js|skills\/ytm-dj\/[\w/-]+\.md|LICENSE|README\.md|package\.json)$/
const REQUIRED = ["bin/ytm", "dist/main.js", "dist/mcp.js", "dist/daemon.js", "dist/tui/app.js", "skills/ytm-dj/SKILL.md", "LICENSE", "README.md", "package.json"]
const MAX_TARBALL = 1024 * 1024
let tarball = ""
{
  const r = spawnSync("npm", ["pack", "--json", "--pack-destination", work], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  const json = r.stdout.slice(r.stdout.indexOf("[\n") >= 0 ? r.stdout.indexOf("[\n") : r.stdout.indexOf("["))
  if (r.status !== 0) {
    fail(`npm pack exited ${r.status}: ${r.stderr.trim().split("\n").slice(-5).join(" / ")}`)
  } else {
    const pack = (JSON.parse(json) as { filename: string; size: number; unpackedSize: number; entryCount: number; files: { path: string }[] }[])[0]!
    tarball = join(work, pack.filename)
    const paths = pack.files.map((f) => f.path)
    info(`${pack.filename}: ${kb(pack.size)} packed, ${kb(pack.unpackedSize)} unpacked, ${pack.entryCount} files`)
    const stray = paths.filter((p) => !ALLOWED.test(p))
    if (stray.length) fail(`files that don't run: ${stray.join(", ")}`)
    else ok("every file is one that runs (bin/, dist/*.js, the skill, LICENSE, README, package.json)")
    const missing = REQUIRED.filter((p) => !paths.includes(p))
    if (missing.length) fail(`missing from the tarball: ${missing.join(", ")}`)
    else ok("bin, dist (main, mcp, daemon, tui), the skill and LICENSE are in it")
    const sources = readdirSync(join(ROOT, "src"), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts") && f !== "tui-native.ts")
    const unbuilt = sources.filter((f) => !paths.includes(`dist/${f.replace(/\.ts$/, ".js")}`))
    if (unbuilt.length) fail(`sources with no compiled file: ${unbuilt.join(", ")}`)
    else ok(`all ${sources.length} sources compiled into dist/`)
    if (pack.size > MAX_TARBALL) fail(`tarball ${kb(pack.size)} is over ${kb(MAX_TARBALL)}`)
    else ok(`tarball under ${kb(MAX_TARBALL)}`)
  }
}

// ---------------------------------------------------------------------------------------------
section("2. Fresh install from the tarball")
const home = join(work, "home")
const prefix = join(work, "prefix")
const tools = join(work, "tools")
const runtime = join(work, "run")
for (const d of [home, prefix, tools, runtime]) mkdirSync(d, { recursive: true, mode: 0o700 })
const pkgDir = join(prefix, "lib", "node_modules", ...PKG.name.split("/"))
const ytmBin = join(prefix, "bin", "ytm")
// Only node and the player's tools from the user's PATH, never a `ytm` of theirs or this checkout.
symlinkSync(process.execPath, join(tools, "node"))
for (const name of ["mpv", "ffmpeg", "ffprobe", "yt-dlp"]) {
  const path = which(name)
  if (path) symlinkSync(path, join(tools, name))
}
const systemPath = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"].filter((d) => existsSync(d))
const runEnv: Record<string, string> = {
  PATH: [join(prefix, "bin"), tools, ...systemPath].join(delimiter),
  HOME: home,
  TERM: "xterm-256color",
  LANG: "C.UTF-8",
  YTM_RUNTIME_DIR: runtime,
  YTM_MEDIA_KEYS: "0",
  YTM_VOLUME: "0",
  YTM_DEMO: "1",
  YTM_LANG: "en",
  // The machine's own tools (linked above): release:check never downloads anything.
  YTM_NO_DOWNLOAD: "1",
}
function ytm(args: string[], timeout = 60_000): { code: number | null; out: string } {
  const r = spawnSync(ytmBin, args, { cwd: work, env: runEnv, encoding: "utf8", timeout })
  return { code: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}` }
}
/** Processes whose command line names the temporary dir (the installed daemon, its mpv). */
function leftovers(): string[] {
  const r = spawnSync("ps", ["-A", "-o", "pid=,command="], { encoding: "utf8" })
  return r.stdout.split("\n").filter((l) => l.includes(work) && !l.includes("ps -A"))
}
async function quitStragglers(): Promise<void> {
  if (existsSync(ytmBin)) ytm(["stop"], 15_000)
  for (let i = 0; i < 20 && leftovers().length; i++) await sleep(250)
  const left = leftovers()
  if (!left.length) return
  fail(`processes left running: ${left.map((l) => l.trim().slice(0, 100)).join(" | ")}`)
  for (const l of left) {
    try {
      process.kill(Number(l.trim().split(/\s+/)[0]), "SIGKILL")
    } catch {
      // Gone.
    }
  }
}

if (tarball) {
  const install = spawnSync("npm", ["i", "-g", tarball], {
    cwd: work,
    encoding: "utf8",
    env: { ...runEnv, PATH: process.env.PATH ?? "", npm_config_prefix: prefix, npm_config_cache: join(home, ".npm"), npm_config_update_notifier: "false", npm_config_fund: "false", npm_config_audit: "false", npm_config_userconfig: join(home, ".npmrc") },
  })
  if (install.status !== 0) fail(`npm i -g exited ${install.status}: ${install.stderr.trim().split("\n").slice(-5).join(" / ")}`)
  else ok(`npm i -g ${relative(work, tarball)} → ${relative(work, ytmBin)} (HOME and prefix in ${work})`)
}

if (existsSync(ytmBin)) {
  const found = spawnSync("sh", ["-c", "command -v ytm"], { env: runEnv, encoding: "utf8" }).stdout.trim()
  if (found === ytmBin) ok("the ytm on PATH is the installed one")
  else fail(`the ytm on PATH is ${found || "nothing"}, not ${ytmBin}`)
  if (existsSync(join(pkgDir, "src"))) fail("the installed package has src/: it would run the TypeScript sources")
  // Not the checkout: no file of the installed package names it.
  const named = walk(pkgDir, (rel) => rel.startsWith("node_modules")).filter((f) => readFileSync(join(pkgDir, f), "utf8").includes(ROOT))
  if (named.length) fail(`installed files name the checkout (${ROOT}): ${named.join(", ")}`)
  else ok("no installed file names this checkout")

  const version = ytm(["--version"])
  if (version.code === 0 && version.out.trim() === PKG.version) ok(`ytm --version → ${version.out.trim()}`)
  else fail(`ytm --version exited ${version.code}: ${version.out.trim().slice(0, 200)}`)

  const help = ytm(["--help"])
  if (help.code === 0 && help.out.includes("Usage:")) ok(`ytm --help → ${help.out.split("\n").length} lines of usage`)
  else fail(`ytm --help exited ${help.code}`)

  const doctor = ytm(["doctor"])
  if (doctor.code === 0) ok("ytm doctor exited 0")
  else fail(`ytm doctor exited ${doctor.code}`)
  for (const line of doctor.out.trim().split("\n")) info(`  ${line}`)

  // The player, in a pseudo-terminal: it draws, Ctrl+C opens the quit menu, `d` stops and quits.
  {
    const command = "stty rows 40 cols 120 2>/dev/null; exec ytm"
    const [file, args] = process.platform === "linux" ? ["script", ["-qfec", command, "/dev/null"]] : ["script", ["-q", "/dev/null", "sh", "-c", command]]
    const tui = spawn(file, args, { cwd: work, env: runEnv, stdio: ["pipe", "pipe", "pipe"] })
    let screen = ""
    const plain = () => screen.replace(/\x1b\[[0-9;?<>=]*[a-zA-Z~]|\x1b\][^\x07]*\x07|\x1b_[^\x1b]*\x1b\\/g, "")
    tui.stdout.on("data", (d: Buffer) => (screen += d.toString("utf8")))
    tui.stderr.on("data", (d: Buffer) => (screen += d.toString("utf8")))
    const exited = new Promise<number | null>((r) => tui.on("exit", (code) => r(code)))
    const waitText = async (text: string, ms: number) => {
      for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(100)) if (plain().includes(text)) return true
      return false
    }
    const kill = (p: ChildProcess) => p.exitCode === null && p.kill("SIGKILL")
    if (!(await waitText(`ytm v${PKG.version}`, 30_000))) {
      fail(`the player drew no "ytm v${PKG.version}" in 30 s: ${JSON.stringify(plain().slice(-300))}`)
      kill(tui)
    } else {
      ok(`the player opened (${screen.length} bytes drawn, signed out, demo, volume 0)`)
      tui.stdin.write("\x03")
      if (!(await waitText("Stop and quit", 10_000))) {
        fail("Ctrl+C showed no quit menu")
        kill(tui)
      } else {
        tui.stdin.write("d")
        const code = await Promise.race([exited, sleep(15_000).then(() => "timeout" as const)])
        if (code === 0) ok("Ctrl+C → Stop and quit: the player exited 0")
        else {
          fail(`the player didn't quit cleanly: ${code}`)
          kill(tui)
        }
      }
    }
  }

  // The MCP server over stdio: initialize, then tools/list.
  {
    const mcp = spawn(ytmBin, ["mcp"], { cwd: work, env: runEnv, stdio: ["pipe", "pipe", "pipe"] })
    let buffer = ""
    const replies = new Map<number, { result?: { tools?: { name: string }[]; serverInfo?: { version: string } }; error?: unknown }>()
    mcp.stdout.on("data", (d: Buffer) => {
      buffer += d.toString("utf8")
      for (let i = buffer.indexOf("\n"); i >= 0; i = buffer.indexOf("\n")) {
        const line = buffer.slice(0, i)
        buffer = buffer.slice(i + 1)
        try {
          const msg = JSON.parse(line)
          if (typeof msg.id === "number") replies.set(msg.id, msg)
        } catch {
          // Not JSON-RPC.
        }
      }
    })
    const send = (msg: object) => mcp.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`)
    const reply = async (id: number, ms: number) => {
      for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(100)) if (replies.has(id)) return replies.get(id)
      return undefined
    }
    send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "release-check", version: "1" } } })
    const init = await reply(1, 20_000)
    if (!init?.result) fail(`ytm mcp: no answer to initialize: ${JSON.stringify(init?.error ?? null)}`)
    else {
      const server = init.result.serverInfo?.version
      if (server === PKG.version) ok(`ytm mcp: initialize → server version ${server}`)
      else fail(`ytm mcp reports version ${server}, the package is ${PKG.version}`)
      send({ method: "notifications/initialized" })
      send({ id: 2, method: "tools/list", params: {} })
      const list = await reply(2, 20_000)
      const names = list?.result?.tools?.map((t) => t.name) ?? []
      if (names.includes("ytm_play") && names.includes("ytm_now_playing")) ok(`ytm mcp: tools/list → ${names.length} tools (ytm_play, ytm_now_playing, …)`)
      else fail(`ytm mcp: tools/list → ${JSON.stringify(list ?? null).slice(0, 200)}`)
    }
    mcp.stdin.end()
    await Promise.race([new Promise((r) => mcp.on("exit", r)), sleep(3000)])
    if (mcp.exitCode === null) mcp.kill("SIGKILL")
  }
  await quitStragglers()
  if (!leftovers().length) ok("nothing of the install left running")
}

// ---------------------------------------------------------------------------------------------
section("3. Secrets and personal data")
const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean)
const unpacked = join(work, "unpacked")
let packFiles: string[] = []
if (tarball) {
  mkdirSync(unpacked)
  execFileSync("tar", ["xzf", tarball, "-C", unpacked])
  packFiles = walk(unpacked)
}
const scopes: [string, string, string[]][] = [
  ["tree", ROOT, tracked],
  ["tarball", unpacked, packFiles],
]

// Files that hold a user's data, by name.
const DATA_FILE = /(^|\/)(cookies\.txt|\.env(\..*)?|.*\.(pem|key|p12|sock|pid|log)|state\.json|history\.json(l)?|taste.*\.json|daemon\.log|id_(rsa|ed25519).*)$/i
for (const [scope, , files] of scopes) {
  const hits = files.filter((f) => DATA_FILE.test(f))
  if (hits.length) fail(`${scope}: files that hold a user's data: ${hits.join(", ")}`)
  else ok(`${scope}: no cookie, key, state, history or log file (${files.length} files)`)
}

// Generic patterns. These print the match: they are secrets nobody should have committed.
const user = homedir().split(/[\\/]/).pop() ?? ""
const GENERIC: [string, RegExp][] = [
  ["YouTube/Google cookie with a value", /\b(SAPISID|APISID|HSID|SSID|SID|LOGIN_INFO|__Secure-[13]P(API)?SID\w*)=[A-Za-z0-9_\-/.%:]{12,}/],
  ["Netscape cookie line", /^\.?[\w.-]*(youtube|google)\.com\t(TRUE|FALSE)\t\//],
  ["GitHub token", /\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/],
  ["npm token", /\bnpm_[A-Za-z0-9]{36}\b/],
  ["Anthropic/OpenAI key", /\bsk-(ant-)?[A-Za-z0-9_-]{24,}/],
  ["AWS key", /\bAKIA[0-9A-Z]{16}\b/],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["bearer token", /\bBearer [A-Za-z0-9._~+/-]{24,}={0,2}/],
  ["this machine's home path", new RegExp(`${homedir().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(/|\\b)`)],
  // Made-up users pass: dev (the dogfood container's), ytm (the Windows VM's), someone (tests).
  ["a user's home path", /(\/home\/|\/Users\/|C:\\Users\\)(?!(user|you|me|name|runner|dev|ytm|someone|<[^>]*>|\$USER|\.\.\.)[/\\'"`\s])[a-z][\w.-]+[/\\]/i],
  ["email address", /\b[A-Za-z0-9._%+-]+@(?!(example\.(com|org|net)|users\.noreply\.github\.com)\b)[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/],
]
if (user && user.length > 2) GENERIC.push(["this machine's user name in a path", new RegExp(`[/\\\\]${user}[/\\\\]`)])
for (const [scope, base, files] of scopes) {
  const found: string[] = []
  for (const file of files) {
    let text: string
    try {
      const buffer = readFileSync(join(base, file))
      if (buffer.subarray(0, 8000).includes(0)) continue
      text = buffer.toString("utf8")
    } catch {
      continue
    }
    text.split("\n").forEach((line, i) => {
      for (const [what, re] of GENERIC) {
        const m = re.exec(line)
        if (m) found.push(`${file}:${i + 1}  ${what}: ${m[0].slice(0, 60)}`)
      }
    })
  }
  if (found.length) fail(`${scope}: ${found.length} generic secret/personal-data hit${found.length === 1 ? "" : "s"}:\n${found.map((f) => `        ${f}`).join("\n")}`)
  else ok(`${scope}: no cookie, token, key, email or home path`)
}

// The private list.
const listPath = process.env.YTM_AUDIT_PATTERNS ?? join(homedir(), ".local", "share", "ytm-public-release", "audit-patterns.txt")
if (process.env.YTM_RELEASE_NO_PRIVATE === "1") info("private pattern list skipped (YTM_RELEASE_NO_PRIVATE=1)")
else if (!existsSync(listPath)) fail(`no private pattern list at ${listPath} (set YTM_AUDIT_PATTERNS, or YTM_RELEASE_NO_PRIVATE=1 to skip it)`)
else if (resolve(listPath).startsWith(`${ROOT}/`)) fail("the private pattern list must live outside the repo")
else {
  const patterns = loadPatterns(listPath)
  if (!patterns.length) fail("the private pattern list is empty")
  for (const [scope, base, files] of scopes) {
    if (!patterns.length) break
    const { hits, scanned } = scanFiles(base, files, patterns)
    if (hits.length) fail(`${scope}: ${hits.length} private-pattern hit${hits.length === 1 ? "" : "s"}:\n${hits.map((h) => `        ${h}`).join("\n")}`)
    else ok(`${scope}: none of the ${patterns.length} private patterns in ${scanned} text files`)
  }
  // History: reported only. The release kit rewrites it once, before the repo goes public.
  const revs = execFileSync("git", ["rev-list", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim().split("\n")
  const dirty = new Set<string>()
  const lines = readFileSync(listPath, "utf8").split("\n").map((l) => l.replace(/==>.*$/, "").trim()).filter((l) => l && !l.startsWith("#"))
  for (const line of lines) {
    const args = line.startsWith("regex:") ? ["-P", "-e", line.slice(6).replace(/^\(\?i\)/, "")] : ["-F", "-e", line.replace(/^literal:/, "")]
    const r = spawnSync("git", ["grep", "-I", "-l", "-i", ...args, ...revs, "--"], { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
    for (const hit of r.stdout.split("\n")) if (hit) dirty.add(hit.split(":")[0]!)
  }
  info(`history (not judged): ${dirty.size} of ${revs.length} commits behind HEAD hold a private pattern${dirty.size ? "; the release kit's run-filter.sh rewrites them before the repo goes public" : ""}`)
}

// gitleaks, when installed.
const gitleaks = which("gitleaks")
if (!gitleaks) info("gitleaks not installed: skipped")
else
  for (const [scope, base] of scopes) {
    const r = spawnSync(gitleaks, ["dir", base, "--no-banner", "--redact", "--exit-code", "1"], { encoding: "utf8" })
    if (r.status === 0) ok(`${scope}: gitleaks found nothing`)
    else fail(`${scope}: gitleaks exited ${r.status}: ${`${r.stdout}${r.stderr}`.trim().split("\n").slice(-6).join(" / ")}`)
  }

// ---------------------------------------------------------------------------------------------
section("Result")
if (keep) info(`kept: ${work}`)
else rmSync(work, { recursive: true, force: true })
if (problems.length) {
  process.stdout.write(`release:check FAILED: ${problems.length} problem${problems.length === 1 ? "" : "s"}\n`)
  process.exit(1)
}
process.stdout.write(`release:check passed: ${PKG.name}@${PKG.version} is ready to publish\n`)
// Not part of this check (it needs `ytm login` and today's YouTube), but before a release too.
info("before publishing, also: npm run test:live (the real account, YouTube Music, yt-dlp and mpv end to end)")
process.exit(0)
