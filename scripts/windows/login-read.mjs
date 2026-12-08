// scripts/windows/login-vm.sh, in the VM: the installed ytm's own read (yt-dlp
// --cookies-from-browser firefox:<profile dir>), the saved file printed, then signed out again.
import { readFileSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
const dist = join(process.env.APPDATA, "npm", "node_modules", "@ohernandezdev", "ytm", "dist")
const auth = await import(pathToFileURL(join(dist, "auth.js")).href)
const { cookiesPath } = await import(pathToFileURL(join(dist, "config.js")).href)
const { ytdlpSource } = await import(pathToFileURL(join(dist, "login", "detect.js")).href)
// What `ytm login` hands yt-dlp for this Firefox profile (a copy with its WAL folded in).
const src = await ytdlpSource({ browser: "firefox", profile: "", name: "", dir: process.argv[2], signedIn: true, readable: true, lastUsed: 0 })
try {
  await auth.exportCookies(src.arg)
} finally {
  src.done()
}
console.log(`saved ${cookiesPath()} (${statSync(cookiesPath()).size} bytes):`)
console.log(readFileSync(cookiesPath(), "utf8"))
// Who can read it: only the user (no inherited SYSTEM or Administrators).
const { execFileSync } = await import("node:child_process")
console.log(execFileSync("icacls", [cookiesPath()], { encoding: "utf8" }))
auth.deleteCookies()
