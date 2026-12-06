import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { loadavg as osLoad, tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, test } from "node:test"
import { createTestApp } from "tui"
import { createYtm, type Ytm } from "../src/app.ts"
import { Client } from "../src/client.ts"
import { LAYOUTS, pickRow } from "../src/ui/layout.ts"
import { tile, type Tile, WIN_IDS, type WinId, type WmConfig } from "../src/ui/wm.ts"
import { isolate, sleep, waitFor } from "./helpers.ts"

const env = isolate("responsive")
const stateDir = mkdtempSync(join(tmpdir(), "ytm-wm-"))
let ytm: Ytm
let app: ReturnType<typeof createTestApp>
let client: Client
let title = ""

/** Every size the owner listed, with the layout row it must get. */
const SIZES: [number, number, string][] = [
  [160, 48, "large"],
  [150, 44, "large"],
  [150, 30, "medium"],
  [120, 24, "medium"],
  [119, 24, "medium"],
  [89, 24, "medium"],
  [81, 22, "small"],
  [80, 24, "medium"],
  [79, 12, "small"],
  [60, 20, "small"],
  [50, 12, "small"],
  [49, 8, "mini"],
  [36, 5, "mini"],
  [35, 4, "micro"],
  [40, 2, "micro"],
  [30, 1, "micro"],
  [20, 1, "micro"],
  [19, 1, "nano"],
  [12, 1, "nano"],
  [11, 1, "tooSmall"],
]

before(async () => {
  ytm = createYtm()
  app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
  client = await Client.connect()
  await waitFor(() => ytm.state.connected && !ytm.state.home.loading, 30_000, "the TUI to reach the daemon")
  await client.call("play", { query: "Daft Punk Get Lucky", when: "now" })
  await waitFor(() => ytm.state.remote.playing && ytm.state.remote.track, 20_000, "playing")
  title = ytm.state.remote.track!.title
})

after(async () => {
  ytm?.dispose()
  client?.close()
  rmSync(stateDir, { recursive: true, force: true })
  await env.cleanup()
})

const text = () => app.screen().join("\n")
/** The Classic skin's desk color (src/ui/skin.ts): the empty background. */
const desk = () => "#0c0c12"

/** Every drawn cell (not desk) sits inside a region the frame registered. */
function cellsOutside(W: number, H: number, deskBg: string): string[] {
  const regions = ytm.debug.regions()
  const out: string[] = []
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = app.cell(x, y)
      if ((c.text === " " || c.text === "") && c.bg === deskBg) continue
      if (!regions.some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h)) out.push(`${x},${y} ${JSON.stringify(c.text)}`)
    }
  return out
}

/** Each framed window's corners, rails and bottom edge on its exact border cells. */
function frameErrors(): string[] {
  const errs: string[] = []
  for (const r of ytm.debug.regions().filter((r) => r.framed)) {
    const at = (x: number, y: number) => app.cell(x, y).text
    const want = (x: number, y: number, ch: string) => {
      if (at(x, y) !== ch) errs.push(`${r.id} (${x},${y}) is ${JSON.stringify(at(x, y))}, want ${ch}`)
    }
    want(r.x, r.y, "╭")
    want(r.x + r.w - 1, r.y, "╮")
    const last = r.open ? r.y + r.h - 1 : r.y + r.h - 2
    for (let y = r.y + 1; y <= last; y++) {
      want(r.x, y, "│")
      want(r.x + r.w - 1, y, "│")
    }
    if (!r.open) {
      want(r.x, r.y + r.h - 1, "╰")
      want(r.x + r.w - 1, r.y + r.h - 1, "╯")
      for (let x = r.x + 1; x < r.x + r.w - 1; x++) want(x, r.y + r.h - 1, "─")
    }
  }
  return errs
}

