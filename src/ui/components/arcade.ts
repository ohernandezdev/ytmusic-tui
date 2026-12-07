/**
 * Arcade's screen: neon lanes where the song's notes fall to a glowing hit line, the keys under
 * them, the score panel beside, a flash and a word on each judgement, and the results card at a
 * song's end. Our own look: framed lanes in the accent ramp, notes as bright bars that move by
 * eighths of a row (sub-cell), no perspective highway.
 */
import { type StringId, t } from "../../i18n/index.ts"
import type { ArcadeGame, Difficulty, Grade } from "../../arcade/game.ts"
import { BOLD, box, type Ctx, type Rect, width } from "./core.ts"
import { keycap, keycapWidth, outlinedKeycap, outlinedKeycapWidth } from "./keycap.ts"
import { shapeBox } from "./shape.ts"
import { label } from "./text.ts"
import { mix, ramp } from "../tokens.ts"

export interface ArcadeView {
  game: ArcadeGame
  /** The song's time for the notes (the calibration applied). */
  now: number
  difficulty: Difficulty
  keys: string[]
  /** Judgements to flash: lane, grade, when (performance.now()). */
  flashes: { lane: number; grade: Grade; at: number }[]
  /** Lanes held down: when each was last pressed (performance.now()). */
  pressed: number[]
  clock: number
  title: string
  artists: string
  state: "play" | "paused" | "waiting" | "nosong" | "results"
  results: ReturnType<ArcadeGame["results"]> | null
  record: boolean
}

/** Seconds of notes on screen above the hit line. */
const AHEAD = 1.6
const UPPER = [0x2594, 0x1fb82, 0x1fb83, 0x2580, 0x1fb84, 0x1fb85, 0x1fb86, 0x2588]
const LOWER = [0x2581, 0x2582, 0x2583, 0x2584, 0x2585, 0x2586, 0x2587, 0x2588]

/** The lanes' colors: the accent ramp, low to high. */
const laneColor = (ctx: Ctx, lane: number, lanes: number) => ramp(ctx.tk, 0.62 + (0.38 * lane) / Math.max(1, lanes - 1))

