/**
 * Round 2 C1: hearts show the account's likes everywhere, and L does what the heart shows (never a
 * blind toggle). Demo mode only: never the owner's real likes.
 */
import assert from "node:assert/strict"
import { after, test } from "node:test"
import { createTestApp } from "tui"
import { isolate, waitFor } from "./helpers.ts"

process.env.YTM_DEMO = "1"
const env = isolate("likes")
const { createYtm } = await import("../src/tui/app.ts")
const { Client } = await import("../src/client.ts")
const ytm = createYtm()
const app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
after(async () => {
  ytm.dispose()
  await env.cleanup()
})

test("C1: liked songs show ♥ in Me gusta; L unlikes that one (the row goes); L on an unliked song likes it", async () => {
  await waitFor(() => ytm.state.connected && ytm.state.likedIds.size >= 8, 30_000, "the demo account's likes")
  ytm.run("view", { name: "liked" })
  await waitFor(() => ytm.state.library.liked.length >= 8, 20_000, "Me gusta")
  for (const tr of ytm.state.library.liked) assert.ok(ytm.state.likedIds.has(tr.id), `${tr.title} shows ♥`)
  ytm.state.search.focused = false
  ytm.state.focus = "list"
  ytm.state.lists.liked = { cursor: 1, top: 0 } as never
  const target = ytm.state.library.liked[1]!
  app.press("L")
  await waitFor(() => !ytm.state.likedIds.has(target.id), 10_000, "unliked")
  assert.match(ytm.state.toast?.text ?? "", new RegExp(target.title.slice(0, 10).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
  assert.ok(!ytm.state.library.liked.some((x) => x.id === target.id), "the row left Me gusta")
  const c = await Client.connect(false)
  assert.ok(!(await c.call("liked")).ids.includes(target.id), "the daemon agrees")
  // L again on the same song (now unliked, e.g. from a search row): it's liked back, not toggled blindly.
  await ytm.run("like", { videoId: target.id, track: target })
  await waitFor(async () => (await c.call("liked")).ids.includes(target.id), 10_000, "liked again")
  c.close()
})
