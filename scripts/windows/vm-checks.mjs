// platform-only: win32
/**
 * The checks `npm run test:windows` runs inside the Windows VM, as a standard user, in one ssh
 * session (OpenSSH for Windows ends every process of a session when it closes, the daemon too).
 * Plain JavaScript: it runs on the VM's Node without this checkout. Prints one JSON line per check
 * ({ name, ok, detail }) and exits 1 when any failed.
 *
 *   node vm-checks.mjs "<song query>"
 */
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const song = process.argv[2] || "Alan Walker Fade NCS"
const results = []
const report = (name, ok, detail = "") => {
  results.push({ name, ok })
  process.stdout.write(`${JSON.stringify({ name, ok, detail: String(detail).slice(0, 2000) })}\n`)
}
/** ytm through cmd.exe, the way a user's shell runs npm's ytm.cmd. */
const ytm = (args, timeout = 300_000) => {
  const r = spawnSync("cmd.exe", ["/d", "/s", "/c", `ytm ${args}`], { encoding: "utf8", timeout, windowsHide: true })
  return { code: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const json = (args) => {
  const r = ytm(`${args} --json`)
  try {
    return JSON.parse(r.out)
  } catch {
    return { error: r.out }
  }
}

// 1. Not elevated: the checks prove the default path needs no admin rights.
{
  const r = spawnSync("whoami", ["/groups"], { encoding: "utf8" })
  const admin = /S-1-5-32-544[^\n]*Enabled group/i.test(r.stdout ?? "")
  report("standard user (no admin, no UAC)", !admin, admin ? "Administrators is an enabled group" : (spawnSync("whoami", { encoding: "utf8" }).stdout ?? "").trim())
}

// 2. Install layout.
{
  const r = ytm("--version")
  report("ytm --version (cmd)", r.code === 0 && /^\d+\.\d+\.\d+/.test(r.out), r.out)
}

// 3. Doctor: ytm brings mpv, yt-dlp and ffmpeg itself into %LOCALAPPDATA%\ytm\bin.
{
  const started = Date.now()
  const r = ytm("doctor", 600_000)
  const lines = r.out.split(/\r?\n/)
  const bad = lines.filter((l) => /^(missing|!!)/.test(l))
  const own = ["mpv", "yt-dlp", "ffmpeg"].every((t) => lines.some((l) => l.startsWith(`ok  ${t} `) && l.includes("(ytm's copy")))
  report("ytm doctor: every requirement ok, tools are ytm's own", r.code === 0 && !bad.length && own, `${((Date.now() - started) / 1000).toFixed(1)} s\n${r.out}`)
  const bin = join(process.env.LOCALAPPDATA, "ytm", "bin")
  report("tools under %LOCALAPPDATA%\\ytm\\bin", ["mpv", "yt-dlp", "ffmpeg"].every((t) => existsSync(join(bin, t))), bin)
}

// 3b. Sign-in files are the user's alone (icacls; red-team N4), and what ytm prints quotes safely (N3).
// In a child process: the owner pipe ytm's temp dirs open (login/owner.ts) goes with it.
{
  const dist = join(process.env.APPDATA, "npm", "node_modules", "@ohernandezdev", "ytm", "dist")
  const probe = `
const { spawnSync } = await import("node:child_process")
const { existsSync } = await import("node:fs")
const { join } = await import("node:path")
const url = (f) => "file:///" + join(${JSON.stringify(dist)}, f).replace(/\\\\/g, "/")
const config = await import(url("config.js"))
const temp = await import(url("login/temp.js"))
const model = await import(url("login/model.js"))
const file = join(config.configDir(), "acl-check.txt")
config.writePrivate(file, "secret")
const fileAcl = spawnSync("icacls", [file], { encoding: "utf8" }).stdout ?? ""
const dir = temp.privateTemp("ytm-read-")
const dirAcl = spawnSync("icacls", [dir], { encoding: "utf8" }).stdout ?? ""
temp.dropTemp(dir)
spawnSync("cmd.exe", ["/d", "/c", "del", file])
const marker = join(process.env.TEMP, "ytm-pwned")
const quoting = []
for (const v of [\`C:\\\\it's \u2018x\u2019 $(New-Item \${marker})\`, "a & echo pwned | b"]) {
  const ps = model.shellQuote(v, "powershell")
  const script = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Write-Output " + ps
  const enc = Buffer.from(script, "utf16le").toString("base64")
  const psOut = (spawnSync("powershell", ["-NoProfile", "-EncodedCommand", enc], { encoding: "utf8" }).stdout ?? "").trim()
  const cq = model.shellQuote(v, "cmd")
  const cmdOut = cq === null ? null : (spawnSync("cmd.exe", ["/d", "/c", "echo " + cq], { encoding: "utf8", windowsVerbatimArguments: true }).stdout ?? "").trim()
  quoting.push({ v, ps, psOut, cq, cmdOut })
}
console.log(JSON.stringify({ fileAcl, dirAcl, quoting, pwned: existsSync(marker) }))`
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", probe], { encoding: "utf8" })
  let got = null
  try {
    got = JSON.parse(r.stdout.trim().split(/\r?\n/).pop())
  } catch {
    report("cookie file and private temp dir: only the user (icacls)", false, `${r.stdout}${r.stderr}`)
  }
  if (got) {
    const me = (spawnSync("whoami", { encoding: "utf8" }).stdout ?? "").trim().toLowerCase()
    // Every principal icacls lists ("DOMAIN\\name:(F)", "name:(OI)(CI)(F)") is this user.
    const only = (acl) => {
      const who = [...acl.matchAll(/(\S+):\((?:OI|CI|IO|NP|I|F|M|RX|R|W|D)\)/g)].map((m) => m[1].toLowerCase())
      return who.length > 0 && who.every((p) => p === me || p.endsWith(`\\${me.split("\\").pop()}`))
    }
    report("cookie file and private temp dir: only the user (icacls)", only(got.fileAcl) && only(got.dirAcl), `${got.fileAcl}\n${got.dirAcl}`)
    const ok = !got.pwned && got.quoting.every((q) => q.psOut === q.v && (q.cmdOut === null || (q.cmdOut === q.cq && !/^pwned$/m.test(q.cmdOut))))
    report("quoted paths stay text in PowerShell and cmd (typographic quotes, & and |)", ok, JSON.stringify(got.quoting))
  }
}

// 4. Play, and the position advances (mpv decodes; the VM's audio device is a null HDA codec).
{
  const r = ytm(`play "${song}"`, 120_000)
  report(`ytm play "${song}"`, r.code === 0 && /^Playing: /m.test(r.out), r.out)
  await sleep(2000)
  const a = json("now")
  await sleep(5000)
  const b = json("now")
  const advanced = typeof a.position === "number" && typeof b.position === "number" && b.position - a.position > 3
  report("ytm now --json: playing, position advancing", !!(a.playing && b.playing && advanced && b.kbps > 0), JSON.stringify({ title: b.track?.title, a: a.position, b: b.position, kbps: b.kbps, khz: b.khz, error: b.error }))
}

// 5. The daemon and mpv listen on named pipes; config and state in %APPDATA% / %LOCALAPPDATA%.
{
  const pipes = readdirSync("\\\\.\\pipe\\").filter((p) => /^ytm-/.test(p))
  report("named pipes: the daemon's and mpv's", pipes.some((p) => /\.daemon$/.test(p)) && pipes.some((p) => /^ytm-\d+\.sock$/.test(p)), pipes.join(", "))
  const state = join(process.env.LOCALAPPDATA, "ytm", "state")
  const run = join(process.env.LOCALAPPDATA, "ytm", "run")
  report("state and runtime dirs under %LOCALAPPDATA%\\ytm", existsSync(state) && existsSync(join(run, "ytm.pid")), `${state}; ${run}`)
}

// 6. Pause and resume.
{
  ytm("pause")
  await sleep(1000)
  const p = json("now")
  ytm("resume")
  await sleep(1500)
  const q = json("now")
  report("pause / resume", p.paused === true && q.paused === false && q.playing === true, JSON.stringify({ paused: p.paused, resumed: !q.paused }))
}

// 7. The MCP server answers, run the way `ytm agent install` registers it (no shell, no .cmd).
{
  const root = join(process.env.APPDATA, "npm", "node_modules", "@ohernandezdev", "ytm")
  const child = spawn(process.execPath, [join(root, "bin", "ytm"), "mcp"], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
  let buf = ""
  const waiting = new Map()
  child.stdout.on("data", (d) => {
    buf += d.toString("utf8")
    let i
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i)
      buf = buf.slice(i + 1)
      try {
        const m = JSON.parse(line)
        waiting.get(m.id)?.(m)
      } catch {}
    }
  })
  let id = 0
  const call = (method, params) =>
    new Promise((resolve) => {
      const n = ++id
      const timer = setTimeout(() => resolve({ error: "timeout" }), 20_000)
      waiting.set(n, (m) => (clearTimeout(timer), resolve(m)))
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: n, method, params })}\n`)
    })
  const init = await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test-windows", version: "1" } })
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`)
  const tools = await call("tools/list", {})
  const now = await call("tools/call", { name: "ytm_now_playing", arguments: {} })
  child.kill()
  const names = tools.result?.tools?.map((t) => t.name) ?? []
  const text = now.result?.content?.map((c) => c.text).join(" ") ?? JSON.stringify(now.error ?? now)
  report("MCP: initialize, tools/list, ytm_now_playing", init.result?.serverInfo?.name === "ytm" && names.length > 20 && !now.result?.isError && text.length > 0, `${names.length} tools; now: ${text.slice(0, 200)}`)
}

