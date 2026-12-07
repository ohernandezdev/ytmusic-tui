/**
 * `ytm dev keycaps`: every keycap, icon button and transport control on one screen, drawn the way
 * this terminal draws the player (its profile, image engine and glyph set), with what ytm detected
 * about the terminal on top: one screenshot per terminal shows whether they're right
 * (docs/PLATFORMS.md §5). q or Esc closes it.
 */
import { capOf, joinCaps, keyOf } from "../../actions/keys.ts"
import { t } from "../../i18n/index.ts"
import { bareIcon, frame, heart, type Hint, hintBar, hintPanel, icon, iconButton, label, primaryButton, toggleIcon } from "../../ui/components/index.ts"
import { transport } from "./parts.ts"
import type { VM } from "./vm.ts"

/** The hints of every focus the player has (player, queue, visualizer), in two rows. */
function sheetHints(): [Hint[], Hint[]] {
  return [
    [
      { key: t("key.space"), desc: t("key.playPause") },
      { key: "← →", desc: t("key.prevNext") },
      { key: "↑ ↓", desc: t("key.navigate") },
      { key: t("key.enter"), desc: t("key.select") },
      { key: capOf("L"), desc: t("key.like") },
      { key: keyOf("help"), desc: t("key.help") },
    ],
    [
      { key: keyOf("queue.remove"), desc: t("key.remove") },
      { key: joinCaps([capOf("S-up"), capOf("S-down")]), desc: t("key.move") },
      { key: keyOf("queue.undo"), desc: t("key.undo") },
      { key: keyOf("viz"), desc: t("key.mode") },
      { key: "P", desc: t("key.playlist") },
      { key: keyOf("search"), desc: t("key.search") },
    ],
  ]
}

export function keycapsSheet(v: VM, info: string[]): void {
  const { ctx } = v
  const tk = ctx.tk
  const inner = frame(ctx, { x: 0, y: 0, w: v.W, h: v.H }, { title: t("dev.keycaps.title"), state: "hover" })
  const x = inner.x + 1
  const w = inner.w - 2
  const bottom = inner.y + inner.h
  let y = inner.y
  const caption = (text: string) => {
    if (y < bottom) label(ctx, x, y, { level: "caption", text, w })
    y += 1
  }
  const room = (rows: number) => y + rows <= bottom
  for (const line of info) {
    if (y < bottom) label(ctx, x, y, { level: "body", fg: tk.text2, text: line, w })
    y += 1
  }
  y += 1
  const [a, b] = sheetHints()
  // The Desktop hint panel (outlined keycaps, 5 rows), both sets.
  caption(t("dev.keycaps.panel"))
  for (const set of [a, b]) {
    if (!room(5)) return
    hintPanel(ctx, { x, y, w, h: 5 }, set)
    y += 5
  }
  // The 1-row hint bar (chips), both sets.
  caption(t("dev.keycaps.bar"))
  for (const set of [a, b]) {
    if (!room(1)) return
    hintBar(ctx, x, y, w, set)
    y += 1
  }
  y += 1
  // The action buttons, each kind: image (big), boxed glyph, bare glyph.
  caption(t("dev.keycaps.buttons"))
  if (!room(3)) return
  let cx = x
  for (const big of ["heart", "heartFull", "add", "more"] as const) {
    iconButton(ctx, cx, y, { icon: "", big, toggled: big === "heartFull" })
    cx += 7
  }
  cx += 2
  for (const name of ["heart", "heartFull", "add", "more"] as const) {
    iconButton(ctx, cx, y, { icon: icon(ctx, name), toggled: name === "heartFull" })
    cx += 6
  }
  cx += 2
  cx += heart(ctx, cx, y + 1, { liked: false, glyphs: [icon(ctx, "heart"), icon(ctx, "heartFull")] }) + 1
  cx += heart(ctx, cx, y + 1, { liked: true, glyphs: [icon(ctx, "heart"), icon(ctx, "heartFull")] }) + 1
  cx += bareIcon(ctx, cx, y + 1, { icon: icon(ctx, "add") }) + 1
  bareIcon(ctx, cx, y + 1, { icon: icon(ctx, "more") })
  y += 4
  // Every transport icon on its own, then the three transports (Desktop, Tablet, small).
  caption(t("dev.keycaps.icons"))
  if (!room(4)) return
  cx = x
  toggleIcon(ctx, cx, y + 1, { icon: "", big: "shuffle" })
  bareIcon(ctx, cx + 6, y + 1, { icon: "", big: "prev" })
  primaryButton(ctx, cx + 12, y, { icon: icon(ctx, "play"), big: "play" })
  primaryButton(ctx, cx + 24, y, { icon: icon(ctx, "pause"), big: "pause" })
  bareIcon(ctx, cx + 36, y + 1, { icon: "", big: "next" })
  toggleIcon(ctx, cx + 42, y + 1, { icon: "", big: "repeat" })
  cx += 50
  for (const name of ["shuffle", "prev", "play", "pause", "next", "repeat"] as const) {
    cx += bareIcon(ctx, cx, y + 1, { icon: icon(ctx, name) }) + 2
  }
  y += 5
  const tw = Math.min(w, 70)
  for (const [mode, rows] of [["lg", 5], ["md", 3], ["sm", 3]] as const) {
    if (!room(rows + 1)) return
    caption(`${t("dev.keycaps.transport")} ${mode}`)
    transport(v, x, y, tw, mode)
    y += rows
  }
}
