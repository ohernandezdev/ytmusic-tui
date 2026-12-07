/**
 * The macOS terminal fixes (odd/tasks/macos-terminals.md): xterm.js' exact cell (A), the sixel
 * erase that wiped text (B), icons without ffmpeg's librsvg (E), the glyph substitutes for
 * Terminal.app and iTerm2 (D), iTerm2's inline images.
 */
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { Canvas } from "../src/ui/canvas.ts"
import { macGlyph, macSafe } from "../src/ui/glyphs.ts"
import { FILLED, LUCIDE } from "../src/ui/icons/lucide.ts"
import { iconSvg } from "../src/ui/icons/raster.ts"
import { rasterIcon } from "../src/ui/icons/svg-raster.ts"
import { encodeIterm, encodePng } from "../src/ui/iterm.ts"
import { fitPixels } from "../src/ui/sixel.ts"
import { detectTerminal, exactCell, itermImagesOk, parseReplies, PROFILES } from "../src/ui/terminal.ts"
import { macFontHas } from "./macos-fonts.ts"

test("A: Orca's answers (SF Mono 14, 160×48) give the exact cell; other terminals keep CSI 16t's", () => {
  // What `ytm doctor --terminal` read from xterm.js 6 + addon-image with SF Mono 14.
  const r = parseReplies("\x1b[6;16;9t\x1b[4;768;1385t\x1b[?2;0;1385;768S\x1bP>|xterm.js(6.0.0)\x1b\\\x1b[?62;4;9;22c")
  assert.deepEqual(r.cell, { w: 9, h: 16 })
  assert.deepEqual(r.geometry, { w: 1385, h: 768 })
  assert.equal(r.xtversion, "xterm.js(6.0.0)")
  assert.deepEqual(r.da1, ["62", "4", "9", "22"])
  const geometry = { ...r.geometry!, cols: 160, rows: 48 }
  assert.deepEqual(exactCell(PROFILES.xtermjs, r.cell!, geometry), { w: 1385 / 160, h: 16 })
  // xterm's XTSMGRAPHICS is its sixel limit, not the window: never used.
  assert.equal(exactCell(PROFILES.xterm, { w: 9, h: 19 }, { w: 1000, h: 1000, cols: 80, rows: 24 }), null)
  // An answer that disagrees with CSI 16t by a px or more isn't the canvas.
  assert.equal(exactCell(PROFILES.xtermjs, { w: 9, h: 16 }, { w: 2000, h: 768, cols: 160, rows: 48 }), null)
})

test("B: cells wiped by a sixel erase are drawn again from the canvas, colors and all", () => {
  const cv = new Canvas()
  cv.begin(20, 2)
  cv.put(2, 1, "? Ayuda", 0xffffff, 0x101010)
  const out = cv.ansiCells(1, 1, 8)
  assert.ok(out.startsWith("\x1b[2;2H"), JSON.stringify(out))
  assert.ok(out.includes("38;2;255;255;255;48;2;16;16;16m"), JSON.stringify(out))
  assert.ok(out.includes("? Ayuda"), JSON.stringify(out))
})

test("D: macOS substitutes are in SF Mono ∩ Menlo; song text and braille pass; legacy blocks never", () => {
  for (const cp of [0x1fb0b, 0x1fb0f, 0x1fb13, 0x1fb87, 0x1fb3c, 0x1cd33, 0x2302, 0x2315, 0x2661, 0x2665, 0x22ef, 0xff0b, 0x23ee, 0x23ed, 0x21c4, 0x21bb, 0x2699]) {
    const to = macGlyph(cp)
    assert.ok(macFontHas(to), `U+${cp.toString(16)} → U+${to.toString(16)} must be in both fonts`)
  }
  // Sextant top row → upper half; right ¼ block (the button's side) → right ⅛.
  assert.equal(macGlyph(0x1fb0b), 0x2580)
  assert.equal(macGlyph(0x1fb87), 0x2595)
  for (const ch of ["我", "é", "Ω", "🔥", "「", "⣿"]) assert.equal(macGlyph(ch.codePointAt(0)!), ch.codePointAt(0)!, ch)
  for (let cp = 0x1fb00; cp <= 0x1fbff; cp++) assert.equal(macSafe(cp), false)
  // A wide icon mapped to a narrow one leaves a space in its right half.
  const cv = new Canvas()
  cv.begin(4, 1)
  cv.put(0, 0, "＋a", 0xffffff, 0)
  cv.mapGlyphs(macGlyph)
  assert.equal(String.fromCodePoint(cv.ch[0]!, cv.ch[1]!, cv.ch[2]!), "+ a")
  assert.equal(detectTerminal({ TERM_PROGRAM: "Apple_Terminal" }, "", "darwin").glyphs, "mac")
})

const hasLibrsvg = /librsvg/.test(spawnSync("ffmpeg", ["-hide_banner", "-decoders"], { encoding: "utf8" }).stdout ?? "")

