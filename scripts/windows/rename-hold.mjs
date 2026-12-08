// scripts/windows/login-vm.sh, in the VM: a just-unpacked tool dir renamed into place while another
// process holds a file in it the way Defender does (opened without FILE_SHARE_DELETE) for 1.5 s.
// A/B: Node's renameSync fails with EPERM; ytm's renameRobust (the installed build's) waits it out.
import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, renameSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
const dist = join(process.env.APPDATA, "npm", "node_modules", "@ohernandezdev", "ytm", "dist")
const { renameRobust } = await import(pathToFileURL(join(dist, "deps.js")).href)
const hold = (file, ms) =>
  new Promise((ready) => {
    const ps = spawn("powershell", ["-NoProfile", "-Command", `$f = [System.IO.File]::Open('${file}', 'Open', 'Read', 'Read'); 'held'; Start-Sleep -Milliseconds ${ms}; $f.Close()`])
    ps.stdout.on("data", (d) => String(d).includes("held") && ready(ps))
  })
for (const [name, fn] of [["renameSync", renameSync], ["renameRobust", renameRobust]]) {
  const root = mkdtempSync(join(tmpdir(), "ytm-hold-"))
  const payload = join(root, "payload")
  mkdirSync(payload)
  writeFileSync(join(payload, "ffmpeg.exe"), "x".repeat(1 << 20))
  const ps = await hold(join(payload, "ffmpeg.exe"), 1500)
  const t0 = Date.now()
  try {
    fn(payload, join(root, "6.1.1-win32-x64"))
    console.log(`${name}: renamed after ${Date.now() - t0} ms (${existsSync(join(root, "6.1.1-win32-x64", "ffmpeg.exe")) ? "in place" : "MISSING"})`)
  } catch (error) {
    console.log(`${name}: ${error.code} after ${Date.now() - t0} ms`)
  }
  await new Promise((r) => ps.on("exit", r))
  rmSync(root, { recursive: true, force: true })
}