export function arcadeArea(ctx: Ctx, r: Rect, a: ArcadeView): void {
  const { cv, tk } = ctx
  cv.fill(r.x, r.y, r.w, r.h, 0x20, tk.text, tk.panel)
  const lanes = a.game.lanes
  if (r.w < 36 || r.h < 16) {
    label(ctx, r.x, r.y + Math.floor(r.h / 2), { level: "h2", text: t("arcade.tooSmall"), w: r.w, align: "center" })
    return
  }
  // The field: lanes about 45 % of the width (a third at Mobile's 3), centered.
  // Up to 12 wide: an even inside, so a judgement word sits in its middle.
  const laneW = Math.max(5, Math.min(12, Math.floor((r.w * (lanes > 3 ? 0.45 : 0.8)) / lanes) - 1))
  const fieldW = lanes * laneW + (lanes - 1)
  const fx = r.x + Math.floor((r.w - fieldW) / 2)
  // No room for the score panel beside the field (Mobile): the HUD on one row above it (QA r3 Now
  // Playing M5: no score, combo, accuracy or Esc while playing there).
  const px = r.x + 2
  const pw = Math.max(0, fx - px - 3)
  const hud = pw < 14
  const top = r.y + (hud ? 1 : 0)
  const bottom = r.y + r.h - 4
  const hy = bottom - 2
  const speed = (hy - top - 1) / AHEAD
  for (let l = 0; l < lanes; l++) {
    const lx = fx + l * (laneW + 1)
    // A neon lane: a rounded outline in its color with a soft halo (image slices where shown).
    const lane = { x: lx, y: top, w: laneW, h: bottom - top + 1 }
    const lc = laneColor(ctx, l, lanes)
    // Under the results card the lanes are glyphs (an image slice would show through the card).
    if (a.state === "results" || !shapeBox(ctx, lane, { line: mix(lc, tk.panel, 0.25), fill: tk.panel, outer: tk.panel, glow: mix(lc, tk.panel, 0.5), round: 0.6 / Math.max(1, lane.h - 1), lineW: 1.25 })) box({ ...ctx, frames: "light" }, lane, mix(lc, tk.panel, 0.55), tk.panel)
    // The hit line: a bright bar, its glow in the rows around it; a press lights it up.
    const pressedFor = a.clock - (a.pressed[l] ?? -1e9)
    const glow = pressedFor < 120 ? 1 - pressedFor / 120 : 0
    const flash = a.flashes.find((f) => f.lane === l && a.clock - f.at < 180 && f.grade !== "miss")
    const fk = flash ? 1 - (a.clock - flash.at) / 180 : 0
    const hitBg = mix(tk.panel, laneColor(ctx, l, lanes), 0.12 + 0.45 * Math.max(glow, fk))
    cv.fill(lx + 1, hy - 1, laneW - 2, 3, 0x20, tk.text, mix(tk.panel, laneColor(ctx, l, lanes), 0.06 + 0.2 * Math.max(glow, fk)))
    for (let x = lx + 1; x < lx + laneW - 1; x++) cv.cell(x, hy, 0x2501, laneColor(ctx, l, lanes), hitBg)
    // The lane's key under it, a keycap as the keys bar's (lit while pressed).
    const key = a.keys[l] ?? ""
    const kw = outlinedKeycapWidth(key)
    outlinedKeycap(ctx, lx + Math.floor((laneW - kw) / 2), bottom + 2, { key, state: glow > 0 ? "active" : "normal" })
  }
  // The last judgement's word in its lane, fading (under the notes).
  const last = a.flashes[a.flashes.length - 1]
  if (last && a.clock - last.at < 450) {
    const word = t(`arcade.${last.grade}` as StringId)
    const fg = last.grade === "perfect" ? ramp(tk, 1) : last.grade === "good" ? tk.text : tk.error
    const k = Math.min(1, (a.clock - last.at) / 450)
    // In the judged lane, rising from the hit line (the lanes' edges are images: nothing over them).
    const lx = fx + last.lane * (laneW + 1)
    const inner = laneW - 2
    const text = width(word) <= inner ? word : word.slice(0, inner)
    const wy = hy - 2 - Math.round(k * 3)
    // Centered in the lane (its inside), not from its left edge.
    if (wy > top) cv.put(lx + 1 + Math.round((inner - width(text)) / 2), wy, text, mix(fg, tk.panel, k * 0.8), tk.panel, BOLD)
  }
  // Notes: a bar a row tall at its exact place (eighths of a row), in its lane's color.
  for (const n of a.game.notes) {
    const dt = n.t - a.now
    if (dt > AHEAD + 0.1) break
    if (n.grade && n.grade !== "miss") continue
    if (dt < -0.25) continue
    const yf = hy - dt * speed
    const row = Math.floor(yf)
    const frac = yf - row
    const lx = fx + n.lane * (laneW + 1)
    const c = n.grade === "miss" ? mix(tk.panel, tk.error, 0.6) : laneColor(ctx, n.lane, lanes)
    const eighths = Math.round(frac * 8)
    for (let x = lx + 1; x < lx + laneW - 1; x++) {
      // The bar covers [yf, yf + 1): the lower part of `row`, the upper part of `row + 1`.
      if (row > top && row < bottom && eighths < 8) cv.cell(x, row, LOWER[7 - eighths]!, c, cv.bg[row * cv.cols + x] ?? tk.panel)
      if (row + 1 > top && row + 1 < bottom && eighths > 0) cv.cell(x, row + 1, UPPER[eighths - 1]!, c, cv.bg[(row + 1) * cv.cols + x] ?? tk.panel)
    }
  }
  // The score panel, left of the field (above it when there's no room).
  if (hud && a.state !== "results") {
    const mult = a.game.multiplier > 1 ? ` ×${a.game.multiplier}` : ""
    const line = [String(a.game.score).padStart(7, "0"), `${a.game.combo}${mult}`, `${a.game.accuracy.toFixed(1)} %`, t(`arcade.${a.difficulty}` as StringId), t("arcade.escShort")].join(" · ")
    label(ctx, r.x + 1, r.y, { level: "body", text: line, w: r.w - 2, align: "center", fg: ramp(tk, 1) })
  }
  if (pw >= 14) {
    // QA r3 review: the HUD and the song's column at the same height, centered on the field: the
    // score in 2-row digits, the combo as big with its multiplier as a badge, the accuracy; on the
    // right the song, the difficulty and the keys.
    const blockH = 12
    const by = top + Math.max(0, Math.floor((bottom - top - blockH) / 2))
    const scoreText = String(a.game.score).padStart(7, "0")
    const hudW = Math.min(pw, Math.max(bigWidth(scoreText), 18))
    const hx = Math.max(px, fx - 4 - hudW)
    let y = by
    label(ctx, hx, y, { level: "meta", text: t("arcade.score"), w: hudW })
    bigDigits(ctx, hx, y + 1, scoreText, ramp(tk, 1))
    y += 4
    label(ctx, hx, y, { level: "meta", text: t("arcade.combo"), w: hudW })
    const comboW = bigDigits(ctx, hx, y + 1, String(a.game.combo), a.game.combo > 0 ? tk.accent : tk.text2)
    multiplierBadge(ctx, hx + comboW + 2, y + 1, a.game.multiplier)
    y += 4
    label(ctx, hx, y, { level: "meta", text: t("arcade.accuracy"), w: hudW })
    cv.put(hx, y + 1, `${a.game.accuracy.toFixed(1)} %`, tk.text, tk.panel, BOLD)
  }
  // The song, its difficulty and the keys, right of the field, from the HUD's height.
  const sx = fx + fieldW + 4
  const sw = r.x + r.w - 2 - sx
  if (sw >= 12) {
    const by = pw >= 14 ? top + Math.max(0, Math.floor((bottom - top - 12) / 2)) : top + 1
    label(ctx, sx, by, { level: "h1", text: a.title, w: sw })
    label(ctx, sx, by + 1, { level: "meta", text: a.artists, w: sw })
    // The difficulties as pills, the chosen one solid, with their keys.
    let dx = sx
    let dy = by + 3
    ;(["easy", "normal", "hard"] as Difficulty[]).forEach((d, i) => {
      const text = `${i + 1} ${t(`arcade.${d}` as StringId)}`
      const on = d === a.difficulty
      if (dx + width(text) + 2 > sx + sw) {
        dx = sx
        dy++
      }
      cv.put(dx, dy, ` ${text} `, on ? tk.onAccent : tk.text2, on ? tk.accent : tk.panel, on ? BOLD : 0)
      dx += width(text) + 3
    })
    const note = a.state === "paused" ? t("arcade.paused") : a.state === "waiting" ? t("arcade.waiting") : a.state === "nosong" ? t("arcade.noSong") : ""
    if (note) label(ctx, sx, dy + 2, { level: "body", text: note, w: sw, fg: tk.accent })
    // The keys as keycaps: Esc leaves, Space pauses.
    let kx = sx
    const ky = dy + 4
    for (const [key, desc] of [[t("key.esc"), t("arcade.leave")], [t("key.space"), t("arcade.pause")]] as const) {
      if (kx + keycapWidth(key) + 1 + width(desc) > sx + sw) break
      kx += keycap(ctx, kx, ky, { key }) + 1
      kx = cv.put(kx, ky, desc, tk.text2, tk.panel) + 3
    }
  } else if (a.state !== "play") {
    const note = a.state === "paused" ? t("arcade.paused") : a.state === "waiting" ? t("arcade.waiting") : t("arcade.noSong")
    label(ctx, fx, top + Math.floor((hy - top) / 2), { level: "body", text: note, w: fieldW, align: "center", fg: tk.accent })
  }
  if (a.state === "results" && a.results) resultsCard(ctx, r, a)
}