test("E: the built-in rasterizer draws every Lucide icon within 8 % of librsvg's ink", { skip: !hasLibrsvg && "ffmpeg without librsvg" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "ytm-raster-"))
  try {
    for (const name of Object.keys(LUCIDE)) {
      for (const [w, h, stroke] of [[36, 36, 1.75], [24, 40, 2.3]] as const) {
        writeFileSync(join(dir, "i.svg"), iconSvg(name, w, h, 0xffffff, 0, stroke, 0.9)!)
        const ref = execFileSync("ffmpeg", ["-loglevel", "error", "-i", join(dir, "i.svg"), "-f", "rawvideo", "-pix_fmt", "rgba", "-"])
        const mine = rasterIcon(LUCIDE[name]!, w, h, stroke, 0.9, FILLED.has(name))
        let diff = 0
        let ink = 0
        for (let i = 0; i < w * h; i++) {
          diff += Math.abs(ref[i * 4]! - mine[i]!)
          ink += ref[i * 4]!
        }
        // ⋯'s dots are 2 px across at 24 px: the anti-aliasing differs more there (14 %).
        const limit = name === "more" ? 0.15 : 0.08
        assert.ok(diff / ink < limit, `${name} ${w}×${h}: ${((100 * diff) / ink).toFixed(1)} % off`)
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("E: with an ffmpeg that can't read SVG (Homebrew's), icons still come as images", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ytm-brew-"))
  const path = process.env.PATH
  const cache = process.env.XDG_CACHE_HOME
  try {
    writeFileSync(join(dir, "ffmpeg"), "#!/bin/sh\necho 'Invalid data found when processing input' >&2\nexit 1\n")
    chmodSync(join(dir, "ffmpeg"), 0o755)
    process.env.PATH = `${dir}:${path}`
    process.env.XDG_CACHE_HOME = dir
    // A fresh module: its IconImages looks ffmpeg up on this PATH.
    const { IconImages } = (await import(`../src/ui/icons/raster.ts?brew=${Date.now()}`)) as typeof import("../src/ui/icons/raster.ts")
    let ready = 0
    const icons = new IconImages(() => ready++, (pixels: Uint8Array, width: number, height: number) => ({ id: 1, pixels, width, height }) as never)
    for (const name of ["heart", "dots3", "prev", "next", "pause", "shuffle", "repeat", "plusBig"]) {
      assert.equal(icons.mask(name, 40, 40, 2, 1), null, "not ready at once")
      const until = Date.now() + 5000
      while (!icons.mask(name, 40, 40, 2, 1) && Date.now() < until) await new Promise((r) => setTimeout(r, 20))
      const m = icons.mask(name, 40, 40, 2, 1)
      assert.ok(m && m.some((v: number) => v > 200), `${name} drawn without librsvg`)
    }
  } finally {
    process.env.PATH = path
    process.env.XDG_CACHE_HOME = cache
    rmSync(dir, { recursive: true, force: true })
  }
})

test("sixel: a slice drawn at 2× an integer cell fills a fractional cell's px exactly (no seam)", () => {
  // A 17×32 slice into 9×16 px: stretched, not letterboxed (a 1 px seam between slices).
  const img = { width: 17, height: 32, pixels: new Uint8Array(17 * 32 * 4).fill(255) }
  const out = fitPixels(img, 9, 16, 0)
  for (let i = 0; i < 9 * 16; i++) assert.equal(out[i * 4], 255, `px ${i}`)
  // A square cover in a 2:1 cell rect keeps its shape.
  const cover = fitPixels({ width: 10, height: 10, pixels: new Uint8Array(400).fill(255) }, 20, 10, 0)
  assert.equal(cover[0], 0)
})

test("iTerm2: inline images from 3.5 on; the PNG decodes to the pixels sent", () => {
  assert.equal(itermImagesOk({ LC_TERMINAL: "iTerm2", LC_TERMINAL_VERSION: "3.5.4" }), true)
  assert.equal(itermImagesOk({ LC_TERMINAL: "iTerm2", LC_TERMINAL_VERSION: "3.4.23" }), false)
  assert.equal(itermImagesOk({ TERM_PROGRAM: "iTerm.app", TERM_PROGRAM_VERSION: "3.6.0" }), true)
  assert.equal(itermImagesOk({}, "iTerm2 3.5.10"), true)
  assert.equal(itermImagesOk({}), false)
  const w = 5
  const h = 3
  const px = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) px.set([i * 10, 255 - i * 10, 7, 255], i * 4)
  const png = encodePng(px, w, h)
  const back = execFileSync("ffmpeg", ["-loglevel", "error", "-f", "png_pipe", "-i", "-", "-f", "rawvideo", "-pix_fmt", "rgba", "-"], { input: png })
  assert.deepEqual([...back], [...px])
  const seq = encodeIterm(px, w, h, 4, 2)
  assert.match(seq, /^\x1b\]1337;File=inline=1;size=\d+;width=4;height=2;preserveAspectRatio=0;doNotMoveCursor=1:[A-Za-z0-9+/=]+\x07$/)
})

test("A: XTSMGRAPHICS replies never reach the keys; only a success sets the geometry", async () => {
  const { EventEmitter } = await import("node:events")
  const { focusInput } = await import("../src/tui/app.ts")
  const stdin = new EventEmitter() as never as NodeJS.ReadStream
  const got: string[] = []
  const geo: [number, number][] = []
  const input = focusInput(stdin, () => undefined, undefined, undefined, undefined, (w, h) => geo.push([w, h]))
  input.on("data", (b: Uint8Array) => got.push(Buffer.from(b).toString("latin1")))
  for (const reply of ["\x1b[?2;3;0Sx", "\x1b[?2;1Sy", "\x1b[?2;0;1385;768Sz"]) (stdin as unknown as InstanceType<typeof EventEmitter>).emit("data", Buffer.from(reply, "latin1"))
  assert.deepEqual(got, ["x", "y", "z"])
  assert.deepEqual(geo, [[1385, 768]])
})
