/**
 * macOS terminals (Terminal.app, iTerm2) draw text in SF Mono or Menlo and fall back through the
 * system's fonts; no macOS font has the legacy-computing blocks (U+1FB00…) or Unicode 16's octants
 * (U+1CD00…), which show as "?" boxes there (owner captures, odd/tasks/macos-terminals.md). Their
 * profiles draw only what SF Mono or Menlo has (MAC_SAFE, from their cmaps: test/fixtures/
 * macos-fonts.json; Menlo ships with every macOS, so a glyph SF Mono lacks falls back to it, never
 * to a "?" box), plus two documented sources: braille (macOS's Apple Braille, drawn single-width
 * in both captures) and the Nerd Font's private-use icons (only when ytm finds the font
 * installed). Everything else on the screen is replaced by macGlyph before it is written.
 */
import { OCTANT_CHARS } from "./components/viz.ts"
import { sextantGlyph } from "./image.ts"

/** Code point ranges [first, last] in SF Mono (Apple's SF-Mono.dmg) or Menlo 2.0. */
export const MAC_SAFE: [number, number][] = [
  [0x20, 0x7e], [0xa0, 0x1e3], [0x1e6, 0x1f6], [0x1f8, 0x221], [0x224, 0x241], [0x244, 0x245],
  [0x24c, 0x24d], [0x250, 0x2b9], [0x2bb, 0x2c1], [0x2c6, 0x2c9], [0x2cc, 0x2cd], [0x2d0, 0x2d3],
  [0x2d6, 0x2de], [0x2e0, 0x2e9], [0x2ee, 0x2ee], [0x2f3, 0x2f3], [0x300, 0x33f], [0x343, 0x343],
  [0x358, 0x358], [0x361, 0x361], [0x374, 0x375], [0x37a, 0x37a], [0x37e, 0x37e], [0x384, 0x38a],
  [0x38c, 0x38c], [0x38e, 0x3a1], [0x3a3, 0x3ce], [0x3d0, 0x3e1], [0x3f0, 0x45f], [0x462, 0x463],
  [0x472, 0x475], [0x48a, 0x4ff], [0x510, 0x513], [0x51a, 0x51d], [0x524, 0x527], [0x52e, 0x52f],
  [0xe3f, 0xe3f], [0x10d0, 0x10fc], [0x1c90, 0x1cba], [0x1d02, 0x1d02], [0x1d08, 0x1d09],
  [0x1d14, 0x1d14], [0x1d16, 0x1d17], [0x1d1d, 0x1d1f], [0x1d2c, 0x1d2e], [0x1d30, 0x1d3c],
  [0x1d3e, 0x1d5b], [0x1d62, 0x1d65], [0x1d77, 0x1d78], [0x1d7b, 0x1d7b], [0x1d85, 0x1d85],
  [0x1d9b, 0x1db7], [0x1db9, 0x1dbf], [0x1e00, 0x1e99], [0x1e9b, 0x1e9b], [0x1e9e, 0x1ef9],
  [0x1f00, 0x1f15], [0x1f18, 0x1f1d], [0x1f20, 0x1f45], [0x1f48, 0x1f4d], [0x1f50, 0x1f57],
  [0x1f59, 0x1f59], [0x1f5b, 0x1f5b], [0x1f5d, 0x1f5d], [0x1f5f, 0x1f7d], [0x1f80, 0x1fb4],
  [0x1fb6, 0x1fc4], [0x1fc6, 0x1fd3], [0x1fd6, 0x1fdb], [0x1fdd, 0x1fef], [0x1ff2, 0x1ff4],
  [0x1ff6, 0x1ffe], [0x2000, 0x200a], [0x2010, 0x2015], [0x2017, 0x2023], [0x2026, 0x2026],
  [0x202f, 0x2037], [0x2039, 0x203a], [0x203c, 0x203e], [0x2043, 0x2049], [0x205f, 0x205f],
  [0x2070, 0x2071], [0x2074, 0x208e], [0x2090, 0x2094], [0x20a0, 0x20b5], [0x20b8, 0x20ba],
  [0x20bc, 0x20bf], [0x20dd, 0x20de], [0x2102, 0x2102], [0x2105, 0x2105], [0x210d, 0x210d],
  [0x2115, 0x2117], [0x2119, 0x211a], [0x211d, 0x211d], [0x2122, 0x2122], [0x2124, 0x2124],
  [0x2126, 0x2126], [0x212a, 0x212b], [0x212e, 0x212e], [0x2153, 0x215f], [0x2190, 0x220d],
  [0x220f, 0x220f], [0x2211, 0x2213], [0x2215, 0x2215], [0x2217, 0x2220], [0x2227, 0x222d],
  [0x2238, 0x223d], [0x2241, 0x2269], [0x226d, 0x228b], [0x228f, 0x2292], [0x2295, 0x22a1],
  [0x22c5, 0x22c6], [0x22cd, 0x22cd], [0x22da, 0x22e9], [0x22ef, 0x22ef], [0x2300, 0x2306],
  [0x2308, 0x2315], [0x2318, 0x2319], [0x231c, 0x2321], [0x2325, 0x2328], [0x232b, 0x232b],
  [0x2335, 0x2335], [0x2337, 0x233e], [0x2341, 0x2344], [0x2347, 0x2349], [0x234b, 0x234d],
  [0x2350, 0x2350], [0x2352, 0x2354], [0x2357, 0x235c], [0x235e, 0x2360], [0x2363, 0x2365],
  [0x2368, 0x2369], [0x236b, 0x2370], [0x2373, 0x237a], [0x237d, 0x237d], [0x2380, 0x2383],
  [0x2388, 0x238b], [0x2395, 0x2395], [0x239b, 0x23ae], [0x23ce, 0x23cf], [0x2423, 0x2423],
  [0x2460, 0x2468], [0x24ea, 0x24ea], [0x24ff, 0x262f], [0x2638, 0x268b], [0x2690, 0x269c],
  [0x26a0, 0x26a1], [0x26b0, 0x26b1], [0x2701, 0x2704], [0x2706, 0x2709], [0x270c, 0x2727],
  [0x2729, 0x274b], [0x274d, 0x274d], [0x274f, 0x2752], [0x2756, 0x2756], [0x2758, 0x275e],
  [0x2761, 0x2775], [0x278a, 0x2792], [0x2794, 0x2794], [0x2798, 0x27af], [0x27b1, 0x27be],
  [0x27c5, 0x27c6], [0x27e0, 0x27e0], [0x27e8, 0x27e9], [0x2934, 0x2937], [0x29eb, 0x29eb],
  [0x29fa, 0x29fb], [0x2a2f, 0x2a2f], [0x2b12, 0x2b1a], [0x2c64, 0x2c64], [0x2c6e, 0x2c6f],
  [0x2c75, 0x2c77], [0x2c79, 0x2c7a], [0x2c7c, 0x2c7d], [0x2e18, 0x2e18], [0x2e2e, 0x2e2e],
  [0xa708, 0xa716], [0xa71b, 0xa71f], [0xa789, 0xa78c], [0xf6c5, 0xf6c5], [0xf6d5, 0xf6d8],
  [0xf8ff, 0xf8ff], [0xfb01, 0xfb02], [0xfeff, 0xfeff], [0xfff9, 0xfffd],
]

