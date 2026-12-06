import { rgbToHsl } from "../theme.ts"

/** The "Classic 2026" tokens (odd/tasks/skin-classic-2026.md §1), as 0xrrggbb. */
const BASE = {
  desk: "#0C0C12",
  metal: "#2A2B36",
  grain: "#2E2F3B",
  hi: "#6E7088",
  face: "#3A3B4A",
  shadow: "#14141B",
  titleBg: "#1B1C2A",
  groove1: "#3A3D5C",
  groove2: "#262842",
  titleText: "#E8E9F5",
  titleDim: "#8D90A6",
  ink: "#C9CBDA",
  ink2: "#8D90A6",
  ink3: "#6C6F86",
  lcd: "#050806",
  lit: "#5BFF8A",
  lit2: "#2FB35A",
  litWhite: "#EAFFF0",
  ghost: "#0E2416",
  bloom: "#12301C",
  amber: "#FFB547",
  amber2: "#B07A2C",
  select: "#2D4BFF",
  white: "#FFFFFF",
  zebra: "#070B08",
  knob: "#C9CBDA",
  peak: "#C9CBD8",
  ledOff: "#1F3A28",
  ghostBright: "#2F6B45",
  groove: "#1A1B24",
  pressed: "#1C1D27",
  volMid: "#D8DE33",
  volHigh: "#EF4B3A",
}

export type Tokens = Record<keyof typeof BASE, number>
const KEYS = Object.keys(BASE) as (keyof typeof BASE)[]
const hex = (s: string) => parseInt(s.slice(1), 16)

export const SPECTRUM = ["#1F9D4A", "#2FBF4F", "#59D14A", "#9BDB3C", "#D8DE33", "#F2B92E", "#F2822B", "#EF4B3A"].map(hex)
/** The spectrum color for a height fraction (8 equal steps). */
export const specAt = (f: number) => SPECTRUM[Math.max(0, Math.min(7, Math.floor(f * 8)))]!

export const SKINS = ["Classic", "Amber", "Ice", "Album"] as const
const OVERRIDES: Record<string, Partial<Record<keyof typeof BASE, string>>> = {
  Classic: {},
  Amber: { lit: "#FFB000", lit2: "#B37A00", litWhite: "#FFF1D6", ghost: "#2A1C00", bloom: "#3A2700" },
  Ice: { lit: "#6CE8FF", lit2: "#2FA4BF", litWhite: "#E6FBFF", ghost: "#0B2229", bloom: "#0F3039" },
}

export const rgbI = (r: number, g: number, b: number) =>
  (Math.max(0, Math.min(255, Math.round(r))) << 16) | (Math.max(0, Math.min(255, Math.round(g))) << 8) | Math.max(0, Math.min(255, Math.round(b)))
export const mixC = (a: number, b: number, t: number) =>
  rgbI(((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t, ((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t, (a & 255) + ((b & 255) - (a & 255)) * t)
export const mulC = (c: number, k: number) => rgbI(((c >> 16) & 255) * k, ((c >> 8) & 255) * k, (c & 255) * k)

function hslToInt(h: number, s: number, l: number): number {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  return rgbI((r + m) * 255, (g + m) * 255, (b + m) * 255)
}

/** What the Album skin takes from the cover (§4). */
export interface CoverInfo {
  lit: number
  lit2: number
  dark: number
  /** lit's hue, in degrees. */
  hue: number
}

/** lit = the most saturated color among the cover's lightest 30 %, lightness 0.62–0.72; lit-2 at 60 %. */
export function coverInfo(rgba: Uint8Array): CoverInfo | null {
  const px: { c: [number, number, number]; h: [number, number, number] }[] = []
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const c: [number, number, number] = [rgba[i]!, rgba[i + 1]!, rgba[i + 2]!]
    const [h, s, l] = rgbToHsl(...c)
    px.push({ c, h: [h * 360, s, l] })
  }
  if (px.length < 16) return null
  px.sort((a, b) => a.h[2] - b.h[2])
  const light = px.slice(Math.floor(px.length * 0.7))
  const chroma = (p: (typeof px)[number]) => p.h[1] * (1 - Math.abs(2 * p.h[2] - 1))
  const best = light.reduce((a, b) => (chroma(b) > chroma(a) ? b : a))
  const [H, S, L] = best.h
  const Lc = Math.max(0.62, Math.min(0.72, L))
  const n = Math.max(1, Math.floor(px.length * 0.05))
  const sum = px.slice(0, n).reduce((a, p) => [a[0]! + p.c[0], a[1]! + p.c[1], a[2]! + p.c[2]], [0, 0, 0])
  return { lit: hslToInt(H, S, Lc), lit2: hslToInt(H, S, Lc * 0.6), dark: rgbI(sum[0]! / n, sum[1]! / n, sum[2]! / n), hue: H }
}

export function skinTokens(name: string, cover: CoverInfo | null): Tokens {
  const t = {} as Tokens
  for (const k of KEYS) t[k] = hex(BASE[k])
  if (name === "Album" && cover) {
    t.lit = cover.lit
    t.lit2 = cover.lit2
    t.litWhite = mixC(t.lit, 0xffffff, 0.85)
    t.ghost = mixC(t.lcd, t.lit, 0.1)
    t.bloom = mixC(t.lcd, t.lit, 0.16)
    for (const k of ["metal", "grain", "face", "titleBg", "hi", "shadow", "pressed"] as const) t[k] = mixC(t[k], cover.dark, 0.06)
    // An orange or amber lit would swallow the agent's amber (36°): agent indicators go lit-white
    // then. 15–60°, not 25–55°: Get Lucky's cover gives an orange lit at 21.5°.
    if (cover.hue >= 15 && cover.hue <= 60) {
      t.amber = t.litWhite
      t.amber2 = mixC(t.litWhite, t.lcd, 0.4)
    }
  } else {
    for (const [k, v] of Object.entries(OVERRIDES[name] ?? {})) t[k as keyof typeof BASE] = hex(v!)
  }
  if (name !== "Classic") {
    t.ledOff = mixC(t.lcd, t.lit, 0.2)
    t.ghostBright = mixC(t.lcd, t.lit, 0.4)
    t.zebra = mixC(t.lcd, t.lit, 0.025)
  }
  return t
}

/** The skin on screen, crossfading to the next over 400 ms (ease-in-out cubic). */
export class SkinFade {
  current: Tokens
  private from: Tokens
  private to: Tokens
  private started = -Infinity

  constructor(initial: Tokens) {
    this.current = initial
    this.from = initial
    this.to = initial
  }

  set(target: Tokens, now: number): void {
    this.from = { ...this.current }
    this.to = target
    this.started = now
  }

  /** Moves the crossfade to `now`; true while it's still moving. */
  update(now: number): boolean {
    const p = Math.min(1, (now - this.started) / 400)
    if (p >= 1) {
      this.current = this.to
      return false
    }
    const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2
    const t = {} as Tokens
    for (const k of KEYS) t[k] = mixC(this.from[k], this.to[k], e)
    this.current = t
    return true
  }
}
