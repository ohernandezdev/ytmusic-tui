/**
 * The sign-in picker in the player (docs/qa-round/login-picker.md §2): its keys, and the work
 * behind each step (detection, the read after the yes, the sign-in window, a cookies.txt). The
 * screen draws `view()`; src/tui/app.ts opens it (Ctrl+L, the signed-out badge, Settings › Account).
 */
import type { ChildProcess } from "node:child_process"
import type { Key } from "tui"
import { t } from "../i18n/index.ts"
import type { LoginView } from "../ui/components/login.ts"
import type { OnHit } from "../ui/components/core.ts"
import { BROWSER_LABEL, type Candidate, CHROMIUM_FAMILY, findCandidate, lastUsedOf, osPromptLine, pickable, sourceLabel } from "./model.ts"
import { type LoginState, loginView, shownCandidates } from "./view.ts"

export interface LoginDone {
  name: string
  tier: "premium" | "free" | null
  /** `Chrome · Personal`, as the toast says it. */
  source: string
}

export interface PickerDeps {
  redraw: () => void
  done: (r: LoginDone) => void
  close: () => void
  /** Tests: made-up profiles. */
  detect?: () => Promise<Candidate[]>
}

type ListState = Extract<LoginState, { phase: "list" }>

const TIER: Record<string, string> = { premium: "Premium", free: "Free" }

export class LoginPicker {
  state: LoginState = { phase: "detecting" }
  private list: ListState | null = null
  private child: ChildProcess | null = null
  private profileDir = ""
  private windowExe: { browser: Candidate["browser"]; exe: string } | null = null
  private closed = false

  private deps: PickerDeps

  constructor(deps: PickerDeps) {
    this.deps = deps
  }

  /** Opens on the list; `reimport`: the profile signed in from last time, straight to its confirm step. */
  async open(reimport?: { browser: string; profile: string }): Promise<void> {
    this.state = { phase: "detecting" }
    this.deps.redraw()
    const { detectCandidates } = await import("./detect.ts")
    const { windowBrowser } = await import("./window.ts")
    const candidates = await (this.deps.detect ?? (() => detectCandidates()))()
    if (this.closed) return
    this.windowExe = windowBrowser(lastUsedOf(candidates)?.browser)
    this.list = { phase: "list", candidates, query: "", searchFocused: false, selected: 0, top: 0, windowBrowser: this.windowExe ? BROWSER_LABEL[this.windowExe.browser] : "" }
    this.state = this.list
    this.select(0, 1)
    const again = reimport ? findCandidate(candidates, `${reimport.browser}:${reimport.profile}`) : undefined
    if (again && pickable(again)) await this.confirm(again)
    this.deps.redraw()
  }

  /** Closing: a window still open goes with it, and its profile. */
  dispose(): void {
    this.closed = true
    this.stopWindow()
  }

  view(now: number): LoginView {
    const v = loginView(this.state, now)
    const b = v.body
    if (b.kind === "list") {
      b.rows.forEach((r, i) => (r.on = this.hit(() => this.choose(i))))
      b.fixed.forEach((f, i) => (f.on = this.hit(() => this.choose(b.rows.length + i))))
    } else if (b.kind === "text") b.onPill = (i) => this.hit(() => this.pill(i))
    return v
  }

  /** Runs a step's work: whatever it throws shows in the picker, never takes the player down. */
  private safe(p: Promise<unknown>): void {
    p.catch((error) => {
      if (this.closed) return
      this.state = { phase: "failed", message: (error as Error).message }
      this.deps.redraw()
    })
  }

  private hit(fn: () => void): OnHit {
    return (_x, _y, phase) => {
      if (phase === "down") {
        fn()
        this.deps.redraw()
      }
    }
  }

  // ── Keys ───────────────────────────────────────────────────────────────────────────────────

