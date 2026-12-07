/** §3.2 contrast rules over every background × accent preset, the C13 collision rules, §9.4 and C19. */
import "./guard.ts"
import assert from "node:assert/strict"
import { test } from "node:test"
import { en } from "../src/i18n/en.ts"
import { es } from "../src/i18n/es.ts"
import { ACCENT_PRESETS, albumAccent, BG_PRESETS, contrast, derive, hex, hueDistance, mix, mixOklab, ratios, ThemeFade, toHsl } from "../src/ui/tokens.ts"

for (const bg of BG_PRESETS) {
  for (const accent of ACCENT_PRESETS) {
    test(`contrast: ${bg.id} × ${accent.id}`, () => {
      const tk = derive(bg.hex, accent.hex)
      for (const r of ratios(tk)) assert.ok(r.ok, `${r.token} on ${r.on}: ${r.ratio.toFixed(2)}:1 < ${r.min}:1 (${hex(tk[r.token])} on ${hex(tk[r.on])})`)
      // Formula tokens stay exact.
      assert.equal(tk.panel, mix(bg.hex, accent.hex, 0.025))
      assert.equal(tk.raise, mix(bg.hex, accent.hex, 0.07))
      assert.equal(tk.rule, mix(accent.hex, bg.hex, 0.78))
      // C13: warn never collides with the accent's hue.
      assert.ok(hueDistance(tk.warn, accent.hex) > 0 || accent.id !== "amber")
      if (accent.id === "amber") assert.equal(hex(tk.warn), "#FF5A8C")
      else assert.equal(hex(tk.warn), "#FFB23D")
      // C13: error never collides with the accent's hue (Rojo moves it to #FF5ACD).
      if (accent.id === "red") assert.equal(hex(tk.error), "#FF5ACD")
      else assert.equal(hex(tk.error), "#FF5A5A")
      assert.ok(hueDistance(tk.error, accent.hex) > 25 && hueDistance(tk.warn, accent.hex) > 25, `${hex(tk.error)} / ${hex(tk.warn)} near ${hex(accent.hex)}`)
    })
  }
}

test("default tokens match the §3.2 table (within the contrast nudge)", () => {
  const tk = derive(0x070b09, 0x39ff6a)
  const near = (a: number, b: number, tol: number) => [16, 8, 0].every((s) => Math.abs(((a >> s) & 255) - ((b >> s) & 255)) <= tol)
  assert.ok(near(tk.panel, 0x08100b, 2), hex(tk.panel))
  assert.ok(near(tk.raise, 0x0b1b10, 2), hex(tk.raise))
  assert.ok(near(tk.text, 0xe5f5e9, 2), hex(tk.text))
  assert.ok(near(tk.text2, 0xa3afa7, 2), hex(tk.text2))
  // Judging #1 (E13): rules a step brighter than DESIGN's 0x0f3319.
  assert.ok(near(tk.rule, 0x12411e, 2), hex(tk.rule))
  assert.ok(near(tk.disabled, 0x46504b, 4), hex(tk.disabled))
  assert.ok(contrast(tk.text3, tk.panel) >= 4.5)
})

test("custom backgrounds and random accents still pass every rule (nudges)", () => {
  let seed = 7
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
  for (let i = 0; i < 300; i++) {
    const bg = (Math.floor(rnd() * 0x20) << 16) | (Math.floor(rnd() * 0x20) << 8) | Math.floor(rnd() * 0x20)
    const accent = (Math.floor(rnd() * 255) << 16) | (Math.floor(rnd() * 255) << 8) | Math.floor(rnd() * 255)
    const [, , l] = toHsl(accent)
    if (l < 0.45) continue
    const r = ratios(derive(bg, accent))
    for (const x of r.filter((q) => q.token !== "accentDim")) assert.ok(x.ok, `${hex(bg)} × ${hex(accent)}: ${x.token} ${x.ratio.toFixed(2)}`)
  }
})

test("C13: a red accent (album, preset or hex) moves error to #FF5ACD", () => {
  assert.equal(hex(derive(0x070b09, 0xec515d, { album: true }).error), "#FF5ACD")
  assert.equal(hex(derive(0x070b09, 0xec515d).error), "#FF5ACD", "a red hex too (2026-12-07)")
  assert.equal(hex(derive(0x070b09, 0xff3b3b).error), "#FF5ACD", "the Rojo preset")
  assert.equal(hex(derive(0x070b09, 0x3de7ff, { album: true }).error), "#FF5A5A", "far from red: unchanged")
})

test("Rojo: #FF3B3B, not YouTube's #FF0000, named in both languages", () => {
  const red = ACCENT_PRESETS.find((a) => a.id === "red")!
  assert.equal(hex(red.hex), "#FF3B3B")
  assert.equal(es["theme.accent.red"], "Rojo")
  assert.equal(en["theme.accent.red"], "Red")
})

