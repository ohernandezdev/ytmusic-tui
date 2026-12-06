import { Client } from "./client.ts"
import { RpcError } from "./rpc.ts"
import { clock } from "./theme.ts"
import type { Track } from "./ytmusic.ts"

interface Flags {
  json: boolean
  agent: boolean
  rest: string[]
  values: Record<string, string>
  bools: Set<string>
}

function parse(args: string[]): Flags {
  const flags: Flags = { json: false, agent: false, rest: [], values: {}, bools: new Set() }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (arg === "--json") flags.json = true
    else if (arg === "--agent") flags.agent = true
    else if (arg === "--reason") flags.values.reason = args[++i] ?? ""
    else if (arg.startsWith("--")) flags.bools.add(arg.slice(2))
    else flags.rest.push(arg)
  }
  return flags
}

const line = (t: Partial<Track> | null | undefined) =>
  t ? `${t.title ?? ""}${t.artists ? ` · ${t.artists}` : ""}${t.duration ? `  ${clock(t.duration)}` : ""}` : ""

function print(flags: Flags, result: unknown, human: () => string): void {
  process.stdout.write((flags.json ? JSON.stringify(result, null, 2) : human()) + "\n")
}

/** Runs a daemon command; the exit code. */
export async function runCommand(command: string, args: string[]): Promise<number> {
  const flags = parse(args)
  const source = flags.agent ? "agent" : "user"
  let client: Client
  try {
    client = await Client.connect()
  } catch (error) {
    process.stderr.write(`Error: ${(error as Error).message}\n`)
    return 1
  }
  try {
    const call = (method: string, params: Record<string, unknown> = {}) => client.call(method, { source, ...params })
    switch (command) {
      case "now": {
        const s = await call("status")
        print(flags, s, () => {
          const tier = s.tier && s.tier !== "unknown" ? ` · ${s.tier === "premium" ? "Premium" : s.tier === "free" ? "Free" : "signed out"}` : ""
          if (!s.track) return "Nothing playing" + (s.mood ? ` · mood ${s.mood}` : "") + ` · dj ${s.dj ? "on" : "off"}${tier}`
          const state = s.loading ? "Loading" : s.paused ? "Paused" : "Playing"
          return [
            `${state}: ${line(s.track)}`,
            `${clock(s.position)} / ${clock(s.duration)} · vol ${s.volume}% · queue ${s.upcoming} up next · source ${s.source}` +
              (s.mood ? ` · mood ${s.mood}${s.moodReason ? ` (${s.moodReason})` : ""}` : "") +
              ` · dj ${s.dj ? "on" : "off"}${tier}`,
          ].join("\n")
        })
        return 0
      }
      case "search": {
        const query = flags.rest.join(" ")
        const results: Track[] = await call("search", { query, limit: 10 })
        print(flags, results, () => (results.length ? results.map((t, i) => `${String(i + 1).padStart(2)}. ${line(t)}  [${t.id}]`).join("\n") : `No results for "${query}"`))
        return 0
      }
      case "play": {
        const query = flags.rest.join(" ")
        const when = flags.bools.has("next") ? "next" : flags.bools.has("queue") ? "queue" : "now"
        const params: Record<string, unknown> = { when }
        if (/^[\w-]{11}$/.test(query) && !query.includes(" ") && flags.bools.has("id")) params.videoId = query
        else if (/^(VL|PL|RD|OLAK|MPRE)[\w-]+$/.test(query)) params.playlistId = query
        else params.query = query
        const result = await call("play", params)
        print(flags, result, () => `${when === "now" ? "Playing" : when === "next" ? "Up next" : "Queued"}: ${line(result.track)}`)
        return 0
      }
      case "queue": {
        const [sub, ...more] = flags.rest
        if (sub === "add") {
          const result = await call("queue.add", { query: more.join(" "), when: flags.bools.has("next") ? "next" : "queue" })
          print(flags, result, () =>
            result.queued === 1
              ? `queued #${result.position}: ${result.track?.title ?? ""}${result.track?.artists ? ` — ${result.track.artists}` : ""}`
              : `queued ${result.queued} songs: #${result.position}–#${result.last}`,
          )
          return 0
        }
        if (sub === "rm" || sub === "remove") {
          const result = await call("queue.remove", { index: Number(more[0]) - 1 })
          print(flags, result, () => `Removed · ${result.length} in queue`)
          return 0
        }
        if (sub === "clear") {
          const result = await call("queue.clear")
          print(flags, result, () => "Cleared the upcoming queue")
          return 0
        }
        const q = await call("queue.list")
        print(flags, q, () => {
          if (!q.tracks.length) return "Queue is empty"
          return q.tracks
            .map((t: Track, i: number) => `${i === q.current ? "▶" : " "} ${String(i + 1).padStart(3)}. ${line(t)}${t.reason ? `   ← ${t.reason}` : ""}`)
            .join("\n")
        })
        return 0
      }
      case "pause":
      case "resume":
      case "toggle":
      case "next":
      case "prev": {
        const params: Record<string, unknown> = {}
        if (flags.bools.has("user-asked")) params.userAsked = true
        const s = await call(command, params)
        print(flags, s, () => (s.track ? `${s.paused ? "Paused" : "Playing"}: ${line(s.track)}` : "Nothing playing"))
        return 0
      }
      case "seek": {
        const arg = flags.rest[0] ?? "0"
        const relative = /^[+-]/.test(arg)
        const s = await call("seek", { seconds: Number(arg), relative })
        print(flags, s, () => `${clock(s.position)} / ${clock(s.duration)}`)
        return 0
      }
      case "vol":
      case "volume": {
        const arg = flags.rest[0]
        if (arg === undefined) {
          const s = await call("status")
          print(flags, { volume: s.volume }, () => `vol ${s.volume}%`)
          return 0
        }
        const params = /^[+-]/.test(arg) ? { delta: Number(arg) } : { level: Number(arg) }
        const r = await call("volume", params)
        print(flags, r, () => `vol ${r.volume}%`)
        return 0
      }
      case "mood": {
        const mood = flags.rest[0] ?? ""
        const params: Record<string, unknown> = { mood, reason: flags.values.reason ?? "", when: flags.bools.has("now") ? "now" : "next" }
        if (flags.bools.has("user-asked")) params.userAsked = true
        const r = await call("mood.set", params)
        print(flags, r, () => [`Mood ${r.mood}: ${r.added} tracks up next${r.reason ? ` (${r.reason})` : ""}`, ...r.tracks.map((t: Track) => `  ${line(t)}${t.reason ? `   ← ${t.reason}` : ""}`)].join("\n"))
        return 0
      }
      case "moods": {
        const r = await call("moods")
        print(flags, r, () =>
          [
            ...r.moods.map((m: { name: string; energy: number; vocals: string; seeds: string[] }) => `${m.name.padEnd(11)} energy ${m.energy.toFixed(2)} · vocals ${m.vocals} · ${m.seeds.join(", ")}`),
            "",
            `YT Music: ${r.ytmusic.map((m: { title: string }) => m.title).join(", ")}`,
          ].join("\n"),
        )
        return 0
      }
      case "taste": {
        const r = await call("taste", { refresh: flags.bools.has("refresh") })
        print(flags, r, () =>
          r
            ? [
                `Top artists (updated ${r.updatedAt}):`,
                ...r.artists.map((a: { name: string; weight: number }, i: number) => `${String(i + 1).padStart(2)}. ${a.name} (${a.weight})`),
                `Disliked: ${r.disliked.length} · recent: ${r.recent.length}`,
              ].join("\n")
            : "No taste yet",
        )
        return 0
      }
      case "history": {
        const r = await call("history", { limit: 50 })
        print(flags, r, () =>
          r.length
            ? r.map((e: { start: string; title: string; artists: string; skipped: boolean; source: string }) => `${e.start.slice(0, 16).replace("T", " ")}  ${e.title} · ${e.artists}${e.skipped ? " (skipped)" : ""}${e.source === "agent" ? " [agent]" : ""}`).join("\n")
            : "No history yet",
        )
        return 0
      }
      case "dj": {
        const arg = flags.rest[0]
        const r = await call("dj", arg ? { on: arg === "on" } : {})
        print(flags, r, () => `DJ mode ${r.dj ? "on" : "off"}`)
        return 0
      }
      case "stop": {
        const r = await call("stop")
        print(flags, r, () => "Stopped.")
        return 0
      }
      default:
        process.stderr.write(`Unknown command: ${command}\n`)
        return 2
    }
  } catch (error) {
    if (error instanceof RpcError) {
      if (flags.json) process.stdout.write(JSON.stringify({ error: error.message, code: error.code, data: error.data }, null, 2) + "\n")
      else process.stderr.write(`Error: ${error.message}${error.data ? ` ${JSON.stringify(error.data)}` : ""}\n`)
    } else process.stderr.write(`Error: ${(error as Error).message}\n`)
    return 1
  } finally {
    client.close()
  }
}
