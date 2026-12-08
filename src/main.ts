#!/usr/bin/env node
// Only what every command needs is imported here: the TUI must not load youtubei.js (~10 MB of
// heap) for nothing, so the account, tier and YouTube client load inside the commands using them.
import { cookiesPath, hasCookies, savedLang } from "./config.ts"
import { pickLang, setLang } from "./i18n/index.ts"
import type { Tier, TierInfo } from "./tier.ts"

const DEMO = /^(1|true|yes)$/i.test(process.env.YTM_DEMO ?? "")
// Tests: recorded HTTP instead of the network (src/fixtures.ts); nothing when it isn't asked for.
if (process.env.YTM_FIXTURES) (await import("./fixtures.ts")).installFixtures()

/**
 * The player's first run: mpv, yt-dlp and ffmpeg before the screen opens (one progress line). What
 * can't come stays on screen for a moment: the player then shows the mpv fault itself.
 */
async function toolsBeforeScreen(): Promise<void> {
  const { prepareTools } = await import("./deps.ts")
  const result = await prepareTools(process.stdout)
  if (result.missing.some((m) => m.kind !== "disabled") && process.stdout.isTTY) await new Promise((r) => setTimeout(r, 2500))
}

/** `ytm deps`: where each tool comes from; `ytm deps update`: re-verify, repair, drop old copies. */
async function deps(args: string[]): Promise<number> {
  const d = await import("./deps.ts")
  if (args[0] === "update") {
    const { lines, ok } = await d.updateTools({ progress: d.progressPrinter(process.stdout) })
    for (const line of lines) process.stdout.write(line + "\n")
    return ok ? 0 : 1
  }
  if (args.length && !(args.length === 1 && args[0] === "--json")) {
    process.stderr.write("Usage: ytm deps [update] [--json]\n")
    return 2
  }
  const list = d.TOOLS.map((tool) => d.resolveTool(tool))
  if (args.includes("--json")) {
    process.stdout.write(JSON.stringify({ bin: d.binDir(), fetch: !d.fetchOff(), tools: list }, null, 2) + "\n")
    return list.every((r) => r.path) ? 0 : 1
  }
  for (const r of list) {
    if (r.path) process.stdout.write(`ok       ${r.tool.padEnd(7)} ${(r.version ?? "?").padEnd(11)} ${r.source === "ytm" ? "ytm's copy" : "system    "}  ${r.path}\n`)
    else process.stdout.write(`missing  ${r.tool.padEnd(7)} ${"".padEnd(11)} ${r.skipped ? `not ${r.skipped}; ` : ""}ytm fetches it on first use (or: ytm deps update)\n`)
  }
  process.stdout.write(`ytm's copies live in ${d.binDir()}${d.fetchOff() ? " (YTM_NO_DOWNLOAD=1: fetching off)" : ""}\n`)
  return list.every((r) => r.path) ? 0 : 1
}

/** `ytm login` (docs/qa-round/login-picker.md §3): src/login/cli.ts. */
async function login(args: string[]): Promise<number> {
  return (await import("./login/cli.ts")).runLogin(args)
}

const TIER_NAMES: Record<Tier, string> = { premium: "Premium", free: "Free", "signed-out": "signed out" }

/** Requirements, sign-in and tier; exits 1 only when a requirement is missing. */
/**
 * `ytm doctor --terminal`: asks the terminal what ytm asks it when the player opens (cell px, the
 * window and sixel geometry, its name, DA1) and prints what ytm makes of it, for a terminal that
 * draws ytm wrong (docs/PLATFORMS.md §5).
 */
