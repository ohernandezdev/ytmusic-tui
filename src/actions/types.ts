/**
 * The action registry's shapes. Every UI action is defined once (src/actions/registry.ts): its id,
 * arguments, handler, i18n label, keys and mouse binding. The TUI (keys, mouse, menus, hints, `?`),
 * the CLI (`ytm <words> …`) and MCP (`ytm_<id>`) are all bound from that one list.
 */
import type { StringId } from "../i18n/index.ts"
import type { ActionClass } from "../policy.ts"
import type { Track } from "../ytmusic.ts"

export type ArgType = "string" | "number" | "boolean" | "enum"

export interface ArgSpec {
  name: string
  type: ArgType
  values?: readonly string[]
  optional?: boolean
  /** Read from the CLI's positional words, in order; `rest` joins the remaining words. */
  positional?: boolean
  rest?: boolean
  /** CLI flags that set this argument: `{ "--next": "next" }`. */
  flags?: Record<string, string | boolean>
  description: string
}

export type Source = "user" | "agent"

/** What the TUI offers handlers: the target of an action and its own views. */
export interface UiHost {
  /** The selected song row, else the playing song. */
  target(): Track | null
  /** UI-only actions (views, panels, overlays, theme): true when handled. */
  local(id: string, args: Record<string, unknown>): boolean | Promise<boolean>
  /** Feedback after an action (a toast). */
  notify(result: unknown, id: string, args: Record<string, unknown>): void
}

export interface ActionCtx {
  call: (method: string, params?: Record<string, unknown>) => Promise<any>
  source: Source
  /** Who's calling: MCP tools default `play` to "next" (agents queue); the CLI and TUI to "now". */
  via?: "tui" | "cli" | "mcp"
  ui?: UiHost
}

export type HelpGroup = "playback" | "browse" | "queue" | "view"

export interface KeyBinding {
  /** tui key spec: "space", "right", "S-right", "C-l", "M-v", "g a", or a character. */
  key: string
  args?: Record<string, unknown>
}

export interface ActionDef {
  id: string
  /** What it changes (src/policy.ts): agents may do read, safe-queue and mood on their own. */
  cls: ActionClass
  label: StringId
  group: HelpGroup
  args: ArgSpec[]
  keys: KeyBinding[]
  /** How the mouse reaches it (documented and bound by the TUI's components). */
  mouse: string
  /** CLI words: `["queue", "add"]` is `ytm queue add …`. Extra spellings in `cliAliases`. */
  cli: string[]
  cliAliases?: string[][]
  /** MCP tool name; `ytm_<id with _>` when absent. */
  mcp?: string
  description: string
  run: (ctx: ActionCtx, args: Record<string, any>) => Promise<unknown>
  /** CLI output when not `--json`. */
  format?: (result: any, args: Record<string, any>) => string
}

export const mcpName = (a: ActionDef) => a.mcp ?? `ytm_${a.id.replace(/[.-]/g, "_")}`