test("every layout at its boundary sizes: the row, no size message from 12×1, cells inside regions, joined frames", async () => {
  await client.call("pause")
  await waitFor(() => ytm.state.remote.paused, 5000, "paused")
  for (const [w, h, name] of SIZES) {
    app.resize(w, h)
    const s = text()
    assert.equal(ytm.debug.layout(), name, `${w}×${h}`)
    if (w >= 12) assert.ok(!s.includes("Terminal too small"), `${w}×${h} shows the size message`)
    const outside = cellsOutside(w, h, desk())
    assert.deepEqual(outside.slice(0, 5), [], `${w}×${h}: cells outside every region`)
    assert.deepEqual(frameErrors().slice(0, 5), [], `${w}×${h}: frames`)
    if (w >= 20) {
      assert.ok(s.includes(title.slice(0, 4)), `${w}×${h}: the title (${title.slice(0, 4)}) on screen:\n${s}`)
      // The time: as text, or as a clock drawn in blocks (the Main window's 7 segments, the mini card's 3×3).
      const clock = ytm.debug.layout() === "mini" || ytm.debug.tiling()?.tiles.some((t) => t.id === "main" && t.mode !== "shade")
      assert.ok(clock || /\d:\d\d/.test(s), `${w}×${h}: the time`)
    }
    if (w < 12) assert.ok(!s.includes("Terminal too small"))
  }
  app.resize(11, 1)
  assert.equal(app.screen()[0]!.trim(), "too small")
  app.resize(5, 1)
  assert.equal(app.screen()[0]!.trim(), "")
  await client.call("resume")
  await waitFor(() => ytm.state.remote.playing, 5000, "playing again")
})

test("resize sweep 300×100 → 1×1 → 300×100: no throw, every frame ≤ 8 ms", () => {
  const sizes: [number, number][] = []
  for (let k = 0; k <= 299; k++) sizes.push([300 - k, Math.max(1, 100 - Math.round((k * 99) / 299))])
  const all = [...sizes, ...sizes.slice().reverse()]
  const from = ytm.frameTimes.length
  for (const [w, h] of all) {
    app.resize(w, h)
    app.screen()
  }
  const wall = ytm.frameTimes.slice(from)
  const cpu = ytm.frameCpu.slice(from)
  const stats = (xs: number[]) => {
    const s = xs.slice().sort((a, b) => a - b)
    return `p50 ${s[s.length >> 1]!.toFixed(2)} p95 ${s[Math.floor(s.length * 0.95)]!.toFixed(2)} max ${s[s.length - 1]!.toFixed(2)} ms`
  }
  const slow = (xs: number[]) => xs.map((t, i) => [t, i] as const).sort((a, b) => b[0] - a[0]).slice(0, 3).map(([t, i]) => `${t.toFixed(1)} ms @ ${all[i]?.join("×")}`).join(", ")
  console.log(`sweep: ${all.length} sizes, ${wall.length} frames; CPU ${stats(cpu)}; wall ${stats(wall)} (slowest wall: ${slow(wall)}; load average ${await_load()})`)
  assert.ok(wall.length >= all.length - 2, "a frame per size")
  // The frame's own cost: CPU time on the UI thread (a loaded machine can preempt the thread mid-frame;
  // wall time is reported above).
  assert.ok(Math.max(...cpu) <= 8, `worst frame ${Math.max(...cpu).toFixed(2)} ms CPU: ${slow(cpu)}`)
})

/** The machine's 1-minute load average, for the log. */
function await_load(): string {
  return (osLoad()[0] ?? 0).toFixed(1)
}

// ── Window manager ──

const cfg = (visible: WinId[], o: Partial<WmConfig> = {}): WmConfig => ({ visible, shaded: [], recency: {}, full: null, tab: null, ...o })
const rects = (ts: Tile[]) => ts.map((t) => `${t.id}:${t.x},${t.y},${t.w}x${t.h}:${t.mode}`)