async function doctorTerminal(json: boolean): Promise<number> {
  const { detectTerminal, exactCell, itermImagesOk, parseReplies, terminalLines } = await import("./ui/terminal.ts")
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    process.stderr.write("ytm doctor --terminal: run it in the terminal to check (not piped)\n")
    return 2
  }
  process.stdin.setRawMode(true)
  process.stdin.resume()
  let raw = ""
  const onData = (b: Buffer) => {
    raw += b.toString("latin1")
  }
  process.stdin.on("data", onData)
  // DA1 last: every terminal answers it, so its answer means the others came (or never will).
  process.stdout.write("\x1b[16t\x1b[14t\x1b[?2;1S\x1b[>q\x1b[c")
  const until = Date.now() + 1500
  while (Date.now() < until && !/\x1b\[\?[\d;]+c/.test(raw)) await new Promise((r) => setTimeout(r, 20))
  await new Promise((r) => setTimeout(r, 100))
  process.stdin.off("data", onData)
  process.stdin.setRawMode(false)
  process.stdin.pause()
  const r = parseReplies(raw)
  const profile = detectTerminal(process.env, r.xtversion ?? "")
  const cols = process.stdout.columns
  const rows = process.stdout.rows
  const geometry = r.geometry ? { ...r.geometry, cols, rows } : null
  const reported = r.cell ?? { w: 0, h: 0 }
  const cell = exactCell(profile, reported, geometry) ?? (r.cell ?? { w: 10, h: 20 })
  const env = process.env
  const kitty = !env.TMUX && !env.STY && (env.TERM === "xterm-kitty" || env.TERM === "xterm-ghostty")
  const sixel = !!r.da1?.includes("4") && profile.images === "probe" && !kitty
  const iterm = profile.images === "iterm" && itermImagesOk(env, r.xtversion ?? "")
  const report = { profile, cellPx: cell, reported, geometry, sixel: !!r.da1?.includes("4"), kitty, xtversion: r.xtversion ?? "", images: (kitty ? "kitty" : sixel ? "sixel" : iterm ? "iterm" : "cells") as "kitty" | "sixel" | "iterm" | "cells" }
  const escaped = JSON.stringify(raw).slice(1, -1).replaceAll("\\u001b", "ESC")
  if (json) {
    process.stdout.write(JSON.stringify({ ...report, profile: profile.id, size: { cols, rows }, window: r.window ?? null, da1: r.da1 ?? null, replies: raw, platform: process.platform }, null, 2) + "\n")
    return 0
  }
  const lines = [...terminalLines(report), `window: ${r.window ? `${r.window.w}×${r.window.h} px` : "CSI 14t not answered"} for ${cols}×${rows} cells; DA1 ${r.da1 ? r.da1.join(";") : "not answered"}`, `replies: ${escaped || "(none)"}`]
  process.stdout.write(lines.join("\n") + "\n")
  return 0
}

