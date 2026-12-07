/**
 * `ytm dev keycaps`: every keycap, icon button and transport control on one screen, drawn the way
 * this terminal draws the player (its profile, image engine and glyph set), with what ytm detected
 * about the terminal on top: one screenshot per terminal shows whether they're right
 * (docs/PLATFORMS.md §5). q or Esc closes it.
 */
import { capOf, joinCaps, keyOf } from "../../actions/keys.ts"
import { t } from "../../i18n/index.ts"
import { type Ctx, frame, type Hint, hintBar, hintPanel, iconButton, label } from "../../ui/components/index.ts"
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
  // Both looks side by side: as this terminal draws them (images where it shows them), and the
  // glyph forms a macOS terminal without images draws (Terminal.app; SF Mono or Menlo only).
  const glyphCtx: Ctx = { ...ctx, pixImage: undefined, iconImage: undefined, iconMask: undefined, surface: undefined, glyphs: "mac", wedges: false }
  const half = Math.floor((w - 4) / 2)
  const gx = x + half + 4
  const sides = (rows: number, draw: (c: Ctx, at: number, vm: VM) => void) => {
    if (!room(rows)) return false
    draw(ctx, x, v)
    draw(glyphCtx, gx, { ...v, ctx: glyphCtx })
    y += rows
    return true
  }
  if (!room(1)) return
  label(ctx, x, y, { level: "caption", text: t("dev.keycaps.images"), w: half })
  label(ctx, gx, y, { level: "caption", text: t("dev.keycaps.glyphs"), w: half })
  y += 1
  // The action buttons: like, liked, add, more.
  if (
    !sides(4, (c, at) => {
      let cx = at
      for (const big of ["heart", "heartFull", "add", "more"] as const) {
        iconButton(c, cx, y, { icon: "", big, toggled: big === "heartFull" })
        cx += 9
      }
    })
  )
    return
  // The three transports (Desktop, Tablet, small), playing and paused.
  for (const [mode, rows] of [["lg", 5], ["md", 3], ["sm", 3]] as const) {
    if (!room(rows + 1)) return
    caption(`${t("dev.keycaps.transport")} ${mode}`)
    if (!sides(rows, (_c, at, vm) => transport(vm, at, y, half, mode))) return
  }
}