test("WM: each window toggled at 160×48, 120×30, 81×22 and 60×20 → the expected set and rects", () => {
  const at = (w: number, h: number, vis: WinId[], o: Partial<WmConfig> = {}) => rects(tile(pickRow(w, h), w, h, cfg(vis, o)).tiles)
  // 160×48, all on (the large default): the dock column left, Browser + Playlist on the right.
  assert.deepEqual(at(160, 48, WIN_IDS), [
    "main:0,0,56x16:full",
    "eq:0,16,56x13:full",
    "viz:0,29,56x9:full",
    "art:0,38,56x10:full",
    "browser:57,0,70x48:full",
    "playlist:127,0,33x48:full",
  ])
  // Each window off in turn at 160×48: the rest close up.
  assert.deepEqual(at(160, 48, ["main", "eq", "viz", "browser"]), ["main:0,0,56x16:full", "eq:0,16,56x13:full", "viz:0,29,56x19:full", "browser:57,0,103x48:full"])
  assert.deepEqual(at(160, 48, ["browser", "playlist"]), ["browser:0,0,112x48:full", "playlist:112,0,48x48:full"])
  // 120×30 (medium): the dock column still left.
  assert.deepEqual(at(120, 30, ["main", "viz", "browser"]), ["main:0,0,56x16:full", "viz:0,16,56x14:full", "browser:57,0,63x30:full"])
  assert.deepEqual(at(120, 30, ["main", "eq", "browser"]), ["main:0,0,56x16:full", "eq:0,16,56x13:full", "browser:57,0,63x30:full"])
  // 81×22 (small): the dock on top.
  assert.deepEqual(at(81, 22, ["main", "browser"], { shaded: ["main"] }), ["main:0,0,81x1:shade", "browser:0,1,81x21:full"])
  assert.deepEqual(at(81, 22, ["main", "viz", "browser"], { shaded: ["main"] }), ["main:0,0,81x1:shade", "viz:0,1,81x6:full", "browser:0,7,81x15:full"])
  assert.deepEqual(at(81, 22, ["viz", "browser"]), ["viz:0,0,81x6:full", "browser:0,6,81x16:full"])
  // 60×20 (small): Playlist under the Browser (too narrow side by side).
  assert.deepEqual(at(60, 20, ["main", "browser", "playlist"], { shaded: ["main"] }), ["main:0,0,60x1:shade", "browser:0,1,60x13:full", "playlist:0,14,60x6:full"])
  assert.deepEqual(at(60, 20, ["main", "browser", "art"], { shaded: ["main"] }), ["main:0,0,60x1:shade", "art:0,1,60x11:full", "browser:0,12,60x8:full"])
})

test("WM: the degrade order — EQ to windowshade, then Main, then tabs", () => {
  // Main + EQ + Viz + Browser at their minimums: 6 + 9 + 5 + 8 = 28 rows.
  const vis: WinId[] = ["main", "eq", "viz", "browser"]
  const full = tile(pickRow(60, 28), 60, 28, cfg(vis))
  assert.deepEqual(full.degraded, [])
  // 60×20: EQ collapses first (6 + 1 + 5 + 8 = 20).
  const one = tile(pickRow(60, 20), 60, 20, cfg(vis))
  assert.deepEqual(one.degraded, ["eq"])
  assert.deepEqual(rects(one.tiles), ["main:0,0,60x6:mini", "eq:0,6,60x1:shade", "viz:0,7,60x5:full", "browser:0,12,60x8:full"])
  // 60×15: then Main (1 + 1 + 5 + 8 = 15).
  const two = tile(pickRow(60, 15), 60, 15, cfg(vis))
  assert.deepEqual(two.degraded, ["eq", "main"])
  assert.deepEqual(rects(two.tiles), ["main:0,0,60x1:shade", "eq:0,1,60x1:shade", "viz:0,2,60x5:full", "browser:0,7,60x8:full"])
  // Everything on at 60×14: even collapsed it doesn't fit → tabs, newest first; Tab-selected wins.
  const now = 1000
  const three = tile(pickRow(60, 14), 60, 14, cfg(WIN_IDS, { recency: { viz: now, eq: now - 1 } }))
  assert.ok(three.strip, "a tab strip")
  assert.deepEqual(three.strip!.tabs.slice(0, 2), ["viz", "eq"])
  assert.equal(three.strip!.sel, "viz")
  assert.deepEqual(rects(three.tiles), ["viz:0,1,60x13:full"])
  const four = tile(pickRow(60, 14), 60, 14, cfg(WIN_IDS, { recency: { viz: now }, tab: "browser" }))
  assert.deepEqual(rects(four.tiles), ["browser:0,1,60x13:full"])
  // A window just toggled on wins space: the newest of Art and Main gets the spare rows.
  const art = tile(pickRow(60, 24), 60, 24, cfg(["main", "art", "browser"], { recency: { art: now, main: now - 5 } }))
  assert.deepEqual(rects(art.tiles), ["main:0,0,60x6:mini", "art:0,6,60x10:full", "browser:0,16,60x8:full"])
  const main = tile(pickRow(60, 24), 60, 24, cfg(["main", "art", "browser"], { recency: { art: now - 5, main: now } }))
  assert.deepEqual(rects(main.tiles), ["main:0,0,60x10:mini", "art:0,10,60x6:full", "browser:0,16,60x8:full"])
})

