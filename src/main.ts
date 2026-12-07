#!/usr/bin/env node
// Only what every command needs is imported here: the TUI must not load youtubei.js (~10 MB of
// heap) for nothing, so the account, tier and YouTube client load inside the commands using them.
import { cookiesPath, hasCookies } from "./config.ts"
import type { Tier, TierInfo } from "./tier.ts"

const DEMO = /^(1|true|yes)$/i.test(process.env.YTM_DEMO ?? "")

async function login(args: string[]): Promise<number> {
  const { cookieHeader, exportCookies, loginNotice, notSignedInHelp } = await import("./auth.ts")
  const { detectTier } = await import("./tier.ts")
  const { YTMusic } = await import("./ytmusic.ts")
  const at = args.indexOf("--browser")
  const browser = at >= 0 ? (args[at + 1] ?? "chrome") : "chrome"
  process.stdout.write(`Reading your YouTube cookies from ${browser} (stays on this machine: ${cookiesPath()}, mode 0600)…\n${loginNotice(browser)}`)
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
  process.stdout.write(`${notSignedInHelp(browser)}\n`)
  return 1
}

const TIER_NAMES: Record<Tier, string> = { premium: "Premium", free: "Free", "signed-out": "signed out" }

/** Requirements, sign-in and tier; exits 1 only when a requirement is missing. */
async function doctor(args: string[]): Promise<number> {
  const { cookieHeader } = await import("./auth.ts")
  const { checks, passes } = await import("./doctor.ts")
  const { detectTier } = await import("./tier.ts")
  const { YTMusic } = await import("./ytmusic.ts")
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
  // Repairs: orphan sockets and pidfiles, extra or foreign daemons on this runtime dir, and
  // cookies that exist but don't work (a signed-in request and a short stream request).
  const repair = await import("./repair.ts")
  const { lastBrowser } = await import("./auth.ts")
  const findings = [...repair.orphans(), ...repair.daemonFindings()]
  if (!DEMO) {
    const browser = lastBrowser()
    const music = new YTMusic(cookieHeader())
    const withTimeout = <T,>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timed out")), 20_000).unref())])
    const cookie = await repair.cookieFinding(
      () => withTimeout(music.accountName()),
      () => repair.streamStatus(cookiesPath()),
      browser,
      async () => {
        if ((await login(["--browser", browser])) !== 0) throw new Error("ytm login failed")
      },
    )
    if (cookie) findings.push(cookie)
  }
  const fix = args.includes("--fix")
  const fixed = new Map<(typeof findings)[number], string>()
  const ask = async (q: string): Promise<boolean> => {
    if (!process.stdin.isTTY || args.includes("--json")) return false
    const { createInterface } = await import("node:readline/promises")
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const answer = await rl.question(`${q} [y/N] `)
    rl.close()
    return /^y(es)?$|^s(i|í)?$/i.test(answer.trim())
  }
  const repairAll = async (): Promise<void> => {
    for (const f of findings) {
      if (!args.includes("--json")) process.stdout.write(`!!  ${f.text} — ${f.fix}\n`)
      if (!f.apply || !(fix || (await ask(`    ${f.fix}?`)))) continue
      try {
        await f.apply()
        fixed.set(f, "fixed")
        if (!args.includes("--json")) process.stdout.write("    fixed\n")
      } catch (error) {
        fixed.set(f, `failed: ${(error as Error).message}`)
        if (!args.includes("--json")) process.stdout.write(`    not fixed: ${(error as Error).message}\n`)
      }
    }
    if (findings.some((f) => f.apply && !fixed.has(f)) && !fix && !process.stdin.isTTY && !args.includes("--json")) process.stdout.write("    run ytm doctor --fix to repair these\n")
  }
  const { imageEngine } = await import("./ui/engine.ts")
  const { loadUi } = await import("./ui/settings.ts")
  const images = imageEngine(loadUi().images)
  const WHY: Record<string, string> = { setting: "set in Settings", ghostty: "Ghostty detected", kitty: "kitty detected", mux: "inside tmux/screen", noKitty: "this terminal has no kitty graphics", default: "the default" }
  if (args.includes("--json")) {
    await repairAll()
    process.stdout.write(JSON.stringify({ ok, checks: list.map(({ line: _, ...c }) => c), tier: tier.error ? null : tier.tier, tierError: tier.error, demo: DEMO, images, findings: findings.map((f) => ({ id: f.id, text: f.text, fix: f.fix, ...(fixed.has(f) ? { result: fixed.get(f) } : {}) })) }, null, 2) + "\n")
    return ok ? 0 : 1
  }
  for (const check of list) process.stdout.write(check.line + "\n")
  process.stdout.write(`ok  images ${images.engine === "kitty" ? "kitty graphics" : images.engine} (${WHY[images.why]})\n`)
  if (DEMO) process.stdout.write("ok  demo YTM_DEMO=1: a made-up library, played without your account (Free quality)\n")
  else if (tier.error) process.stdout.write(`--  tier unknown (${tier.error})\n`)
  else process.stdout.write(`ok  tier ${TIER_NAMES[tier.tier]}${tier.via && tier.via !== "no cookies" ? ` (${tier.via})` : ""}\n`)
  await repairAll()
  if (!ok) process.stdout.write("\nInstall what's missing, then run ytm doctor again.\n")
  return ok ? 0 : 1
}