function inRanges(r: [number, number][], cp: number): boolean {
  let lo = 0
  let hi = r.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (cp < r[mid]![0]) hi = mid - 1
    else if (cp > r[mid]![1]) lo = mid + 1
    else return true
  }
  return false
}

/**
 * Song text (titles, artists): letters, marks, digits, punctuation, spaces and emoji in any script,
 * which macOS draws from its system fonts (PingFang, Apple Color Emoji…). Symbols, boxes and blocks,
 * what ytm itself draws, aren't.
 */
const CONTENT = /^[\p{L}\p{M}\p{N}\p{P}\p{Zs}]$/u

/** Whether a macOS terminal draws `cp` from its own font, Apple Braille, the Nerd Font or song text. */
export function macSafe(cp: number): boolean {
  if (cp < 0x7f) return true
  if (cp >= 0x2800 && cp <= 0x28ff) return true
  if ((cp >= 0xe000 && cp <= 0xf8ff) || (cp >= 0xf0000 && cp <= 0xffffd)) return true
  if (inRanges(MAC_SAFE, cp)) return true
  if ((cp >= 0x1cc00 && cp <= 0x1cebf) || (cp >= 0x1fb00 && cp <= 0x1fbff)) return false
  // Emoji in titles (Apple Color Emoji); not the symbols below U+1F000 that also have an emoji
  // form (⏸ ⚙ ♥), which ytm itself draws and Terminal.app would show wide and in color.
  if (cp >= 0x1f000 && /\p{Extended_Pictographic}/u.test(String.fromCodePoint(cp))) return true
  return CONTENT.test(String.fromCodePoint(cp))
}

