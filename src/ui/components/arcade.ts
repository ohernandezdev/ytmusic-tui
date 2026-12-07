/**
 * Arcade's screen: neon lanes where the song's notes fall to a glowing hit line, the keys under
 * them, the score panel beside, a flash and a word on each judgement, and the results card at a
 * song's end. Our own look: framed lanes in the accent ramp, notes as bright bars that move by
 * eighths of a row (sub-cell), no perspective highway.
 */
import { type StringId, t } from "../../i18n/index.ts"
import type { ArcadeGame, Difficulty, Grade } from "../../arcade/game.ts"
import { BOLD, box, type Ctx, type Rect, width } from "./core.ts"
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
  const laneW = Math.max(5, Math.min(11, Math.floor((r.w * (lanes > 3 ? 0.45 : 0.8)) / lanes) - 1))
  const fieldW = lanes * laneW + (lanes - 1)
  const fx = r.x + Math.floor((r.w - fieldW) / 2)
  const top = r.y
  const bottom = r.y + r.h - 4
  const hy = bottom - 2
  const speed = (hy - top - 1) / AHEAD
  for (let l = 0; l < lanes; l++) {
    const lx = fx + l * (laneW + 1)
    box({ ...ctx, frames: "light" }, { x: lx, y: top, w: laneW, h: bottom - top + 1 }, mix(laneColor(ctx, l, lanes), tk.panel, 0.55), tk.panel)
    // The hit line: a bright bar, its glow in the rows around it; a press lights it up.
    const pressedFor = a.clock - (a.pressed[l] ?? -1e9)
    const glow = pressedFor < 120 ? 1 - pressedFor / 120 : 0
    const flash = a.flashes.find((f) => f.lane === l && a.clock - f.at < 180 && f.grade !== "miss")
    const fk = flash ? 1 - (a.clock - flash.at) / 180 : 0
    const hitBg = mix(tk.panel, laneColor(ctx, l, lanes), 0.12 + 0.45 * Math.max(glow, fk))
    cv.fill(lx + 1, hy - 1, laneW - 2, 3, 0x20, tk.text, mix(tk.panel, laneColor(ctx, l, lanes), 0.06 + 0.2 * Math.max(glow, fk)))
    for (let x = lx + 1; x < lx + laneW - 1; x++) cv.cell(x, hy, 0x2501, laneColor(ctx, l, lanes), hitBg)
    // The lane's key under it.
    const key = a.keys[l] ?? ""
    const kx = lx + Math.floor((laneW - width(key) - 2) / 2)
    cv.cell(kx, bottom + 1, 0x2590, mix(tk.panel, tk.accent, 0.25), tk.panel)
    cv.put(kx + 1, bottom + 1, key, tk.accent, mix(tk.panel, tk.accent, 0.25), BOLD)
    cv.cell(kx + 1 + width(key), bottom + 1, 0x258c, mix(tk.panel, tk.accent, 0.25), tk.panel)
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
  // The last judgement's word over the field, fading.
  const last = a.flashes[a.flashes.length - 1]
  if (last && a.clock - last.at < 450) {
    const word = t(`arcade.${last.grade}` as StringId)
    const fg = last.grade === "perfect" ? ramp(tk, 1) : last.grade === "good" ? tk.text : tk.error
    const k = Math.min(1, (a.clock - last.at) / 450)
    cv.put(fx + Math.floor((fieldW - width(word)) / 2), top + Math.floor((hy - top) * 0.45), word, mix(fg, tk.panel, k * 0.8), tk.panel, BOLD)
  }
  // The score panel, left of the field (above it when there's no room).
  const px = r.x + 2
  const pw = Math.max(0, fx - px - 3)
  if (pw >= 14) {
    let y = top + 1
    const stat = (name: string, value: string, fg: number) => {
      label(ctx, px, y, { level: "meta", text: name, w: pw })
      cv.put(px, y + 1, value, fg, tk.panel, BOLD)
      y += 3
    }
    stat(t("arcade.score"), String(a.game.score).padStart(7, "0"), ramp(tk, 1))
    stat(t("arcade.combo"), `${a.game.combo}  ×${a.game.multiplier}`, a.game.multiplier > 1 ? tk.accent : tk.text)
    stat(t("arcade.accuracy"), `${a.game.accuracy.toFixed(1)} %`, tk.text)
    // The difficulties as pills, the chosen one solid.
    let dx = px
    ;(["easy", "normal", "hard"] as Difficulty[]).forEach((d, i) => {
      const text = `${i + 1} ${t(`arcade.${d}` as StringId)}`
      const on = d === a.difficulty
      if (dx + width(text) + 2 > px + pw + 2) return
      cv.put(dx, y, ` ${text} `, on ? tk.onAccent : tk.text2, on ? tk.accent : tk.panel, on ? BOLD : 0)
      dx += width(text) + 3
    })
  }
  // The song, right of the field.
  const sx = fx + fieldW + 3
  const sw = r.x + r.w - 2 - sx
  if (sw >= 12) {
    label(ctx, sx, top + 1, { level: "h1", text: a.title, w: sw })
    label(ctx, sx, top + 2, { level: "meta", text: a.artists, w: sw })
    const note = a.state === "paused" ? t("arcade.paused") : a.state === "waiting" ? t("arcade.waiting") : a.state === "nosong" ? t("arcade.noSong") : ""
    if (note) label(ctx, sx, top + 4, { level: "body", text: note, w: sw, fg: tk.accent })
    label(ctx, sx, bottom + 1, { level: "caption", text: t("arcade.hint"), w: sw })
  } else if (a.state !== "play") {
    const note = a.state === "paused" ? t("arcade.paused") : a.state === "waiting" ? t("arcade.waiting") : t("arcade.noSong")
    label(ctx, fx, top + Math.floor((hy - top) / 2), { level: "body", text: note, w: fieldW, align: "center", fg: tk.accent })
  }
  if (a.state === "results" && a.results) resultsCard(ctx, r, a)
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
