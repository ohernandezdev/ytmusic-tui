/**
 * `ytm dev arcade-digits` (odd/tasks/arcade-digits.md): Arcade's big digits 0–9, a score and a
 * combo with its badge, in each look this terminal can be drawn in: its own (images where it shows
 * them), glyphs of the full set, glyphs of the macOS set. With what ytm detected about the
 * terminal on top: one screenshot per terminal shows every digit. q or Esc closes it.
 */
import { t } from "../../i18n/index.ts"
import { multiplierBadge } from "../../ui/components/arcade.ts"
import { bigDigits, DIGIT_ROWS, digitsWidth } from "../../ui/components/digits.ts"
import { type Ctx, frame, label } from "../../ui/components/index.ts"
import { ramp } from "../../ui/tokens.ts"
import type { VM } from "./vm.ts"

export function digitsSheet(v: VM, info: string[]): void {
  const { ctx } = v
  const tk = ctx.tk
  const inner = frame(ctx, { x: 0, y: 0, w: v.W, h: v.H }, { title: t("dev.digits.title"), state: "hover" })
  const x = inner.x + 1
  const w = inner.w - 2
  const bottom = inner.y + inner.h
  let y = inner.y
  for (const line of info) {
    if (y < bottom) label(ctx, x, y, { level: "body", fg: tk.text2, text: line, w })
    y += 1
  }
  y += 1
  const glyphs: Ctx = { ...ctx, pixImage: undefined, iconImage: undefined, iconMask: undefined, surface: undefined }
  const looks: [string, Ctx][] = [
    [t("dev.digits.images"), ctx],
    [t("dev.digits.glyphs"), { ...glyphs, glyphs: "any" }],
    [t("dev.digits.mac"), { ...glyphs, glyphs: "mac", wedges: false }],
  ]
  const all = "0123456789"
  const score = "0007250"
  const combo = "128"
  for (const [caption, c] of looks) {
    if (y + 1 + DIGIT_ROWS > bottom) return
    label(ctx, x, y, { level: "caption", text: caption, w })
    y += 1
    // 0–9, then the HUD's score and combo beside them when they fit, else under them.
    bigDigits(c, x, y, all, ramp(tk, 1))
    let hx = x + digitsWidth(all) + 6
    let hy = y
    const hudW = digitsWidth(score) + 4 + digitsWidth(combo) + 9
    if (hx + hudW > x + w) {
      if (y + 2 * DIGIT_ROWS + 1 + 1 > bottom) return
      hx = x
      hy = y + DIGIT_ROWS + 1
    }
    bigDigits(c, hx, hy, score, ramp(tk, 1))
    const cx = hx + digitsWidth(score) + 4
    const cw = bigDigits(c, cx, hy, combo, tk.accent)
    multiplierBadge(c, cx + cw + 2, hy + Math.floor(DIGIT_ROWS / 2), 4)
    y = hy + DIGIT_ROWS + 1
  }
}