// ── Windows (docs/PLATFORMS.md §4, odd/tasks/windows.md) ──────────────────────────────────────
//
// Measured on Windows 11 (26H2) in the win11-lab VM, 2026-12-08: every code point ytm draws, at a
// known cell, screenshotted and compared with the terminal's own missing-glyph box (the census).
//
// - Windows Terminal (DirectWrite falls back through the system's fonts) draws everything ytm uses
//   but the octants and, before 1.22, the legacy-computing block; 1.22+ draws U+1FB00–1FB94 itself
//   (its built-in glyphs) and says so only by answering DA1 with sixel. ⏮ ⏭ ⏸ ♨ ✈ come out as
//   color emoji there (Segoe UI Emoji), two cells wide.
// - Warp (v0.2026.12.02 on Windows) draws neither block, nor ♫ ⚙ ✓ ✕ as text, and shows a glyph it
//   lacks as nothing at all.
// - The Windows console (conhost: cmd and PowerShell outside Windows Terminal) draws with GDI in
//   Consolas, and falls back to other fonts only on rows that hold a "complex" character (one
//   outside the BMP, braille): ⌕ and ♡ drew on one row and were boxes on the next. Its set is what
//   Consolas has, plus braille (which takes the fallback path itself).

/** Code point ranges [first, last] in Consolas 7.0 (Windows 11), U+00A0–U+2BFF. */
export const CONSOLAS: [number, number][] = [
  [0xa0, 0x377], [0x37a, 0x37f], [0x384, 0x38a], [0x38c, 0x38c], [0x38e, 0x3a1], [0x3a3, 0x52f],
  [0x531, 0x556], [0x559, 0x55f], [0x561, 0x587], [0x589, 0x58a], [0x58d, 0x58f], [0xe3f, 0xe3f],
  [0x1d00, 0x1dca], [0x1dfe, 0x1f15], [0x1f18, 0x1f1d], [0x1f20, 0x1f45], [0x1f48, 0x1f4d],
  [0x1f50, 0x1f57], [0x1f59, 0x1f59], [0x1f5b, 0x1f5b], [0x1f5d, 0x1f5d], [0x1f5f, 0x1f7d],
  [0x1f80, 0x1fb4], [0x1fb6, 0x1fc4], [0x1fc6, 0x1fd3], [0x1fd6, 0x1fdb], [0x1fdd, 0x1fef],
  [0x1ff2, 0x1ff4], [0x1ff6, 0x1ffe], [0x2000, 0x2010], [0x2012, 0x2022], [0x2024, 0x2024],
  [0x2026, 0x2026], [0x202f, 0x2030], [0x2032, 0x2034], [0x2039, 0x203a], [0x203c, 0x203e],
  [0x2043, 0x2044], [0x205e, 0x205f], [0x2070, 0x2071], [0x2074, 0x208e], [0x2090, 0x2094],
  [0x20a0, 0x20bf], [0x20c1, 0x20c1], [0x20dd, 0x20dd], [0x20f0, 0x20f0], [0x2105, 0x2105],
  [0x2113, 0x2113], [0x2116, 0x2117], [0x2122, 0x2122], [0x2126, 0x2126], [0x212e, 0x212e],
  [0x2132, 0x2132], [0x214d, 0x214e], [0x2153, 0x215e], [0x2183, 0x2184], [0x2190, 0x2195],
  [0x21a8, 0x21a8], [0x2202, 0x2202], [0x2206, 0x2206], [0x220f, 0x220f], [0x2211, 0x2212],
  [0x2215, 0x2215], [0x2219, 0x221a], [0x221e, 0x221f], [0x2229, 0x2229], [0x222b, 0x222b],
  [0x2248, 0x2248], [0x2260, 0x2261], [0x2264, 0x2265], [0x2302, 0x2302], [0x2310, 0x2310],
  [0x2320, 0x2321], [0x2460, 0x2473], [0x24ea, 0x24f4], [0x24ff, 0x2580], [0x2584, 0x2584],
  [0x2588, 0x2588], [0x258c, 0x258c], [0x2590, 0x2593], [0x25a0, 0x25a1], [0x25aa, 0x25ac],
  [0x25b2, 0x25b2], [0x25b4, 0x25b4], [0x25b8, 0x25b8], [0x25ba, 0x25ba], [0x25bc, 0x25bc],
  [0x25be, 0x25be], [0x25c2, 0x25c2], [0x25c4, 0x25c4], [0x25ca, 0x25cc], [0x25cf, 0x25cf],
  [0x25d8, 0x25d9], [0x25e6, 0x25e6], [0x263a, 0x263c], [0x2640, 0x2640], [0x2642, 0x2642],
  [0x2660, 0x2660], [0x2663, 0x2663], [0x2665, 0x2666], [0x266a, 0x266b], [0x266f, 0x266f],
  [0x2736, 0x2736], [0x2776, 0x277f],
]