/** 2-row digits, 3 cells and a gap each (half blocks): the score and the combo. */
const BIG: Record<string, [string, string]> = {
  "0": ["█▀█", "█▄█"],
  "1": ["▀█ ", "▄█▄"],
  "2": ["▀▀█", "█▄▄"],
  "3": ["▀▀█", "▄▄█"],
  "4": ["█ █", "▀▀█"],
  "5": ["█▀▀", "▄▄█"],
  "6": ["█▀▀", "█▄█"],
  "7": ["▀▀█", "  █"],
  "8": ["█▀█", "█▀█"],
  "9": ["█▀█", "▀▀█"],
}
const bigWidth = (text: string) => text.length * 4 - 1
function bigDigits(ctx: Ctx, x: number, y: number, text: string, fg: number): number {
  ;[...text].forEach((ch, i) => {
    const g = BIG[ch] ?? ["   ", "   "]
    ctx.cv.put(x + i * 4, y, g[0], fg, ctx.tk.panel)
    ctx.cv.put(x + i * 4, y + 1, g[1], fg, ctx.tk.panel)
  })
  return bigWidth(text)
}

/** The combo multiplier as a badge: ×1 quiet, ×2 and up in accent on the active tint. */
function multiplierBadge(ctx: Ctx, x: number, y: number, m: number): void {
  const { cv, tk } = ctx
  const on = m > 1
  const fill = on ? tk.activeFill : tk.raise
  const text = ` ×${m} `
  cv.put(x, y, "▐", fill, tk.panel)
  cv.put(x + 1, y, text, on ? tk.accent : tk.text2, fill, BOLD)
  cv.put(x + 1 + width(text), y, "▌", fill, tk.panel)
}