const USAGE = `Usage:
  ytm                         open the player
  ytm login [--browser chrome|chrome:"Profile 2"|firefox|safari|brave|edge] | logout | doctor [--fix] [--json]
  ytm now | search "<q>" | play ["<q>"|--id <videoId>|--playlist <id|name>] [--next|--queue] | shuffle-play <id|name>
  ytm queue [list|add "<q>"|next "<q>"|rm <n>|mv <n> <to>|jump <n>|clear] | undo
  ytm pause | resume | toggle | next | prev | seek <s|+s|-s> | vol [<n>|+n|-n] | stop
  ytm like [on|off] [--id <videoId>] | shuffle [on|off] | repeat [on|off] | radio [--id <videoId>|--playlist <id>]
  ytm library [playlists|likes|playlist <id|name>] [--offset <n>] [--limit <n>]   read only
  ytm playlist create ["<name>"] | playlist add <playlistId> [--id <videoId>]
  ytm artist ["<name>"|--id <UC…>] [--show] | album ["<q>"|<MPRE…>] [--show]   --show opens it in the player
  ytm mood <mood> [--reason "..."] [--now] | moods | taste [--refresh] | history [--limit <n>] | dj on|off | mediakeys on|off
  ytm eq [<preset>] [--band <n> --delta <dB>] [--on|--off] | keys | settings | config set <key> <value>
  ytm theme <accent> [--bg <bg>] | lang es|en | retry | quit
  ytm view home|search|library|playlists|liked|queue|explore|now
  ytm panel visualizer|queue|sidebar|hints|eq [on|off] | windows | fullscreen | viz [<mode>] | viz-overlay
  ytm arcade [scores|keys <keys>|calibrate]  the rhythm mode (J in the player), its bests, the audio offset
  ytm fonts install | keys --debug | dev components [--print]
  ytm daemon [--detach] | mcp | agent install|uninstall | --version
  Every command: --json prints raw results; --agent calls as an agent (with --user-asked when the
  user asked, --reason "..." to say why). YTM_DEMO=1 shows a made-up library (no sign-in).
  ytm help <command> (or ytm <command> --help): its flags. ytm doctor --fix repairs what it can.
`