test("a fresh config resolves to Ámbar on Midnight; a saved accent stays", async () => {
  const { mkdtempSync, rmSync, writeFileSync } = await import("node:fs")
  const { tmpdir } = await import("node:os")
  const { join } = await import("node:path")
  const { loadUi } = await import("../src/ui/settings.ts")
  const { AMBER, DEFAULT_ACCENT, MIDNIGHT, NEON } = await import("../src/ui/tokens.ts")
  const dir = mkdtempSync(join(tmpdir(), "ytm-fresh-"))
  const saved = process.env.YTM_STATE
  try {
    process.env.YTM_STATE = join(dir, "state.json")
    assert.equal(DEFAULT_ACCENT, AMBER)
    const fresh = loadUi()
    assert.equal(hex(fresh.accent as number), "#FFB23D")
    assert.equal(fresh.bg, MIDNIGHT)
    writeFileSync(process.env.YTM_STATE, JSON.stringify({ ui: { accent: NEON } }))
    assert.equal(loadUi().accent, NEON, "an existing user's saved Neon")
    writeFileSync(process.env.YTM_STATE, JSON.stringify({ ui: { accent: "neon" } }))
    assert.equal(loadUi().accent, NEON, "a saved preset id")
  } finally {
    if (saved === undefined) delete process.env.YTM_STATE
    else process.env.YTM_STATE = saved
    rmSync(dir, { recursive: true, force: true })
  }
})

test("§9.4 album accent: brightest 40 %, saturation ≥ 0.55, lightness 0.55–0.70", () => {
  const n = 100
  const px = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const bright = i < 50
    px.set(bright ? [60, 90, 200, 255] : [10, 10, 10, 255], i * 4)
  }
  const a = albumAccent(px, 0x070b09)!
  assert.ok(a !== null)
  const [h, s, l] = toHsl(a)
  assert.ok(s >= 0.549 && l >= 0.549 && l <= 0.701, `${hex(a)} s=${s} l=${l}`)
  assert.ok(Math.abs(h - toHsl(0x3c5ac8)[0]) < 3)
  assert.equal(albumAccent(new Uint8Array(400).fill(128), 0x070b09), null, "gray art → null (the caller uses the default accent)")
})

test("C19: crossfades go through OKLab, not sRGB olive", () => {
  const mid = mixOklab(0x5bff8a, 0xffb000, 0.5)
  const srgb = mix(0x5bff8a, 0xffb000, 0.5)
  assert.notEqual(mid, srgb)
  const fade = new ThemeFade(derive(0x070b09, 0x39ff6a))
  fade.set(derive(0x070b09, 0xffb23d), 1000)
  assert.ok(fade.busy(1100))
  assert.ok(!fade.busy(1301))
  assert.equal(fade.at(1400).accent, 0xffb23d)
})

test("i18n: es and en have the same ids, no empty strings", () => {
  assert.deepEqual(Object.keys(es).sort(), Object.keys(en).sort())
  for (const [k, v] of Object.entries(es)) assert.ok(v.length > 0, k)
})

test("color depth: 256 and 16 colors keep every role apart and every §3.2 contrast rule", async () => {
  const { quantize, BASIC_16 } = await import("../src/ui/tokens.ts")
  const cube = [0, 95, 135, 175, 215, 255]
  const in256 = (c: number) => {
    const [r, g, b] = [(c >> 16) & 255, (c >> 8) & 255, c & 255]
    return (cube.includes(r) && cube.includes(g) && cube.includes(b)) || (r === g && g === b && (r - 8) % 10 === 0 && r <= 238)
  }
  const pairs: [string, string][] = [["panel", "raise"], ["bg", "activeFill"], ["accent", "accentDim"], ["accentDim", "frame"], ["bg", "frame"], ["text", "text2"], ["text2", "text3"], ["bg", "rule"], ["bg", "progressTrack"], ["accent", "progressTrack"]]
  const accents = [...ACCENT_PRESETS.map((a) => a.hex), 0xff3355, 0x3355ff, 0xffcc00, 0x9a9a9a]
  for (const b of BG_PRESETS) {
    for (const a of accents) {
      const tk = derive(b.hex, a)
      const q = quantize(tk, "256")
      const where = `${b.id} × ${hex(a)} (256)`
      for (const [name, c] of Object.entries(q)) assert.ok(in256(c as number), `${where}: ${name} ${hex(c as number)} is a 256-color value`)
      for (const r of ratios(q)) assert.ok(r.ok, `${where}: ${r.token} on ${r.on} ${r.ratio.toFixed(2)}:1 < ${r.min}`)
      for (const [x, y] of pairs) if ((tk as any)[x] !== (tk as any)[y]) assert.notEqual((q as any)[x], (q as any)[y], `${where}: ${x} and ${y} merged`)
      const s = quantize(tk, "16")
      const w16 = `${b.id} × ${hex(a)} (16)`
      for (const [name, c] of Object.entries(s)) assert.ok(BASIC_16.includes(c as number), `${w16}: ${name} is a basic color`)
      for (const r of ratios(s)) assert.ok(r.ok, `${w16}: ${r.token} on ${r.on} ${r.ratio.toFixed(2)}:1 < ${r.min}`)
      for (const [x, y] of [["accent", "accentDim"], ["text", "text2"], ["text2", "text3"], ["accent", "warn"], ["accent", "error"], ["warn", "error"]] as const) assert.notEqual(s[x], s[y], `${w16}: ${x} and ${y} merged`)
    }
  }
})
