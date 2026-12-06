#!/usr/bin/env node
import { cookieHeader, deleteCookies, exportCookies } from "./auth.ts"
import { checks } from "./doctor.ts"
import { YTMusic } from "./ytmusic.ts"

async function login(args: string[]): Promise<number> {
  const at = args.indexOf("--browser")
  const browser = at >= 0 ? (args[at + 1] ?? "chrome") : "chrome"
  try {
    await exportCookies(browser)
  } catch (error) {
    process.stderr.write(`Error: ${(error as Error).message}\n`)
    return 1
  }
  const cookie = cookieHeader()
  if (cookie.includes("SAPISID=") || cookie.includes("__Secure-3PAPISID=")) {
    try {
      const name = await new YTMusic(cookie).accountName()
      process.stdout.write(`Signed in as ${name}.\n`)
      return 0
    } catch {
      // Not signed in after all.
    }
  }
  process.stdout.write("Not signed in: open music.youtube.com in Chrome, sign in, and run ytm login again.\n")
  return 1
}

const USAGE = `Usage:
  ytm                         open the player
  ytm login [--browser chrome] | logout | doctor
  ytm now | search "<q>" | play "<q>" [--next|--queue] | queue [add "<q>"|rm <n>|clear]
  ytm pause | resume | toggle | next | prev | seek <s|+s|-s> | vol [<n>|+n|-n] | stop
  ytm mood <mood> [--reason "..."] [--now] [--agent] | moods | taste [--refresh] | history | dj on|off
  ytm daemon [--detach] | mcp | agent install|uninstall
  Add --json for raw results.
`

async function main(): Promise<number> {
  const [command, ...rest] = process.argv.slice(2)
  switch (command) {
    case undefined: {
      const { start } = await import("./app.ts")
      return start()
    }
    case "login":
      return login(rest)
    case "logout":
      deleteCookies()
      process.stdout.write("Signed out.\n")
      return 0
    case "doctor": {
      const list = checks()
      for (const check of list) process.stdout.write(check.line + "\n")
      return list.every((check) => check.ok) ? 0 : 1
    }
    case "daemon": {
      const { runDaemon } = await import("./daemon.ts")
      const { startDetached } = await import("./launch.ts")
      if (rest.includes("--detach")) {
        await startDetached()
        return 0
      }
      return runDaemon()
    }
    case "mcp": {
      const { runMcp } = await import("./mcp.ts")
      return runMcp()
    }
    case "agent": {
      const { agentCommand } = await import("./agent.ts")
      return agentCommand(rest)
    }
    case "help":
    case "--help":
    case "-h":
      process.stdout.write(USAGE)
      return 0
    case "now":
    case "search":
    case "play":
    case "queue":
    case "pause":
    case "resume":
    case "toggle":
    case "next":
    case "prev":
    case "seek":
    case "vol":
    case "volume":
    case "mood":
    case "moods":
    case "taste":
    case "history":
    case "dj":
    case "stop": {
      const { runCommand } = await import("./cli.ts")
      return runCommand(command, rest)
    }
    default:
      process.stderr.write(`Unknown command: ${command}\n${USAGE}`)
      return 2
  }
}

process.exitCode = await main()
