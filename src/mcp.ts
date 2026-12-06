import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { z } from "zod"
import { Client } from "./client.ts"
import { MOODS } from "./moods.ts"
import { RpcError } from "./rpc.ts"

const ETIQUETTE =
  "Etiquette (enforced by the ytm daemon): change music only at natural boundaries (a task starts or ends); " +
  "if the user played, skipped or edited the queue in the last 20 min, mood changes fail with user-picked: tell the user, never retry; " +
  "at most one mood change per 10 min (rate-limited); never change the current track or resume after the user paused unless the user asked (userAsked: true); " +
  "with DJ mode off only status, taste and moods work. Tell the user in one line what you queued and why."

type Json = Record<string, unknown>

/** `ytm mcp`: an MCP server on stdio whose tools call the daemon as an agent. */
export async function runMcp(): Promise<number> {
  let client: Client | null = null
  const daemon = async () => {
    if (!client || client.closed) client = await Client.connect()
    return client
  }
  const call = async (method: string, params: Json = {}) => {
    try {
      const result = await (await daemon()).call(method, { ...params, source: "agent" })
      return { content: [{ type: "text" as const, text: JSON.stringify(result ?? null, null, 2) }] }
    } catch (error) {
      const body = error instanceof RpcError ? { error: error.message, ...(error.data as Json | undefined) } : { error: (error as Error).message }
      return { isError: true, content: [{ type: "text" as const, text: JSON.stringify(body, null, 2) }] }
    }
  }

  const server = new McpServer({ name: "ytm", version: "0.1.0" })

  server.registerTool(
    "ytm_now_playing",
    { description: `What ytm is playing: track, position, volume, mood, queue source (user/agent), DJ on/off. ${ETIQUETTE}`, inputSchema: {} },
    async () => call("status"),
  )
  server.registerTool(
    "ytm_search",
    {
      description: `Search YouTube Music songs. ${ETIQUETTE}`,
      inputSchema: { query: z.string(), limit: z.number().int().min(1).max(25).optional() },
    },
    async ({ query, limit }) => call("search", { query, limit: limit ?? 10 }),
  )
  server.registerTool(
    "ytm_play",
    {
      description: `Play or queue music: a search query (top song), a videoId or a playlistId. when=next or queue adds after the current track; when=now replaces what plays and needs userAsked: true. ${ETIQUETTE}`,
      inputSchema: {
        query: z.string().optional(),
        videoId: z.string().optional(),
        playlistId: z.string().optional(),
        when: z.enum(["now", "next", "queue"]).optional(),
        userAsked: z.boolean().optional(),
      },
    },
    async (args) => {
      const when = args.when ?? "next"
      if (when === "now" && !args.userAsked) {
        return { isError: true, content: [{ type: "text" as const, text: JSON.stringify({ error: "user-asked-required" }) }] }
      }
      return call("play", { ...args, when })
    },
  )
  server.registerTool(
    "ytm_queue",
    {
      description: `List the queue, or add/remove/clear upcoming tracks. ${ETIQUETTE}`,
      inputSchema: {
        action: z.enum(["list", "add", "remove", "clear"]),
        query: z.string().optional(),
        index: z.number().int().optional(),
      },
    },
    async ({ action, query, index }) => {
      if (action === "add") return call("queue.add", { query })
      if (action === "remove") return call("queue.remove", { index })
      if (action === "clear") return call("queue.clear")
      return call("queue.list")
    },
  )
  server.registerTool(
    "ytm_control",
    {
      description: `Playback control: pause, resume, next, prev, seek (seconds), volume (0-100). Resuming after the user paused needs userAsked: true. ${ETIQUETTE}`,
      inputSchema: {
        action: z.enum(["pause", "resume", "next", "prev", "seek", "volume"]),
        seconds: z.number().optional(),
        level: z.number().optional(),
        userAsked: z.boolean().optional(),
      },
    },
    async ({ action, seconds, level, userAsked }) => {
      if (action === "seek") return call("seek", { seconds: seconds ?? 0 })
      if (action === "volume") return call("volume", { level })
      return call(action, { userAsked: userAsked === true })
    },
  )
  server.registerTool(
    "ytm_set_mood",
    {
      description: `Set the coding mood; ytm builds 12 tracks from the user's taste and replaces only the upcoming queue (when=next, default). Moods: ${MOODS.map((m) => m.name).join(", ")}. Always give a short reason. ${ETIQUETTE}`,
      inputSchema: {
        mood: z.enum(MOODS.map((m) => m.name) as [string, ...string[]]),
        reason: z.string(),
        when: z.enum(["next", "now"]).optional(),
        userAsked: z.boolean().optional(),
      },
    },
    async ({ mood, reason, when, userAsked }) => call("mood.set", { mood, reason, when: when ?? "next", userAsked: userAsked === true }),
  )
  server.registerTool(
    "ytm_taste",
    { description: `The user's music taste (local only): top artists, disliked tracks, recent tracks. Read it before choosing music. ${ETIQUETTE}`, inputSchema: { refresh: z.boolean().optional() } },
    async ({ refresh }) => call("taste", { refresh: refresh === true }),
  )
  server.registerTool(
    "ytm_moods",
    { description: `The moods ytm knows, with their energy, vocals and seeds, plus YouTube Music's Moods & genres. ${ETIQUETTE}`, inputSchema: {} },
    async () => call("moods"),
  )

  await server.connect(new StdioServerTransport())
  return new Promise<number>(() => undefined)
}