/** Symbols Windows Terminal draws as color emoji, two cells wide (census, 1.18 and 1.25). */
const WT_EMOJI = new Set([0x23ed, 0x23ee, 0x23f8, 0x2668, 0x2708])
/** …and Warp on Windows (v0.2026.12.02), which also draws a glyph it lacks as nothing. */
const WARP_EMOJI = new Set([...WT_EMOJI, 0x266b, 0x2699, 0x2713, 0x2715])

/** Whether Windows Terminal draws `cp` as text; `legacy`: it's 1.22 or later (DA1 says sixel). */
export function wtSafe(cp: number, legacy: boolean, emoji: Set<number> = WT_EMOJI): boolean {
  if (cp < 0x2300) return true
  if (emoji.has(cp)) return false
  if (cp >= 0x1cc00 && cp <= 0x1cebf) return false
  if (cp >= 0x1fb00 && cp <= 0x1fbff) return legacy && cp <= 0x1fb94
  return true
}

/** Whether the Windows console draws `cp` on any row: Consolas, braille, or song text. */
export function conhostSafe(cp: number): boolean {
  if (cp < 0x7f) return true
  if (cp >= 0x2800 && cp <= 0x28ff) return true
  if (inRanges(CONSOLAS, cp)) return true
  if (cp >= 0x2190 && cp <= 0x2bff) return false
  if ((cp >= 0x1cc00 && cp <= 0x1cebf) || (cp >= 0x1fb00 && cp <= 0x1fbff)) return false
  if (cp >= 0xe000 && cp <= 0xf8ff) return false
  return CONTENT.test(String.fromCodePoint(cp))
}

/** Whether a glyph set draws ♡ as ♥ (no font of the terminal has ♡): "not liked" then goes gray (R3). */
export function solidHeartsOnly(set: string | undefined): boolean {
  return set === "conhost" || set === "wt" || set === "warp"
}

/** Braille bars, both columns, 0–4 rows of dots from the bottom: the console's waveform (R2). */
export const BRAILLE_BARS = [0x2800, 0x28c0, 0x28e4, 0x28f6, 0x28ff]
/** The waveform's quiet baseline in the console: one dot. */
export const BRAILLE_DOT = 0x2840

/** What the Windows console gets instead of a symbol Consolas lacks (the nearest it has). */
const CONHOST_SUBS: Record<string, string> = {
  "▶": "►", "◀": "◄", "⏮": "◂", "⏭": "▸", "⏸": "‖", "❚": "▐", "❮": "‹", "❯": "›",
  "⇄": "↔", "⇅": "↕", "↻": "∞", "↶": "«", "↯": "!", "⇪": "↑", "⌥": "~", "⋯": "…", "≣": "≡",
  "⌕": "/", "♡": "♥", "⚙": "☼", "★": "*", "✦": "♦", "✱": "*", "✎": "~", "✓": "√", "✕": "×",
  "♨": "≈", "✈": "»", "☾": "c", "◆": "♦", "◇": "◊", "◈": "♦", "◉": "●", "◎": "○", "◷": "○",
  "⬤": "●", "＋": "+",
  // Eighth blocks: Consolas has the halves and the full block only.
  "▁": "_", "▂": "_", "▃": "▄", "▅": "▄", "▆": "█", "▇": "█", "▉": "█", "▊": "█", "▋": "▌",
  "▍": "▌", "▎": "│", "▏": "│", "▔": "‾", "▕": "│",
}

/**
 * Symbols the terminal's own font lacks come from a fallback font: tiny in Windows Terminal (Segoe
 * UI Symbol) and Warp. These take the nearest glyph the font has (Cascadia Mono 2111, Windows
 * Terminal's; Hack 3.003, Warp's; odd/tasks/windows.md round 2, R4/R5), drawn at full size.
 */
