/**
 * Icons = nerd without a Nerd symbols font installed (the owner's Ptyxis tofu): the TUI draws the
 * plain Unicode set (no private-use code points anywhere on screen) and says so once; with the
 * font, the Nerd glyphs.
 */
import assert from "node:assert/strict"
import { writeFileSync } from "node:fs"
import { after, test } from "node:test"
import { createTestApp } from "tui"
import { createYtm } from "../src/tui/app.ts"
import { isolate, sleep } from "./helpers.ts"

const env = isolate("icons")
after(() => env.cleanup())

const PUA = /[\u{E000}-\u{F8FF}\u{F0000}-\u{FFFFD}]/u

for (const installed of [false, true]) {
  test(`icons = nerd, Nerd font ${installed ? "installed: Nerd glyphs" : "missing: Unicode icons, a toast, no tofu"}`, async () => {
    writeFileSync(process.env.YTM_STATE!, JSON.stringify({ ui: { icons: "nerd", iconsV: 2 } }))
    process.env.YTM_NERD_FONT = installed ? "1" : "0"
    const ytm = createYtm({})
    const app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
    try {
      await sleep(300)
      app.advance(16)
      const text = app.screen().join("\n")
      assert.equal(PUA.test(text), installed, installed ? "Nerd glyphs drawn" : "no private-use glyph (tofu) on screen")
      if (!installed) assert.match(ytm.state.toast?.text ?? "", /Nerd Font not installed: using basic icons · ytm fonts install/)
    } finally {
      ytm.dispose()
      delete process.env.YTM_NERD_FONT
    }
  })
}

test("icons = auto (the default, and what older configs move to): Nerd where it keeps to one cell, else Unicode, no toast", async () => {
  for (const [mono, nerd] of [["1", true], ["0", false]] as const) {
    // An older config (no iconsV) saying unicode moves to auto.
    writeFileSync(process.env.YTM_STATE!, JSON.stringify({ ui: { icons: "unicode" } }))
    process.env.YTM_NERD_FONT = mono
    const ytm = createYtm({})
    const app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
    try {
      await sleep(300)
      app.advance(16)
      assert.equal(PUA.test(app.screen().join("\n")), nerd, `mono font ${mono}`)
      assert.doesNotMatch(ytm.state.toast?.text ?? "", /Nerd Font not installed/)
    } finally {
      ytm.dispose()
      delete process.env.YTM_NERD_FONT
    }
  }
})
