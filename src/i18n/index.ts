/**
 * Every user-facing string, by id (DESIGN.md §12). `t(id, { n: 3 })` fills `{n}`. The language is
 * automatic (`pickLang`): the one saved in Settings, then `YTM_LANG`, then the system's locale,
 * then English. These tables are the only place other languages live.
 */
import { en, type StringId } from "./en.ts"
import { es } from "./es.ts"

export type Lang = "es" | "en"
export type { StringId }
export const LANGS: Lang[] = ["es", "en"]
export const isLang = (s: unknown): s is Lang => s === "es" || s === "en"

const TABLES: Record<Lang, Record<StringId, string>> = { es, en }

/** The locale ICU sees: Windows', and a macOS app's started without LANG. */
function intlLocale(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale
  } catch {
    return ""
  }
}

/**
 * The system locale's language: LC_ALL, then LC_MESSAGES, then LANG (the first one set wins, as
 * in POSIX), else Intl's locale. Spanish only when that locale is Spanish (`es`, `es_ES.UTF-8`,
 * `es-419`); C, POSIX and everything else are English.
 */
export function localeLang(env: NodeJS.ProcessEnv = process.env, intl: string = intlLocale()): Lang {
  const tag = env.LC_ALL || env.LC_MESSAGES || env.LANG || intl
  return /^es(?:[-_.@]|$)/i.test(tag) ? "es" : "en"
}

/** The language, in order: saved in Settings (state.json ui.lang), YTM_LANG, the system locale, English. */
export function pickLang(saved: unknown, env: NodeJS.ProcessEnv = process.env, intl?: string): Lang {
  if (isLang(saved)) return saved
  if (isLang(env.YTM_LANG)) return env.YTM_LANG
  return localeLang(env, intl)
}

// Until main() reads the saved setting (applySavedLang): YTM_LANG, then the locale.
let current: Lang = pickLang(undefined)

export function setLang(lang: Lang): void {
  current = lang
}

export function getLang(): Lang {
  return current
}


/** The string for `id` in the current language, with `{name}` placeholders filled. */
export function t(id: StringId, vars?: Record<string, string | number>): string {
  const s = TABLES[current][id] ?? en[id] ?? id
  if (!vars) return s
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m))
}

/** Whether `id` is a known string id (for ids built at run time). */
export const hasString = (id: string): id is StringId => id in en

/** `Dom, 06 Dic 12:34` / `Sun, Dec 06 12:34` (§12). */
export function longDate(d: Date): string {
  return t("date.long", {
    day: t(`day.${d.getDay()}` as StringId),
    month: t(`month.${d.getMonth()}` as StringId),
    dd: String(d.getDate()).padStart(2, "0"),
    time: shortTime(d),
  })
}

/** `12:34`. */
export const shortTime = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`

/** `m:ss`, or `h:mm:ss` from an hour (§4). */
export function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds || 0))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`
}
