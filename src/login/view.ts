/**
 * The TUI picker's state and the view it draws as (docs/qa-round/login-picker.md §2): what the
 * screen hands src/ui/components/login.ts, in the UI's language.
 */
import { t } from "../i18n/index.ts"
import type { LoginSource } from "./source.ts"
import type { LoginRow, LoginView } from "../ui/components/login.ts"
import { BROWSER_COLOR, BROWSER_LABEL, type Candidate, confirmBullets, cookiesShown, type PathOf, filterCandidates, lastUsedOf, listWarnings, pickable, sortCandidates, sourceLabel, sourceLong } from "./model.ts"

/** The search field shows from this many profiles on. */
export const SEARCH_FROM = 6

export type LoginState =
  | { phase: "detecting" }
  | {
      phase: "list"
      candidates: Candidate[]
      query: string
      searchFocused: boolean
      /** Index over the shown rows, then the fixed entries. */
      selected: number
      top: number
      /** The browser the sign-in window opens ("" when there's none: Windows without Firefox). */
      windowBrowser: string
      lastKey?: number
    }
  | { phase: "confirm"; candidate: Candidate; osLine: string; focus: number; reading: boolean; of?: PathOf }
  | { phase: "window"; browser: string; focus: number; waiting: boolean; of?: PathOf }
  | { phase: "notSignedIn"; candidate: Candidate; file?: boolean }
  | { phase: "error"; candidate: Candidate; message: string; focus: number; file?: boolean }
  /** From file…: the path to a cookies.txt. */
  | { phase: "file"; value: string }
  /** The sign-in window closed without a sign-in, or failed. */
  | { phase: "windowError"; browser: string; message: string }
  /** Anything else that went wrong (never a crash of the player). */
  | { phase: "failed"; message: string }

/** The rows the list shows now: sorted, then filtered by the search. */
export function shownCandidates(s: Extract<LoginState, { phase: "list" }>): Candidate[] {
  return filterCandidates(sortCandidates(s.candidates), s.query)
}

function row(c: Candidate, last: Candidate | undefined): LoginRow {
  const tag = c.busy ? t("login.busy") : c === last ? t("login.lastUsed") : !c.readable ? t("login.locked") : c.signedIn === false ? t("login.notSignedIn") : undefined
  return {
    dot: BROWSER_COLOR[c.browser],
    browser: BROWSER_LABEL[c.browser],
    profile: c.name || c.profile,
    tag,
    tagTone: c.busy ? "muted" : c === last ? "accent" : !c.readable ? "warn" : "muted",
    disabled: !pickable(c),
  }
}

export function loginView(s: LoginState, now: number): LoginView {
  const title = t("login.title")
  switch (s.phase) {
    case "detecting":
      return { title, body: { kind: "busy", text: t("login.detecting"), spin: now } }
    case "list": {
      const shown = shownCandidates(s)
      const last = lastUsedOf(s.candidates)
      const search = s.candidates.length >= SEARCH_FROM
      const fixed = [...(s.windowBrowser ? [{ icon: "+", label: t("login.window") }] : []), { icon: "≡", label: t("login.file") }]
      return {
        title,
        body: {
          kind: "list",
          search: search ? { value: s.query, placeholder: t("login.search"), focused: s.searchFocused, lastKey: s.lastKey } : undefined,
          rows: shown.map((c) => row(c, last)),
          slots: s.candidates.length,
          empty: s.candidates.length === 0 ? [t("login.empty"), t("login.emptyHelp")] : shown.length === 0 ? [t("login.noMatches")] : undefined,
          fixed,
          selected: s.selected,
          top: s.top,
          notes: [{ text: t("login.note"), tone: "muted" as const }, ...listWarnings(shown).map((text) => ({ text, tone: "warn" as const }))],
          keys: [
            // With the search field there's no room for ↑↓ (60 columns, Spanish included): arrows go without saying.
            ...(search ? [] : [{ key: "↑↓", desc: t("login.key.move"), drop: 2 }]),
            { key: t("key.enter"), desc: t("login.key.choose") },
            ...(search ? [{ key: "/", desc: t("login.key.search"), drop: 1 }] : []),
            // R stays: the note under the list says "press R".
            { key: "R", desc: t("login.key.rescan") },
            { key: t("key.esc"), desc: t("login.key.close") },
          ],
        },
      }
    }
    case "confirm": {
      const source = sourceLong(s.candidate)
      return {
        title,
        body: {
          kind: "text",
          lead: { text: t("login.lead", { source }), strong: source },
          bullets: confirmBullets(true, s.of, s.candidate.browser, !!s.candidate.busy),
          os: s.osLine || undefined,
          pills: [t("login.use"), t("login.back")],
          focus: s.focus,
          busy: s.reading ? t("login.reading", { source: sourceLabel(s.candidate) }) : undefined,
          spin: now,
        },
      }
    }
    case "window":
      return {
        title,
        body: {
          kind: "text",
          lead: { text: t("login.windowLead", { browser: s.browser }) },
          bullets: [t("login.windowKeeps", { path: cookiesShown(s.of) }), t("login.windowNotRead", { browser: s.browser })],
          pills: [t("login.openWindow"), t("login.back")],
          focus: s.focus,
          busy: s.waiting ? t("login.waiting") : undefined,
          busyPills: [t("login.cancel")],
          spin: now,
        },
      }
    case "notSignedIn":
      return {
        title,
        body: s.file
          ? { kind: "text", heading: { text: t("login.noSignInFile"), tone: "warn" }, pills: [t("login.back")], focus: 0 }
          : { kind: "text", heading: { text: t("login.noSignIn", { source: sourceLabel(s.candidate) }), tone: "warn" }, paras: [t("login.noSignInHelp")], pills: [t("login.back")], focus: 0 },
      }
    case "error":
      return {
        title,
        body: s.file
          ? { kind: "text", heading: { text: t("login.fileError"), tone: "error" }, paras: [s.message], pills: [t("login.back")], focus: 0 }
          : {
              kind: "text",
              heading: { text: t("login.error", { browser: BROWSER_LABEL[s.candidate.browser] }), tone: "error" },
              paras: [s.message],
              pills: [t("login.retry"), t("login.back")],
              focus: s.focus,
            },
      }
    case "file":
      return {
        title: t("login.fileTitle"),
        body: {
          kind: "prompt",
          value: s.value,
          placeholder: t("login.filePath"),
          keys: [
            { key: t("key.enter"), desc: t("login.key.choose") },
            { key: t("key.esc"), desc: t("login.back") },
          ],
        },
      }
    case "failed":
      return { title, body: { kind: "text", heading: { text: t("login.failed"), tone: "error" }, paras: [s.message], pills: [t("login.back")], focus: 0 } }
    case "windowError":
      return { title, body: { kind: "text", heading: { text: t("login.windowFailed", { browser: s.browser }), tone: "warn" }, paras: [s.message], pills: [t("login.back")], focus: 0 } }
  }
}

/** Settings › Account's "From …" line for the saved sign-in's source, or null. */
export function accountFrom(src: LoginSource | null): string | null {
  if (!src) return null
  if (src.kind === "file") return t("settings.fromFile")
  if (src.kind === "window") return t("settings.fromWindow")
  const label = BROWSER_LABEL[src.browser as Candidate["browser"]] ?? src.browser
  return t("settings.from", { source: src.name || src.profile ? `${label} · ${src.name || src.profile}` : label })
}