// 8. PowerShell: npm's ytm.ps1 needs scripts allowed (Windows client's default policy, Restricted,
// blocks it and npm.ps1 alike); `ytm.cmd` works either way.
{
  const ps = (cmd) => spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", cmd], { encoding: "utf8", timeout: 60_000, windowsHide: true })
  const cmdShim = ps("ytm.cmd --version")
  report("PowerShell: ytm.cmd --version", cmdShim.status === 0 && /^\d+\.\d+/.test(cmdShim.stdout.trim()), (cmdShim.stdout + cmdShim.stderr).trim())
  const policy = ps("Get-ExecutionPolicy").stdout.trim()
  if (policy === "Restricted" || policy === "Undefined") {
    ps("Set-ExecutionPolicy -Scope CurrentUser RemoteSigned -Force")
  }
  const after = ps("ytm --version; ytm now")
  report(`PowerShell: ytm (policy was ${policy}; CurrentUser RemoteSigned, no admin)`, after.status === 0 && /Playing|Paused/.test(after.stdout), (after.stdout + after.stderr).trim())
}

// 9. A daemon killed outright (Task Manager's End task): mpv goes with it (libuv puts a child
// that isn't detached in a job object that kills it when its parent's handle closes, Windows'
// pdeathsig), and the next command starts a fresh daemon. Over ssh a standard user gets "Access
// denied" from tasklist and taskkill (and WMI): Node's process.kill and the pipes are the evidence.
{
  const pipe = () => readdirSync("\\\\.\\pipe\\").filter((p) => /^ytm-/.test(p))
  const pid = Number(readFileSync(join(process.env.LOCALAPPDATA, "ytm", "run", "ytm.pid"), "utf8").trim())
  const before = pipe()
  let killed = ""
  try {
    process.kill(pid)
    killed = "terminated"
  } catch (error) {
    killed = String(error)
  }
  await sleep(1500)
  const afterKill = pipe()
  const r = json("now")
  await sleep(2000)
  const afterNow = pipe()
  const ok = killed === "terminated" && before.includes(`ytm-${pid}.sock`) && afterKill.length === 0 && afterNow.some((p) => p.endsWith(".daemon")) && !r.error
  report("killed daemon: its mpv dies with it, the next command starts a new one", ok, JSON.stringify({ pid, killed, before, afterKill, afterNow }))
  ytm(`play "${song}"`, 120_000)
}

