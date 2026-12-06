/**
 * The TUI's side of the registry: a terminal key → the action it runs (with `g` chords for
 * `g a` / `g b`), the `?` overlay's groups, and the §11.3 hints per focus. One table: the registry.
 */
import type { Key } from "tui"
import { type StringId, t } from "../i18n/index.ts"
import { ACTIONS } from "./registry.ts"
import type { ActionDef, HelpGroup } from "./types.ts"

/** A terminal key as a binding spec: "space", "S-right", "C-l", "M-v", "Q", ",". */
export function specOf(key: Key): string {
  if (key.name === "char") {
    if (key.text === " ") return key.ctrl ? "C-space" : "space"
    if (key.ctrl) return `C-${key.text.toLowerCase()}`
    if (key.alt) return `M-${key.text.toLowerCase()}`
    return key.text
  }
  const mods = `${key.ctrl ? "C-" : ""}${key.alt ? "M-" : ""}${key.shift ? "S-" : ""}`
  return mods + key.name
}

export interface Bound {
  action: ActionDef
  args: Record<string, unknown>
}

const TABLE = new Map<string, Bound>()
for (const action of ACTIONS) for (const k of action.keys) TABLE.set(k.key, { action, args: k.args ?? {} })

/** Chord state: after `g`, the next key completes `g a` / `g b`. */
export class KeyMap {
  private pending = ""
  private pendingAt = 0

  /** The action for a key, or null; `chord` true while waiting for the second key of a chord. */
  resolve(key: Key, now = Date.now()): Bound | { chord: true } | null {
    const spec = specOf(key)
    if (this.pending && now - this.pendingAt < 1500) {
      const full = `${this.pending} ${spec}`
      this.pending = ""
      return TABLE.get(full) ?? null
    }
    this.pending = ""
    if ([...TABLE.keys()].some((k) => k.startsWith(`${spec} `))) {
      this.pending = spec
      this.pendingAt = now
      return { chord: true }
    }
    return TABLE.get(spec) ?? null
  }
}

/** How a binding reads on a keycap: `Espacio`, `Shift+→`, `Ctrl+L`, `Alt+V`, `g a`. */
export function capOf(spec: string): string {
  const names: Record<string, string> = { space: t("key.space"), enter: t("key.enter"), escape: t("key.esc"), left: "←", right: "→", up: "↑", down: "↓", home: t("key.home"), end: t("key.end"), pageup: t("key.pgUp"), pagedown: t("key.pgDn"), tab: t("key.tab") }
  return spec
    .split(" ")
    .map((part) => {
      const m = /^((?:[CMS]-)*)(.+)$/.exec(part)!
      const mods = m[1]!.replace(/C-/g, "Ctrl+").replace(/M-/g, "Alt+").replace(/S-/g, "Shift+")
      const base = names[m[2]!] ?? (mods && m[2]!.length === 1 ? m[2]!.toUpperCase() : m[2]!)
      return mods + base
    })
    .join(" ")
}

/** The first key of an action, as a keycap. */
export function keyOf(id: string): string {
  const a = ACTIONS.find((x) => x.id === id)
  return a?.keys[0] ? capOf(a.keys[0].key) : ""
}

/** Navigation keys (not actions): they move the cursor and focus. Shown in `?` under Navegar. */
export const NAV_KEYS: { keys: string; label: StringId }[] = [
  { keys: "↑ ↓ · j k", label: "key.navigate" },
  { keys: `${"Home"} End PgUp PgDn`, label: "key.navigate" },
  { keys: "Enter", label: "key.select" },
  { keys: "Tab", label: "key.navigate" },
  { keys: "Esc", label: "key.back" },
]

/** Two caps with one modifier read as one: `Shift+→` `Shift+←` → `Shift+→←`. */
export function joinCaps(caps: string[]): string {
  const [a, b] = caps
  if (!b) return a ?? ""
  const m = /^(.*\+)(.)$/.exec(a!)
  if (m && b.startsWith(m[1]!) && b.length === m[1]!.length + 1) return `${a}${b.slice(-1)}`
  return `${a} ${b}`
}

/** The `?` overlay: per group, each action with keys as (keycap, label). */
export function helpGroups(): { group: HelpGroup; title: string; rows: { key: string; label: string }[] }[] {
  const titles: Record<HelpGroup, StringId> = { playback: "help.playback", browse: "help.browse", queue: "help.queue", view: "help.view" }
  return (["playback", "browse", "queue", "view"] as HelpGroup[]).map((group) => ({
    group,
    title: t(titles[group]),
    rows: [
      ...(group === "browse" ? NAV_KEYS.map((n) => ({ key: n.keys, label: t(n.label) })) : []),
      ...ACTIONS.filter((a) => a.group === group && a.keys.length).map((a) => ({ key: joinCaps(a.keys.slice(0, 2).map((k) => capOf(k.key))), label: t(a.label) })),
    ],
  }))
}
