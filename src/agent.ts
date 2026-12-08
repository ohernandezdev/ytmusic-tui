import { execFileSync, type ExecFileSyncOptions } from "node:child_process"
import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, rmdirSync, rmSync, symlinkSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { findExecutable } from "./doctor.ts"
import { isNode } from "./launch.ts"

const repo = resolve(import.meta.dirname, "..")
const skillSource = join(repo, "skills", "ytm-dj")
const skillTarget = join(homedir(), ".claude", "skills", "ytm-dj")
const ytmBin = join(repo, "bin", "ytm")

/** Where a link points, resolved (a Windows junction reads back as `\\?\C:\…\`). */
function linkTarget(path: string): string {
  return resolve(join(path, ".."), readlinkSync(path).replace(/^\\\\\?\\/, ""))
}

/** The link at `path` is the one `ytm agent install` made. */
function isOurLink(path: string): boolean {
  return lstatSync(path).isSymbolicLink() && linkTarget(path).toLowerCase() === skillSource.toLowerCase()
}

/** The skill at `path` is ytm-dj (installed by `npx skills add` or an earlier `ytm agent install`). */
function isOurSkill(path: string): boolean {
  try {
    if (isOurLink(path)) return true
    return /^name:\s*ytm-dj\s*$/m.test(readFileSync(join(path, "SKILL.md"), "utf8"))
  } catch {
    return false
  }
}

const AGENTS_SNIPPET = `## Music (ytm)

ytm plays YouTube Music on this machine. Use it as a DJ, politely:
- Read \`ytm taste --json\` and \`ytm now --json\` first.
- At natural boundaries only (a task starts or ends), set a mood:
  \`ytm mood <focus|deep-work|debugging|refactor|writing|shipping|celebrate|late-night|incident|break> --agent --reason "<why>"\`
- If it answers user-picked or rate-limited, tell the user and don't retry.
- Never change the current track or resume after the user paused unless the user asks.
- Tell the user in one line what you queued and why.
`

function exists(path: string): boolean {
  try {
    lstatSync(path)
    return true
  } catch {
    return false
  }
}

/**
 * Runs Claude Code's CLI. On Windows an npm install of it is `claude.cmd`, which Node runs only
 * through a shell (CVE-2024-27980): the arguments are quoted for cmd.exe then.
 */
function runClaude(claude: string, args: string[], options: ExecFileSyncOptions): void {
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(claude)) {
    const quote = (a: string) => (/[\s"&|<>^()]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a)
    execFileSync([claude, ...args].map(quote).join(" "), { ...options, shell: true, windowsHide: true })
    return
  }
  execFileSync(claude, args, options)
}

/**
 * The MCP server's command line. Elsewhere the `ytm` on PATH (npm i -g), which outlives this copy
 * when it runs from an npx cache. Windows: Node and the package's own bin/ytm, since agents spawn
 * the command without a shell and `ytm.cmd` doesn't run that way.
 */
export function mcpCommand(platform = process.platform): string[] {
  const onPath = findExecutable("ytm")
  if (platform !== "win32") return [onPath ?? ytmBin, "mcp"]
  // npm's ytm.cmd sits in the global prefix, the package under its node_modules.
  const installed = onPath ? join(dirname(onPath), "node_modules", "@ohernandezdev", "ytm", "bin", "ytm") : null
  const script = installed && existsSync(installed) ? installed : ytmBin
  const node = isNode(process.execPath) ? process.execPath : (findExecutable("node") ?? "node")
  return [node, script, "mcp"]
}

export async function agentCommand(args: string[]): Promise<number> {
  const action = args[0]
  const claude = findExecutable("claude")
  if (action === "install") {
    mkdirSync(join(homedir(), ".claude", "skills"), { recursive: true })
    if (!exists(skillTarget)) {
      // A junction on Windows (no admin rights needed); the type is ignored elsewhere.
      symlinkSync(skillSource, skillTarget, "junction")
      process.stdout.write(`Skill: ${skillTarget} → ${skillSource}\n`)
    } else if (isOurSkill(skillTarget)) process.stdout.write(`Skill: already installed at ${skillTarget}\n`)
    else {
      process.stderr.write(`Error: ${skillTarget} exists and isn't the ytm-dj skill; remove it first.\n`)
      return 1
    }
    const command = mcpCommand()
    if (claude) {
      try {
        runClaude(claude, ["mcp", "remove", "--scope", "user", "ytm"], { stdio: "ignore" })
      } catch {
        // Not added yet.
      }
      runClaude(claude, ["mcp", "add", "--scope", "user", "ytm", "--", ...command], { stdio: "inherit" })
    } else {
      const shown = command.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ")
      process.stdout.write(`Claude Code not found: register the MCP server in your agent as: ${shown}\n`)
    }
    process.stdout.write(`\nFor other agents (AGENTS.md):\n\n${AGENTS_SNIPPET}`)
    return 0
  }
  if (action === "uninstall") {
    // Only the link this command made; a copy from `npx skills add` is removed with `npx skills remove`.
    // A junction goes with rmdir (its target stays); a symlink with unlink.
    if (exists(skillTarget) && isOurLink(skillTarget)) (process.platform === "win32" ? rmdirSync : rmSync)(skillTarget)
    if (claude) {
      try {
        runClaude(claude, ["mcp", "remove", "--scope", "user", "ytm"], { stdio: "inherit" })
      } catch {
        // Already gone.
      }
    }
    process.stdout.write("Removed the ytm skill and MCP server.\n")
    return 0
  }
  process.stderr.write("Usage: ytm agent install|uninstall\n")
  return 2
}
