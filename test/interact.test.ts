import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { createTestApp } from "tui"
import { createYtm, type Ytm } from "../src/app.ts"
import { Client } from "../src/client.ts"
import type { Track } from "../src/ytmusic.ts"
import { isolate, sleep, waitFor } from "./helpers.ts"

const env = isolate("interact")
let ytm: Ytm
let app: ReturnType<typeof createTestApp>
let client: Client
let results: Track[] = []

const screen = () => app.screen()
const status = () => client.call("status")
/** The list row a result's title is on (its first 14 characters; under the windowshade bar), or -1. */
const rowOf = (t: Track) => {
  const k = app.screen().findIndex((l, y) => y > 0 && l.includes(t.title.slice(0, 14)))
  return k
}
/** A right click, as the terminal sends it (SGR 1006, 1-based). */
const rightClick = (x: number, y: number) => app.input(`\x1b[<2;${x + 1};${y + 1}M\x1b[<2;${x + 1};${y + 1}m`)

before(async () => {
  ytm = createYtm()
  app = createTestApp({ ...ytm.options, columns: 81, rows: 22 })
  client = await Client.connect()
  await waitFor(() => ytm.state.connected && !ytm.state.home.loading, 30_000, "the TUI to reach the daemon")
  app.press("/")
  app.type("daft punk")
  app.press("enter")
  await waitFor(() => ytm.state.search.results.length >= 12, 15_000, "results")
  results = ytm.state.search.results.slice()
  screen()
})

after(async () => {
  ytm?.dispose()
  client?.close()
  await env.cleanup()
})

test("mouse: a single click selects the row only", async () => {
  const y = rowOf(results[2]!)
  assert.ok(y > 0, "the third result on screen")
  app.click(10, y)
  screen()
  assert.equal(ytm.state.search.list.cursor, 2)
  await sleep(600)
  assert.equal((await status()).track, null, "nothing plays after one click")
})

test("mouse: a double click plays that row: mpv has its video within 2 s", async () => {
  const t = results[1]!
  const y = rowOf(t)
  const started = performance.now()
  app.click(10, y)
  app.click(10, y)
  await waitFor(async () => {
    const s = await status()
    return s.track?.id === t.id && s.playing && ((await client.call("debug.mpv", { property: "time-pos" }).catch(() => 0)) as number) > 0
  }, 2000, `${t.id} playing within 2 s`, 20)
  console.log(`double click → audio: ${Math.round(performance.now() - started)} ms (${t.title})`)
})

test("mouse: the wheel scrolls 3 rows a notch; a header click sorts, a second reverses", () => {
  const list = ytm.state.search.list
  const y = rowOf(ytm.state.search.results[0]!)
  app.wheel(20, y + 2, "down")
  screen()
  assert.equal(list.shown, 3)
  app.wheel(20, y + 2, "down")
  screen()
  assert.equal(list.shown, 6)
  app.wheel(20, y + 2, "up")
  screen()
  assert.equal(list.shown, 3)
  app.wheel(20, y + 2, "up")
  // Title header: A→Z, then Z→A.
  const header = app.find("Title")!
  app.click(header.x, header.y)
  screen()
  const titles = ytm.state.search.results.map((t) => t.title)
  assert.deepEqual(titles, titles.slice().sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })))
  app.click(header.x, header.y)
  screen()
  const back = ytm.state.search.results.map((t) => t.title)
  assert.ok(back[0]!.localeCompare(back[back.length - 1]!, undefined, { sensitivity: "base" }) >= 0, "Z→A")
  // # restores the search order.
  app.click(app.find("#")!.x, header.y)
  screen()
  assert.deepEqual(ytm.state.search.results.map((t) => t.id), results.map((t) => t.id))
})

test("mouse: a click on ❚❚ pauses; on ▶ resumes", async () => {
  const at = app.find("❚❚")!
  assert.equal(at.y, 0, "the windowshade bar's transport")
  app.click(at.x, at.y)
  await waitFor(async () => (await status()).paused, 3000, "paused")
  app.click(app.find("◀◀ ▶")!.x + 3, 0)
  await waitFor(async () => (await status()).playing, 3000, "playing")
})

