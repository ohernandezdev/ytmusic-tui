/**
 * `ytm login` in a plain terminal (docs/qa-round/login-picker.md §3): the browser profiles with a
 * YouTube sign-in, what reading one means, and the read only after a yes. `--json --browser … --yes`
 * is the one path that asks nothing (agents, only when the user asked to sign in).
 */
import { readFileSync } from "node:fs"
import { createInterface } from "node:readline/promises"
import { t } from "../i18n/index.ts"
import { BROWSER_LABEL, type Candidate, cliConfirm, cliList, findCandidate, lastUsedOf, pickable, sortCandidates, sourceLabel, safeSpec, yesNo, type BrowserId, BROWSER_ORDER, osPromptLine, CHROMIUM_FAMILY } from "./model.ts"

export interface Io {
  out: NodeJS.WritableStream
  err: NodeJS.WritableStream
  /** A line typed by the user, or null (Ctrl+D, Ctrl+C, no terminal). */
  ask: (question: string) => Promise<string | null>
  tty: boolean
  color: boolean
  /** The browser profiles (tests: made-up ones; never the real profiles from a test). */
  detect?: () => Promise<Candidate[]>
}

function terminalIo(): Io {
  const tty = !!process.stdin.isTTY && !!process.stdout.isTTY
  return {
    out: process.stdout,
    err: process.stderr,
    tty,
    color: tty && !process.env.NO_COLOR,
    ask: async (q) => {
      if (!tty) return null
      const rl = createInterface({ input: process.stdin, output: process.stdout })
      try {
        return await rl.question(q)
      } catch {
        process.stdout.write("\n")
        return null
      } finally {
        rl.close()
      }
    },
  }
}

const TIER: Record<string, string> = { premium: "Premium", free: "Free" }

