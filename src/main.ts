#!/usr/bin/env node
import { cookieHeader, deleteCookies, exportCookies } from "./auth.ts"
import { cookiesPath, hasCookies } from "./config.ts"
import { DEMO } from "./demo.ts"
import { checks, passes } from "./doctor.ts"
import { detectTier, type Tier, type TierInfo } from "./tier.ts"
import { YTMusic } from "./ytmusic.ts"

async function login(args: string[]): Promise<number> {
  const at = args.indexOf("--browser")
  const browser = at >= 0 ? (args[at + 1] ?? "chrome") : "chrome"
  process.stdout.write(`Reading your YouTube cookies from ${browser} (stays on this machine: ${cookiesPath()}, mode 0600)…\n`)
  try {
    await exportCookies(browser)
  } catch (error) {
    process.stderr.write(`Error: ${(error as Error).message}\n`)
    return 1
  }
  const cookie = cookieHeader()
  if (cookie.includes("SAPISID=") || cookie.includes("__Secure-3PAPISID=")) {
    try {
      const music = new YTMusic(cookie)
      const name = await music.accountName()
      const tier = await detectTier(music, { refresh: true }).catch(() => null)
      process.stdout.write(`Signed in as ${name}${tier ? ` (${TIER_NAMES[tier.tier]})` : ""}.\n`)
      return 0
    } catch {
      // Not signed in after all.
    }
  }
  process.stdout.write("Not signed in: open music.youtube.com in Chrome, sign in, and run ytm login again.\n")
  return 1
}

const TIER_NAMES: Record<Tier, string> = { premium: "Premium", free: "Free", "signed-out": "signed out" }

/** Requirements, sign-in and tier; exits 1 only when a requirement is missing. */
async function doctor(args: string[]): Promise<number> {
  const list = checks()
  let tier: (TierInfo & { error?: string }) | null = null
  if (DEMO) tier = await detectTier(new YTMusic(""), { demo: true })
  else if (hasCookies()) {
    try {
      tier = await Promise.race([
        detectTier(new YTMusic(cookieHeader()), { refresh: args.includes("--refresh") }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timed out")), 20_000).unref()),
      ])
    } catch (error) {
      tier = { tier: "signed-out", via: "", checked: "", error: (error as Error).message }
    }
  } else tier = { tier: "signed-out", via: "no cookies", checked: new Date().toISOString() }
  const ok = passes(list)
  if (args.includes("--json")) {
    process.stdout.write(JSON.stringify({ ok, checks: list.map(({ line: _, ...c }) => c), tier: tier.error ? null : tier.tier, tierError: tier.error, demo: DEMO }, null, 2) + "\n")
    return ok ? 0 : 1
  }
  for (const check of list) process.stdout.write(check.line + "\n")
  if (DEMO) process.stdout.write("ok  demo YTM_DEMO=1: a made-up library, played without your account (Free quality)\n")
  else if (tier.error) process.stdout.write(`--  tier unknown (${tier.error})\n`)
  else process.stdout.write(`ok  tier ${TIER_NAMES[tier.tier]}${tier.via && tier.via !== "no cookies" ? ` (${tier.via})` : ""}\n`)
  if (!ok) process.stdout.write("\nInstall what's missing, then run ytm doctor again.\n")
  return ok ? 0 : 1
}

const USAGE = `Usage:
  ytm                         open the player
  ytm login [--browser chrome|chrome:"Profile 2"|firefox|brave|edge] | logout | doctor [--json]
  ytm now | search "<q>" | play "<q>" [--next|--queue] | queue [add "<q>"|rm <n>|clear]
  ytm pause | resume | toggle | next | prev | seek <s|+s|-s> | vol [<n>|+n|-n] | stop
  ytm mood <mood> [--reason "..."] [--now] [--agent] | moods | taste [--refresh] | history | dj on|off
  ytm like | shuffle | repeat | radio | queue next|mv|undo|jump | artist | album | eq | keys
  ytm theme <accent> [--bg <bg>] | lang es|en | panel <name> [on|off] | view <name> | viz | retry | quit
  ytm config set <lang|bg|accent|icons|images> <value> | dev components [--print]
  ytm daemon [--detach] | mcp | agent install|uninstall
  Add --json for raw results. YTM_DEMO=1 shows a made-up library (no sign-in).
`

async function main(): Promise<number> {
  const [command, ...rest] = process.argv.slice(2)
  switch (command) {
    case undefined: {
      const { start } = await import("./tui/app.ts")
      return start()
    }
    case "login":
      return login(rest)
    case "logout":
      deleteCookies()
      process.stdout.write("Signed out.\n")
      return 0
    case "doctor":
      return doctor(rest)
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
    case "dev": {
      if (rest[0] !== "components") {
        process.stderr.write("Usage: ytm dev components [--print] [--cols N]\n")
        return 2
      }
      const { loadUi } = await import("./ui/settings.ts")
      const { NEON } = await import("./ui/tokens.ts")
      const { runGallery } = await import("./ui/gallery.ts")
      const ui = loadUi()
      return runGallery(rest.slice(1), { bg: ui.bg, accent: ui.accent === "album" ? NEON : ui.accent, icons: ui.icons })
    }
    case "help":
    case "--help":
    case "-h":
      process.stdout.write(USAGE)
      return 0
    case "config": {
      if (rest[0] !== "set" || rest.length < 3) {
        process.stderr.write("Usage: ytm config set <lang|bg|accent|icons|images> <value>\n")
        return 2
      }
      const { setSetting } = await import("./ui/settings.ts")
      const error = setSetting(rest[1]!, rest[2]!)
      if (error) {
        process.stderr.write(`Error: ${error}\n`)
        return 2
      }
      process.stdout.write(`${rest[1]} = ${rest[2]}\n`)
      return 0
    }
    default: {
      const { resolveCli, runCommand } = await import("./cli.ts")
      if (!resolveCli([command, ...rest])) {
        process.stderr.write(`Unknown command: ${command}\n${USAGE}`)
        return 2
      }
      return runCommand([command, ...rest])
    }
  }
}

process.exitCode = await main()