test("queue: a adds the selected result → toast with #N and the title, Q-marker, + in the Queue view, u removes it", async () => {
  const s = await status()
  const t = results[5]!
  ytm.state.search.list.cursor = 5
  ytm.state.search.list.top = undefined
  screen()
  app.press("a")
  const r = await waitFor(() => (ytm.state.toast?.text.startsWith("✓ QUEUED") ? ytm.state.toast : null), 5000, "the toast")
  await waitFor(() => ytm.state.queue.some((q, i) => i > s.index && q.id === t.id && q.by === "user"), 5000, "the queue event")
  const n = ytm.state.queue.findIndex((q, i) => i > ytm.state.remote.index && q.id === t.id) - ytm.state.remote.index
  assert.equal(r!.text, `✓ QUEUED #${n} · ${t.title} · ${t.artists.split(",")[0]!.trim()}`)
  assert.match(screen()[0]!, /✓ QUEUED #\d+/, "the toast in the windowshade bar")
  // The Q-marker on its row.
  const row = screen()[rowOf(t)]!
  assert.match(row, new RegExp(`Q${n}\\s`), row)
  // The Queue view: #N shows +.
  app.press("4")
  const qi = ytm.state.remote.index + n
  const queueRow = screen().find((l, y) => y > 0 && l.includes(t.title.slice(0, 14)))!
  assert.match(queueRow, /^\s*│?\s*▕?\s*\+\s/, `+ in the # column: ${queueRow}`)
  assert.equal(ytm.state.queue[qi]!.id, t.id)
  // u (within 5 s) removes it.
  app.press("u")
  await waitFor(() => !ytm.state.queue.some((q, i) => i > ytm.state.remote.index && q.id === t.id), 5000, "removed")
  await waitFor(() => ytm.state.toast?.text.startsWith("↶ REMOVED"), 3000, "↶ REMOVED")
  app.press("2")
})

test("menu: right click opens it at the pointer; ↓ Enter on Play next makes that song #1", async () => {
  const t = results[7]!
  const y = rowOf(t)
  assert.ok(y > 0)
  rightClick(12, y)
  screen()
  const m = ytm.debug.menu()
  assert.ok(m, "the menu")
  const box = ytm.debug.menuBox()!
  assert.equal(box.x, 12)
  assert.equal(box.y, Math.min(y, 22 - box.h))
  assert.equal(m.items[0]!.label, "Play now")
  assert.ok(screen().some((l) => l.includes("Play next")))
  app.press("down")
  assert.equal(ytm.debug.menu()!.items[ytm.debug.menu()!.sel]!.label, "Play next")
  app.press("enter")
  await waitFor(() => ytm.state.queue[ytm.state.remote.index + 1]?.id === t.id, 5000, "#1 is that song")
  assert.equal(ytm.debug.menu(), null)
})

test("menu: Esc closes it; a click outside closes it; m opens it on the selected row", () => {
  rightClick(12, rowOf(results[3]!))
  screen()
  assert.ok(ytm.debug.menu())
  app.press("escape")
  screen()
  assert.equal(ytm.debug.menu(), null)
  rightClick(12, rowOf(results[3]!))
  screen()
  assert.ok(ytm.debug.menu())
  app.click(0, 21)
  screen()
  assert.equal(ytm.debug.menu(), null)
  app.press("m")
  screen()
  assert.ok(ytm.debug.menu(), "m opens it")
  app.press("escape")
})

test("tree: a click on a node shows its view; a click on ▾ collapses the section, ▸ expands it", () => {
  app.resize(160, 48)
  // The Playlist off: the Browser gets 103 cols, room for the tree (from 90).
  app.press("alt+e")
  screen()
  const lib = app.find("▾ Library")!
  app.click(lib.x + 4, lib.y)
  screen()
  assert.equal(ytm.state.tab, "library")
  const home = app.find("▾ Home")!
  const firstShelf = ytm.state.home.sections[0]!.title.slice(0, 8)
  assert.ok(screen().some((l) => l.includes(firstShelf)))
  app.click(home.x, home.y)
  screen()
  assert.ok(ytm.state.collapsed.has("home"))
  assert.ok(app.find("▸ Home"), "▸ when collapsed")
  assert.ok(!screen().slice(home.y + 1, home.y + 3).some((l) => l.includes(firstShelf)), "its shelves hidden")
  app.click(home.x, home.y)
  screen()
  assert.ok(!ytm.state.collapsed.has("home"))
  app.press("alt+e")
  app.press("2")
  app.resize(81, 22)
})

test("menu in micro: a right click opens the 1-row strip of the common actions", () => {
  app.resize(60, 2)
  screen()
  rightClick(10, 0)
  // The strip sits on metal: its grain (░) is in the gaps.
  const s = screen().map((l) => l.replaceAll("░", " "))
  assert.ok(ytm.debug.menu()?.strip, "a strip")
  assert.match(s.join("\n"), /Play now {2}Play next {2}Add to queue/)
  app.press("escape")
  app.resize(81, 22)
})

test("no PLAY / QUEUE / RADIO buttons anywhere; one transport per screen", () => {
  for (const [w, h] of [[160, 48], [120, 30], [81, 22], [60, 20], [49, 8]] as const) {
    for (const key of ["2", "1", "3", "4", "5"]) {
      app.resize(w, h)
      app.press(key)
      const s = screen().join("\n")
      assert.ok(!/▶ PLAY|\+ QUEUE|◎ RADIO/.test(s), `${w}×${h} view ${key}`)
      const transports = (s.match(/◀◀/g) ?? []).length
      assert.ok(transports <= 1, `${w}×${h} view ${key}: ${transports} transports`)
    }
  }
  app.press("2")
  app.resize(81, 22)
})

test("menu screenshots' state: the menu over a song row at 160×48 and 81×22", () => {
  for (const [w, h] of [[160, 48], [81, 22]] as const) {
    app.resize(w, h)
    screen()
    const y = rowOf(results[2]!)
    rightClick(w > 100 ? 80 : 20, y)
    const s = screen()
    assert.ok(s.some((l) => l.includes("Add to queue")), `${w}×${h}`)
    console.log(`\n--- menu ${w}×${h} ---\n${s.join("\n")}`)
    app.press("escape")
  }
  app.resize(81, 22)
})