const WT_NATIVE: Record<string, string> = {
  "⌕": "/", "⋯": "…", "＋": "+", "❚": "▐", "⏸": "▐", "✕": "×", "⚙": "☼", "★": "*", "✦": "◆", "✱": "*",
  "✎": "¶", "⇪": "▲", "☾": "◐", "♨": "≈", "✈": "»", "↯": "!", "⇅": "↕", "⇄": "↔", "↻": "∞", "⏮": "◂",
  "⏭": "▸", "♡": "♥",
}
const WARP_NATIVE: Record<string, string> = {
  "⌕": "/", "⌂": "~", "＋": "+", "❚": "▐", "⏸": "‖", "✕": "×", "✓": "√", "⚙": "⊛", "★": "*", "✦": "◆",
  "✱": "*", "✎": "¶", "⇪": "▲", "☾": "◐", "♨": "≈", "✈": "»", "♫": "♪", "⏮": "◂", "⏭": "▸", "♡": "♥",
}

/** Windows Terminal's and Warp's substitutes for their emoji-drawn symbols (all measured as text). */
const WT_SUBS: Record<string, string> = { "⏮": "◂", "⏭": "▸", "⏸": "‖", "♨": "≈", "✈": "»", "♫": "♪", "⚙": "☼", "✓": "√", "✕": "×" }

/** A quadrant block as the half or full block nearest it (the console has no quadrants). */
const QUADRANT_HALF = [" ", "▀", "▀", "▀", "▄", "▌", "▒", "█", "▄", "▒", "▐", "█", "▄", "█", "█", "█"]

/** The mapper for a profile's glyph set, or null when it draws everything ("any"). */
export function glyphMapper(set: "mac" | "wt" | "warp" | "conhost" | "any", legacy = false): ((cp: number) => number) | null {
  if (set === "mac") return macGlyph
  if (set === "wt") return legacy ? wtModernGlyph : wtGlyph
  if (set === "warp") return warpGlyph
  if (set === "conhost") return conhostGlyph
  return null
}

const memo = (f: (cp: number) => number) => {
  const m = new Map<number, number>()
  return (cp: number) => {
    let to = m.get(cp)
    if (to === undefined) m.set(cp, (to = f(cp)))
    return to
  }
}

/** Windows Terminal before 1.22. */
export const wtGlyph = memo((cp) => {
  const sub = WT_NATIVE[String.fromCodePoint(cp)] ?? (WT_EMOJI.has(cp) ? WT_SUBS[String.fromCodePoint(cp)] : undefined)
  if (sub) return sub.codePointAt(0)!
  return wtSafe(cp, false) ? cp : substituteWith(cp, (c) => wtSafe(c, false))
})
/** Windows Terminal 1.22 and later (built-in legacy-computing glyphs). */
export const wtModernGlyph = memo((cp) => {
  const sub = WT_NATIVE[String.fromCodePoint(cp)] ?? (WT_EMOJI.has(cp) ? WT_SUBS[String.fromCodePoint(cp)] : undefined)
  if (sub) return sub.codePointAt(0)!
  return wtSafe(cp, true) ? cp : substituteWith(cp, (c) => wtSafe(c, true))
})
/** Warp (on Windows; its macOS and Linux builds share the renderer). */
export const warpGlyph = memo((cp) => {
  const sub = WARP_NATIVE[String.fromCodePoint(cp)] ?? (WARP_EMOJI.has(cp) ? WT_SUBS[String.fromCodePoint(cp)] : undefined)
  if (sub) return sub.codePointAt(0)!
  return wtSafe(cp, false, WARP_EMOJI) ? cp : substituteWith(cp, (c) => wtSafe(c, false, WARP_EMOJI))
})
/** The Windows console (conhost). */
export const conhostGlyph = memo((cp) => {
  if (conhostSafe(cp)) return cp
  const sub = CONHOST_SUBS[String.fromCodePoint(cp)]
  if (sub) return sub.codePointAt(0)!
  const to = substituteWith(cp, conhostSafe)
  if (conhostSafe(to)) return to
  const q = QUADRANTS.indexOf(to)
  if (q >= 0) return QUADRANT_HALF[q]!.codePointAt(0)!
  const again = CONHOST_SUBS[String.fromCodePoint(to)]
  return again ? again.codePointAt(0)! : 0x2022
})

