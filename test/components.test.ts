/**
 * One test per §6 component × state (src/ui/components/catalog.ts): each draws the component on a
 * fresh canvas with the default tokens and checks glyphs, colors and weight against DESIGN.md.
 */
import "./guard.ts"
import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { setLang } from "../src/i18n/index.ts"
import { BOLD, Canvas } from "../src/ui/canvas.ts"
import { CATALOG } from "../src/ui/components/catalog.ts"
import {
  caretOn,
  type Ctx,
  ellipsize,
  hintBar,
  indicatorFrame,
  primaryButton,
  scrollbar,
  STATES,
  type State,
  searchInput,
  slider,
  toast,
  trackRow,
  waveform,
  width,
} from "../src/ui/components/index.ts"
import { derive, MIDNIGHT, mix, NEON, type Tokens } from "../src/ui/tokens.ts"

setLang("es")
const tk: Tokens = derive(MIDNIGHT, NEON)
const W = 120
const H = 12

interface Probe {
  cv: Canvas
  ctx: Ctx
  at: (x: number, y: number) => { ch: string; fg: number; bg: number; bold: boolean }
  find: (ch: string) => { x: number; y: number } | null
  row: (y: number) => string
  all: (pred: (c: { ch: string; fg: number; bg: number; bold: boolean }) => boolean) => boolean
}

function probe(now = 0): Probe {
  const cv = new Canvas()
  cv.begin(W, H)
  cv.fill(0, 0, W, H, 0x20, tk.text, tk.panel)
  const ctx: Ctx = { cv, tk, icons: "unicode", now }
  const at = (x: number, y: number) => {
    const i = y * W + x
    const c = cv.ch[i]!
    return { ch: c === -1 ? (cv.clusters.get(i) ?? "") : c <= 0 ? "" : String.fromCodePoint(c), fg: cv.fg[i]!, bg: cv.bg[i]!, bold: (cv.at[i]! & BOLD) !== 0 }
  }
  const find = (ch: string) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (at(x, y).ch === ch) return { x, y }
    return null
  }
  const row = (y: number) => {
    let s = ""
    for (let x = 0; x < W; x++) s += at(x, y).ch || ""
    return s.trimEnd()
  }
  const all = (pred: Parameters<Probe["all"]>[0]) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (at(x, y).ch.trim() && !pred(at(x, y))) return false
    return true
  }
  return { cv, ctx, at, find, row, all }
}

function draw(id: string, state: State, now = 0): Probe {
  const e = CATALOG.find((c) => c.id === id)
  assert.ok(e, `catalog has ${id}`)
  const p = probe(now)
  e.draw(p.ctx, 0, 0, state)
  return p
}

const hexOf = (c: number) => "#" + c.toString(16).padStart(6, "0")
function color(actual: number, expected: number, what: string): void {
  assert.equal(hexOf(actual), hexOf(expected), what)
}

type Check = (p: Probe, s: State) => void

