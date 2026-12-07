/**
 * Theme tokens (DESIGN.md §3): the user picks a background and an accent; every other color is
 * derived by the §3.2 formulas, then nudged until the contrast rules pass, then the §3.2 collision
 * rules (C13) keep `warn` and `error` apart from the accent. Colors are 0xRRGGBB integers.
 */

export interface Tokens {
  bg: number
  panel: number
  raise: number
  accent: number
  accentDim: number
  rule: number
  onAccent: number
  text: number
  text2: number
  text3: number
  disabled: number
  warn: number
  error: number
  /** FIDELITY-SPEC: panel frames, a muted accent (≈ #325841 on Neon/Midnight). */
  frame: number
  /** Active and primary elements: an accent outline over this fill (≈ #00320E). */
  activeFill: number
  /** The progress bar's unplayed track: a dim blue-grey (≈ #1F2736). */
  progressTrack: number
  /** Controls' outlines (the reference's buttons, ≈ #2F6B47 on Neon): a dim, desaturated green. */
  control: number
}

export type TokenName = keyof Tokens

export interface BgPreset {
  id: "midnight" | "black" | "deepBlue" | "plum" | "graphite" | "warm"
  hex: number
}
export interface AccentPreset {
  id: "neon" | "cyan" | "magenta" | "amber" | "red"
  hex: number
}

/** §3.1 background presets; t(`theme.bg.${id}`) names them. */
export const BG_PRESETS: BgPreset[] = [
  { id: "midnight", hex: 0x070b09 },
  { id: "black", hex: 0x000000 },
  { id: "deepBlue", hex: 0x070b16 },
  { id: "plum", hex: 0x0e0714 },
  { id: "graphite", hex: 0x121316 },
  { id: "warm", hex: 0x120d08 },
]

/** §3.1 accent presets; t(`theme.accent.${id}`) names them. "album" comes from the cover (§9.4). */
export const ACCENT_PRESETS: AccentPreset[] = [
  { id: "neon", hex: 0x39ff6a },
  { id: "cyan", hex: 0x3de7ff },
  { id: "magenta", hex: 0xff4fd8 },
  { id: "amber", hex: 0xffb23d },
  { id: "red", hex: 0xff3b3b },
]

export const NEON = 0x39ff6a
/** §3.1: the default accent since 2026-12-07 (a fresh install; saved accents stay). */
export const AMBER = 0xffb23d
export const DEFAULT_ACCENT = AMBER
export const MIDNIGHT = 0x070b09
const WARN = 0xffb23d
const ERROR = 0xff5a5a
/** C13 decisions: the replacements when the accent collides with warn or error. */
/** §16: the warn color when the accent is near it (Ámbar): a pink that no accent collides with. */
const WARN_ALT = 0xff5a8c
const ERROR_ALT = 0xff5acd
const ON_ACCENT = 0x04110a
const TEXT_BASE = 0xecf4ee

/** `mix(a, b, t)` = a·(1−t) + b·t, per sRGB channel (§3.2). */
/** `c` moved `t` of the way toward its own grey (luma). */
export function desaturate(c: number, t: number): number {
  const r = (c >> 16) & 255
  const g = (c >> 8) & 255
  const b = c & 255
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return (Math.round(r + (y - r) * t) << 16) | (Math.round(g + (y - g) * t) << 8) | Math.round(b + (y - b) * t)
}

export function mix(a: number, b: number, t: number): number {
  const ch = (s: number) => {
    const x = (a >> s) & 255
    const y = (b >> s) & 255
    return Math.round(x + (y - x) * t) & 255
  }
  return (ch(16) << 16) | (ch(8) << 8) | ch(0)
}

