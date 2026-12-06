/** UI strings in the user's language (Spanish or English, from LC_ALL / LC_MESSAGES / LANG). */
const STRINGS = {
  en: { "tier.premium": "Premium", "tier.free": "Free", "tier.signedOut": "Not signed in" },
  es: { "tier.premium": "Premium", "tier.free": "Free", "tier.signedOut": "Sin cuenta" },
} as const

export type StringKey = keyof (typeof STRINGS)["en"]

export function language(env: NodeJS.ProcessEnv = process.env): keyof typeof STRINGS {
  const locale = env.LC_ALL || env.LC_MESSAGES || env.LANG || ""
  return /^es([_.-]|$)/i.test(locale) ? "es" : "en"
}

export function t(key: StringKey): string {
  return STRINGS[language()][key]
}