/** Expected looks per component and state, from DESIGN.md §4–§6, §9, §11. */
const CHECKS: Record<string, Check> = {
  "label.h1": (p, s) => {
    const c = p.at(0, 0)
    assert.equal(c.ch, "M")
    color(c.fg, { normal: tk.text, hover: tk.accent, active: tk.accent, disabled: tk.disabled }[s], "H1 color")
    assert.equal(c.bold, true, "H1 is bold")
  },
  "label.meta": (p, s) => {
    const c = p.at(0, 0)
    color(c.fg, { normal: tk.text2, hover: tk.accent, active: tk.accent, disabled: tk.disabled }[s], "Meta color")
    assert.equal(c.bold, s === "active")
  },
  frame: (p, s) => {
    // FIDELITY-SPEC gap 3: heavy edges in the muted `frame` color (accent when focused), rounded
    // corners; E4: the header inside the panel with a rule under it.
    const line = { normal: tk.frame, hover: tk.accent, active: tk.accent, disabled: tk.disabled }[s]
    assert.equal(p.at(0, 0).ch, "╭")
    assert.equal(p.at(29, 0).ch, "╮")
    assert.equal(p.at(0, 4).ch, "╰")
    assert.equal(p.at(29, 4).ch, "╯")
    color(p.at(0, 1).fg, line, "outline")
    assert.ok(p.row(1).includes("Reproduciendo ahora"), p.row(1))
    assert.ok(p.row(2).includes("────"), p.row(2))
    color(p.at(5, 3).bg, tk.panel, "inside is panel")
  },
  separator: (p) => {
    assert.equal(p.row(0), "─".repeat(20))
    color(p.at(3, 0).fg, tk.rule, "rule")
  },
  likeButton: (p, s) => {
    // The owner's spec: liked fills the icon, the box is the same as any button.
    const outline = { normal: tk.control, hover: tk.accent, active: tk.control, disabled: tk.disabled }[s]
    const heart = [...p.row(1)].findIndex((c) => c === "♥" || c === "♡")
    assert.ok(heart >= 0, p.row(1))
    assert.ok(p.row(1).includes(s === "active" ? "♥" : "♡"))
    color(p.at(heart, 1).fg, s === "disabled" ? tk.disabled : tk.accent, "heart in accent")
    color(p.at(0, 1).fg, outline, "outline")
  },
  // The image-sized variants (glyph forms here; the image itself in a terminal with images).
  "iconButton.big": (p, s) => {
    // Without images (QA r3 M9): a rounded single-line box, 7×3, the fill inside, the glyph on
    // the middle row (the fullwidth ＋ where the terminal draws block glyphs itself, else +).
    assert.equal(p.at(0, 0).ch, "╭")
    assert.equal(p.at(6, 2).ch, "╯")
    assert.equal(p.at(2, 0).ch, "─")
    assert.equal(p.at(2, 2).ch, "─")
    assert.equal(p.at(0, 1).ch, "│")
    assert.ok(p.row(1).includes("＋") || p.row(1).includes("+"), p.row(1))
    color(p.at(0, 1).fg, { normal: tk.control, hover: tk.accent, active: tk.accent, disabled: tk.disabled }[s], "outline")
    // E7: Normal transparent (the panel, as the reference's), Hover the tint, pressed a step brighter.
    if (s !== "disabled") color(p.at(2, 1).bg, s === "normal" ? tk.panel : s === "hover" ? tk.activeFill : mix(tk.activeFill, tk.accent, 0.16), "the fill inside the box")
  },
  "primaryButton.big": (p, s) => {
    // Two solid █ bars on a uniform tint, no ▐▌ seams.
    assert.ok(p.row(1).includes("█  █") && p.row(2).includes("█  █"), p.row(1))
    assert.ok(!/[▐▌]/.test(p.row(1) + p.row(2)), "no half blocks")
    // E11: a near-black tint (Normal), a lit one (Hover), the solid accent when pressed.
    if (s !== "disabled") color(p.at(1, 1).bg, { normal: mix(tk.panel, tk.accent, 0.06), hover: mix(tk.panel, tk.accent, 0.24), active: tk.accent, disabled: 0 }[s], "uniform fill")
  },
  "bareIcon.big": (p) => assert.ok(p.row(0).trim() || p.row(1).trim(), "drawn"),
  "toggle.big": (p) => assert.ok(p.row(0).trim() || p.row(1).trim(), "drawn"),
  "heart.big": (p, s) => assert.ok(p.row(0).includes(s === "active" ? "♥" : "♡")),
  iconButton: (p, s) => {
    assert.equal(p.row(0), "╭━━━╮")
    assert.equal(p.row(1), "┃ + ┃")
    assert.equal(p.row(2), "╰━━━╯")
    // FIDELITY-SPEC gap 2: active = an accent outline over active-fill, the icon in accent.
    // The owner's button spec: a dim control outline on raise; Hover accent on the tint; pressed a step brighter.
    const want = {
      normal: [tk.control, tk.panel, tk.accent],
      hover: [tk.accent, tk.activeFill, tk.accent],
      active: [tk.accent, mix(tk.activeFill, tk.accent, 0.16), tk.accent],
      disabled: [tk.disabled, tk.panel, tk.disabled],
    }[s]
    color(p.at(0, 0).fg, want[0]!, "outline")
    color(p.at(2, 1).bg, want[1]!, "fill")
    color(p.at(2, 1).fg, want[2]!, "icon")
    assert.equal(p.at(2, 1).bold, s === "hover" || s === "active", "icon bold on hover and active")
  },
  primaryButton: (p, s) => {
    assert.equal(p.row(0), "╭━━━━━╮")
    assert.match(p.row(1), /^┃ ?❚❚ *┃$/)
    // Normal outline is accent (always emphasized).
    color(p.at(0, 0).fg, { normal: tk.accent, hover: tk.accent, active: tk.accent, disabled: tk.disabled }[s], "outline")
    color(p.at(3, 1).bg, { normal: mix(tk.panel, tk.accent, 0.06), hover: mix(tk.panel, tk.accent, 0.24), active: tk.accent, disabled: tk.panel }[s], "fill")
  },
  bareIcon: (p, s) => {
    assert.equal(p.at(1, 0).ch, "⏭")
    color(p.at(1, 0).fg, { normal: tk.text, hover: tk.accent, active: tk.accent, disabled: tk.disabled }[s], "glyph")
  },
  toggle: (p, s) => {
    assert.equal(p.at(1, 0).ch, "⇄")
    color(p.at(1, 0).fg, s === "disabled" ? tk.disabled : tk.accent, "the reference's bright accent, on or off (E11)")
  },
  heart: (p, s) => {
    assert.equal(p.at(0, 0).ch, s === "active" ? "♥" : "♡")
    color(p.at(0, 0).fg, { normal: tk.accentDim, hover: tk.accent, active: tk.accent, disabled: tk.disabled }[s], "heart")
  },
  pill: (p, s) => {
    const r = p.row(0)
    assert.ok(r.includes("+ Nueva playlist"), r)
    const n = p.find("N")!
    color(p.at(n.x, 0).bg, { normal: tk.panel, hover: tk.activeFill, active: tk.accent, disabled: tk.panel }[s], "fill")
    color(p.at(n.x, 0).fg, { normal: tk.text, hover: tk.text, active: tk.onAccent, disabled: tk.disabled }[s], "text")
    if (s === "normal") color(p.at(p.find("+")!.x, 0).fg, tk.accent, "ghost icon is accent")
    if (s === "hover" || s === "active") assert.equal(p.at(0, 0).ch, "▐", "caps in the pill color")
  },
  "tabs.tall": (p, s) => {
    const c = p.find("C")!
    assert.equal(c.y, 1, "label on the middle row")
    if (s === "active") {
      assert.equal(p.at(0, 0).ch, "▗")
      assert.equal(p.at(0, 1).ch, "▐")
      assert.equal(p.at(0, 2).ch, "▝")
      color(p.at(c.x, 1).bg, tk.accent, "accent pill")
      color(p.at(c.x, 1).fg, tk.onAccent, "on-accent label")
      assert.equal(p.at(c.x, 1).bold, true)
    } else color(p.at(c.x, 1).fg, { normal: tk.text, hover: tk.accent, active: 0, disabled: tk.disabled }[s], "inactive in text (E12)")
    // E12: the rule spans the whole tab row.
    assert.ok(p.row(2).endsWith("──"), "rule after the tabs")
    color(p.at(43, 2).fg, tk.frame, "rule color")
  },
  "tabs.compact": (p, s) => {
    const a = p.find("A")!
    if (s === "active") {
      color(p.at(a.x, 0).bg, tk.accent, "pill")
      color(p.at(a.x, 0).fg, tk.onAccent, "on-accent")
    } else color(p.at(a.x, 0).fg, { normal: tk.text2, hover: tk.text, active: 0, disabled: tk.disabled }[s], "inactive")
  },
  "tabs.underline": (p, s) => {
    const e = p.find("E")!
    // E18 (the reference's): the active tab tinted, its label accent bold over an accent ▔; a
    // `frame` ▔ rule under the row; inactive labels in text.
    if (s === "active") {
      color(p.at(e.x, 0).fg, tk.accent, "active text")
      color(p.at(e.x, 0).bg, tk.activeFill, "active fill")
      assert.equal(p.at(e.x, 0).bold, true)
      assert.equal(p.at(e.x, 1).ch, "▔")
      color(p.at(e.x, 1).fg, tk.accent, "underline accent")
    } else {
      assert.equal(p.at(e.x, 1).ch, "▔")
      color(p.at(e.x, 1).fg, tk.frame, "rule")
      color(p.at(e.x, 0).fg, { normal: tk.text, hover: tk.accent, active: 0, disabled: tk.disabled }[s], "inactive")
    }
  },
  navItem: (p, s) => {
    if (s === "active") {
      assert.equal(p.at(0, 0).ch, "╭")
      color(p.at(0, 0).fg, tk.accent, "accent outline")
      assert.match(p.row(1), /^┃ ⌂ {2}Inicio +┃$/)
      color(p.at(p.find("I")!.x, 1).fg, tk.accent, "accent label")
      color(p.at(p.find("I")!.x, 1).bg, tk.activeFill, "active-fill")
    } else {
      assert.match(p.row(0), /^ {2}⌂ {2}Inicio$/, "icon (a 2-col slot), a space… label")
      color(p.at(2, 0).fg, { normal: tk.accent, hover: tk.accent, active: 0, disabled: tk.disabled }[s], "icon (E2: bright accent)")
      color(p.at(5, 0).fg, s === "disabled" ? tk.disabled : tk.text, "label")
    }
  },
  railItem: (p, s) => {
    const icon = p.find("⌕")!
    assert.equal(icon.y, 1)
    if (s === "active") color(p.at(0, 0).fg, tk.accent, "outlined in accent")
    else if (s === "hover") color(p.at(0, 0).fg, tk.accentDim, "hover outline")
    else assert.equal(p.at(0, 0).ch.trim(), "", "no outline")
    // E19: the rail's icons in accent (the reference's bright line icons), boxed when active or hovered.
    color(p.at(icon.x, 1).fg, s === "disabled" ? tk.disabled : tk.accent, "icon")
  },
  bottomNav: (p, s) => {
    assert.ok(p.row(0).startsWith("────"), "rule row")
    const i = p.find("⌂")!
    color(p.at(i.x, 1).fg, { normal: tk.text, hover: tk.accent, active: tk.accent, disabled: tk.disabled }[s], "item")
    assert.equal(p.at(i.x, 2).ch === "▔", s === "active", "underline under the active item")
  },
  trackRow: (p, s) => {
    // E14: 2 rows: the content row (# · thumbnail · title · artist · heart · duration) and the rule.
    const t = p.find("M")!
    assert.equal(t.y, 1)
    if (s === "active") {
      // E15: the playing row: an accent outline over the rule rows, active-fill, ▶ in accent, bold title.
      assert.equal(p.at(0, 0).ch, "╭")
      color(p.at(0, 0).fg, tk.accent, "playing frame")
      assert.equal(p.at(0, 2).ch, "╰")
      const play = p.find("▶")!
      color(p.at(play.x, 1).fg, tk.accent, "▶ accent")
      color(p.at(t.x, 1).bg, tk.activeFill, "active-fill")
      assert.equal(p.at(t.x, 1).bold, true, "title bold")
      assert.ok(p.row(1).includes("▃▅▇"), "indicator first frame (rising, E15)")
      assert.ok(p.row(1).includes("▶ 3"), "▶ and the index (E15)")
      color(p.at(p.row(1).indexOf("5:07"), 1).fg, tk.text, "duration in text (E15)")
    } else {
      assert.ok(p.row(2).startsWith("────"), "the rule right under the row")
      color(p.at(5, 2).fg, tk.rule, "rule")
      // Judging #6: hover a visible tint (between raise and active-fill).
      color(p.at(t.x, 1).bg, { normal: tk.panel, hover: mix(tk.raise, tk.activeFill, 0.6), active: 0, disabled: tk.panel }[s], "fill")
      color(p.at(t.x, 1).fg, s === "disabled" ? tk.disabled : tk.text, "title")
      const artist = p.find("T")!
      color(p.at(artist.x, 1).fg, s === "disabled" ? tk.disabled : tk.text, "artist text (E14)")
    }
    assert.ok(p.row(1).includes("5:07"))
  },
  "trackRow.compact": (p, s) => {
    assert.ok(p.row(0).includes("Sunset") && p.row(0).includes("4:04"))
    assert.notEqual(p.row(1).slice(0, 3), "───", "no rule row")
    const heart = p.find("♥")!
    color(p.at(heart.x, 0).fg, s === "disabled" ? tk.disabled : tk.accent, "liked heart")
    color(p.at(p.find("S")!.x, 0).bg, s === "hover" ? mix(tk.raise, tk.activeFill, 0.6) : s === "active" ? tk.raise : tk.panel, "fill")
  },
  listHeader: (p) => {
    assert.match(p.row(0), /#\s+Título\s+Artista\s+Duración/)
    color(p.at(p.find("T")!.x, 0).fg, tk.text3, "caption")
  },
  listItem: (p, s) => {
    const m = p.find("M")!
    color(p.at(m.x, 0).bg, s === "hover" || s === "active" ? tk.raise : tk.panel, "fill")
    color(p.at(m.x, 0).fg, s === "disabled" ? tk.disabled : tk.text, "text")
    assert.ok(p.row(0).endsWith("124"))
  },
  "progress.thick": (p, s) => {
    // E10: the half-row band (glyph forms here) and the knob; the image where the terminal shows them.
    if (s !== "disabled") assert.ok(p.row(1).includes("⬤") || p.row(1).includes("●"), p.row(1))
  },
  progress: (p, s) => {
    const knob = p.find("●")
    if (s === "disabled") {
      assert.equal(knob, null, "no knob when disabled")
      color(p.at(0, 1).fg, tk.disabled, "disabled track")
      return
    }
    assert.ok(knob)
    assert.equal(knob.x, Math.round(0.68 * 29))
    color(p.at(0, 1).fg, tk.accent, "fill accent")
    color(p.at(29, 1).fg, tk.rule, "track rule")
    assert.equal(p.at(knob.x, 1).bold, s !== "normal")
    assert.equal(p.row(0).includes("3:28"), s === "active", "drag preview over the knob")
  },
  volume: (p, s) => {
    assert.equal(width(p.row(1)), 12)
    assert.equal(p.find("●") === null, s === "disabled")
  },
  vslider: (p, s) => {
    const knob = p.find("●")
    assert.equal(knob === null, s === "disabled")
    color(p.at(1, 5).fg, s === "disabled" ? tk.disabled : tk.accent, "bottom is filled")
    color(p.at(1, 1).fg, s === "disabled" ? tk.disabled : tk.rule, "top is track")
  },
  waveform: (p, s) => {
    const r = p.row(1)
    assert.equal(width(r), 30)
    if (s === "disabled") assert.ok(p.all((c) => c.fg === tk.disabled))
    else {
      // E8: tall accent bars (sextant columns) with gaps, over a dotted accent-dim baseline.
      const sextant = (c: { ch: string }) => (c.ch.codePointAt(0) ?? 0) >= 0x1fb00 && (c.ch.codePointAt(0) ?? 0) <= 0x1fb3b
      assert.ok(!p.all((c) => !(sextant(c) && c.fg === tk.accent)), "an accent sextant bar")
      assert.ok(!p.all((c) => c.fg !== tk.accentDim), "a dotted accent-dim baseline")
    }
  },
  keycap: (p, s) => {
    assert.equal(p.row(0), "▐Espacio▌")
    // Owner rule: a press raises the cap; no solid accent block.
    color(p.at(1, 0).bg, { normal: tk.activeFill, hover: tk.raise, active: tk.raise, disabled: tk.activeFill }[s], "fill (E17 tinted cap)")
    color(p.at(1, 0).fg, s === "disabled" ? tk.disabled : tk.accent, "text")
  },
  "keycap.tall": (p, s) => {
    // E17 as the keycap panel draws it: a light rounded outline (image slices where shown).
    assert.equal(p.row(0), "╭───────╮")
    assert.equal(p.row(1), "│Espacio│")
    color(p.at(0, 0).fg, { normal: tk.accentDim, hover: tk.accent, active: tk.accent, disabled: tk.disabled }[s], "outline")
    color(p.at(1, 1).bg, s === "active" ? tk.activeFill : tk.panel, "active fills the cap")
  },
  hintBar: (p) => {
    // 60 cells don't fit all four: Space Pause drops first; / and ? always stay last.
    const r = p.row(0)
    assert.match(r, /▐\/▌ Buscar {3,}▐\?▌ Ayuda/)
    // E17: the groups spread across the full width.
    assert.ok(r.trimEnd().length >= 55, "spread to the right edge")
    assert.ok(!r.includes("Espacio"), "dropped from the left")
    color(p.at(p.find("B")!.x, 0).fg, tk.text2, "description text-2")
  },
  badge: (p, s) => {
    // §15.7: a leading glyph, no caps.
    assert.equal(p.row(0), "✦ Premium")
    color(p.at(2, 0).fg, s === "disabled" ? tk.disabled : tk.accent, "text")
    assert.equal(p.at(2, 0).bold, true, "Premium is bold")
    color(p.at(2, 0).bg, { normal: tk.activeFill, hover: tk.raise, active: tk.raise, disabled: tk.activeFill }[s], "fill")
  },
  "badge.none": (p, s) => {
    assert.equal(p.row(0), "! Sin cuenta · ytm login")
    color(p.at(0, 0).fg, s === "disabled" ? tk.disabled : tk.warn, "warn")
    color(p.at(p.find("y")!.x, 0).fg, s === "disabled" ? tk.disabled : tk.warn, "login hint in warn")
  },
  connection: (p, s) => {
    assert.equal(p.row(0), "● YT Music")
    color(p.at(0, 0).fg, s === "disabled" ? tk.disabled : tk.accent, "connected dot")
  },
  toast: (p, s) => {
    const r = p.row(0)
    assert.ok(r.includes("✓ En cola #3 · Sunset — FM-84"), r)
    assert.equal(r.length <= 44, true)
    const e = p.find("E")!
    color(p.at(e.x, 0).bg, s === "hover" ? tk.accent : tk.raise, "toast fill")
  },
  menu: (p, s) => {
    assert.equal(p.at(0, 0).ch, "╭")
    color(p.at(0, 0).fg, s === "disabled" ? tk.disabled : tk.accent, "accent frame")
    const play = p.find("R")!
    color(p.at(play.x, play.y).bg, s === "hover" || s === "active" ? tk.activeFill : tk.panel, "selected item: an active-fill tint, never a solid accent block")
    if (s === "hover" || s === "active") color(p.at(play.x, play.y).fg, tk.accent, "selected item text in accent")
    assert.ok(p.row(3).includes("────"), "separator")
    color(p.at(5, 3).fg, tk.rule, "separator rule")
    if (s === "disabled") color(p.at(p.find("N")!.x, 2).fg, tk.disabled, "disabled item")
    else color(p.at(p.find("N")!.x, 2).fg, tk.text3, "keycap text-3")
  },
  agentTag: (p, s) => {
    assert.ok(p.row(0).startsWith("◆ Elegida por el agente · taste"))
    color(p.at(0, 0).fg, s === "disabled" ? tk.disabled : tk.warn, "◆ warn")
    color(p.at(p.row(0).indexOf("taste"), 0).fg, s === "disabled" ? tk.disabled : tk.text2, "reason text-2")
  },
  djRow: (p, s) => {
    assert.ok(p.row(0).startsWith("◆ DJ · Coding"))
    color(p.at(0, 0).fg, s === "disabled" ? tk.disabled : tk.warn, "◆")
    if (s !== "disabled") color(p.at(2, 0).fg, tk.text2, "queued text text-2")
    color(p.at(2, 0).bg, s === "hover" || s === "active" ? tk.raise : tk.panel, "fill")
  },
  scrollbar: (p, s) => {
    // visible 6 of 20: thumb max(1, round(36 / 20)) = 2.
    let thumb = 0
    for (let y = 0; y < 6; y++) if (p.at(0, y).ch === "┃") thumb++
    assert.equal(thumb, 2)
    const t = p.find("┃")!
    color(p.at(0, t.y).fg, { normal: tk.accentDim, hover: tk.accent, active: tk.accent, disabled: tk.disabled }[s], "thumb")
    color(p.at(0, 5).fg, tk.rule, "track")
  },
  search: (p, s) => {
    color(p.at(0, 0).fg, { normal: tk.accentDim, hover: tk.accent, active: tk.accent, disabled: tk.disabled }[s], "frame")
    if (s === "active") {
      const b = p.find("b")!
      color(p.at(b.x, 1).bg, tk.accent, "selected text")
      color(p.at(b.x, 1).fg, tk.onAccent, "selected text fg")
    } else {
      const ph = p.find("B")!
      color(p.at(ph.x, 1).fg, s === "disabled" ? tk.disabled : tk.text3, "placeholder")
      assert.equal(p.find("█") !== null, s === "hover", "caret only when focused")
    }
  },
  cover: (p, s) => {
    if (s === "disabled") {
      assert.equal(p.at(0, 0).ch, "╭")
      color(p.at(0, 0).fg, tk.disabled, "empty outline")
      return
    }
    color(p.at(0, 0).fg, s === "normal" ? tk.text2 : tk.accent, "outline ≥ 12 cols")
    assert.equal(p.at(1, 1).ch, "▘")
    color(p.at(1, 1).fg, tk.panel, "corner cut in panel")
    assert.equal(p.at(10, 1).ch, "▝")
    assert.equal(p.at(1, 5).ch, "▖")
    assert.equal(p.at(10, 5).ch, "▗")
  },
  "cover.small": (p, s) => {
    if (s === "disabled") return void color(p.at(0, 0).fg, tk.disabled, "outline")
    assert.equal(p.at(0, 0).ch, "▘", "no outline under 12 cols")
    assert.equal(p.at(9, 4).ch, "▗")
  },
  statusBar: (p, s) => {
    const r = p.row(0)
    assert.ok(r.startsWith("▐▶▌ ytm  v0.1.0  ──→  YouTub"), r)
    color(p.at(1, 0).bg, tk.accent, "logo")
    color(p.at(5, 0).fg, tk.accent, "ytm in accent (E1)")
    assert.equal(p.at(5, 0).bold, true)
    if (s === "active") {
      const dash = p.find("—")!
      color(p.at(dash.x, 0).fg, tk.text3, "— kbps while loading (C10)")
    } else {
      const sig = p.find("⣾")!
      color(p.at(sig.x, 0).fg, tk.accent, "the signal stair in accent")
      assert.ok(r.includes("Hi-Fi · 256 kbps"))
    }
    if (s === "disabled") color(p.at(p.find("●")!.x, 0).fg, tk.error, "fault dot")
    assert.ok(r.endsWith("Dom, 06 Dic 12:34"))
  },
  fault: (p, s) => {
    assert.equal(p.row(0), "✕ Sin conexión")
    color(p.at(0, 0).fg, s === "disabled" ? tk.disabled : tk.warn, "✕ in the fault color")
    color(p.at(2, 0).fg, tk.text, "title text")
    assert.equal(p.at(2, 0).bold, true)
    color(p.at(0, 1).fg, tk.text2, "help text-2")
    assert.equal(p.row(3), "▐R▌")
  },
  "viz.terrain": (p) => {
    // E18: a braille landscape: ridges in accent over the horizon, the floor grid toward accent-dim.
    let braille = 0
    for (let y = 0; y < 10; y++) for (let x = 0; x < 40; x++) if (/[\u2800-\u28ff]/.test(p.at(x, y).ch)) braille++
    assert.ok(braille > 40, `${braille} braille cells`)
    assert.ok(!p.all((c) => !(/[\u2800-\u28ff]/.test(c.ch) && c.fg === tk.accent)), "accent crests")
    // The landscape fills the rect top to bottom (no empty band over a quarter of it).
    const inked = [...Array(10).keys()].filter((y) => /[\u2801-\u28ff]/.test(p.row(y)))
    assert.ok(inked.length >= 8, `rows with ink: ${inked.join(",")}`)
  },
  "viz.mirror": (p) => {
    // Symmetric bars about the middle row, in the accent ramp.
    let up = 0
    let down = 0
    for (let x = 0; x < 40; x += 2) {
      if (/[▄█]/.test(p.at(x, 4).ch)) up++
      if (/[▀█]/.test(p.at(x, 5).ch)) down++
    }
    assert.ok(up > 10 && Math.abs(up - down) <= 1, `${up} up, ${down} down`)
  },
  "viz.radial": (p) => {
    let braille = 0
    for (let y = 0; y < 12; y++) for (let x = 0; x < 40; x++) if (/[\u2800-\u28ff]/.test(p.at(x, y).ch)) braille++
    assert.ok(braille > 40, `${braille} braille cells`)
    // Around a centre: ink left, right, above and below the middle.
    assert.ok(/[\u2801-\u28ff]/.test(p.row(1) + p.row(10)), "spokes reach up and down")
  },
  "viz.spectrogram": (p) => {
    // Upper half blocks with two colors per cell (two time steps).
    assert.equal(p.at(10, 2).ch, "▀")
    assert.ok(!p.all((c) => c.ch !== "▀" || c.fg === c.bg), "time varies within a cell")
  },
  "viz.sun": (p) => {
    // A half sun above the horizon (half/full blocks), braille floor under it.
    assert.ok(/[▀▄█]/.test(p.row(5)), "the sun")
    assert.ok(/[\u2801-\u28ff]/.test(p.row(11)), "the floor grid")
  },
  "viz.spectrum": (p) => {
    // C14: a bar's bottom cell is ramp(0.43), never bg; peaks ▔ at the top of the ramp.
    const bottom = p.at(0, 7)
    assert.ok(/[▁-█]/.test(bottom.ch))
    assert.notEqual(bottom.fg, tk.bg)
    assert.ok(p.find("▔"), "a falling peak")
  },
  "viz.waves": (p) => {
    // Three braille ribbons with a dim glow under them, in the accent ramp.
    let braille = 0
    const colors = new Set<number>()
    for (let y = 0; y < 6; y++) for (let x = 0; x < 40; x++) if (/[\u2800-\u28ff]/.test(p.at(x, y).ch)) {
      braille++
      colors.add(p.at(x, y).fg)
    }
    assert.ok(braille > 60, `${braille} braille cells`)
    assert.ok(colors.size >= 3, "bright curves and dim glow")
  },
  "viz.scope": (p) => {
    let braille = 0
    for (let y = 0; y < 6; y++) for (let x = 0; x < 40; x++) if (/[\u2800-\u28ff]/.test(p.at(x, y).ch)) braille++
    assert.ok(braille >= 30, `${braille} braille cells`)
  },
  "viz.mini": (p) => {
    assert.equal(width(p.row(0)), 20)
    color(p.at(5, 0).fg, tk.accent, "accent")
  },
  "viz.noSignal": (p) => {
    const n = p.find("S")!
    assert.equal(n.y, 1)
    color(p.at(n.x, 1).fg, tk.text3, "text-3")
  },
  empty: (p, s) => {
    const l = p.find("L")!
    color(p.at(l.x, l.y).fg, s === "disabled" ? tk.disabled : tk.text2, "text-2")
  },
}

for (const e of CATALOG) {
  describe(`${e.section} ${e.id}`, () => {
    for (const s of STATES) {
      test(s, () => {
        const check = CHECKS[e.id]
        assert.ok(check, `a check for ${e.id}`)
        check(draw(e.id, s), s)
      })
    }
  })
}

describe("component details", () => {
  test("§6 Hover comes from the pointer: a Normal button under it draws as Hover", async () => {
    const { iconButton } = await import("../src/ui/components/index.ts")
    const p = probe()
    p.ctx.pointer = { x: 2, y: 1 }
    iconButton(p.ctx, 0, 0, { icon: "+", on: () => undefined })
    color(p.at(0, 0).fg, tk.accent, "hover outline")
    color(p.at(2, 1).bg, tk.activeFill, "hover fill")
    const q = probe()
    q.ctx.pointer = { x: 30, y: 9 }
    iconButton(q.ctx, 0, 0, { icon: "+", on: () => undefined })
    color(q.at(0, 0).fg, tk.control, "normal away from the pointer")
  })
  test("every catalog entry has a check", () => {
    assert.deepEqual(
      CATALOG.map((e) => e.id).filter((id) => !CHECKS[id]),
      [],
    )
  })
  test("§4 truncation: …, at a word boundary within 3 cells, by cells (CJK)", () => {
    assert.equal(ellipsize("Midnight Drive Forever", 17), "Midnight Drive…")
    assert.equal(ellipsize("Supercalifragilistic", 8), "Superca…")
    const k = ellipsize("사랑했지만 그대를", 7)
    assert.ok(width(k) <= 7, k)
    assert.equal(ellipsize("abc", 3), "abc")
  })
  test("§6.6 indicator cycles every 300 ms and freezes paused", () => {
    // E15: the bars always rise left to right, breathing; still when paused.
    assert.equal(indicatorFrame(0, false), "▃▅▇")
    assert.equal(indicatorFrame(300, false), "▂▆█")
    assert.equal(indicatorFrame(600, false), "▄▅▆")
    assert.equal(indicatorFrame(600, true), "▃▅▇")
  })
  test("E15 thumbnails: centered on the content row by pixel, never past the band between the rules (the playing row's outline intact)", () => {
    const CW = 16
    const CH = 32
    const art = { id: 7, width: 8, height: 8, pixels: new Uint8Array(8 * 8 * 4).map((_, i) => [255, 0, 255, 255][i % 4]!) }
    for (const playing of [true, false]) {
      const p = probe()
      const thumbs: { w: number; h: number; px: Uint8Array }[] = []
      p.ctx.pixImage = (key, cols, rows, drawIt) => {
        const px = drawIt(cols * CW, rows * CH)
        if (key.startsWith("thumb") && px) thumbs.push({ w: cols * CW, h: rows * CH, px })
        return px ? ({ id: 1, width: cols * CW, height: rows * CH, pixels: px } as never) : null
      }
      const base = { index: 1, title: "A", artist: "B", duration: "1:00", tall: true, glyphs: { play: "▶", heart: ["♡", "♥"] as [string, string], agent: "◆" } }
      trackRow(p.ctx, 0, 3, 60, { ...base, playing, sharp: art as never })
      assert.equal(thumbs.length, 1, "one thumbnail image")
      const t = thumbs[0]!
      assert.equal(t.h, 3 * CH, "the image spans the row above, the content row and the rule row")
      let top = Infinity
      let bottom = -1
      let accentAtBottom = 0
      const ac = [(tk.accent >> 16) & 255, (tk.accent >> 8) & 255, tk.accent & 255]
      for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) {
        const i = (y * t.w + x) * 4
        const [r, g, b] = [t.px[i]!, t.px[i + 1]!, t.px[i + 2]!]
        if (r > 200 && g < 80 && b > 200) {
          top = Math.min(top, y)
          bottom = Math.max(bottom, y)
        }
        if (y > 2.3 * CH && Math.abs(r - ac[0]!) + Math.abs(g - ac[1]!) + Math.abs(b - ac[2]!) < 60) accentAtBottom++
      }
      // The band between the rules runs from the middle of the row above to the middle of the rule row.
      assert.ok(top > 0.5 * CH + 2 && bottom < 2.5 * CH - 2, `art rows ${top}–${bottom} inside ${0.5 * CH}–${2.5 * CH}`)
      assert.ok(Math.abs((top + bottom + 1) / 2 - 1.5 * CH) <= 1, `centered on the content row: ${top}–${bottom}`)
      if (playing) assert.ok(accentAtBottom > t.w, "the outline's bottom edge runs under the thumbnail")
    }
  })
  test("§6.6 selected: focused ▌ accent + raise; unfocused ▌ accent-dim, no fill", () => {
    const p = probe()
    const base = { index: 1, title: "A", artist: "B", duration: "1:00", tall: false, glyphs: { play: "▶", heart: ["♡", "♥"] as [string, string], agent: "◆" } }
    trackRow(p.ctx, 0, 0, 60, { ...base, selected: "focused" })
    trackRow(p.ctx, 0, 1, 60, { ...base, selected: "unfocused" })
    assert.equal(p.at(0, 0).ch, "▌")
    color(p.at(0, 0).fg, tk.accent, "focused marker")
    color(p.at(10, 0).bg, tk.raise, "focused fill")
    assert.notEqual(p.at(0, 1).ch, "▌", "no marker while the list isn't focused (E14)")
    color(p.at(10, 1).bg, tk.panel, "unfocused no fill")
  })
  test("§6.6 queued Q2 (the next: the playing song is 1) accent, Q3 text-2; agent ◆ warn with reason; paused ▃▅▇ text-2; flash", () => {
    const p = probe()
    const base = { index: 1, title: "A", artist: "B", duration: "1:00", glyphs: { play: "▶", heart: ["♡", "♥"] as [string, string], agent: "◆" } }
    trackRow(p.ctx, 0, 0, 60, { ...base, tall: false, queuedAt: 2 })
    trackRow(p.ctx, 0, 1, 60, { ...base, tall: false, queuedAt: 3 })
    trackRow(p.ctx, 0, 3, 60, { ...base, tall: true, agent: true, reason: "taste: Tycho" })
    trackRow(p.ctx, 0, 6, 60, { ...base, tall: true, playing: true, paused: true })
    trackRow(p.ctx, 0, 10, 60, { ...base, tall: false, flash: 1 })
    color(p.at(p.row(0).indexOf("Q2"), 0).fg, tk.accent, "Q2")
    color(p.at(p.row(1).indexOf("Q3"), 1).fg, tk.text2, "Q3")
    // Cells, not UTF-16 units: pixel icons are astral code points.
    const cellsOf = (y: number) => [...p.row(y)]
    const diamond = cellsOf(3).indexOf("◆")
    assert.ok(diamond > 0)
    color(p.at(diamond, 3).fg, tk.warn, "agent ◆")
    // E14: one line per row, the agent's reason after the title.
    assert.ok(p.row(3).includes("taste: Tycho"))
    color(p.at(cellsOf(3).indexOf("t"), 3).fg, tk.text3, "reason text-3")
    assert.ok(p.row(6).includes("▃▅▇"))
    color(p.at(cellsOf(6).indexOf("▃"), 6).fg, tk.text2, "frozen indicator text-2")
    assert.notEqual(p.at(10, 10).bg, tk.panel, "flash tints the row")
  })
  test("§6.1 primary button blinks at 4 Hz while loading (C10)", () => {
    const on = probe(0)
    primaryButton(on.ctx, 0, 0, { icon: "▶", loading: true })
    const off = probe(130)
    primaryButton(off.ctx, 0, 0, { icon: "▶", loading: true })
    assert.ok(on.row(1).includes("▶"))
    assert.ok(!off.row(1).includes("▶"))
  })
  test("§6.7 a click jumps: the knob tracks the value", () => {
    for (const v of [0, 0.25, 1]) {
      const p = probe()
      slider(p.ctx, 0, 1, 21, { value: v })
      assert.equal(p.find("●")!.x, Math.round(v * 20))
    }
  })
  test("§6.8 silence is the dotted accent-dim baseline (E8)", () => {
    const p = probe()
    waveform(p.ctx, 0, 0, 10, 1, { levels: [0, 0, 0] })
    // A continuous dotted baseline: a small dot at the bottom of every column.
    assert.equal(p.row(0), "🬏".repeat(10))
    color(p.at(0, 0).fg, tk.accentDim, "baseline")
  })
  test("§6.9 hint bar keeps fault fixes and / ? when narrow", () => {
    const p = probe()
    hintBar(p.ctx, 0, 0, 44, [{ key: "R", desc: "Reintentar", fault: true }, { key: "Espacio", desc: "Pausa" }, { key: "/", desc: "Buscar" }, { key: "?", desc: "Ayuda" }])
    assert.equal(p.row(0), "▐R▌ Reintentar     ▐/▌ Buscar     ▐?▌ Ayuda")
  })
  test("§6.11 toast slides in from the right over 150 ms and leaves after its time", () => {
    const at = (age: number) => {
      const p = probe()
      toast(p.ctx, 59, 0, 40, { text: "✓ En cola #1", age, ttl: 2500 })
      return p.row(0).indexOf("▐")
    }
    assert.ok(at(10) > at(200), "further right at 10 ms than at 200 ms")
    assert.equal(at(3000), -1, "gone after ttl + 120 ms")
  })
  test("§6.14 scrollbar: none when every row fits", () => {
    const p = probe()
    assert.equal(scrollbar(p.ctx, 0, 0, 6, { top: 0, visible: 6, total: 6 }), false)
    assert.equal(p.row(0), "")
  })
  test("§6.15 caret: solid 600 ms after a key, then 1 Hz starting on", () => {
    assert.equal(caretOn(500, 0), true)
    assert.equal(caretOn(900, 0), true)
    assert.equal(caretOn(1200, 0), false)
    assert.equal(caretOn(1700, 0), true)
    const p = probe(100)
    searchInput(p.ctx, 0, 0, 30, { value: "bon", placeholder: "x", icon: "⌕", state: "hover", lastKey: 50 })
    assert.ok(p.row(1).includes("bon█"))
  })
})
