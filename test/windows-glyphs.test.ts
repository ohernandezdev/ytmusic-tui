/**
 * Windows terminals draw only what they can (src/ui/glyphs.ts, odd/tasks/windows.md): under the
 * Windows console and Windows Terminal profiles, every character ytm puts on the screen, at every
 * layout, view, visualizer and overlay, is one the census measured as drawn there
 * (test/fixtures/windows-census.json, from screenshots of the win11-lab VM), never a color emoji;
 * in the console it is also one Consolas has, or braille, or song text.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { after, test } from "node:test"
import { createTestApp } from "tui"
import { offline } from "./offline.ts"
import { sleep, waitFor } from "./helpers.ts"

const env = await offline("windows-glyphs")
const { CONSOLAS, conhostGlyph, warpGlyph, wtGlyph, wtModernGlyph } = await import("../src/ui/glyphs.ts")
const { detectTerminal, withDa1, PROFILES } = await import("../src/ui/terminal.ts")
const { Client } = await import("../src/client.ts")

const census = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "windows-census.json"), "utf8")) as Record<string, { missing: number[]; emoji?: number[] }> & { inventory: number[] }
const bad = (key: string) => new Set([...census[key]!.missing, ...(census[key]!.emoji ?? [])])
const inConsolas = (cp: number) => CONSOLAS.some(([a, b]) => cp >= a && cp <= b)
const text = (cp: number) => /[\p{L}\p{M}\p{N}\p{P}\p{Zs}]/u.test(String.fromCodePoint(cp))

after(async () => {
  await env.cleanup()
})

test("profiles: WT_SESSION is Windows Terminal, else the console on win32; DA1 with sixel upgrades WT", () => {
  assert.equal(detectTerminal({ WT_SESSION: "x" }, "", "win32").id, "windows-terminal")
  assert.equal(detectTerminal({}, "", "win32").id, "conhost")
  const wt = PROFILES["windows-terminal"]
  assert.equal(wt.glyphs, "wt")
  assert.equal(wt.sextants, false)
  assert.equal(withDa1(wt, false), wt)
  const modern = withDa1(wt, true)
  assert.equal(modern.sextants, true)
  assert.equal(modern.glyphs, "wt")
  assert.equal(withDa1(PROFILES.conhost, true), PROFILES.conhost, "the console never draws sextants")
  assert.equal(PROFILES.conhost.glyphs, "conhost")
  const warp = detectTerminal({ TERM_PROGRAM: "WarpTerminal" }, "", "win32")
  assert.equal(warp.glyphs, "warp")
  assert.equal(warp.sextants, false)
  assert.equal(detectTerminal({ TERM_PROGRAM: "WarpTerminal" }, "", "darwin"), PROFILES.warp, "Warp elsewhere isn't measured: unchanged")
})

test("every glyph ytm draws maps to one the census saw drawn", () => {
  const sets = [
    ["conhost", conhostGlyph, bad("conhost")],
    ["wt-1.18", wtGlyph, bad("wt-1.18")],
    ["wt-1.25", wtModernGlyph, bad("wt-1.25")],
    ["warp", warpGlyph, bad("warp")],
  ] as const
  for (const [name, map, missing] of sets) {
    const wrong = census.inventory.filter((cp) => cp > 0x7f && !/\p{C}/u.test(String.fromCodePoint(cp))).filter((cp) => missing.has(map(cp)) && !text(cp))
    assert.deepEqual(wrong.map((cp) => `U+${cp.toString(16)}→U+${map(cp).toString(16)}`), [], name)
  }
  for (const cp of census.inventory) {
    const to = conhostGlyph(cp)
    if (to > 0x7f && !(to >= 0x2800 && to <= 0x28ff) && !text(to)) assert.ok(inConsolas(to), `U+${cp.toString(16)} → U+${to.toString(16)} isn't in Consolas`)
  }
})

/** Why a character is fine on this profile, or null. */
function why(cp: number, profile: "conhost" | "wt-1.18" | "wt-1.25"): string | null {
  if (cp < 0x7f) return "ascii"
  if (text(cp) || (cp >= 0x1f000 && /\p{Extended_Pictographic}/u.test(String.fromCodePoint(cp)))) return "text"
  if (bad(profile).has(cp)) return null
  if (profile === "conhost") return inConsolas(cp) ? "font" : cp >= 0x2800 && cp <= 0x28ff ? "braille" : null
  return "font"
}