// 9b. The language (DESIGN.md §12): no LANG on Windows, so Intl's locale picks it; the language
// saved in Settings wins over it. `dev login-cli none` prints one localized line, no daemon.
{
  const env = { ...process.env }
  for (const k of ["LANG", "LC_ALL", "LC_MESSAGES", "YTM_LANG"]) delete env[k]
  const line = () => {
    const r = spawnSync("cmd.exe", ["/d", "/s", "/c", "ytm dev login-cli none"], { encoding: "utf8", timeout: 60_000, windowsHide: true, env })
    const out = r.stdout ?? ""
    return out.includes("No browser here has a YouTube sign-in.") ? "en" : out.includes("Ningún navegador de este equipo") ? "es" : `? ${out}${r.stderr ?? ""}`
  }
  const locale = Intl.DateTimeFormat().resolvedOptions().locale
  const want = /^es(?:[-_]|$)/i.test(locale) ? "es" : "en"
  const auto = line()
  const statePath = join(process.env.APPDATA, "ytm", "state.json")
  let before = null
  try {
    before = readFileSync(statePath, "utf8")
  } catch {}
  const flip = want === "es" ? "en" : "es"
  let saved = ""
  try {
    const raw = before ? JSON.parse(before) : {}
    raw.ui = { ...(raw.ui ?? {}), lang: flip }
    mkdirSync(join(process.env.APPDATA, "ytm"), { recursive: true })
    writeFileSync(statePath, JSON.stringify(raw) + "\n")
    saved = line()
  } finally {
    if (before === null) rmSync(statePath, { force: true })
    else writeFileSync(statePath, before)
  }
  report(`language: Windows' locale (${locale}) picks ${want}, the saved ${flip} wins`, auto === want && saved === flip, JSON.stringify({ locale, auto, saved }))
  // The user's format set to Spanish (Settings > Time & language; HKCU, no admin): Spanish.
  const ps = (cmd) => spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", cmd], { encoding: "utf8", timeout: 60_000, windowsHide: true })
  const was = ps("(Get-Culture).Name").stdout.trim()
  ps("Set-Culture es-ES")
  let es = ""
  let esLocale = ""
  try {
    esLocale = spawnSync(process.execPath, ["-p", "Intl.DateTimeFormat().resolvedOptions().locale"], { encoding: "utf8", env }).stdout.trim()
    es = line()
  } finally {
    ps(`Set-Culture ${was || "en-US"}`)
  }
  report("language: Windows set to Spanish (Set-Culture es-ES) picks es", es === "es", JSON.stringify({ was, esLocale, es }))
}

// 10. Stop: the music and the daemon stop, mpv with them.
{
  const r = ytm("stop")
  await sleep(2500)
  // No ytm pipe left: the daemon's and mpv's (a pipe lives exactly as long as its server).
  const pipes = readdirSync("\\\\.\\pipe\\").filter((p) => /^ytm-/.test(p))
  report("ytm stop: no daemon pipe, no mpv pipe left", !pipes.length, `${r.out}; pipes: ${pipes.join(", ") || "none"}`)
}

const failed = results.filter((r) => !r.ok).length
process.stdout.write(`${JSON.stringify({ summary: `${results.length - failed}/${results.length} passed` })}\n`)
process.exit(failed ? 1 : 0)