  /** Every key while it's open. */
  keys(key: Key): boolean {
    const s = this.state
    const esc = key.name === "escape" || (key.ctrl && key.name === "char" && key.text.toLowerCase() === "c")
    if (s.phase === "detecting") {
      if (esc) this.deps.close()
    } else if (s.phase === "list") this.listKeys(s, key, esc)
    else if (s.phase === "file") {
      if (esc) this.back()
      else if (key.name === "backspace") s.value = s.value.slice(0, -1)
      else if (key.name === "paste") s.value += key.text.trim()
      else if (key.name === "enter" && key.alone) this.safe(this.fromFile(s.value.trim().replace(/^["']|["']$/g, "")))
      else if (key.name === "char" && !key.ctrl && !key.alt) s.value += key.text
    } else if (s.phase === "notSignedIn" || s.phase === "failed" || s.phase === "windowError") {
      if (esc || key.name === "enter") this.back()
    } else {
      // confirm, window, error: pills.
      const busy = (s.phase === "confirm" && s.reading) || (s.phase === "window" && s.waiting)
      const count = busy ? 1 : 2
      if (esc) {
        if (s.phase === "window" && s.waiting) this.stopWindow()
        if (!(s.phase === "confirm" && s.reading)) this.back()
      } else if (!busy && (key.name === "left" || key.name === "right" || key.name === "tab") && "focus" in s) s.focus = (s.focus + 1) % count
      // A press that acts needs a keystroke of its own (never a paste's newline).
      else if (key.name === "enter" && key.alone) this.pill(busy ? 0 : "focus" in s ? s.focus : 0)
    }
    this.deps.redraw()
    return true
  }

  private listKeys(s: ListState, key: Key, esc: boolean): void {
    const shown = shownCandidates(s)
    const search = s.candidates.length >= 6
    if (s.searchFocused) {
      if (esc) {
        if (s.query) s.query = ""
        else s.searchFocused = false
      } else if (key.name === "backspace") s.query = s.query.slice(0, -1)
      else if (key.name === "char" && !key.ctrl && !key.alt) s.query += key.text
      else if (key.name === "paste") s.query += key.text.replace(/\s+/g, " ")
      else if (key.name === "down" || key.name === "enter") s.searchFocused = false
      s.lastKey = performance.now()
      if (s.searchFocused) this.select(0, 1)
      else if (key.name === "enter" && key.alone && shown.length === 1 && pickable(shown[0]!)) this.choose(0)
      return
    }
    if (esc) {
      if (s.query) {
        s.query = ""
        this.select(0, 1)
      } else this.deps.close()
    } else if (key.name === "up" || (key.name === "char" && key.text === "k")) this.select(s.selected - 1, -1)
    else if (key.name === "down" || (key.name === "char" && key.text === "j")) this.select(s.selected + 1, 1)
    else if (key.name === "home") this.select(0, 1)
    else if (key.name === "end") this.select(this.count(s) - 1, -1)
    else if (key.name === "char" && key.text === "/" && search) {
      s.searchFocused = true
      s.lastKey = performance.now()
    } else if (key.name === "char" && key.text.toLowerCase() === "r" && !key.ctrl) this.safe(this.open())
    else if (key.name === "enter" && key.alone) this.choose(s.selected)
  }

  private count(s: ListState): number {
    return shownCandidates(s).length + (s.windowBrowser ? 2 : 1)
  }

  /** Moves to the next row that can be picked from `i` (rows not signed in or locked are skipped). */
  private select(i: number, dir: 1 | -1): void {
    const s = this.state
    if (s.phase !== "list") return
    const shown = shownCandidates(s)
    const n = this.count(s)
    for (let k = Math.max(0, Math.min(n - 1, i)); k >= 0 && k < n; k += dir) {
      if (k >= shown.length || pickable(shown[k]!)) {
        s.selected = k
        // The list scrolls (8 rows; 7 under the search field) to keep it in view.
        const visible = s.candidates.length >= 6 ? 7 : 8
        if (k < shown.length) s.top = Math.max(0, Math.min(s.top, k), k - visible + 1)
        return
      }
    }
  }

  private choose(i: number): void {
    const s = this.state
    if (s.phase !== "list") return
    const shown = shownCandidates(s)
    if (i < shown.length) {
      if (pickable(shown[i]!)) this.safe(this.confirm(shown[i]!))
      return
    }
    if (s.windowBrowser && i === shown.length) this.state = { phase: "window", browser: s.windowBrowser, focus: 0, waiting: false }
    else this.state = { phase: "file", value: "" }
  }

  private back(): void {
    this.state = this.list ?? { phase: "detecting" }
    if (!this.list) this.safe(this.open())
  }

  private async confirm(c: Candidate): Promise<void> {
    this.state = { phase: "confirm", candidate: c, osLine: osPromptLine(c), focus: 0, reading: false }
    if (process.platform === "linux" && CHROMIUM_FAMILY.has(c.browser)) {
      const { keyringLocked } = await import("./detect.ts")
      const locked = await keyringLocked()
      const s = this.state
      if (s.phase === "confirm" && s.candidate === c) s.osLine = osPromptLine(c, process.platform, locked)
      this.deps.redraw()
    }
  }

  private pill(i: number): void {
    const s = this.state
    if (s.phase === "confirm") {
      if (s.reading) return
      if (i === 0) this.safe(this.read(s.candidate))
      else this.back()
    } else if (s.phase === "window") {
      if (s.waiting) {
        this.stopWindow()
        this.back()
      } else if (i === 0) this.safe(this.openWindow())
      else this.back()
    } else if (s.phase === "error") {
      if (i === 0) this.safe(this.confirm(s.candidate).then(() => this.read(s.candidate)))
      else this.back()
    } else this.back()
  }

  // ── The work ───────────────────────────────────────────────────────────────────────────────

  /** The read the user said yes to: yt-dlp, then who it signs in. */
  private async read(c: Candidate): Promise<void> {
    const s = this.state
    if (s.phase !== "confirm") return
    s.reading = true
    this.deps.redraw()
    const auth = await import("../auth.ts")
    // Windows: the cookies must be the user's alone, or no read at all (N4).
    const acl = (await import("../config.ts")).aclProblem()
    if (acl) {
      this.state = { phase: "failed", message: acl }
      this.deps.redraw()
      return
    }
    try {
      const { ytdlpSource } = await import("./detect.ts")
      const src = await ytdlpSource(c)
      try {
        await auth.exportCookies(src.arg)
      } finally {
        src.done()
      }
      auth.saveSource({ kind: "browser", browser: c.browser, profile: c.profile, name: c.name })
    } catch (error) {
      if (!this.closed) this.state = { phase: "error", candidate: c, message: (error as Error).message, focus: 0 }
      this.deps.redraw()
      return
    }
    await this.finish(sourceLabel(c), () => (this.state = { phase: "notSignedIn", candidate: c }))
  }

  private async finish(source: string, notSignedIn: () => void): Promise<void> {
    const auth = await import("../auth.ts")
    const a = await auth.account()
    if (this.closed) return
    if (a.signedIn) this.deps.done({ name: a.name, tier: a.tier, source })
    else {
      auth.deleteCookies()
      notSignedIn()
      this.deps.redraw()
    }
  }

  private async fromFile(path: string): Promise<void> {
    if (!path) return
    const auth = await import("../auth.ts")
    try {
      auth.importCookies(path)
    } catch (error) {
      this.state = { phase: "error", candidate: { browser: "chrome", profile: "", name: "", dir: "", signedIn: null, readable: true, lastUsed: 0 }, message: (error as Error).message, focus: 1, file: true }
      this.deps.redraw()
      return
    }
    await this.finish(t("settings.fromFile"), () => (this.state = { phase: "notSignedIn", candidate: { browser: "chrome", profile: "", name: "", dir: "", signedIn: null, readable: true, lastUsed: 0 }, file: true }))
  }

  private async openWindow(): Promise<void> {
    try {
      await this.openWindowSteps()
    } catch (error) {
      // Nothing of the window may take the player down (QA: Windows held the profile's files).
      if (!this.closed) this.state = { phase: "windowError", browser: this.windowExe ? BROWSER_LABEL[this.windowExe.browser] : "", message: (error as Error).message }
      this.deps.redraw()
    }
  }

  private async openWindowSteps(): Promise<void> {
    const s = this.state
    if (s.phase !== "window" || !this.windowExe) return
    s.waiting = true
    this.deps.redraw()
    const w = this.windowExe
    const { newWindowProfile, openWindow, readWindowCookies } = await import("./window.ts")
    const auth = await import("../auth.ts")
    this.profileDir = await newWindowProfile(w)
    try {
      await openWindow(w, this.profileDir, { onSpawn: (c) => (this.child = c) })
      this.child = null
      if (this.closed || this.state.phase !== "window") return
      const text = await readWindowCookies(w.browser, this.profileDir)
      if (!/\t(SAPISID|__Secure-3PAPISID)\t/.test(text)) throw new Error(t("login.windowNoSignIn"))
      auth.saveCookieText(text, { kind: "window", browser: w.browser })
    } catch (error) {
      if (!this.closed && this.state.phase === "window") this.state = { phase: "windowError", browser: BROWSER_LABEL[w.browser], message: (error as Error).message }
      this.deps.redraw()
      return
    } finally {
      this.dropProfile()
    }
    await this.finish(t("login.fromWindow", { browser: BROWSER_LABEL[w.browser] }), () => (this.state = { phase: "windowError", browser: BROWSER_LABEL[w.browser], message: t("login.windowNoSignIn") }))
  }

  /** Cancel or close: the browser exits first, then its profile goes (red-team H5). */
  private stopWindow(): void {
    const child = this.child
    this.child = null
    const dir = this.profileDir
    this.profileDir = ""
    void import("./window.ts").then(async (w) => {
      if (child) await w.closeBrowser(child)
      w.dropWindowProfile(dir)
    })
  }

  private dropProfile(): void {
    const dir = this.profileDir
    this.profileDir = ""
    if (dir) void import("./window.ts").then((w) => w.dropWindowProfile(dir))
  }
}

/** The toast after a sign-in. */
export const doneToast = (r: LoginDone) => t("login.doneToast", { name: r.name, tier: r.tier ? TIER[r.tier]! : "?", source: r.source })
