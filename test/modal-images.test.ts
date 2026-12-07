/**
 * Every modal over a screen of images, on every image path (sixel in xterm.js, iTerm2's inline
 * images, kitty, cells): the backdrop dims what it can and the TUI never throws (the owner's Mac,
 * main f19f360: Settings killed the TUI in Orca's terminal and iTerm2, dimmedImage read the
 * pixels of an image that had none).
 */
import "./guard.ts"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { after, test } from "node:test"
import { createTestApp } from "tui"
import { offline } from "./offline.ts"
import { sleep, waitFor } from "./helpers.ts"

const env = await offline("modal-images")
// The action buttons' images come without pixels: what killed the TUI on the owner's Mac.
process.env.YTM_TEST_BROKEN_IMAGE = "1"
const { Client } = await import("../src/client.ts")

after(async () => {
  await env.cleanup()
})

const PROFILES: { name: string; env: Record<string, string>; setup: (ytm: any) => void }[] = [
  { name: "xtermjs sixel (Orca)", env: { YTM_TERMINAL: "xtermjs" }, setup: (ytm) => (ytm.cellPixels(9, 16), ytm.graphicsGeometry(1385, 768), ytm.sixelSupported()) },
  { name: "iTerm2 inline images", env: { YTM_TERMINAL: "iterm", LC_TERMINAL: "iTerm2", LC_TERMINAL_VERSION: "3.5.4" }, setup: (ytm) => ytm.cellPixels(8, 16) },
  { name: "kitty (Ghostty)", env: { YTM_TERMINAL: "ghostty", TERM: "xterm-ghostty" }, setup: () => undefined },
  { name: "cells (Terminal.app)", env: { YTM_TERMINAL: "apple" }, setup: () => undefined },
]

for (const p of PROFILES) {
  test(`${p.name}: Settings, the quit menu, the name prompt and the keys open over the images without a throw`, { timeout: 60_000 }, async () => {
    const saved = { ...process.env }
    Object.assign(process.env, p.env)
    const { createYtm } = await import("../src/tui/app.ts")
    const ytm = createYtm()
    const app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
    const daemon = await Client.connect()
    const errors: unknown[] = []
    const tick = async (ms = 80) => {
      await sleep(ms)
      try {
        app.advance(16)
      } catch (error) {
        errors.push(error)
      }
    }
    try {
      p.setup(ytm)
      await waitFor(() => ytm.state.connected && !ytm.state.home.loading, 20_000, "the TUI to reach the daemon")
      await daemon.call("play", { query: "get lucky", when: "now" })
      await waitFor(() => !!ytm.state.remote.track, 10_000, "a song")
      await tick(1500)
      const images = ytm.debug.canvas.images.length
      for (const [label, open, close] of [
        ["Settings", () => ytm.run("settings", {}), () => ytm.run("settings", {})],
        ["quit menu", () => app.press("q"), () => app.press("escape")],
        ["name prompt", () => ytm.run("playlist.create", {}), () => app.press("escape")],
        ["keys", () => app.press("?"), () => app.press("escape")],
      ] as const) {
        try {
          await open()
        } catch (error) {
          errors.push(error)
        }
        await tick()
        await tick()
        assert.deepEqual(errors.map(String), [], `${label} opened`)
        close()
        await tick()
      }
      if (!p.name.startsWith("cells")) {
        assert.ok(images > 0, `images on screen (${images})`)
        assert.ok(ytm.debug.brokenImages() > 0, "the broken images were dropped, not drawn")
        const { stateDir } = await import("../src/paths.ts")
        assert.match(readFileSync(join(stateDir(), "tui.log"), "utf8"), /undrawable image at \d+,\d+ .*pixels undefined/)
      }
    } finally {
      ytm.dispose()
      daemon.close()
      for (const k of Object.keys(p.env)) delete process.env[k]
      Object.assign(process.env, saved)
    }
  })
}