function resultsCard(ctx: Ctx, r: Rect, a: ArcadeView): void {
  const { cv, tk } = ctx
  const res = a.results!
  const w = Math.min(r.w - 4, 40)
  const h = 13
  const x = r.x + Math.floor((r.w - w) / 2)
  const y = r.y + Math.floor((r.h - h) / 2)
  cv.fill(x, y, w, h, 0x20, tk.text, tk.panel)
  box(ctx, { x, y, w, h }, tk.accent, tk.panel)
  label(ctx, x + 2, y + 1, { level: "h2", text: t("arcade.results"), w: w - 4 })
  // The grade: a big letter in a block of its own.
  const g = res.grade
  const gx = x + 3
  cv.fill(gx, y + 3, 7, 3, 0x20, tk.onAccent, g === "S" || g === "A" ? tk.accent : mix(tk.accent, tk.panel, 0.5))
  cv.put(gx + 3, y + 4, g, tk.onAccent, g === "S" || g === "A" ? tk.accent : mix(tk.accent, tk.panel, 0.5), BOLD)
  const lx = x + 13
  const lw = w - 15
  const row = (yy: number, name: string, value: string) => {
    label(ctx, lx, yy, { level: "meta", text: name, w: lw })
    cv.put(lx + lw - width(value), yy, value, tk.text, tk.panel, BOLD)
  }
  row(y + 3, t("arcade.score"), String(res.score))
  row(y + 4, t("arcade.maxCombo"), String(res.maxCombo))
  row(y + 5, t("arcade.accuracy"), `${res.accuracy.toFixed(1)} %`)
  label(ctx, x + 3, y + 7, { level: "meta", text: `${t("arcade.perfect")} ${res.perfect} · ${t("arcade.good")} ${res.good} · ${t("arcade.miss")} ${res.miss}`, w: w - 6 })
  if (a.record) label(ctx, x + 3, y + 9, { level: "h2", text: t("arcade.record"), w: w - 6 })
  label(ctx, x + 3, y + h - 2, { level: "caption", text: t("arcade.again"), w: w - 6 })
}
