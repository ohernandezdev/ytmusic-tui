/**
 * `ytm mcp`: an MCP server on stdio with one tool per registered action (`ytm_<id>`), calling the
 * daemon as an agent. The daemon enforces the etiquette; every tool's description states it.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { z } from "zod"
import { ACTIONS } from "./actions/registry.ts"
import { type ArgSpec, mcpName } from "./actions/types.ts"
import { Client } from "./client.ts"
import { MOODS } from "./moods.ts"
import { AGENT_RULES } from "./policy.ts"
import { VERSION } from "./version.ts"
import { RpcError } from "./rpc.ts"

export const ETIQUETTE =
  "Etiquette: change music only at natural boundaries (a task starts or ends); refusals (user-picked, rate-limited, dj-off) mean tell the user and don't retry; " +
  "tell the user in one line what you queued and why. " +
  AGENT_RULES

type Json = Record<string, unknown>

/** The zod shape of an action's arguments. */
export function schemaOf(args: ArgSpec[], id: string): Record<string, z.ZodTypeAny> {
  const shape: Record<string, z.ZodTypeAny> = {}
  for (const a of args) {
    let t: z.ZodTypeAny
    if (a.type === "number") t = z.number()
    else if (a.type === "boolean") t = z.boolean()
    else if (a.type === "enum") t = z.enum(a.values as [string, ...string[]])
    else if (id === "mood.set" && a.name === "mood") t = z.enum(MOODS.map((m) => m.name) as [string, ...string[]])
    else t = z.string()
    t = t.describe(a.description)
    shape[a.name] = a.optional ? t.optional() : t
  }
  return shape
}

export async function runMcp(): Promise<number> {
  let client: Client | null = null
  const connect = async () => {
    if (!client || client.closed) client = await Client.connect()
    return client
  }
  const server = new McpServer({ name: "ytm", version: VERSION })
  for (const action of ACTIONS) {
    server.registerTool(mcpName(action), { description: `${action.description} [${action.cls}${action.cls === "read" || action.cls === "safe-queue" || action.cls === "mood" ? "" : ": needs userAsked"}] ${ETIQUETTE}`, inputSchema: schemaOf(action.args, action.id) }, async (args: Json) => {
      try {
        // userAsked rides on every call the action makes; the daemon decides (src/policy.ts).
        const asked = args.userAsked === true ? { userAsked: true } : {}
        const call = async (method: string, params: Json = {}) => (await connect()).call(method, { ...asked, ...params, source: "agent" })
        const result = await action.run({ call, source: "agent", via: "mcp" }, args)
        return { content: [{ type: "text" as const, text: JSON.stringify(result ?? null, null, 2) }] }
      } catch (error) {
        const body = error instanceof RpcError ? { error: error.message, ...(error.data as Json | undefined) } : { error: (error as Error).message, code: (error as { code?: string }).code }
        return { isError: true, content: [{ type: "text" as const, text: JSON.stringify(body, null, 2) }] }
      }
    })
  }
  await server.connect(new StdioServerTransport())
  return new Promise<number>(() => undefined)
}