async function main(): Promise<number> {
  const [command, ...rest] = process.argv.slice(2)
  // `ytm help <cmd>` and `ytm <cmd> --help`: the command's usage at once, no daemon (an agent
  // waited a minute for `ytm help play`).
  const wantsHelp = (command === "help" && rest.length > 0) || (command !== undefined && command !== "help" && (rest.includes("--help") || rest.includes("-h")))
  if (wantsHelp) {
    const words = command === "help" ? rest : [command!, ...rest.filter((w) => w !== "--help" && w !== "-h")]
    const { resolveCli, commandHelp } = await import("./cli.ts")
    const found = resolveCli(words)
    if (found) {
      process.stdout.write(commandHelp(found.action))
      return 0
    }
    process.stdout.write(USAGE)
    return words[0] && !["login", "logout", "doctor", "daemon", "mcp", "agent", "dev", "keys", "fonts", "arcade"].includes(words[0]) ? 2 : 0
  }
  // macOS: Homebrew's bin for mpv, ffmpeg and yt-dlp, and for the daemon this process may start.
  const { childPath } = await import("./doctor.ts")
  const path = childPath()
  if (path !== undefined) process.env.PATH = path
  switch (command) {
    case undefined: {
      ;(await import("./launch.ts")).capTui()
      const { start } = await import("./tui/app.ts")
      return start()
    }
    case "arcade": {
      // `ytm arcade` in a terminal: the player with Arcade on; `calibrate` taps to a click;
      // `scores` and the rest (and no terminal) go through the registry.
      if (rest[0] === "calibrate" && rest.length === 1) return (await import("./arcade/calibrate.ts")).calibrate()
      if (!rest.length && process.stdin.isTTY && process.stdout.isTTY) {
        ;(await import("./launch.ts")).capTui()
        const { start } = await import("./tui/app.ts")
        return start({ arcade: true })
      }
      const { runCommand } = await import("./cli.ts")
      return runCommand([command, ...rest])
    }
    case "login":
      return login(rest)
    case "logout":
      ;(await import("./auth.ts")).deleteCookies()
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
      return runGallery(rest.slice(1), { bg: ui.bg, accent: ui.accent === "album" ? NEON : ui.accent, icons: ui.icons === "nerd" ? "nerd" : "unicode" })
    }
    case "help":
    case "--help":
    case "-h":
      process.stdout.write(USAGE)
      return 0
    case "--version":
    case "-v":
    case "version": {
      const { VERSION } = await import("./version.ts")
      process.stdout.write(`${VERSION}\n`)
      return 0
    }
    case "keys": {
      // `ytm keys --debug`: what the terminal sends for each key and how ytm reads it (for a
      // keyboard layout's ⌥ characters on macOS). Ctrl+C ends it.
      if (rest[0] !== "--debug" || !process.stdin.isTTY) {
        process.stderr.write("Usage: ytm keys --debug (in a terminal)\n")
        return 2
      }
      const { createKeyReader } = await import("tui")
      const { specOf } = await import("./actions/keys.ts")
      const reader = createKeyReader()
      process.stdout.write("Press keys (Option+letters too); Ctrl+C ends.\r\n")
      process.stdin.setRawMode(true)
      await new Promise<void>((done) => {
        process.stdin.on("data", (chunk: Buffer) => {
          const raw = chunk.toString("latin1")
          for (const key of reader.read(chunk.toString("utf8"))) {
            const text = "text" in key ? (key as { text?: string }).text : undefined
            process.stdout.write(`${JSON.stringify(raw)}  →  ${JSON.stringify({ name: key.name, text, ctrl: key.ctrl, alt: key.alt, shift: key.shift })}  →  ${specOf(key)}\r\n`)
            if (key.ctrl && text?.toLowerCase() === "c") done()
          }
        })
      })
      process.stdin.setRawMode(false)
      process.stdin.pause()
      return 0
    }
    case "fonts": {
      if (rest[0] !== "install") {
        process.stderr.write("Usage: ytm fonts install\n")
        return 2
      }
      const { installNerdSymbols } = await import("./fonts.ts")
      process.stdout.write("Installing the Nerd Font symbols (icons)…\n")
      try {
        const dir = await installNerdSymbols()
        const { setSetting } = await import("./ui/settings.ts")
        setSetting("icons", "nerd")
        process.stdout.write(`Installed in ${dir}; icons = nerd. Restart the terminal if the icons don't show.\n`)
        return 0
      } catch (error) {
        process.stderr.write(`Error: ${(error as Error).message}\n`)
        return 1
      }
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
