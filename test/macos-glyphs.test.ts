/**
 * macOS terminals draw only what their fonts have (odd/tasks/macos-terminals.md): under the
 * Terminal.app and iTerm2 profiles, every character ytm puts on the screen, at every layout, view,
 * visualizer and overlay, is in SF Mono ∩ Menlo (their cmaps: test/fixtures/macos-fonts.json), or
 * is braille (Apple Braille), a Nerd Font icon (only with the font installed) or song text.
 */
import assert from "node:assert/strict"
import { after, test } from "node:test"
import { createTestApp } from "tui"
import { offline } from "./offline.ts"
import { macFontHas } from "./macos-fonts.ts"
import { sleep, waitFor } from "./helpers.ts"

const env = await offline("macos-glyphs")
const { MAC_SAFE, macSafe } = await import("../src/ui/glyphs.ts")
const { Client } = await import("../src/client.ts")

after(async () => {
  await env.cleanup()
})

test("MAC_SAFE is exactly the code points both SF Mono's and Menlo's cmaps have", () => {
  const all = (r: [number, number][]) => r.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i))
  const safe = all(MAC_SAFE)
  const both = [] as number[]
  for (let cp = 0; cp < 0x30000; cp++) if (macFontHas(cp, "sfMono") && macFontHas(cp, "menlo")) both.push(cp)
  assert.deepEqual(safe, both)
})

/** What the allowlist lets through besides the fonts, by kind; anything else fails. */
function why(cp: number): string | null {
  if (cp < 0x7f || macFontHas(cp, "sfMono") && macFontHas(cp, "menlo")) return "font"
  if (cp >= 0x2800 && cp <= 0x28ff) return "braille"
  if ((cp >= 0xe000 && cp <= 0xf8ff) || cp >= 0xf0000) return "nerd"
  // Song text (titles in any script, emoji): macSafe's content rule, never a symbol, box or block.
  if (macSafe(cp) && (/[\p{L}\p{M}\p{N}\p{P}\p{Zs}]/u.test(String.fromCodePoint(cp)) || (cp >= 0x1f000 && /\p{Extended_Pictographic}/u.test(String.fromCodePoint(cp))))) return "text"
  return null
}

for (const profile of ["apple", "iterm"] as const) {
  test(`${profile}: every character drawn at every layout is one its fonts have`, { timeout: 120_000 }, async () => {
    process.env.YTM_TERMINAL = profile
    const { createYtm } = await import("../src/tui/app.ts")
    const ytm = createYtm()
    const app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
    const daemon = await Client.connect()
    const bad = new Map<string, Set<string>>()
    const kinds = new Map<string, number>()
    const collect = (where: string) => {
      const cv = ytm.debug.canvas
      for (let i = 0; i < cv.cols * cv.rows; i++) {
        const c = cv.ch[i]!
        const s = c === -1 ? (cv.clusters.get(i) ?? "") : c > 0 ? String.fromCodePoint(c) : ""
        for (const ch of s) {
          const kind = why(ch.codePointAt(0)!)
          if (kind) kinds.set(kind, (kinds.get(kind) ?? 0) + 1)
          else {
            const key = `U+${ch.codePointAt(0)!.toString(16).toUpperCase()} ${ch}`
            if (!bad.has(key)) bad.set(key, new Set())
            bad.get(key)!.add(where)
          }
        }
      }
    }
    const tick = async (ms = 60) => {
      await sleep(ms)
      app.advance(16)
    }
    try {
      assert.equal(ytm.terminalReport().profile.glyphs, "mac")
      await waitFor(() => ytm.state.connected && !ytm.state.home.loading, 20_000, "the TUI to reach the daemon")
      await daemon.call("play", { query: "get lucky", when: "now" })
      await waitFor(() => !!ytm.state.remote.track && ytm.state.queue.length > 5, 10_000, "a song playing")
      await tick(1500)
      // Every layout (§8) and the owner's 245×74.
      for (const [w, h] of [[245, 74], [160, 48], [150, 40], [128, 40], [96, 30], [81, 22], [56, 28], [60, 10], [50, 5], [16, 1]] as const) {
        app.resize(w, h)
        for (const focus of ["player", "list", "nav", "viz"] as const) {
          ytm.state.focus = focus
          await tick()
          collect(`home ${focus} ${w}x${h}`)
        }
      }
      app.resize(160, 48)
      for (const mode of ["terrain", "spectrum", "waves", "scope", "mirror", "radial", "spectrogram", "sun"]) {
        await ytm.run("viz", { mode }).catch(() => undefined)
        await tick(400)
        collect(`viz ${mode}`)
        await ytm.run("fullscreen", {})
        await tick(300)
        collect(`fullscreen ${mode}`)
        await ytm.run("fullscreen", {})
      }
      for (const view of ["search", "library", "queue", "now", "home"]) {
        await ytm.run("view", { name: view }).catch(() => undefined)
        await tick(400)
        collect(`view ${view}`)
      }
      await ytm.run("search", { query: "daft punk" }).catch(() => undefined)
      await tick(800)
      collect("search results")
      await ytm.run("view", { name: "home" })
      await ytm.run("settings", {})
      await tick()
      collect("settings")
      await ytm.run("settings", {})
      app.press("?")
      await tick()
      collect("help")
      app.press("escape")
      ytm.state.focus = "player"
      app.press("shift+f10")
      await tick()
      collect("menu")
      app.press("escape")
      await tick()
      // Hovers: every hit target under the pointer once (icon buttons, rows, keycaps).
      for (const h of ytm.debug.hits().slice(0, 120)) {
        app.input(`\x1b[<35;${h.x + 1};${h.y + 1}M`)
        await tick(20)
        collect("hover")
      }
    } finally {
      ytm.dispose()
      daemon.close()
    }
    assert.ok((kinds.get("font") ?? 0) > 1000, "the screens were drawn")
    assert.deepEqual([...bad].map(([k, v]) => `${k} (${[...v].slice(0, 3).join(", ")})`), [], "characters outside SF Mono ∩ Menlo, braille, Nerd icons and song text")
  })
}
