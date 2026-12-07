/**
 * Agent permissions over the whole registry: every action × source × userAsked → allow or deny.
 * Each action's handler runs against a recording daemon; every call it makes is judged by the
 * daemon's own policy (src/policy.ts), exactly as daemon.handle() does.
 */
import "./guard.ts"
import assert from "node:assert/strict"
import { test } from "node:test"
import { ACTIONS } from "../src/actions/registry.ts"
import type { ActionDef, ArgSpec } from "../src/actions/types.ts"
import { classify, decide, LOCK_MS, RATE_MS } from "../src/policy.ts"

const TRACK = { id: "4D7u5KF7SP8", title: "Get Lucky", artists: "Daft Punk", album: "Random Access Memories", duration: 369, thumb: "", year: "2013", artistId: "UCx", albumId: "MPREx" }
const STUB = { tracks: [TRACK, TRACK, TRACK], current: 0, track: TRACK, playing: true, id: "MPREx", videoId: TRACK.id, songs: [TRACK], position: 1, length: 3 }

function value(a: ArgSpec): unknown {
  if (a.values?.length) return a.values[0]
  if (a.type === "number") return 1
  if (a.type === "boolean") return true
  const named: Record<string, string> = { query: "lofi", mood: "focus", seconds: "+5", name: a.values?.[0] ?? "home", reason: "calm music for a long task" }
  return named[a.name] ?? "x"
}

/** The daemon calls an action's handler makes, run as `via` (MCP for agents). */
async function callsOf(def: ActionDef, args: Record<string, unknown>): Promise<{ method: string; params: Record<string, unknown> }[] & { error?: string }> {
  const calls: { method: string; params: Record<string, unknown> }[] & { error?: string } = []
  const ctx = {
    source: "agent" as const,
    via: "mcp" as const,
    call: async (method: string, params: Record<string, unknown> = {}) => {
      calls.push({ method, params })
      return STUB
    },
  }
  try {
    await def.run(ctx, args)
  } catch (error) {
    // Stub answers some handlers reject: the calls made until then still count.
    calls.error = (error as { code?: string }).code
  }
  return calls
}

const fresh = (dj = true) => ({ dj, now: 10 * LOCK_MS, lastUserAction: -Infinity, lastAgentChange: -Infinity, current: 0 })

test("policy table: agents read, add after the user's picks and set moods; everything else needs userAsked", async () => {
  const rows: string[] = []
  let judged = 0
  for (const def of ACTIONS) {
    const required: Record<string, unknown> = {}
    const all: Record<string, unknown> = {}
    for (const a of def.args) {
      if (a.name === "userAsked") continue
      all[a.name] = value(a)
      if (!a.optional || a.name === "reason") required[a.name] = value(a)
    }
    for (const [base, userAsked] of [[required, false], [required, true], [all, false], [all, true]] as const) {
      const args = userAsked ? { ...base, userAsked: true } : base
      const calls = await callsOf(def, args)
      for (const c of calls) {
        const params = c.params.userAsked === undefined && userAsked ? { ...c.params, userAsked: true } : c.params
        const cls = classify(c.method, params, 0)
        const verdict = decide(c.method, params, fresh())
        const expected = cls === "read" || userAsked || cls === "safe-queue" || cls === "mood"
        rows.push(`${def.id.padEnd(14)} ${c.method.padEnd(12)} asked=${userAsked ? 1 : 0} ${cls.padEnd(11)} ${verdict.ok ? "allow" : `deny (${(verdict as { error: string }).error})`}`)
        assert.equal(verdict.ok, expected, `${def.id} → ${c.method} (${cls}), userAsked=${userAsked}`)
        // DJ off: agents only read, asked or not.
        assert.equal(decide(c.method, params, fresh(false)).ok, cls === "read", `${def.id} with DJ off`)
        judged++
      }
      // An action the registry calls read only reads, or opens a view (ui.do, which agents need userAsked for).
      if (def.cls === "read") for (const c of calls) assert.ok(classify(c.method, c.params, 0) === "read" || c.method === "ui.do", `${def.id} is read but calls ${c.method}`)
      // QA r3 Now Playing H3: every change goes through the daemon (its policy), unless the action
      // refuses agents itself (Arcade, sign-in): arcade.keys wrote arcade.json in the client.
      if (def.cls !== "read" && base === all) assert.ok(calls.length > 0 || calls.error === "user-only", `${def.id} changes something without asking the daemon`)
    }
  }
  console.log(rows.join("\n"))
  assert.ok(judged > 60, `judged ${judged} calls`)
})

test("policy: the 20-min lock, the 10-min rate limit and the reason apply to every unasked agent change", () => {
  const unasked: [string, Record<string, unknown>][] = [
    ["queue.add", { query: "x", reason: "r" }],
    ["play", { query: "x", when: "next", reason: "r" }],
    ["play", { query: "x", when: "queue", reason: "r" }],
    ["radio", { videoId: "x", reason: "r" }],
    ["mood.set", { mood: "focus", reason: "r" }],
  ]
  const now = 100 * LOCK_MS
  for (const [method, params] of unasked) {
    const picked = decide(method, params, { dj: true, now, lastUserAction: now - LOCK_MS + 1000, lastAgentChange: -Infinity, current: 0 })
    assert.equal(picked.ok ? "ok" : (picked as { error: string }).error, "user-picked", `${method} in the lock`)
    const limited = decide(method, params, { dj: true, now, lastUserAction: -Infinity, lastAgentChange: now - RATE_MS + 1000, current: 0 })
    assert.equal(limited.ok ? "ok" : (limited as { error: string }).error, "rate-limited", `${method} rate`)
    assert.ok(decide(method, params, { dj: true, now, lastUserAction: now - LOCK_MS - 1, lastAgentChange: now - RATE_MS - 1, current: 0 }).ok, `${method} after both`)
  }
  const bare = decide("queue.add", { query: "x" }, fresh())
  assert.equal(bare.ok ? "ok" : (bare as { error: string }).error, "reason-required")
  // What the user asked for isn't the agent's initiative: no lock, no rate limit.
  assert.ok(decide("next", { userAsked: true }, { dj: true, now, lastUserAction: now, lastAgentChange: now, current: 0 }).ok)
  // Removing the playing row changes what plays.
  assert.equal(classify("queue.remove", { index: 3 }, 3), "now-playing")
  assert.equal(classify("queue.remove", { index: 4 }, 3), "user-queue")
})

test("policy: every action that changes something takes userAsked (MCP's schema would drop it otherwise)", () => {
  for (const def of ACTIONS) {
    if (def.cls === "read" || def.id === "login") continue
    assert.ok(def.args.some((a) => a.name === "userAsked"), `${def.id} has no userAsked argument`)
  }
})
