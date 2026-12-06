/**
 * `npm run check:macos`: fails on Linux-only (or Unix-only) calls in the code ytm runs (src/,
 * bin/ytm) that no platform branch guards. docs/PLATFORMS.md lists what each rule protects.
 *
 * A hit is allowed when its line, or one of the 8 lines above it, tests the platform
 * (`process.platform`, `platform ===`, `platform !==`), or when the line says `platform-ok: <why>`.
 * A file that only runs on one platform says so in its first 20 lines: `platform-only: <os>`.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative, resolve } from "node:path"

export interface Rule {
  id: string
  pattern: RegExp
  why: string
}

export const RULES: Rule[] = [
  { id: "procfs", pattern: /["'`]\/(proc|sys)\//, why: "/proc and /sys exist on Linux only (macOS: ps, sysctl; Windows: none)" },
  { id: "linux-paths", pattern: /["'`]\/(run\/user|dev\/shm|usr\/(bin|lib|share|local\/bin)|etc)\//, why: "a fixed Linux path: macOS keeps tools in /opt/homebrew/bin or /usr/local/bin, Windows elsewhere" },
  { id: "xdg-tools", pattern: /\b(xdg-open|xdg-mime|notify-send|gsettings|fc-cache|fc-list|fc-match|playerctl|dbus-send|gdbus)\b/, why: "freedesktop tools: not on macOS (open, CoreText) or Windows" },
  { id: "dbus", pattern: /\b(dbus-next|DBUS_SESSION_BUS_ADDRESS|org\.mpris)\b/, why: "D-Bus is Linux's session bus: macOS and Windows have none" },
  { id: "proc-tools", pattern: /["'`](pgrep|pkill|ps|script|setsid|stty|which|killall|xclip|xsel|wl-copy)["'`]/, why: "a Unix tool whose flags differ between GNU and BSD (macOS), and that Windows lacks" },
  { id: "gnu-flags", pattern: /\b(sed -i(?! ['"])|grep -P|readlink -f|date -d|stat -c|xargs -r)\b/, why: "a GNU-only flag: BSD sed, grep, readlink, date, stat and xargs (macOS) reject it" },
  { id: "posix-ids", pattern: /process\.(getuid|geteuid|getgid|getegid|getgroups)\(/, why: "undefined on Windows: use process.getuid?.()" },
  { id: "signals", pattern: /["'](SIGUSR1|SIGUSR2|SIGWINCH|SIGPIPE|SIGSTOP|SIGCONT|SIGQUIT)["']/, why: "a signal Windows can't send or receive" },
]

/** Known hits owned by another branch, each with why it's tolerated; stale entries fail the check. */
export const KNOWN: { file: string; rule: string; why: string }[] = [
  { file: "src/fonts.ts", rule: "xdg-tools", why: "fc-cache after the font install (feat/fidelity owns fonts.ts): its failure is ignored, and docs/PLATFORMS.md F1 has the macOS fix (~/Library/Fonts, no fc-cache)" },
]

export interface Finding {
  file: string
  line: number
  rule: string
  text: string
}

const BRANCH = /process\.platform|\bplatform\s*[!=]==|platform-ok:/

/** Strips // comments (outside strings, roughly) so prose about /proc doesn't count. */
function code(line: string): string {
  const i = line.search(/(^|[^:"'`])\/\//)
  if (i < 0) return line
  return line.slice(0, i + (line[i] === "/" ? 0 : 1))
}

export function scanSource(file: string, text: string, rules = RULES): Finding[] {
  const lines = text.split("\n")
  const only = lines.slice(0, 20).some((l) => /platform-only:\s*\w+/.test(l))
  if (only) return []
  const out: Finding[] = []
  let inBlock = false
  lines.forEach((raw, i) => {
    let line = raw
    // Block comments (JSDoc) describe; they don't call anything.
    if (inBlock) {
      const end = line.indexOf("*/")
      if (end < 0) return
      inBlock = false
      line = line.slice(end + 2)
    }
    const start = line.indexOf("/*")
    if (start >= 0 && line.indexOf("*/", start) < 0) {
      inBlock = true
      line = line.slice(0, start)
    }
    line = code(line.replace(/\/\*.*?\*\//g, ""))
    for (const rule of rules) {
      if (!rule.pattern.test(line)) continue
      const context = lines.slice(Math.max(0, i - 8), i + 1).join("\n")
      if (BRANCH.test(context)) continue
      out.push({ file, line: i + 1, rule: rule.id, text: raw.trim() })
    }
  })
  return out
}

/** The runtime sources: src/**\/*.ts and bin/ytm. */
export function runtimeFiles(root: string): string[] {
  const files: string[] = [join(root, "bin", "ytm")]
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) walk(full)
      else if (name.endsWith(".ts")) files.push(full)
    }
  }
  walk(join(root, "src"))
  return files
}

/** Every unguarded hit under `root`, and the KNOWN entries that no longer match anything. */
export function checkPlatform(root: string): { findings: Finding[]; stale: string[] } {
  const all = runtimeFiles(root).flatMap((f) => scanSource(relative(root, f).split("\\").join("/"), readFileSync(f, "utf8")))
  const known = (f: Finding) => KNOWN.some((k) => k.file === f.file && k.rule === f.rule)
  const stale = KNOWN.filter((k) => !all.some((f) => f.file === k.file && f.rule === k.rule)).map((k) => `${k.file} [${k.rule}]`)
  return { findings: all.filter((f) => !known(f)), stale }
}

if (import.meta.filename === resolve(process.argv[1] ?? "")) {
  const root = resolve(import.meta.dirname, "..")
  const { findings, stale } = checkPlatform(root)
  for (const f of findings) {
    const rule = RULES.find((r) => r.id === f.rule)!
    process.stderr.write(`${f.file}:${f.line} [${f.rule}] ${f.text}\n    ${rule.why}: branch on process.platform, or mark the line platform-ok: <why>\n`)
  }
  for (const s of stale) process.stderr.write(`stale KNOWN entry (nothing matches it any more, remove it): ${s}\n`)
  if (findings.length || stale.length) process.exit(1)
  process.stdout.write(`check:macos: ${runtimeFiles(root).length} runtime files, no unguarded Linux-only call.\n`)
}