for (const [id, profile, sixel] of [["conhost", "conhost", false], ["windows-terminal", "wt-1.18", false], ["windows-terminal", "wt-1.25", true]] as const) {
  test(`${profile}: every character drawn at every layout is one it draws`, { timeout: 120_000 }, async () => {
    process.env.YTM_TERMINAL = id
    const { createYtm } = await import("../src/tui/app.ts")
    const ytm = createYtm()
    const app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
    if (sixel) ytm.sixelSupported()
    const daemon = await Client.connect()
    const wrong = new Map<string, Set<string>>()
    let drawn = 0
    const collect = (where: string) => {
      const cv = ytm.debug.canvas
      for (let i = 0; i < cv.cols * cv.rows; i++) {
        const c = cv.ch[i]!
        const s = c === -1 ? (cv.clusters.get(i) ?? "") : c > 0 ? String.fromCodePoint(c) : ""
        for (const ch of s) {
          drawn++
          if (why(ch.codePointAt(0)!, profile)) continue
          const key = `U+${ch.codePointAt(0)!.toString(16).toUpperCase()} ${ch}`
          if (!wrong.has(key)) wrong.set(key, new Set())
          wrong.get(key)!.add(where)
        }
      }
    }
    const tick = async (ms = 60) => {
      await sleep(ms)
      app.advance(16)
    }
    try {
      assert.equal(ytm.terminalReport().profile.id, id)
      await waitFor(() => ytm.state.booted && !ytm.state.home.loading, 20_000, "the TUI to reach the daemon")
      await daemon.call("play", { query: "get lucky", when: "now" })
      await waitFor(() => !!ytm.state.remote.track && ytm.state.queue.length > 5, 10_000, "a song playing")
      await tick(1500)
      for (const [w, h] of [[160, 48], [150, 40], [120, 30], [96, 30], [81, 22], [60, 10], [16, 1]] as const) {
        app.resize(w, h)
        for (const focus of ["player", "list", "nav", "viz"] as const) {
          ytm.state.focus = focus
          await tick()
          collect(`home ${focus} ${w}x${h}`)
        }
      }
      app.resize(150, 40)
      for (const mode of ["terrain", "spectrum", "waves", "scope", "mirror", "radial", "spectrogram", "sun"]) {
        await ytm.run("viz", { mode }).catch(() => undefined)
        await tick(400)
        collect(`viz ${mode}`)
      }
      for (const view of ["search", "library", "queue", "now", "home"]) {
        await ytm.run("view", { name: view }).catch(() => undefined)
        await tick(400)
        collect(`view ${view}`)
      }
      await ytm.run("settings", {})
      await tick()
      collect("settings")
      await ytm.run("settings", {})
      app.press("?")
      await tick()
      collect("help")
      app.press("escape")
      await tick()
    } finally {
      ytm.dispose()
      daemon.close()
      delete process.env.YTM_TERMINAL
    }
    assert.ok(drawn > 1000, "the screens were drawn")
    assert.deepEqual([...wrong].map(([k, v]) => `${k} (${[...v].slice(0, 3).join(", ")})`), [], `characters ${profile} doesn't draw`)
  })
}

test("round 2: full-size glyphs from each terminal's own font", async () => {
  const { solidHeartsOnly, BRAILLE_BARS } = await import("../src/ui/glyphs.ts")
  const { edges } = await import("../src/ui/components/core.ts")
  const g = (map: (cp: number) => number, s: string) => String.fromCodePoint(map(s.codePointAt(0)!))
  // R4 (Cascadia Mono) and R5 (Hack): no fallback-font symbol for an icon.
  for (const [from, to] of [["⌕", "/"], ["⚙", "☼"], ["⇄", "↔"], ["↻", "∞"], ["♡", "♥"], ["✦", "◆"], ["⏸", "▐"]]) assert.equal(g(wtGlyph, from!), to, `wt ${from}`)
  for (const [from, to] of [["⌕", "/"], ["⌂", "~"], ["⚙", "⊛"], ["✓", "√"], ["♫", "♪"], ["♡", "♥"]]) assert.equal(g(warpGlyph, from!), to, `warp ${from}`)
  // R6: Warp's dashed verticals are its line height (1.2), not the glyphs: frames stay box drawing.
  assert.equal(g(warpGlyph, "│"), "│")
  assert.equal(g(wtModernGlyph, "⌕"), "/")
  assert.equal(edges({ frames: "light" }).left, 0x2502)
  // R2, R3.
  assert.deepEqual(BRAILLE_BARS.map((c) => conhostGlyph(c)), BRAILLE_BARS, "the console's waveform glyphs are drawn as they are")
  assert.ok(solidHeartsOnly("conhost") && solidHeartsOnly("wt") && solidHeartsOnly("warp") && !solidHeartsOnly("mac") && !solidHeartsOnly("any"))
})