const lin = (c: number) => {
  const v = c / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const unlin = (v: number) => {
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055
  return Math.max(0, Math.min(255, Math.round(c * 255)))
}

/** WCAG relative luminance. */
export function luminance(c: number): number {
  return 0.2126 * lin((c >> 16) & 255) + 0.7152 * lin((c >> 8) & 255) + 0.0722 * lin(c & 255)
}

/** WCAG contrast ratio, ≥ 1. */
export function contrast(a: number, b: number): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

export function toHsl(c: number): [number, number, number] {
  const r = ((c >> 16) & 255) / 255
  const g = ((c >> 8) & 255) / 255
  const b = (c & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  return [h * 60, s, l]
}

export function fromHsl(h: number, s: number, l: number): number {
  h = (((h % 360) + 360) % 360) / 360
  const hue = (p: number, q: number, t: number) => {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  let r: number, g: number, b: number
  if (s === 0) r = g = b = l
  else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s
    const p = 2 * l - q
    r = hue(p, q, h + 1 / 3)
    g = hue(p, q, h)
    b = hue(p, q, h - 1 / 3)
  }
  return (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255)
}

/** The angle between two hues, 0–180°. */
export function hueDistance(a: number, b: number): number {
  const d = Math.abs(toHsl(a)[0] - toHsl(b)[0]) % 360
  return d > 180 ? 360 - d : d
}

/**
 * Moves `c`'s lightness away from `from` (the background) in 0.5 % steps until it reaches `ratio`
 * against `against`, or lightness runs out (§3.2: "nudge its lightness away from bg").
 */
export function nudge(c: number, against: number, ratio: number, from: number): number {
  if (contrast(c, against) >= ratio) return c
  const [h, s, l0] = toHsl(c)
  const up = luminance(from) < 0.18
  for (let l = l0; up ? l <= 1 : l >= 0; l += up ? 0.005 : -0.005) {
    const next = fromHsl(h, s, Math.max(0, Math.min(1, l)))
    if (contrast(next, against) >= ratio) return next
  }
  return up ? 0xffffff : 0x000000
}

/**
 * Moves `c` until it reaches `ratio` against every one of `against` (text on rows at rest, `panel`,
 * and on selected or hovered rows, `raise`).
 */
export function nudgeAll(c: number, against: number[], ratio: number, from: number): number {
  let out = c
  // The lowest-contrast surface decides; nudging only ever moves away from `from`.
  for (const a of [...against].sort((x, y) => contrast(c, x) - contrast(c, y))) out = nudge(out, a, ratio, from)
  return out
}

/** The §3.2 contrast rules: token, against which token, minimum ratio. */
export const CONTRAST_RULES: [TokenName, TokenName, number][] = [
  ["text", "panel", 7],
  ["text2", "panel", 4.5],
  ["text3", "panel", 4.5],
  // M1: selected and hovered rows are `raise`; their meta lines keep 4.5:1 there too.
  ["text2", "raise", 4.5],
  ["text3", "raise", 4.5],
  ["accentDim", "panel", 3],
  // §3.2 UI components ≥ 3:1: the buttons' Normal outline (QA r3 visual M2: 1.8–2.9 in Amber,
  // Magenta and Cyan).
  ["control", "panel", 3],
  ["onAccent", "accent", 4.5],
]

export interface DeriveOptions {
  /** The accent came from album art (§9.4). */
  album?: boolean
}

/** Every token from the two inputs (§3.2 formulas, contrast nudges, C13 collision rules). */
export function derive(bg: number, accent: number, options: DeriveOptions = {}): Tokens {
  const panel = mix(bg, accent, 0.025)
  const raise = mix(bg, accent, 0.07)
  const text = nudge(mix(TEXT_BASE, accent, 0.04), panel, 7, bg)
  const darker = luminance(bg) <= luminance(ON_ACCENT) ? bg : ON_ACCENT
  const onAccent = contrast(darker, accent) >= 4.5 ? darker : nudge(darker, accent, 4.5, accent)
  const tokens: Tokens = {
    bg,
    panel,
    raise,
    accent,
    accentDim: nudge(mix(accent, bg, 0.45), panel, 3, bg),
    rule: mix(accent, bg, 0.78),
    onAccent,
    text,
    text2: nudgeAll(mix(text, bg, 0.3), [panel, raise], 4.5, bg),
    text3: nudgeAll(mix(text, bg, 0.52), [panel, raise], 4.5, bg),
    disabled: mix(text, bg, 0.72),
    warn: hueDistance(accent, WARN) <= 25 ? WARN_ALT : WARN,
    // C13: any accent near error's hue (the Rojo preset, a red cover, a red hex) moves error.
    error: hueDistance(accent, ERROR) <= 25 ? ERROR_ALT : ERROR,
    frame: desaturate(mix(bg, accent, 0.32), 0.45),
    activeFill: mix(bg, accent, 0.18),
    progressTrack: mix(bg, 0x46597a, 0.45),
    control: nudge(desaturate(mix(mix(accent, bg, 0.45), bg, 0.22), 0.35), panel, 3, bg),
  }
  return tokens
}

/** Each contrast rule with its measured ratio (the Theme panel shows them). */
export function ratios(t: Tokens): { token: TokenName; on: TokenName; ratio: number; min: number; ok: boolean }[] {
  return CONTRAST_RULES.map(([token, on, min]) => {
    const ratio = contrast(t[token], t[on])
    return { token, on, ratio, min, ok: ratio >= min }
  })
}

// OKLab (C19: crossfades interpolate here, not in sRGB).
function toOklab(c: number): [number, number, number] {
  const r = lin((c >> 16) & 255)
  const g = lin((c >> 8) & 255)
  const b = lin(c & 255)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
function fromOklab([L, A, B]: [number, number, number]): number {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
  const r = unlin(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)
  const g = unlin(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)
  const b = unlin(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
  return (r << 16) | (g << 8) | b
}

/** `a` toward `b` by `t` in OKLab. */
export function mixOklab(a: number, b: number, t: number): number {
  if (t <= 0) return a
  if (t >= 1) return b
  const x = toOklab(a)
  const y = toOklab(b)
  return fromOklab([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t])
}

/** Every token of `a` toward `b` (a theme crossfade frame). */
export function blendTokens(a: Tokens, b: Tokens, t: number): Tokens {
  const out = {} as Tokens
  for (const k of Object.keys(a) as TokenName[]) out[k] = mixOklab(a[k], b[k], t)
  return out
}

/** §13: ease-out cubic. */
export const easeOutCubic = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3

/**
 * A theme crossfade (§3.1: 300 ms, ease-out cubic, OKLab). `at(now)` is the tokens at that time;
 * `busy(now)` says whether a frame is still needed.
 */
export class ThemeFade {
  private from: Tokens
  private to: Tokens
  private start = -Infinity
  readonly ms: number
  constructor(tokens: Tokens, ms = 300) {
    this.ms = ms
    this.from = tokens
    this.to = tokens
  }
  set(next: Tokens, now: number): void {
    this.from = this.at(now)
    this.to = next
    this.start = now
  }
  at(now: number): Tokens {
    const t = (now - this.start) / this.ms
    return t >= 1 ? this.to : blendTokens(this.from, this.to, easeOutCubic(t))
  }
  busy(now: number): boolean {
    return now - this.start < this.ms
  }
  get target(): Tokens {
    return this.to
  }
}

/**
 * §9.4: the album accent from RGBA pixels. The most saturated color among the 40 % brightest
 * pixels, clamped to saturation ≥ 0.55 and lightness 0.55–0.70. Null when no pixel has a hue, or
 * when the derived tokens fail a contrast rule (the caller falls back to the default accent).
 */
export function albumAccent(pixels: Uint8Array, bg: number): number | null {
  const n = Math.floor(pixels.length / 4)
  if (!n) return null
  const lum: number[] = []
  for (let i = 0; i < n; i++) {
    const r = pixels[i * 4]!
    const g = pixels[i * 4 + 1]!
    const b = pixels[i * 4 + 2]!
    lum.push(0.2126 * r + 0.7152 * g + 0.0722 * b)
  }
  const sorted = lum.slice().sort((a, b) => b - a)
  const cut = sorted[Math.max(0, Math.ceil(n * 0.4) - 1)]!
  let best = -1
  let bestS = -1
  for (let i = 0; i < n; i++) {
    if (lum[i]! < cut || pixels[i * 4 + 3]! < 128) continue
    const c = (pixels[i * 4]! << 16) | (pixels[i * 4 + 1]! << 8) | pixels[i * 4 + 2]!
    const [, s] = toHsl(c)
    if (s > bestS) {
      bestS = s
      best = c
    }
  }
  if (best < 0 || bestS < 0.05) return null
  const [h, s, l] = toHsl(best)
  const accent = fromHsl(h, Math.max(0.55, s), Math.min(0.7, Math.max(0.55, l)))
  return ratios(derive(bg, accent, { album: true })).every((r) => r.ok) ? accent : null
}

/** The §3.3 visualizer ramp at `t` (0–1): bg → accent-dim → accent → mix(accent, white, 0.5). */
export function ramp(tk: Tokens, t: number): number {
  const x = Math.max(0, Math.min(1, t)) * 3
  if (x <= 1) return mix(tk.bg, tk.accentDim, x)
  if (x <= 2) return mix(tk.accentDim, tk.accent, x - 1)
  return mix(tk.accent, mix(tk.accent, 0xffffff, 0.5), x - 2)
}

export const hex = (c: number) => `#${(c & 0xffffff).toString(16).padStart(6, "0").toUpperCase()}`
export const parseHex = (s: string): number | null => (/^#?[0-9a-f]{6}$/i.test(s) ? parseInt(s.replace("#", ""), 16) : null)

// ── Color depth (odd/tasks/terminal-profiles.md) ─────────────────────────────────────────────

export type Depth = "truecolor" | "256" | "16"

/** The xterm-256 cube and gray ramp (16–255; 0–15 are the terminal's own). */
const CUBE = [0, 95, 135, 175, 215, 255]
let PALETTE_256: { c: number; lab: [number, number, number] }[] | null = null
function palette256(): { c: number; lab: [number, number, number] }[] {
  if (PALETTE_256) return PALETTE_256
  const out: number[] = []
  for (const r of CUBE) for (const g of CUBE) for (const b of CUBE) out.push((r << 16) | (g << 8) | b)
  for (let i = 0; i < 24; i++) {
    const v = 8 + i * 10
    out.push((v << 16) | (v << 8) | v)
  }
  PALETTE_256 = out.map((c) => ({ c, lab: toOklab(c) }))
  return PALETTE_256
}

/** The nearest xterm-256 color (cube or gray ramp) in OKLab: what a 256-color terminal shows. */
export function nearest256(c: number): number {
  const lab = toOklab(c)
  let best = 0
  let bd = Infinity
  for (const p of palette256()) {
    const d = (p.lab[0] - lab[0]) ** 2 + (p.lab[1] - lab[1]) ** 2 + (p.lab[2] - lab[2]) ** 2
    if (d < bd) {
      bd = d
      best = p.c
    }
  }
  return best
}

/** The 16 basic colors as the renderer maps them. */
export const BASIC_16 = [0x000000, 0x800000, 0x008000, 0x808000, 0x000080, 0x800080, 0x008080, 0xc0c0c0, 0x808080, 0xff0000, 0x00ff00, 0xffff00, 0x0000ff, 0xff00ff, 0x00ffff, 0xffffff]

/** Roles that must stay apart after quantizing (they were apart before). */
const DISTINCT: [TokenName, TokenName][] = [
  ["panel", "raise"],
  ["bg", "activeFill"],
  ["accent", "accentDim"],
  ["accentDim", "frame"],
  ["bg", "frame"],
  ["text", "text2"],
  ["text2", "text3"],
  ["bg", "rule"],
  ["bg", "progressTrack"],
  ["accent", "progressTrack"],
]
const ORDER: TokenName[] = ["bg", "panel", "raise", "accent", "onAccent", "text", "text2", "text3", "accentDim", "frame", "activeFill", "rule", "progressTrack", "control", "disabled", "warn", "error"]

const labDistance = (a: [number, number, number], b: [number, number, number]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2

/**
 * The tokens for a terminal with fewer colors: 256 → the nearest cube/gray color in OKLab, each
 * role kept apart from the ones it must differ from and every §3.2 contrast rule kept; 16 → a
 * fixed role map onto the basic colors (the accent's hue bright, its dim the normal one).
 */
export function quantize(tk: Tokens, depth: Depth): Tokens {
  if (depth === "truecolor") return tk
  if (depth === "16") return quantize16(tk)
  const pal = palette256()
  const out = { ...tk }
  const done = new Set<TokenName>()
  for (const name of ORDER) {
    const lab = toOklab(tk[name])
    const banned = new Set<number>()
    for (const [a, b] of DISTINCT) {
      const other = a === name ? b : b === name ? a : null
      if (other && done.has(other) && tk[other] !== tk[name]) banned.add(out[other])
    }
    const rules = CONTRAST_RULES.filter(([t, on]) => (t === name && done.has(on)) || (on === name && done.has(t)))
    const ok = (c: number) => !banned.has(c) && rules.every(([t, on, min]) => contrast(t === name ? c : out[t], on === name ? c : out[on]) >= min)
    let best = -1
    let bestD = Infinity
    for (const p of pal) {
      const d = labDistance(lab, p.lab)
      if (d < bestD && ok(p.c)) {
        best = p.c
        bestD = d
      }
    }
    out[name] = best >= 0 ? best : pal.reduce((a, p) => (labDistance(lab, p.lab) < labDistance(lab, a.lab) ? p : a)).c
    done.add(name)
  }
  return out
}

function quantize16(tk: Tokens): Tokens {
  const [h, s] = toHsl(tk.accent)
  // The accent's hue among red, yellow, green, cyan, blue, magenta (grey accents read as cyan).
  const hues = [0, 60, 120, 180, 240, 300]
  const k = s < 0.15 ? 3 : hues.reduce((best, hue, i) => (Math.min(Math.abs(h - hue), 360 - Math.abs(h - hue)) < Math.min(Math.abs(h - hues[best]!), 360 - Math.abs(h - hues[best]!)) ? i : best), 0)
  const bright = [9, 11, 10, 14, 12, 13][k]!
  const normal = [1, 3, 2, 6, 4, 5][k]!
  const C = (i: number) => BASIC_16[i]!
  const dimOk = contrast(C(normal), C(0)) >= 3
  return {
    bg: C(0),
    panel: C(0),
    raise: C(0),
    accent: C(bright),
    accentDim: dimOk ? C(normal) : C(8),
    rule: C(8),
    onAccent: contrast(C(0), C(bright)) >= 4.5 ? C(0) : C(15),
    text: C(15),
    text2: C(7),
    text3: C(8),
    disabled: C(8),
    warn: bright === 11 ? C(13) : C(11),
    error: bright === 9 ? C(13) : C(9),
    frame: C(8),
    activeFill: C(0),
    progressTrack: C(8),
    control: dimOk ? C(normal) : C(8),
  }
}
