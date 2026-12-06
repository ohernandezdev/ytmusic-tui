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
    default:
      process.stderr.write(`Unknown command: ${command}\nUsage: ytm [login [--browser chrome] | logout | doctor]\n`)
      return 2
  }
}

process.exitCode = await main()
