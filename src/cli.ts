/**
 * The CLI, bound from the action registry: `ytm <words> [args] [--json] [--agent]`. The longest
 * matching `cli` (or alias) picks the action; positional words and flags fill its arguments.
 */
import { ACTIONS } from "./actions/registry.ts"
import type { ActionDef, ArgSpec } from "./actions/types.ts"
import { Client } from "./client.ts"
import { RpcError } from "./rpc.ts"

/** The action a command line names, and the words after its own. */
export function resolveCli(argv: string[]): { action: ActionDef; rest: string[] } | null {
  let best: { action: ActionDef; rest: string[]; n: number } | null = null
  for (const action of ACTIONS) {
    for (const words of [action.cli, ...(action.cliAliases ?? [])]) {
      if (words.length <= argv.length && words.every((w, i) => argv[i] === w) && (!best || words.length > best.n)) best = { action, rest: argv.slice(words.length), n: words.length }
    }
  }
  return best ? { action: best.action, rest: best.rest } : null
}

const BOOL: Record<string, boolean> = { on: true, off: false, true: true, false: false, yes: true, no: false }

function coerce(spec: ArgSpec, raw: string): unknown {
  if (spec.type === "number") {
    const n = Number(raw)
    if (!Number.isFinite(n)) throw new Error(`${spec.name} must be a number`)
    return n
  }
  if (spec.type === "boolean") {
    if (!(raw in BOOL)) throw new Error(`${spec.name} must be on or off`)
    return BOOL[raw]
  }
  if (spec.type === "enum" && !spec.values!.includes(raw)) throw new Error(`${spec.name} must be one of: ${spec.values!.join(", ")}`)
  return raw
}

/** Parses the words after the command into the action's arguments, plus --json / --agent. */
export function parseArgs(action: ActionDef, words: string[]): { args: Record<string, unknown>; json: boolean; agent: boolean } {
  const args: Record<string, unknown> = {}
  let json = false
  let agent = false
  const positional: string[] = []
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!
    if (w === "--json") json = true
    else if (w === "--agent") agent = true
    else if (w.startsWith("--")) {
      const spec = action.args.find((a) => a.flags && w in a.flags) ?? action.args.find((a) => `--${a.name}` === w)
      if (!spec) throw new Error(`unknown option ${w}`)
      const preset = spec.flags?.[w]
      if (preset === "" || (preset === undefined && spec.type !== "boolean")) args[spec.name] = coerce(spec, words[++i] ?? "")
      else args[spec.name] = preset ?? true
    } else positional.push(w)
  }
  const slots = action.args.filter((a) => a.positional)
  for (const spec of slots) {
    if (!positional.length) break
    if (spec.rest) {
      args[spec.name] = positional.splice(0).join(" ")
      break
    }
    // An optional boolean only takes on/off; other words go to the next slot.
    if (spec.type === "boolean" && spec.optional && !(positional[0]! in BOOL)) continue
    args[spec.name] = coerce(spec, positional.shift()!)
  }
  if (positional.length) throw new Error(`unexpected ${positional.join(" ")}`)
  for (const spec of action.args) if (!spec.optional && args[spec.name] === undefined) throw new Error(`${spec.name} is required: ${spec.description}`)
  return { args, json, agent }
}

/**
 * `ytm <cmd> --help` / `ytm help <cmd>`: the command's usage from the registry (its real flags),
 * printed without starting or waiting for the daemon.
 */
export function commandHelp(action: ActionDef): string {
  const words = action.cli.join(" ")
  const usage: string[] = []
  const lines: string[] = []
  for (const spec of action.args) {
    const flags = spec.flags ? Object.keys(spec.flags) : []
    let form: string
    if (spec.positional) form = spec.rest ? `<${spec.name}…>` : spec.type === "enum" ? spec.values!.join("|") : `<${spec.name}>`
    else if (flags.length) form = flags.map((f) => (spec.flags![f] === "" ? `${f} <${spec.name}>` : f)).join("|")
    else form = spec.type === "boolean" ? `--${spec.name}` : `--${spec.name} <${spec.name}>`
    usage.push(spec.optional ? `[${form}]` : form)
    lines.push(`  ${form.padEnd(28)} ${spec.description}${spec.type === "enum" && !spec.positional ? ` (${spec.values!.join(", ")})` : ""}`)
  }
  const aliases = (action.cliAliases ?? []).map((a) => `ytm ${a.join(" ")}`)
  return [`Usage: ytm ${words}${usage.length ? ` ${usage.join(" ")}` : ""} [--json] [--agent]`, "", `  ${action.description}`, ...(lines.length ? ["", ...lines] : []), ...(aliases.length ? ["", `  Also: ${aliases.join(", ")}`] : [])].join("\n") + "\n"
}

/**
 * `ytm help <words>` (QA r3 first run M8): the usage of the command the words name; for a group
 * (`queue`, `playlist`, `arcade`) every subcommand's; for the commands outside the registry
 * (doctor, login, deps…) their own text. null when nothing matches.
 */
export function helpFor(words: string[], own: Record<string, string>): string | null {
  const key = words.join(" ")
  const group = ACTIONS.filter((a) => [a.cli, ...(a.cliAliases ?? [])].some((w) => words.every((x, i) => w[i] === x)))
  const parts: string[] = []
  if (words.length === 1 && own[words[0]!]) parts.push(own[words[0]!]!)
  else if (key === "--version" || key === "-v") parts.push(own.version!)
  // A group: each of its commands once (`ytm queue` is also queue list's alias).
  if (group.length > 1 || (group.length === 1 && !parts.length)) parts.push(...group.map(commandHelp))
  if (!parts.length) {
    const found = resolveCli(words)
    if (found) parts.push(commandHelp(found.action))
  }
  return parts.length ? parts.join("\n") : null
}

/** Runs a CLI command line; the exit code. */
export async function runCommand(argv: string[]): Promise<number> {
  const found = resolveCli(argv)
  if (!found) {
    process.stderr.write(`Unknown command: ${argv.join(" ")}\n`)
    return 2
  }
  const { action, rest } = found
  let parsed: ReturnType<typeof parseArgs>
  try {
    parsed = parseArgs(action, rest)
  } catch (error) {
    process.stderr.write(`Error: ${(error as Error).message}\n`)
    return 2
  }
  const source = parsed.agent ? "agent" : "user"
  let client: Client | null = null
  try {
    const call = async (method: string, params: Record<string, unknown> = {}) => {
      client ??= await Client.connect()
      // An action run with --user-asked says so on every call it makes (src/policy.ts).
      return client.call(method, { source, ...(parsed.args.userAsked === true ? { userAsked: true } : {}), ...params })
    }
    const result = await action.run({ call, source, via: "cli" }, parsed.args)
    process.stdout.write((parsed.json || !action.format ? JSON.stringify(result ?? null, null, 2) : action.format(result, parsed.args)) + "\n")
    return 0
  } catch (error) {
    if (error instanceof RpcError) {
      if (parsed.json) process.stdout.write(JSON.stringify({ error: error.message, code: error.code, data: error.data }, null, 2) + "\n")
      else process.stderr.write(`Error: ${error.message}${error.data ? ` ${JSON.stringify(error.data)}` : ""}\n`)
    } else if (parsed.json) process.stdout.write(JSON.stringify({ error: (error as Error).message, data: { error: (error as { code?: string }).code ?? "failed" } }, null, 2) + "\n")
    else process.stderr.write(`Error: ${(error as Error).message}\n`)
    return 1
  } finally {
    ;(client as Client | null)?.close()
  }
}