/** `ytm login [--browser B[:P]] [--yes] [--json] | --window | --paste | --cookies <file>`; the exit code. */
export async function runLogin(args: string[], io: Io = terminalIo()): Promise<number> {
  const flag = (name: string) => (args.includes(name) ? (args[args.indexOf(name) + 1] ?? "") : undefined)
  const json = args.includes("--json")
  const yes = args.includes("--yes") || args.includes("-y")
  const say = (s = "") => void (json ? undefined : io.out.write(s + "\n"))
  const fail = (message: string, code = 1) => {
    if (json) io.out.write(JSON.stringify({ signedIn: false, error: message }) + "\n")
    else io.err.write(`Error: ${message}\n`)
    return code
  }
  const auth = await import("../auth.ts")

  /** Asks YouTube who signed in, and says it. */
  const finish = async (source: string, notSignedIn: string): Promise<number> => {
    const a = await auth.account()
    // Cookies that sign nobody in aren't kept (as in the player): signed out, as before.
    if (!a.signedIn) auth.deleteCookies()
    if (json) {
      io.out.write(JSON.stringify(a.signedIn ? { signedIn: true, name: a.name, tier: a.tier, source } : { signedIn: false, source, error: notSignedIn }) + "\n")
      return a.signedIn ? 0 : 1
    }
    if (!a.signedIn) {
      say(notSignedIn)
      return 1
    }
    say(t("login.done", { name: a.name, tier: a.tier ? TIER[a.tier]! : "?", source }))
    return 0
  }

  // A cookies.txt: a file, or pasted (headless machines).
  const file = flag("--cookies")
  if (file !== undefined) {
    if (!file) return fail("--cookies needs a file", 2)
    try {
      auth.importCookies(file)
    } catch (error) {
      return fail((error as Error).message)
    }
    return finish(t("login.cliFile"), t("login.noSignInFile"))
  }
  if (args.includes("--paste")) {
    if (!json) io.err.write(t("login.paste") + "\n")
    const text = readFileSync(0, "utf8")
    try {
      auth.saveCookieText(text, { kind: "file" })
    } catch (error) {
      return fail((error as Error).message)
    }
    return finish(t("login.cliFile"), t("login.noSignInFile"))
  }

  const { detectCandidates, keyringLocked } = await import("./detect.ts")
  say(t("login.detecting"))
  const all = await (io.detect ?? (() => detectCandidates()))()
  say()

  const ok = (answer: string | null, byDefault: boolean) => answer !== null && yesNo(answer, byDefault)

  const windowFlow = async (asked: boolean): Promise<number> => {
    const { windowBrowser } = await import("./window.ts")
    const w = windowBrowser(lastUsedOf(all)?.browser)
    if (!w) return fail(t("login.noWindowBrowser"))
    const label = BROWSER_LABEL[w.browser]
    if (!asked) {
      say(t("login.windowLead", { browser: label }))
      say(`• ${t("login.windowKeeps", { path: (await import("./model.ts")).cookiesShown() })}`)
      say(`• ${t("login.windowNotRead", { browser: label })}`)
      say()
      if (!yes && !ok(await io.ask(t("login.askWindowGo") + " "), true)) return 1
    }
    say(t("login.waiting"))
    const { closeBrowser, dropWindowProfile, newWindowProfile, openWindow, readWindowCookies } = await import("./window.ts")
    const { onShutdown } = await import("./temp.ts")
    const profile = await newWindowProfile(w)
    let child: import("node:child_process").ChildProcess | null = null
    // Ctrl-C: the browser closes first (it may still write the profile), then the profile goes (H5).
    const off = onShutdown(async () => {
      if (child) await closeBrowser(child)
      dropWindowProfile(profile)
    })
    try {
      await openWindow(w, profile, { onSpawn: (c) => (child = c) })
      const text = await readWindowCookies(w.browser, profile)
      if (!/\t(SAPISID|__Secure-3PAPISID)\t/.test(text)) return fail(t("login.windowNoSignIn"))
      auth.saveCookieText(text, { kind: "window", browser: w.browser })
    } catch (error) {
      return fail((error as Error).message)
    } finally {
      off()
      dropWindowProfile(profile)
    }
    return finish(t("login.fromWindow", { browser: label }), t("login.windowNoSignIn"))
  }
  if (args.includes("--window")) return windowFlow(false)

  /** The confirm step, then the read through yt-dlp. */
  const readFrom = async (c: Candidate): Promise<number> => {
    // Windows: the cookies must be the user's alone, or no read at all (N4).
    const { aclProblem } = await import("../config.ts")
    const acl = aclProblem()
    if (acl) return fail(`signing in is off: ${acl}`)
    if (!c.readable) return fail(t("login.notReadable", { source: sourceLabel(c), why: t("login.lockedOneCli", { browser: BROWSER_LABEL[c.browser] }) }))
    const osLine = osPromptLine(c, process.platform, process.platform === "linux" && CHROMIUM_FAMILY.has(c.browser) ? await keyringLocked() : false)
    if (!json) for (const l of cliConfirm(c, { color: io.color, osLine })) say(l)
    if (!yes) {
      if (json) return fail(t("login.needsYes"), 2)
      say()
      if (!ok(await io.ask(t("login.ask") + " "), true)) {
        say(t("login.notNow"))
        if (ok(await io.ask(t("login.askWindow") + " "), false)) return windowFlow(true)
        return 1
      }
    }
    say(t("login.reading", { source: sourceLabel(c) }))
    try {
      await (await import("../deps.ts")).prepareTools(json ? process.stderr : (io.out as NodeJS.WriteStream), ["yt-dlp"])
      const { ytdlpSource } = await import("./detect.ts")
      const src = await ytdlpSource(c)
      try {
        await auth.exportCookies(src.arg)
      } finally {
        src.done()
      }
      auth.saveSource({ kind: "browser", browser: c.browser, profile: c.profile, name: c.name })
    } catch (error) {
      return fail((error as Error).message)
    }
    return finish(sourceLabel(c), t("login.noSignInCli", { source: sourceLabel(c) }))
  }

  const spec = flag("--browser")
  if (spec !== undefined) {
    if (!spec) return fail("--browser needs a browser (chrome, chrome:Default, firefox…)", 2)
    const at = spec.indexOf(":")
    const browser = (at < 0 ? spec : spec.slice(0, at)).toLowerCase() as BrowserId
    if (!BROWSER_ORDER.includes(browser)) return fail(t("login.unknownBrowser", { browser: spec }), 2)
    // Only a profile detection found (red-team H3): yt-dlp never gets a real profile to read whole.
    const c = browser === "safari" && process.platform === "darwin" ? (findCandidate(all, spec) ?? { browser, profile: "", name: "", dir: "", signedIn: null, readable: true, lastUsed: 0 }) : findCandidate(all, spec)
    if (!c) return fail(t("login.notFound", { spec }), 2)
    // Known to hold no YouTube sign-in: nothing to read.
    if (c.signedIn === false) return fail(t("login.signedOutOneCli", { source: sourceLabel(c) }))
    return readFrom(c)
  }

  // No --browser: the list (or the JSON of it).
  const sorted = sortCandidates(all)
  const usable = sorted.filter(pickable)
  if (json) {
    const last = lastUsedOf(all)
    io.out.write(
      JSON.stringify({
        candidates: sorted.map((c) => ({ browser: c.browser, profile: c.profile, id: safeSpec(c), name: c.name, label: sourceLabel(c), signedIn: c.signedIn, readable: c.readable, lastUsed: c === last })),
        next: usable[0] ? `ytm login --json --browser ${safeSpec(usable[0])} --yes` : "ytm login --window",
      }) + "\n",
    )
    return 2
  }
  const { windowBrowser } = await import("./window.ts")
  const hasWindow = !!windowBrowser(lastUsedOf(all)?.browser)
  if (!usable.length && !sorted.length) {
    say(t("login.empty"))
    if (!io.tty) return 2
    if (hasWindow && ok(await io.ask(t("login.askWindowNone") + " "), true)) return windowFlow(true)
    return 1
  }
  if (usable.length === 1 && sorted.length === 1) return readFrom(usable[0]!)
  const list = cliList(all, { color: io.color, window: hasWindow })
  for (const l of list.lines) say(l)
  say()
  if (!io.tty) {
    say(t("login.pickHint"))
    return 2
  }
  for (;;) {
    const answer = await io.ask(t("login.which", { n: list.defaultChoice }) + " ")
    if (answer === null) return 1
    const n = answer.trim() ? Number(answer.trim()) : list.defaultChoice
    const choice = Number.isInteger(n) ? list.choices[n - 1] : undefined
    if (!choice) continue
    say()
    if (choice.kind === "window") return windowFlow(false)
    if (choice.kind === "file") {
      const path = await io.ask(t("login.filePath") + ": ")
      if (!path) return 1
      return runLogin(["--cookies", path.trim().replace(/^["']|["']$/g, "")], io)
    }
    return readFrom(choice.candidate)
  }
}

