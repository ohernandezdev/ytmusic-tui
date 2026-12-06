/**
 * Which engine draws images (§9.1, §16 #12, §18), and why: the same answer for the TUI, the
 * Settings panel's About and `ytm doctor`.
 */
import type { ImageSetting } from "./settings.ts"

export type Engine = "kitty" | "sixel" | "sextant" | "half" | "octant" | "off"
export type EngineWhy = "setting" | "ghostty" | "kitty" | "sixel" | "mux" | "noKitty" | "default"

/** Whether the renderer (tui) sends kitty graphics here: kitty and Ghostty, outside tmux/screen. */
export function kittyAvailable(env: Record<string, string | undefined> = process.env): { ok: boolean; why: EngineWhy } {
  if (env.TMUX || env.STY || (env.TERM ?? "").startsWith("screen")) return { ok: false, why: "mux" }
  if (env.TERM === "xterm-ghostty") return { ok: true, why: "ghostty" }
  if (env.TERM === "xterm-kitty") return { ok: true, why: "kitty" }
  return { ok: false, why: "noKitty" }
}

/** The engine for a setting in an environment, and the reason. */
export function imageEngine(setting: ImageSetting, env: Record<string, string | undefined> = process.env, sixel = false): { engine: Engine; why: EngineWhy } {
  if (setting === "auto" || setting === "kitty") {
    const k = kittyAvailable(env)
    if (k.ok) return { engine: "kitty", why: setting === "kitty" ? "setting" : k.why }
    if (setting === "auto" && sixel) return { engine: "sixel", why: "sixel" }
    return { engine: "sextant", why: k.why }
  }
  if (setting === "sixel") return sixel ? { engine: "sixel", why: "setting" } : { engine: "sextant", why: "noKitty" }
  if (setting === "iterm") return { engine: "sextant", why: "noKitty" }
  return { engine: setting, why: "setting" }
}