async function doctor(args: string[]): Promise<number> {
  if (args.includes("--terminal")) return doctorTerminal(args.includes("--json"))
  const { cookieHeader } = await import("./auth.ts")
  const { checks, passes } = await import("./doctor.ts")
  const { detectTier } = await import("./tier.ts")
  const { YTMusic } = await import("./ytmusic.ts")
  // A first run fetches mpv, yt-dlp and ffmpeg here (the checks then see them).
  const deps = await import("./deps.ts")
  const ensured = await deps.ensureTools(deps.TOOLS, { progress: args.includes("--json") ? undefined : deps.progressPrinter(process.stdout) })
  if (!args.includes("--json")) deps.reportMissing(ensured, process.stdout)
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
  const findings = [...repair.orphans(), ...repair.daemonFindings(), ...repair.depsFindings(ensured.missing)]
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
    // QA r3 first run M10: Ctrl+D (or Ctrl+C) at the prompt is "no", not a stack trace.
    let answer = ""
    try {
      answer = await rl.question(`${q} [y/N] `)
    } catch {
      process.stdout.write("\n")
    } finally {
      rl.close()
    }
    return /^y(es)?$|^s(i|í)?$/i.test(answer.trim())
  }
  const repairAll = async (): Promise<void> => {
    for (const f of findings) {
      if (!args.includes("--json")) process.stdout.write(`!!  ${f.text} — ${f.fix}\n`)
      // A system package (sudo) is always asked first, --fix or not.
      if (!f.apply || !((fix && !f.confirm) || (await ask(`    ${f.fix}?`)))) continue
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

/**
 * `ytm help <command>` for the commands outside the action registry (QA r3 first run M8: they
 * printed the whole usage again, exit 2 for some).
 */
const OWN_HELP: Record<string, string> = {
  doctor: `Usage: ytm doctor [--fix] [--json] [--refresh]

  Checks what ytm needs (node, mpv, yt-dlp, ffmpeg), the account and its tier, the terminal; finds
  what a stopped daemon left (sockets, pidfiles, a stray mpv still playing) and offers to repair it.

  --fix       repair without asking (installing a system package is still asked first)
  --json      the checks and findings as JSON (asks nothing)
  --refresh   check the account's tier again instead of the 24 h cache
`,
  login: `Usage: ytm login [--browser <browser>[:<profile>]] [--yes] [--json] | --window | --paste | --cookies <cookies.txt>

  Reuses the YouTube Music sign-in you already have in a browser. It lists the browser profiles
  with a YouTube sign-in, says what it will read, and reads only after you say yes: the
  youtube.com and google.com cookies of that profile (through yt-dlp), kept in
  ~/.config/ytm/cookies.txt (Windows: %APPDATA%\\ytm), mode 0600, sent only to YouTube.
  ytm logout deletes them.

  --browser   chrome, chrome:Default, chrome:"Personal" (the profile's directory or name),
              firefox, firefox:default-release, edge, brave, chromium, vivaldi, opera, safari
  --yes       don't ask (the user already said yes)
  --json      asks nothing: without --browser, the profiles as JSON (exit 2); with --browser
              and --yes, signs in and prints the result as JSON
  --window    a browser window on a new, empty profile of ytm's: sign in there and close it;
              your own profiles aren't read
  --paste     paste a cookies.txt (headless machines)
  --cookies   a cookies.txt file

  On Windows, Chrome and Edge lock their cookies (app-bound encryption, which yt-dlp can't read):
  use Firefox, --window, or a cookies.txt.
`,
  logout: `Usage: ytm logout

  Signs out: deletes the saved cookies.
`,
  deps: `Usage: ytm deps [update] [--json]

  Where mpv, yt-dlp and ffmpeg come from (the system's copy or ytm's own). update re-verifies
  ytm's copies, repairs a changed one and drops old versions.
`,
  daemon: `Usage: ytm daemon [--detach]

  The player daemon (every command starts it when needed). --detach starts it in the background.
`,
  mcp: `Usage: ytm mcp

  An MCP server on stdio: one tool per action (ytm_<action>), called as an agent; the daemon
  enforces what agents may do (README › Agents).
`,
  agent: `Usage: ytm agent install|uninstall

  install: the ytm-dj skill for Claude Code (~/.claude/skills) and the MCP server (claude mcp add).
  uninstall: removes both.
`,
  fonts: `Usage: ytm fonts install

  Installs the Nerd Font symbols ytm's icons use, and sets icons = nerd.
`,
  dev: `Usage: ytm dev components [--print] [--cols N] | dev keycaps | dev arcade-digits

  components: the component gallery (DESIGN.md §6), every component in every state.
  keycaps: how this terminal draws the hint bar's keycaps (in a terminal).
  arcade-digits: Arcade's score digits 0-9 in each look (in a terminal).
`,
  help: `Usage: ytm help [<command>]

  Without a command: every command. With one: its usage and flags (also: ytm <command> --help).
`,
  keys: `Usage: ytm keys [--json] | keys --debug

  The player's keys, action by action. --debug (in a terminal): what the terminal sends for each
  key and how ytm reads it (a keyboard layout's Option characters on macOS); Ctrl+C ends it.
`,
  arcade: `Usage: ytm arcade calibrate

  Arcade's audio offset: tap along to a click; the offset is saved for every round.
`,
  version: `Usage: ytm --version

  Prints ytm's version.
`,
}

const USAGE = `Usage:
  ytm                         open the player
  ytm login [--browser <browser>[:<profile>]] [--yes] [--json] | --window | --paste | --cookies <file>
  ytm logout | doctor [--fix] [--json]
  ytm deps [update]           where mpv, yt-dlp and ffmpeg come from; update re-verifies ytm's copies
  ytm now | search "<q>" | play ["<q>"|--id <videoId>|--playlist <id|name>] [--next|--queue] | shuffle-play <id|name>
  ytm queue [list|add "<q>"|next "<q>"|rm <n>|mv <n> <to>|jump <n>|clear] | undo [--agent-change]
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
  ytm fonts install | keys --debug | dev components [--print] | dev keycaps
  ytm doctor --terminal       what ytm detects about this terminal (profile, cell px, images)
  ytm daemon [--detach] | mcp | agent install|uninstall | --version
  Every command: --json prints raw results; --agent calls as an agent (with --user-asked when the
  user asked, --reason "..." to say why). YTM_DEMO=1 shows a made-up library (no sign-in).
  ytm help <command> (or ytm <command> --help): its flags. ytm doctor --fix repairs what it can.
`

async function main(): Promise<number> {
  const [command, ...rest] = process.argv.slice(2)
  // Every command speaks the language saved in Settings, else YTM_LANG, else the system's (§12).
  setLang(pickLang(savedLang()))
  // `ytm help <cmd>` and `ytm <cmd> --help`: the command's usage at once, no daemon (an agent
  // waited a minute for `ytm help play`).
  const wantsHelp = (command === "help" && rest.length > 0) || (command !== undefined && command !== "help" && (rest.includes("--help") || rest.includes("-h")))
  if (wantsHelp) {
    const words = command === "help" ? rest : [command!, ...rest.filter((w) => w !== "--help" && w !== "-h")]
    const { helpFor } = await import("./cli.ts")
    const text = helpFor(words, OWN_HELP)
    if (text) {
      process.stdout.write(text)
      return 0
    }
    process.stdout.write(USAGE)
    return 2
  }
  // macOS: Homebrew's bin for mpv, ffmpeg and yt-dlp, and for the daemon this process may start.
  const { childPath } = await import("./doctor.ts")
  const path = childPath()
  if (path !== undefined) process.env.PATH = path
  // A sign-in window's profile a crash or Windows left behind holds a Google session: gone at the
  // next start of the player, login or doctor (red-team H4, N5: one another ytm uses stays).
  if (command === undefined || command === "login" || command === "doctor") {
    try {
      await (await import("./login/window.ts")).sweepWindowProfiles()
      // …and the private temp dirs a killed sign-in left (a SIGKILL skips every exit hook).
      await (await import("./login/temp.ts")).sweepPrivateTemps()
      // …and the owner sockets of ytm processes a SIGKILL ended (C3).
      await (await import("./login/owner.ts")).sweepOwnerSockets()
    } catch {
      // Best effort.
    }
  }
  switch (command) {
    case undefined: {
      ;(await import("./launch.ts")).capTui()
      await toolsBeforeScreen()
      const { start } = await import("./tui/app.ts")
      return start()
    }
    case "arcade": {
      // `ytm arcade` in a terminal: the player with Arcade on; `calibrate` taps to a click;
      // `scores` and the rest (and no terminal) go through the registry.
      if (rest[0] === "calibrate" && rest.length === 1) return (await import("./arcade/calibrate.ts")).calibrate()
      if (!rest.length && process.stdin.isTTY && process.stdout.isTTY) {
        ;(await import("./launch.ts")).capTui()
        await toolsBeforeScreen()
        const { start } = await import("./tui/app.ts")
        return start({ arcade: true })
      }
      const { runCommand } = await import("./cli.ts")
      return runCommand([command, ...rest])
    }
    case "login":
      return login(rest)
    case "logout": {
      // The cookies, where they came from, their copies, any sign-in window's profile (H4)…
      await (await import("./auth.ts")).signOut()
      // …and the running daemon forgets the session it holds in memory.
      try {
        const { Client } = await import("./client.ts")
        const c = await Client.connect(false)
        await c.call("auth.reload").catch(() => undefined)
        c.close()
      } catch {
        // No daemon running. One a SIGKILL ended may have left its mpv playing (macOS, Windows:
        // no parent-death signal there) with a cookie copy in the runtime dir: stopped, and every
        // per-run copy deleted (red-team P3).
        const { stopStrayMpv } = await import("./repair.ts")
        await stopStrayMpv().catch(() => [])
        ;(await import("./config.ts")).sweepRunCookies((await import("./paths.ts")).runtimeDir())
      }
      process.stdout.write("Signed out: the cookies ytm kept are deleted.\n")
      return 0
    }
    case "doctor":
      return doctor(rest)
    case "deps":
      return deps(rest)
    case "daemon": {
      const { runDaemon } = await import("./daemon.ts")
      const { startDetached } = await import("./launch.ts")
      if (rest.includes("--detach")) {
        await startDetached()
        return 0
      }
      // Run by hand (startDetached already did this): the tools first, progress on stderr.
      await (await import("./deps.ts")).prepareTools(process.stderr)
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
      if (rest[0] === "keycaps") {
        if (!process.stdout.isTTY) {
          process.stderr.write("Usage: ytm dev keycaps (in a terminal)\n")
          return 2
        }
        const { start } = await import("./tui/app.ts")
        return start({ devKeycaps: true })
      }
      if (rest[0] === "arcade-digits") {
        if (!process.stdout.isTTY) {
          process.stderr.write("Usage: ytm dev arcade-digits (in a terminal)\n")
          return 2
        }
        const { start } = await import("./tui/app.ts")
        return start({ devDigits: true })
      }
      if (rest[0] === "login-cli") {
        // The spec's sheet (docs/qa-round/login-picker.md §3): `ytm login`'s output for made-up computers.
        const { devLoginCli, DEV_LOGIN_CLI } = await import("./login/fixtures.ts")
        const text = devLoginCli(rest[1] ?? "", !!process.stdout.isTTY && !process.env.NO_COLOR)
        if (!text) {
          process.stderr.write(`Usage: ytm dev login-cli ${DEV_LOGIN_CLI.join("|")}\n`)
          return 2
        }
        process.stdout.write(text)
        return 0
      }
      if (rest[0] !== "components") {
        process.stderr.write("Usage: ytm dev components [--print] [--cols N] | dev keycaps | dev arcade-digits\n")
        return 2
      }
      const { loadUi } = await import("./ui/settings.ts")
      const { DEFAULT_ACCENT } = await import("./ui/tokens.ts")
      const { runGallery } = await import("./ui/gallery.ts")
      const ui = loadUi()
      return runGallery(rest.slice(1), { bg: ui.bg, accent: ui.accent === "album" ? DEFAULT_ACCENT : ui.accent, icons: ui.icons === "nerd" ? "nerd" : "unicode" })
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
      // QA r3 first run M7: `ytm keys` (no --debug) is the registry's key table, in or out of a terminal.
      if (rest[0] !== "--debug") {
        const { runCommand } = await import("./cli.ts")
        return runCommand([command, ...rest])
      }
      if (!process.stdin.isTTY) {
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