/** Quadrant blocks by a 4-bit mask (1 top-left, 2 top-right, 4 bottom-left, 8 bottom-right). */
const QUADRANTS = [0x20, 0x2598, 0x259d, 0x2580, 0x2596, 0x258c, 0x259e, 0x259b, 0x2597, 0x259a, 0x2590, 0x259c, 0x2584, 0x2599, 0x259f, 0x2588]

/** Sextant (2×3) and octant (2×4) glyphs → their dot mask (bit 2·row + column). */
const SEXTANT_MASK = new Map<number, number>()
for (let m = 1; m < 63; m++) SEXTANT_MASK.set(sextantGlyph(m), m)
const OCTANT_MASK = new Map<number, number>()
OCTANT_CHARS.forEach((c, m) => {
  if (c >= 0x1cd00) OCTANT_MASK.set(c, m)
})

/** A 2×rows dot mask as the quadrant whose halves hold most of its dots (a tie lights it). */
function quadrantOf(mask: number, rows: number): number {
  const half = rows / 2
  let q = 0
  for (const [col, bit] of [
    [0, 1],
    [1, 2],
  ] as const) {
    let top = 0
    let bottom = 0
    for (let r = 0; r < rows; r++) if (mask & (1 << (2 * r + col))) r < half ? top++ : bottom++
    if (top * 2 >= half && top) q |= bit
    if (bottom * 2 >= half && bottom) q |= bit << 2
  }
  return QUADRANTS[q]!
}

/** Icons of the Unicode set outside the fonts → their nearest in them (odd/tasks/macos-terminals.md). */
const ICON_SUBS: Record<string, string> = { "＋": "+", "⏮": "◂", "⏭": "▸" }

/**
 * What a macOS terminal is sent instead of `cp` (itself when it's safe): sextants and octants as
 * quadrants, the eighth and fraction blocks as the nearest block-element one, icons as ICON_SUBS,
 * anything else as `•`.
 */
export function macGlyph(cp: number): number {
  let to = MEMO.get(cp)
  if (to === undefined) {
    to = substitute(cp)
    MEMO.set(cp, to)
  }
  return to
}
/** macGlyph's answers (it runs on every cell of every frame). */
const MEMO = new Map<number, number>()

function substitute(cp: number): number {
  const icon = ICON_SUBS[String.fromCodePoint(cp)]
  if (icon) return icon.codePointAt(0)!
  return substituteWith(cp, macSafe)
}

/** The substitutes for blocks and legacy-computing glyphs a terminal lacks (`safe` says which). */
function substituteWith(cp: number, safe: (cp: number) => boolean): number {
  if (safe(cp)) return cp
  const sextant = SEXTANT_MASK.get(cp)
  if (sextant !== undefined) return quadrantOf(sextant, 3)
  const octant = OCTANT_MASK.get(cp)
  if (octant !== undefined) return quadrantOf(octant, 4)
  // Vertical one-eighth bars at columns 2–7, horizontal ones at rows 2–7.
  if (cp >= 0x1fb70 && cp <= 0x1fb75) return cp - 0x1fb70 < 3 ? 0x258f : 0x2595
  if (cp >= 0x1fb76 && cp <= 0x1fb7b) return cp - 0x1fb76 < 3 ? 0x2594 : 0x2581
  // The pixel frame's corners: the rounded box corners.
  const corner = { 0x1fb7c: 0x2570, 0x1fb7d: 0x256d, 0x1fb7e: 0x256e, 0x1fb7f: 0x256f }[cp]
  if (corner) return corner
  // Upper ¼ ⅜ ⅝ ¾ ⅞ and right ¼ ⅜ ⅝ ¾ ⅞ blocks: the nearest of ⅛, ½ and full.
  if (cp >= 0x1fb82 && cp <= 0x1fb86) return [0x2594, 0x2580, 0x2580, 0x2580, 0x2588][cp - 0x1fb82]!
  if (cp >= 0x1fb87 && cp <= 0x1fb8b) return [0x2595, 0x2590, 0x2590, 0x2590, 0x2588][cp - 0x1fb87]!
  // Wedges (diagonal half cells) and the rest of the block: a medium shade.
  if (cp >= 0x1fb00 && cp <= 0x1fbff) return 0x2592
  if (cp >= 0x1cd00 && cp <= 0x1ceaf) return 0x2592
  return 0x2022
}
