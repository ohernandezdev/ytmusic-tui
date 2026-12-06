import { execFileSync } from "node:child_process"
import { lstatSync, mkdirSync, readFileSync, readlinkSync, rmSync, symlinkSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { findExecutable } from "./doctor.ts"

const repo = resolve(import.meta.dirname, "..")
const skillSource = join(repo, "skills", "ytm-dj")
const skillTarget = join(homedir(), ".claude", "skills", "ytm-dj")
const ytmBin = join(repo, "bin", "ytm")

/** The skill at `path` is ytm-dj (installed by `npx skills add` or an earlier `ytm agent install`). */
function isOurSkill(path: string): boolean {
  try {
    if (lstatSync(path).isSymbolicLink() && resolve(join(path, ".."), readlinkSync(path)) === skillSource) return true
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
    // The ytm on PATH (npm i -g) outlives this copy when it runs from an npx cache.
    const bin = findExecutable("ytm") ?? ytmBin
    if (claude) {
      try {
        execFileSync(claude, ["mcp", "remove", "--scope", "user", "ytm"], { stdio: "ignore" })
      } catch {
        // Not added yet.
      }
      execFileSync(claude, ["mcp", "add", "--scope", "user", "ytm", "--", bin, "mcp"], { stdio: "inherit" })
    } else process.stdout.write(`Claude Code not found: register the MCP server in your agent as: ${bin} mcp\n`)
    process.stdout.write(`\nFor other agents (AGENTS.md):\n\n${AGENTS_SNIPPET}`)
    return 0
  }
  if (action === "uninstall") {
    // Only the link this command made; a copy from `npx skills add` is removed with `npx skills remove`.
    if (exists(skillTarget) && lstatSync(skillTarget).isSymbolicLink() && resolve(join(skillTarget, ".."), readlinkSync(skillTarget)) === skillSource) rmSync(skillTarget)
    if (claude) {
      try {
        execFileSync(claude, ["mcp", "remove", "--scope", "user", "ytm"], { stdio: "inherit" })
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