test("WM: no window outside the terminal or overlapping another, 12×1 … 300×100, every set", () => {
  let checked = 0
  for (let w = 12; w <= 300; w += 7)
    for (let h = 1; h <= 100; h += 3) {
      const row = pickRow(w, h)
      for (let mask = 1; mask < 64; mask++) {
        const vis = WIN_IDS.filter((_id, k) => mask & (1 << k))
        for (const full of [null, vis[0]!]) {
          if (!row.wm && !full) continue
          const tl = tile(row, w, h, cfg(vis, { full, shaded: mask & 1 ? ["main"] : [] }))
          const ts = tl.tiles
          for (const t of ts) assert.ok(t.x >= 0 && t.y >= 0 && t.w >= 1 && t.h >= 1 && t.x + t.w <= w && t.y + t.h <= h, `${w}×${h} ${vis} ${JSON.stringify(t)}`)
          for (let a = 0; a < ts.length; a++)
            for (let b = a + 1; b < ts.length; b++) {
              const p = ts[a]!
              const q = ts[b]!
              const overlap = p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h
              assert.ok(!overlap, `${w}×${h} ${vis}: ${JSON.stringify(p)} overlaps ${JSON.stringify(q)}`)
            }
          if (tl.strip) assert.ok(ts.every((t) => t.y > tl.strip!.y), "tabs below the strip")
          checked++
        }
      }
    }
  console.log(`wm: ${checked} tilings checked`)
})

test("WM in the app: Alt+V toggles at 81×22, F maximizes and restores, visibility saved per size class", async () => {
  process.env.YTM_STATE = join(stateDir, "state.json")
  try {
    app.resize(81, 22)
    assert.equal(ytm.debug.layout(), "small")
    const ids = () => ytm.debug.tiling()!.tiles.map((t) => t.id)
    assert.deepEqual(ids(), ["main", "browser"])
    app.press("alt+v")
    app.screen()
    assert.deepEqual(ids(), ["main", "viz", "browser"])
    const saved = JSON.parse(readFileSync(process.env.YTM_STATE, "utf8"))
    assert.deepEqual(saved.ui.panels.small, { main: true, eq: false, viz: true, browser: true, playlist: false, art: false, "main.shade": true })
    // The large class keeps its own picks.
    app.resize(160, 48)
    assert.deepEqual(ids(), ["main", "eq", "viz", "art", "browser", "playlist"])
    app.resize(81, 22)
    assert.ok(ids().includes("viz"))
    // F on the Visualization: the whole terminal; F again restores.
    while (ytm.state.focus !== "viz") app.press("tab")
    app.press("F")
    app.screen()
    assert.deepEqual(rects(ytm.debug.tiling()!.tiles), ["viz:0,0,81x22:full"])
    app.press("F")
    app.screen()
    assert.ok(ytm.debug.tiling()!.tiles.length > 1)
    // f maximizes the Visualization at any size, even 20×3 (no chrome).
    app.resize(20, 3)
    app.press("f")
    app.screen()
    assert.deepEqual(rects(ytm.debug.tiling()!.tiles), ["viz:0,0,20x3:full"])
    app.press("f")
    // A second UI reads the saved picks.
    const again = createYtm()
    const second = createTestApp({ ...again.options, columns: 81, rows: 22 })
    second.screen()
    assert.ok(again.debug.tiling()!.tiles.some((t) => t.id === "viz"), "Visualization saved for the small class")
    again.dispose()
    app.press("alt+v")
    app.resize(160, 48)
  } finally {
    delete process.env.YTM_STATE
  }
})

test("frames: each window's corners and rails on its border cells at 160×48, 120×30 and 81×22", () => {
  for (const [w, h] of [[160, 48], [120, 30], [81, 22]] as const) {
    app.resize(w, h)
    app.screen()
    assert.ok(ytm.debug.regions().filter((r) => r.framed).length >= 1)
    assert.deepEqual(frameErrors(), [], `${w}×${h}`)
    // No – × controls in any title bar.
    for (const r of ytm.debug.regions().filter((r) => r.framed)) {
      const row = app.screen()[r.y]!.slice(r.x, r.x + r.w)
      assert.ok(!/[–×]/.test(row), `${r.id} title bar: ${row}`)
    }
  }
})

test("layout rows: a table, first fit wins, every size has one", () => {
  for (let w = 1; w <= 300; w += 3) for (let h = 1; h <= 100; h += 3) assert.ok(LAYOUTS.some((l) => l.fits(w, h)))
  assert.equal(pickRow(81, 22).sizeClass, "small")
  assert.equal(pickRow(150, 44).sizeClass, "large")
  assert.equal(pickRow(149, 44).sizeClass, "medium")
  void sleep
})
