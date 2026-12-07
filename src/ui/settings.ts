/**
 * UI settings (DESIGN.md §3.1, §7, §9.1, §12), kept under `ui` in state.json: background, accent
 * (a hex or "album"), language, icon set, image engine, visualizer, and per-size-class panels (§8.8).
 * `ytm config set <key> <value>` writes them; the TUI reads them at start and on change.
 */
import { FRAME_SETTINGS, type FrameSetting } from "./terminal.ts"
import { readFileSync, writeFileSync } from "node:fs"
import { isLang, type Lang, setLang } from "../i18n/index.ts"
import { ensureConfigDir, statePath, stateWritable } from "../config.ts"
import type { IconSet } from "./components/core.ts"
import { ACCENT_PRESETS, BG_PRESETS, DEFAULT_ACCENT, MIDNIGHT, parseHex } from "./tokens.ts"

export type ImageSetting = "auto" | "kitty" | "sixel" | "iterm" | "octant" | "sextant" | "half" | "off"
export const IMAGE_SETTINGS: ImageSetting[] = ["auto", "kitty", "sixel", "iterm", "octant", "sextant", "half", "off"]

export interface UiSettings {
  bg: number
  /** A hex, or "album" (§9.4). */
  accent: number | "album"
  lang: Lang
  /** auto (the default): Nerd glyphs when the Mono symbols font is there, else the Unicode set. */
  icons: IconSet | "auto"
  images: ImageSetting
  /** 0 Terrain, 1 Spectrum, 2 Waves, 3 Scope. */
  viz: number
  /** Bordes: the terminal profile's choice (auto), or light, heavy, pixel. */
  frames: FrameSetting
  /** Panel visibility per size class (§8.8): class → panel → shown. */
  panels: Record<string, Record<string, boolean>>
}

export const UI_DEFAULTS: UiSettings = { bg: MIDNIGHT, accent: DEFAULT_ACCENT, lang: "es", icons: "auto", images: "auto", viz: 0, frames: "auto", panels: {} }

function readUi(): Record<string, unknown> {
  try {
    const raw = JSON.parse(readFileSync(statePath(), "utf8")) as { ui?: Record<string, unknown> }
    return raw.ui ?? {}
  } catch {
    return {}
  }
}

/** A background or accent by preset id or hex. */
export function colorOf(v: unknown, kind: "bg" | "accent"): number | "album" | null {
  if (typeof v === "number" && v >= 0 && v <= 0xffffff) return v
  if (typeof v !== "string") return null
  if (kind === "accent" && v === "album") return "album"
  const preset = (kind === "bg" ? BG_PRESETS : ACCENT_PRESETS).find((p) => p.id.toLowerCase() === v.toLowerCase())
  return preset ? preset.hex : parseHex(v)
}

export function loadUi(): UiSettings {
  const ui = readUi()
  const bg = colorOf(ui.bg, "bg")
  const accent = colorOf(ui.accent, "accent")
  const envLang = process.env.YTM_LANG
  const lang = isLang(envLang) ? envLang : isLang(ui.lang) ? ui.lang : UI_DEFAULTS.lang
  const s: UiSettings = {
    bg: typeof bg === "number" ? bg : UI_DEFAULTS.bg,
    accent: accent ?? UI_DEFAULTS.accent,
    lang,
    // v1.4: `auto` is the default; configs from before it (no iconsV) move to it once.
    icons: ui.iconsV !== 2 ? "auto" : ui.icons === "nerd" || ui.icons === "unicode" ? ui.icons : "auto",
    images: IMAGE_SETTINGS.includes(ui.images as ImageSetting) ? (ui.images as ImageSetting) : "auto",
    viz: typeof ui.viz === "number" && ui.viz >= 0 && ui.viz < VIZ_NAMES.length ? Math.floor(ui.viz) : 0,
    frames: FRAME_SETTINGS.includes(ui.frames as FrameSetting) ? (ui.frames as FrameSetting) : "auto",
    panels: typeof ui.panels === "object" && ui.panels ? (ui.panels as UiSettings["panels"]) : {},
  }
  setLang(s.lang)
  return s
}

/** Merges `patch` into state.json's `ui` (never in tests: YTM_VOLUME makes state.json read-only). */
export function saveUi(patch: Partial<UiSettings>): void {
  if (!stateWritable()) return
  try {
    ensureConfigDir()
    let raw: Record<string, unknown> = {}
    try {
      raw = JSON.parse(readFileSync(statePath(), "utf8")) as Record<string, unknown>
    } catch {
      // A fresh file.
    }
    raw.ui = { ...((raw.ui as object) ?? {}), ...patch }
    writeFileSync(statePath(), JSON.stringify(raw) + "\n")
  } catch {
    // Best effort.
  }
}

export const SETTING_KEYS = ["lang", "bg", "accent", "icons", "images", "viz", "frames"] as const
export const VIZ_NAMES = ["terrain", "spectrum", "waves", "scope", "mirror", "radial", "spectrogram", "sun"] as const

/** `ytm config set <key> <value>`: validates and saves one setting; an error message or null. */
export function setSetting(key: string, value: string): string | null {
  switch (key) {
    case "lang":
      if (!isLang(value)) return "lang must be es or en"
      saveUi({ lang: value })
      return null
    case "bg": {
      const c = colorOf(value, "bg")
      if (typeof c !== "number") return `bg must be ${BG_PRESETS.map((p) => p.id).join(", ")} or a #RRGGBB hex`
      saveUi({ bg: c })
      return null
    }
    case "accent": {
      const c = colorOf(value, "accent")
      if (c === null) return `accent must be ${ACCENT_PRESETS.map((p) => p.id).join(", ")}, album or a #RRGGBB hex`
      saveUi({ accent: c })
      return null
    }
    case "icons":
      if (value !== "nerd" && value !== "unicode" && value !== "auto") return "icons must be auto, nerd or unicode"
      saveUi({ icons: value, iconsV: 2 } as Partial<UiSettings>)
      return null
    case "images":
      if (!IMAGE_SETTINGS.includes(value as ImageSetting)) return `images must be ${IMAGE_SETTINGS.join(", ")}`
      saveUi({ images: value as ImageSetting })
      return null
    case "frames":
      if (!FRAME_SETTINGS.includes(value as FrameSetting)) return `frames must be ${FRAME_SETTINGS.join(", ")}`
      saveUi({ frames: value as FrameSetting })
      return null
    case "viz": {
      const i = VIZ_NAMES.indexOf(value as (typeof VIZ_NAMES)[number])
      if (i < 0) return `viz must be ${VIZ_NAMES.join(", ")}`
      saveUi({ viz: i })
      return null
    }
    default:
      return `unknown setting ${key} (${SETTING_KEYS.join(", ")})`
  }
}
