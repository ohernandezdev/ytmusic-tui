// platform-only: linux
/**
 * `npm run test:windows`: ytm on a real Windows 11, end to end, from this checkout.
 *
 * Drives the Incus VM `win11-lab` (the owner's vm-lab skill; odd/tasks/windows.md) over ssh:
 * restores its `node` snapshot (Windows 11 + OpenSSH + Node 24 from nodejs.org's MSI, nothing
 * else), packs this checkout (`npm pack`), installs it as the VM's standard user `ytm` with
 * `npm i -g`, and runs scripts/windows/vm-checks.mjs there in one ssh session: doctor (ytm brings
 * mpv, yt-dlp and ffmpeg itself), play, now --json with the position advancing, named pipes, the
 * MCP server, PowerShell, stop. Then it stops the VM.
 *
 *   npm run test:windows                     # the checkout
 *   npm run test:windows -- --registry       # `npm i -g @ohernandezdev/ytm` (after a release)
 *   npm run test:windows -- --keep-running   # leave the VM up afterwards (stop it yourself)
 *
 * Environment: YTM_WIN_VM (win11-lab), YTM_WIN_SNAPSHOT (node), YTM_WIN_SSH_CONFIG
 * (~/VMs/win11/ssh_config: hosts `win11-lab` = ytm and `win11-lab-admin`), YTM_WIN_SONG.
 * Exit 0 when every check passed, 1 when one failed, 2 when the VM isn't there.
 */
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join, resolve } from "node:path"

const root = resolve(import.meta.dirname, "..")
const vm = process.env.YTM_WIN_VM ?? "win11-lab"
const snapshot = process.env.YTM_WIN_SNAPSHOT ?? "node"
const sshConfig = process.env.YTM_WIN_SSH_CONFIG ?? join(homedir(), "VMs", "win11", "ssh_config")
const song = process.env.YTM_WIN_SONG ?? "Alan Walker Fade NCS"
const registry = process.argv.includes("--registry")
const keep = process.argv.includes("--keep-running")

if (process.platform !== "linux") {
  process.stderr.write("test:windows drives an Incus VM from Linux.\n")
  process.exit(2)
}

const run = (cmd: string, args: string[], opts: { timeout?: number; input?: string } = {}) => {
  const r = spawnSync(cmd, args, { encoding: "utf8", timeout: opts.timeout ?? 120_000, input: opts.input, maxBuffer: 64 * 1024 * 1024 })
  return { code: r.status ?? -1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` }
}
const ssh = (host: string, command: string, timeout = 120_000) => run("ssh", ["-F", sshConfig, "-o", "LogLevel=ERROR", host, command], { timeout })
const log = (line: string) => process.stdout.write(`${line}\n`)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

if (run("incus", ["info", vm]).code !== 0 || !existsSync(sshConfig)) {
  process.stderr.write(`test:windows needs the Incus VM ${vm} and ${sshConfig} (vm-lab skill).\n`)
  process.exit(2)
}

const started = Date.now()
log(`== ${vm}: restore ${snapshot}`)
run("incus", ["stop", "-f", vm])
const restored = run("incus", ["snapshot", "restore", vm, snapshot])
if (restored.code !== 0) {
  process.stderr.write(restored.out)
  process.exit(2)
}
run("incus", ["start", vm])
let up = false
for (let i = 0; i < 120 && !up; i++) {
  up = ssh("win11-lab", "ver", 15_000).code === 0
  if (!up) await sleep(3000)
}
if (!up) {
  process.stderr.write(`${vm} didn't answer on ssh in 6 minutes\n`)
  run("incus", ["stop", "-f", vm])
  process.exit(2)
}
log(`   up in ${((Date.now() - started) / 1000).toFixed(0)} s: ${ssh("win11-lab", "ver").out.trim()}`)

const work = mkdtempSync(join(tmpdir(), "ytm-test-windows-"))
let failed = true
try {
  let install = "npm i -g --no-fund --no-audit @ohernandezdev/ytm"
  if (!registry) {
    log("== npm pack (this checkout)")
    const packed = run("npm", ["pack", "--pack-destination", work], { timeout: 300_000 })
    const tgz = readdirSync(work).find((f) => f.endsWith(".tgz"))
    if (packed.code !== 0 || !tgz) throw new Error(`npm pack failed:\n${packed.out}`)
    const copied = run("scp", ["-q", "-F", sshConfig, join(work, tgz), "win11-lab:ytm.tgz"])
    if (copied.code !== 0) throw new Error(copied.out)
    install = "npm i -g --no-fund --no-audit %USERPROFILE%\\ytm.tgz"
  }
  const checks = run("scp", ["-q", "-F", sshConfig, join(root, "scripts", "windows", "vm-checks.mjs"), "win11-lab:vm-checks.mjs"])
  if (checks.code !== 0) throw new Error(checks.out)
  log(`== ${install}`)
  const inst = ssh("win11-lab", `${install} 2>&1`, 600_000)
  log(inst.out.split(/\r?\n/).filter((l) => l && !/^npm (notice|warn)/.test(l)).map((l) => `   ${l}`).join("\n"))
  if (inst.code !== 0) throw new Error("npm i -g failed")
  log("== checks (one ssh session, as the standard user ytm)")
  const r = ssh("win11-lab", `node vm-checks.mjs "${song}"`, 1_200_000)
  const results: { name?: string; ok?: boolean; detail?: string; summary?: string }[] = []
  for (const line of r.out.split(/\r?\n/)) {
    try {
      results.push(JSON.parse(line))
    } catch {
      if (line.trim()) log(`   ${line}`)
    }
  }
  for (const c of results) {
    if (c.summary) log(`== ${c.summary}`)
    else log(`${c.ok ? "ok  " : "FAIL"} ${c.name}${c.detail ? `\n     ${c.detail.split("\n").join("\n     ")}` : ""}`)
  }
  const dir = join(homedir(), "VMs", "qa")
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `test-windows-${new Date().toISOString().replace(/[:.]/g, "-")}.json`)
  writeFileSync(file, JSON.stringify({ vm, snapshot, registry, results, seconds: (Date.now() - started) / 1000 }, null, 2))
  log(`   report: ${file}`)
  failed = r.code !== 0 || !results.some((c) => c.summary)
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : error}\n`)
} finally {
  rmSync(work, { recursive: true, force: true })
  if (!keep) {
    run("incus", ["stop", vm], { timeout: 180_000 })
    if (run("incus", ["list", vm, "-c", "s", "-f", "csv"]).out.trim() !== "STOPPED") run("incus", ["stop", "-f", vm])
    log(`== ${vm} stopped (${((Date.now() - started) / 1000).toFixed(0)} s in all)`)
  }
}
process.exit(failed ? 1 : 0)
