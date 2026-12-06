/**
 * DESIGN.md §17 icon safe area, on the canvas: every icon owns its slot plus one blank cell left
 * and right; no other glyph or icon lands there. At every size class, ES and EN, on the main
 * views, and again after hovering every interactive element.
 */
import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { createTestApp } from "tui"
import { createYtm, type Ytm } from "../src/tui/app.ts"
import { isolate, sleep, waitFor } from "./helpers.ts"

const env = isolate("safe-area")
let ytm: Ytm
let app: ReturnType<typeof createTestApp>

before(async () => {
  ytm = createYtm({})
  app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
  await waitFor(() => ytm.state.connected && !ytm.state.home.loading, 30_000, "the TUI to reach the daemon")
})
after(async () => {
  ytm?.dispose()
  await env.cleanup()
})

type R = { x: number; y: number; w: number; h: number }

/** The violations on the current canvas. */
function violations(): string[] {
  const cv = ytm.debug.canvas
  const out: string[] = []
  const ch = (x: number, y: number) => {
    const c = cv.ch[y * cv.cols + x]!
    return c === -1 ? (cv.clusters.get(y * cv.cols + x) ?? "") : c <= 0 ? "" : String.fromCodePoint(c)
  }
  const slots = cv.iconSlots as R[]
  slots.forEach((s, i) => {
    for (let y = s.y; y < s.y + s.h; y++) {
      for (const x of [s.x - 1, s.x + s.w]) {
        if (x < 0 || x >= cv.cols) continue
        const c = ch(x, y)
        if (c.trim()) out.push(`icon ${s.w}×${s.h} at ${s.x},${s.y}: "${c}" in its safe cell ${x},${y}`)
      }
    }
    slots.forEach((o, j) => {
      if (j <= i) return
      if (o.x < s.x + s.w + 1 && s.x < o.x + o.w + 1 && o.y < s.y + s.h && s.y < o.y + o.h) out.push(`icons at ${s.x},${s.y} and ${o.x},${o.y} touch`)
    })
  })
  return out
}

const sizes: [number, number][] = [
  [160, 48],
  [128, 40],
  [96, 30],
  [56, 28],
  [40, 10],
]
const views: [string, () => unknown][] = [
  ["home/queue", () => ytm.run("view", { name: "queue" })],
  ["home/explore", () => ytm.run("view", { name: "explore" })],
  ["home/now", () => ytm.run("view", { name: "now" })],
  ["library", () => ytm.run("view", { name: "library" })],
  ["search", () => ytm.run("view", { name: "search" })],
]

for (const lang of ["es", "en"] as const) {
  test(`icon safe area (${lang}): every size class and view, before and after hovering everything`, async () => {
    await ytm.run("lang", { lang })
    const all: string[] = []
    for (const [w, h] of sizes) {
      app.resize(w, h)
      for (const [name, open] of views) {
        await open()
        ytm.state.focus = "player"
        await sleep(30)
        app.settle()
        for (const v of violations()) all.push(`${w}×${h} ${name}: ${v}`)
        // The keycap bar's content keeps 2 cells of room inside its frame on both sides.
        const bar = ytm.debug.canvas.marks.get("E17")
        if (bar) {
          const cv = ytm.debug.canvas
          for (let y = bar.y + 1; y < bar.y + bar.h - 1; y++) {
            for (const x of [bar.x + 1, bar.x + 2, bar.x + bar.w - 3, bar.x + bar.w - 2]) {
              const c = cv.ch[y * cv.cols + x]!
              if (c > 0x20) all.push(`${w}×${h} ${name}: the keycap bar touches its frame at ${x},${y} ("${String.fromCodePoint(c)}")`)
            }
          }
        }
        // Hover every interactive element, re-checking each time.
        const hits = (ytm.debug.hits() as { x: number; y: number; w: number; h: number }[]).slice(0, 80)
        for (const r of hits) {
          app.input(`\x1b[<35;${r.x + 1 + Math.floor(r.w / 2)};${r.y + 1 + Math.floor(r.h / 2)}M`)
          app.settle()
          for (const v of violations()) all.push(`${w}×${h} ${name} hover ${r.x},${r.y}: ${v}`)
        }
        app.input(`\x1b[<35;1;1M`)
      }
    }
    app.resize(160, 48)
    await ytm.run("view", { name: "queue" })
    const unique = [...new Set(all)]
    if (process.env.SAFE_DUMP) (await import("node:fs")).writeFileSync(process.env.SAFE_DUMP, unique.join("\n"))
    assert.deepEqual(unique.slice(0, 30), [], `${unique.length} violations`)
  })
}
