/**
 * macOS terminals (Terminal.app, iTerm2) draw text in SF Mono or Menlo and fall back through the
 * system's fonts; no macOS font has the legacy-computing blocks (U+1FB00…) or Unicode 16's octants
 * (U+1CD00…), which show as "?" boxes there (owner captures, odd/tasks/macos-terminals.md). Their
 * profiles draw only what both fonts have (MAC_SAFE, from their cmaps: test/fixtures/
 * macos-fonts.json), plus two documented sources: braille (macOS's Apple Braille, drawn
 * single-width in both captures) and the Nerd Font's private-use icons (only when ytm finds the
 * font installed). Everything else on the screen is replaced by macGlyph before it is written.
 */
import { OCTANT_CHARS } from "./components/viz.ts"
import { sextantGlyph } from "./image.ts"

/** Code point ranges [first, last] in both SF Mono (Apple's SF-Mono.dmg) and Menlo 2.0. */
export const MAC_SAFE: [number, number][] = [
  [0x20, 0x7e], [0xa0, 0xac], [0xae, 0x137], [0x139, 0x148], [0x14c, 0x17e], [0x192, 0x192],
  [0x1a0, 0x1a1], [0x1af, 0x1b0], [0x1cd, 0x1dc], [0x1de, 0x1e3], [0x1e6, 0x1ed], [0x1f4, 0x1f5],
  [0x1f8, 0x1f9], [0x1fc, 0x21b], [0x21e, 0x21f], [0x226, 0x233], [0x237, 0x237], [0x2bc, 0x2bc],
  [0x2c6, 0x2c7], [0x2d8, 0x2dd], [0x300, 0x304], [0x306, 0x30c], [0x30f, 0x30f], [0x311, 0x311],
  [0x31b, 0x31b], [0x323, 0x328], [0x32d, 0x32e], [0x330, 0x331], [0x37e, 0x37e], [0x384, 0x38a],
  [0x38c, 0x38c], [0x38e, 0x3a1], [0x3a3, 0x3ce], [0x400, 0x45f], [0x472, 0x473], [0x490, 0x49b],
  [0x4a2, 0x4a3], [0x4aa, 0x4b3], [0x4ba, 0x4bb], [0x4c0, 0x4c4], [0x4c7, 0x4c8], [0x4cb, 0x4cc],
  [0x4cf, 0x4f9], [0x510, 0x511], [0x51c, 0x51d], [0x1e00, 0x1e13], [0x1e18, 0x1e2d],
  [0x1e30, 0x1e4b], [0x1e54, 0x1e63], [0x1e68, 0x1e77], [0x1e7c, 0x1e99], [0x1ea0, 0x1ea1],
  [0x1eac, 0x1ead], [0x1eb0, 0x1eb1], [0x1eb6, 0x1eb9], [0x1ebc, 0x1ebd], [0x1ec6, 0x1ec7],
  [0x1eca, 0x1ecd], [0x1ed8, 0x1edd], [0x1ee0, 0x1ee5], [0x1ee8, 0x1eeb], [0x1eee, 0x1ef5],
  [0x1ef8, 0x1ef9], [0x2010, 0x2014], [0x2018, 0x201a], [0x201c, 0x201e], [0x2020, 0x2023],
  [0x2026, 0x2026], [0x2030, 0x2030], [0x2032, 0x2034], [0x2039, 0x203a], [0x2070, 0x2071],
  [0x2074, 0x207f], [0x20a1, 0x20ae], [0x20b1, 0x20b5], [0x2116, 0x2117], [0x2122, 0x2122],
  [0x2126, 0x2126], [0x2190, 0x2199], [0x21e7, 0x21e7], [0x2202, 0x2202], [0x2206, 0x2206],
  [0x220f, 0x220f], [0x2211, 0x2213], [0x2219, 0x221a], [0x221e, 0x221e], [0x222b, 0x222b],
  [0x2248, 0x2248], [0x2260, 0x2260], [0x2264, 0x2265], [0x2303, 0x2303], [0x2318, 0x2318],
  [0x2325, 0x2327], [0x232b, 0x232b], [0x23ce, 0x23ce], [0x2423, 0x2423], [0x2500, 0x25a1],
  [0x25b2, 0x25b2], [0x25b4, 0x25b4], [0x25b6, 0x25b6], [0x25b8, 0x25b8], [0x25bc, 0x25bc],
  [0x25be, 0x25be], [0x25c0, 0x25c0], [0x25c2, 0x25c2], [0x25ca, 0x25cb], [0x25cf, 0x25cf],
  [0x25e6, 0x25e6], [0x2713, 0x2713], [0x2717, 0x2717], [0x275b, 0x275e], [0xfb01, 0xfb02],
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
const ICON_SUBS: Record<string, string> = {
  "⌂": "▲", "⌕": "◊", "≡": "═", "≣": "•", "♫": "≈", "♡": "○", "♥": "●", "⋯": "…", "＋": "+", "❮": "‹", "❯": "›",
  "❚": "▌", "⏮": "◂", "⏭": "▸", "⇄": "╳", "↻": "∞", "✦": "*", "◎": "◦", "◉": "●", "◈": "■", "↯": "∆", "✈": "→",
  "✱": "*", "✎": "‣", "⇪": "⇧", "★": "*", "☾": "◦", "♨": "≈", "✕": "✗", "◆": "◊", "⚙": "¤", "⇅": "↕", "◷": "◦",
}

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
  if (macSafe(cp)) return cp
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
