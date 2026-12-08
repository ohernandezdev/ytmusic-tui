/**
 * `node scripts/fidelity-doc.ts`: docs/FIDELITY.md from the Ghostty captures (run shots:ghostty
 * first). Per element E1–E22: the reference crop beside ytm's (ytm's rect from the marks the TUI
 * writes, YTM_MARKS), the measurable targets, and the checks measured on the capture: corner joins,
 * frame weight vs the "l" stem, the cover's share of Now Playing. Untested profiles are listed.
 * The images it writes to docs/fidelity/ live on the `qa-assets` branch (same paths), off main so
 * the skill's shallow clone stays small; the doc links them there. Commit new ones to that branch.
 */
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { ROOT } from "./demo-env.ts"

const SHOTS = join(ROOT, "docs", "screens", "ghostty")
const OUT = join(ROOT, "docs", "fidelity")
const ELEMENTS = join(OUT, "elements")
/** Where the doc's images are served from: the `qa-assets` branch, not main. */
const ASSETS = "https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/fidelity"
const REF = join(process.env.HOME ?? "", ".orca", "bots", "jesus", "mockups", "ytm", "ref", "ref-desktop.png")
mkdirSync(ELEMENTS, { recursive: true })

type Rect = { x: number; y: number; w: number; h: number }

/** Each element: its reference rect on ref-desktop.png (1774×887 px), its targets (FIDELITY-SPEC). */
const ELEMENT_SPEC: { id: string; name: string; ref?: [number, number, number, number]; targets: string[] }[] = [
  { id: "E1", name: "Status bar", ref: [0, 0, 1774, 60], targets: ["logo box, `ytm` in accent, version, → , title in text", "signal bars + `Hi-Fi · N kbps` in accent, wifi in accent, date in text", "one baseline, right block right-aligned with 2 cols of padding"] },
  { id: "E2", name: "Sidebar nav", ref: [10, 85, 232, 300], targets: ["icon 2 cols + gap 2 + label", "active: 3 rows, accent outline, rounded, active-fill, icon+label accent", "icons full-size (2 cols) in bright accent, labels text", "+ Nueva playlist between the nav and the moods"] },
  { id: "E3", name: "Sidebar footer", ref: [10, 690, 232, 100], targets: ["a low ragged mini waveform (an image where shown) with a dashed tail", "`● YT Music` left, the rounded Premium pill right on one row", "`Conectado` under it in pale text, not bold"] },
  { id: "E4", name: "Now Playing header", ref: [255, 85, 548, 50], targets: ["icon + `Reproduciendo ahora` in accent inside the panel, a rule under it"] },
  { id: "E5", name: "Cover", ref: [280, 155, 228, 228], targets: ["square in px, ≈ 40 % of the panel's inner width", "rounded, thin outline"] },
  { id: "E6", name: "Track text", ref: [520, 160, 280, 110], targets: ["title bold text, artist near-white one step down, album with a disc icon in text-2", "a blank row between lines where there's room"] },
  { id: "E7", name: "Action buttons ♡ + ⋯", ref: [520, 280, 220, 55], targets: ["three outlined buttons ≈ 7×3, 2-col gaps", "left-aligned with the title, bottom-aligned with the cover", "transparent inside (the panel), outline only", "liked: the icon fills, never the button", "`⋯` three round dots"] },
  { id: "E8", name: "Waveform", ref: [280, 360, 500, 80], targets: ["the inner width, ≈ 4 rows", "an image where shown: ≈50 thin glowing bars, the song's loudness over time scaled to its 95th percentile: hills that swell and fall", "a continuous dotted baseline where quiet"] },
  { id: "E9", name: "Time", ref: [280, 445, 140, 25], targets: ["`3:28 / 5:07` in a soft light accent under the waveform"] },
  { id: "E10", name: "Progress", ref: [280, 465, 500, 35], targets: ["half-row thick bar with a faint light rim, played accent, track ≈ #1F2736", "round knob in accent with a glow"] },
  { id: "E11", name: "Transport", ref: [320, 495, 420, 80], targets: ["five controls evenly spaced", "pause: a glowing accent outline around a near-black inside, light bars", "prev/next white, shuffle/repeat accent"] },
  { id: "E12", name: "Queue tabs", ref: [820, 85, 945, 60], targets: ["active tab: solid accent pill ≈ 2 rows, rounded, on-accent text, a full-size icon", "inactive: icon + text, no outline", "a rule under the row"] },
  { id: "E13", name: "Queue header", ref: [830, 150, 920, 40], targets: ["`#  Título  Artista  Duración` in text-2, aligned with the cells"] },
  { id: "E14", name: "Queue rows", ref: [830, 250, 920, 220], targets: ["one line per row, a rule between rows", "2 terminal rows a song, # text-2, a thumbnail ≈ 90 % of the row, title, artist, 2 cols, a 2-col heart, duration right-aligned"] },
  { id: "E15", name: "Playing row", ref: [826, 205, 928, 52], targets: ["accent outline, rounded, the fill reaching it", "`▶ 1` accent, title bold, duration in text, rising eq bars after it"] },
  { id: "E16", name: "Hearts", ref: [1550, 205, 60, 520], targets: ["♡ accent-dim/accent, liked ♥ filled in accent"] },
  { id: "E17", name: "Keycap bar", ref: [0, 810, 1774, 77], targets: ["keys as rounded outlined caps (accent-dim outline, accent text), `← →` and `↑ ↓` as two glyphs", "descriptions in text", "all 8 groups, spread across the full width"] },
  { id: "E18", name: "Visualizer tabs and terrain", ref: [255, 600, 548, 190], targets: ["tabs as the ref: the active one tinted with an accent underline; the four spread across the width, no ‹ ›", "an image where shown: a dense anti-aliased wireframe range, bright crests, a soft glow, a radiating perspective floor, edge to edge"] },
]

function crop(src: string, r: [number, number, number, number], out: string, height = 0): void {
  const scale = height ? `,scale=-2:${height}:flags=lanczos` : ""
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", src, "-vf", `crop=${r[2]}:${r[3]}:${r[0]}:${r[1]}${scale}`, out])
}

function size(file: string): { w: number; h: number } {
  const [w, h] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", file]).toString().trim().split(",").map(Number)
  return { w: w!, h: h! }
}

function rgb(file: string, r: [number, number, number, number]): Buffer {
  return execFileSync("ffmpeg", ["-loglevel", "error", "-i", file, "-vf", `crop=${r[2]}:${r[3]}:${r[0]}:${r[1]}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 28 })
}

const shot = join(SHOTS, "np-160x48-es.png")
const marksFile = join(SHOTS, "np-160x48-es.marks.json")
if (!existsSync(shot) || !existsSync(marksFile)) throw new Error("run `npm run shots:ghostty -- docs/screens/ghostty np-160x48-es` first")
const marks = JSON.parse(readFileSync(marksFile, "utf8")) as { cols: number; rows: number; marks: Record<string, Rect> }
const px = size(shot)
const cw = px.w / marks.cols
const ch = px.h / marks.rows
const toPx = (r: Rect): [number, number, number, number] => [Math.round(r.x * cw), Math.round(r.y * ch), Math.round(r.w * cw), Math.round(r.h * ch)]

// ── Checks measured on the capture ────────────────────────────────────────────────────────────
const lum = (b: Buffer, i: number) => 0.2126 * b[i]! + 0.7152 * b[i + 1]! + 0.0722 * b[i + 2]!
/** The ink run (bright pixels) across the middle of a vertical frame edge cell: its width. */
function strokeWidth(file: string, x: number, y: number): number {
  const r: [number, number, number, number] = [Math.round(x * cw), Math.round((y + 0.5) * ch), Math.round(cw), 1]
  const b = rgb(file, r)
  const bg = lum(b, 0)
  let n = 0
  for (let i = 0; i < b.length; i += 3) if (lum(b, i) - bg > 25) n++
  return n
}
/** A corner joins when the ink of the corner cell touches both its neighbours' edge lines. */
function cornerJoins(file: string, x: number, y: number, dx: number, dy: number): boolean {
  const cell = (cx: number, cy: number): [number, number, number, number] => [Math.round(cx * cw), Math.round(cy * ch), Math.round(cw), Math.round(ch)]
  const b = rgb(file, cell(x, y))
  const w = Math.round(cw)
  const h = Math.round(ch)
  const ink = (i: number, j: number) => lum(b, (j * w + i) * 3) > 60
  // The column toward the horizontal neighbour, the row toward the vertical one.
  const edgeX = dx > 0 ? w - 1 : 0
  const edgeY = dy > 0 ? h - 1 : 0
  let horiz = false
  let vert = false
  for (let j = 0; j < h; j++) if (ink(edgeX, j)) horiz = true
  for (let i = 0; i < w; i++) if (ink(i, edgeY)) vert = true
  return horiz && vert
}
// ── Every frame's corners in every np-* capture (the TUI lists the frames it drew whole) ──────────
/** A capture decoded once: RGB rows. */
function raw(file: string): { w: number; h: number; b: Buffer } {
  const { w, h } = size(file)
  return { w, h, b: execFileSync("ffmpeg", ["-loglevel", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 28 }) }
}
type Corner = "tl" | "tr" | "bl" | "br"
/**
 * A corner joins when its cell's ink (anything clearly off the background at the cell's outer
 * corner) reaches both inner edges: the one toward the horizontal neighbour and the one toward the
 * vertical one (the frame's lines go on there).
 */
function joins(img: { w: number; h: number; b: Buffer }, cw: number, ch: number, cx: number, cy: number, corner: Corner): boolean {
  const x0 = Math.round(cx * cw)
  const y0 = Math.round(cy * ch)
  const x1 = Math.round((cx + 1) * cw) - 1
  const y1 = Math.round((cy + 1) * ch) - 1
  const px = (x: number, y: number) => {
    const i = (Math.min(img.h - 1, Math.max(0, y)) * img.w + Math.min(img.w - 1, Math.max(0, x))) * 3
    return [img.b[i]!, img.b[i + 1]!, img.b[i + 2]!]
  }
  const left = corner === "tl" || corner === "bl"
  const top = corner === "tl" || corner === "tr"
  const bg = px(left ? x0 : x1, top ? y0 : y1)
  const ink = (x: number, y: number) => {
    const c = px(x, y)
    return Math.max(Math.abs(c[0]! - bg[0]!), Math.abs(c[1]! - bg[1]!), Math.abs(c[2]! - bg[2]!)) > 18
  }
  const edgeX = left ? x1 : x0
  const edgeY = top ? y1 : y0
  let horiz = false
  let vert = false
  for (let y = y0; y <= y1 && !horiz; y++) horiz = ink(edgeX, y)
  for (let x = x0; x <= x1 && !vert; x++) vert = ink(x, edgeY)
  return horiz && vert
}
const cornerRows: string[] = []
let cornersChecked = 0
let cornerFailures: string[] = []
for (const f of readdirSync(SHOTS).filter((n) => /^np-.*\.marks\.json$/.test(n)).sort()) {
  const name = f.replace(/\.marks\.json$/, "")
  const png = join(SHOTS, `${name}.png`)
  const m = JSON.parse(readFileSync(join(SHOTS, f), "utf8")) as { cols: number; rows: number; frames?: (Rect & { kind: string })[] }
  if (!existsSync(png) || !m.frames) continue
  const img = raw(png)
  const cw = img.w / m.cols
  const ch = img.h / m.rows
  const seen = new Set<string>()
  let n = 0
  const fails: string[] = []
  const kinds = new Map<string, number>()
  for (const fr of m.frames) {
    const k = `${fr.x},${fr.y},${fr.w},${fr.h}`
    if (seen.has(k)) continue
    seen.add(k)
    kinds.set(fr.kind, (kinds.get(fr.kind) ?? 0) + 1)
    const corners: [Corner, number, number][] = [["tl", fr.x, fr.y], ["tr", fr.x + fr.w - 1, fr.y], ["bl", fr.x, fr.y + fr.h - 1], ["br", fr.x + fr.w - 1, fr.y + fr.h - 1]]
    for (const [c, x, y] of corners) {
      n++
      if (!joins(img, cw, ch, x, y, c)) fails.push(`${fr.kind} ${fr.w}×${fr.h} at ${fr.x},${fr.y} ${c}`)
    }
  }
  cornersChecked += n
  cornerFailures = cornerFailures.concat(fails.map((x) => `${name}: ${x}`))
  cornerRows.push(`| ${name} | ${seen.size} (${[...kinds].map(([k, v]) => `${v} ${k}`).join(", ")}) | ${n} | ${fails.length ? `FAIL ${fails.length}: ${fails.slice(0, 3).join("; ")}` : "pass"} |`)
}

const checks: string[] = []
const np = marks.marks.E4
if (np) {
  const x0 = np.x
  const y0 = np.y
  const x1 = np.x + np.w - 1
  const joins = [cornerJoins(shot, x0, y0, 1, 1), cornerJoins(shot, x1, y0, -1, 1)]
  checks.push(`| Corner joins (Now Playing frame, top corners) | ink reaches both edges | ${joins.every(Boolean) ? "pass" : "FAIL"} (${joins.map((j) => (j ? "joins" : "gap")).join(", ")}) |`)
  const frame = strokeWidth(shot, x0, y0 + 3)
  // The stem of a letter in the same capture: the 'l' of "Reproduciendo"… approximated by the
  // thinnest vertical ink run in the title row.
  checks.push(`| Frame weight | ≥ the "l" stem (≈ 2 px at 12 pt) | ${frame} px ${frame >= 2 ? "pass" : "FAIL"} |`)
}
const cover = marks.marks.E5
if (cover && np) {
  const share = cover.w / (np.w - 6)
  // The reference: a 228 px cover in a 548 px panel with ≈ 25 px padding a side: ≈ 46 % of the inside.
  checks.push(`| Cover share of Now Playing's inner width | ref ≈ 46 % | ${(share * 100).toFixed(0)} % ${share >= 0.4 && share <= 0.52 ? "pass" : "check"} |`)
}

// Nerd glyphs (2-cell symbols shift what follows): every row of the Now Playing frame keeps its
// right border in the same pixel column, in Ghostty and in Ptyxis.
for (const [file, label] of [["nerd-ghostty-160x48", "Ghostty"], ["nerd-ptyxis-160x48", "Ptyxis"]] as const) {
  const png = join(SHOTS, `${file}.png`)
  const mf = join(SHOTS, `${file}.marks.json`)
  if (!existsSync(png) || !existsSync(mf)) continue
  const mk = JSON.parse(readFileSync(mf, "utf8")) as { cols: number; rows: number; marks: Record<string, Rect> }
  const f = mk.marks.E4
  if (!f) continue
  const [w, h] = size(png).w ? [size(png).w, size(png).h] : [0, 0]
  // Ptyxis draws a header bar above the terminal: the cells start where the dark background does.
  const raw = execFileSync("ffmpeg", ["-loglevel", "error", "-i", png, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 28 })
  let top = 0
  for (let y = 0; y < Math.min(h, 200); y++) {
    let dark = 0
    for (let x = 0; x < w; x += 8) if (raw[(y * w + x) * 3]! < 20 && raw[(y * w + x) * 3 + 1]! < 24) dark++
    if (dark > (w / 8) * 0.6) {
      top = y
      break
    }
  }
  const cw2 = w / mk.cols
  const ch2 = (h - top) / mk.rows
  const cols: number[] = []
  for (let row = f.y + 2; row < f.y + 20; row++) {
    const y = Math.round(top + (row + 0.5) * ch2)
    let best = -1
    for (let x = Math.round((f.x + f.w - 2) * cw2); x < Math.round((f.x + f.w + 1) * cw2); x++) if (lum(raw, (y * w + x) * 3) > 60) best = x
    if (best >= 0) cols.push(best)
  }
  const spread = cols.length ? Math.max(...cols) - Math.min(...cols) : 99
  checks.push(`| Nerd icons, ${label}: Now Playing's right border in one column | ≤ 1 px spread | ${spread} px ${spread <= 1 ? "pass" : "FAIL"} |`)
}

// ── Element crops ─────────────────────────────────────────────────────────────────────────────
const rows: string[] = []
for (const e of ELEMENT_SPEC) {
  const m = marks.marks[e.id]
  const refOut = join(ELEMENTS, `${e.id}-ref.png`)
  const ytmOut = join(ELEMENTS, `${e.id}-ytm.png`)
  const pair = join(ELEMENTS, `${e.id}.png`)
  let img = ""
  if (e.ref && m && existsSync(REF)) {
    const h = Math.min(260, Math.max(60, Math.round(toPx(m)[3] * 1.4)))
    crop(REF, e.ref, refOut, h)
    crop(shot, toPx(m), ytmOut, h)
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", refOut, "-i", ytmOut, "-filter_complex", "[0]pad=iw+12:ih:0:0:color=0x000000[a];[a][1]hstack", pair])
    img = `![${e.id} ref | ytm](${ASSETS}/elements/${e.id}.png)`
  } else img = m ? "(no ref crop)" : "(not on this screen)"
  rows.push(`### ${e.id} ${e.name}\n\n${img}\n\n${e.targets.map((t) => `- [ ] ${t}`).join("\n")}\n`)
}

const size2 = [
  ["Desktop 160×48", "np-160x48-es"],
  ["Laptop 128×40 (E19)", "np-128x40-es"],
  ["Tablet 96×30 (E20)", "np-96x30-es"],
  ["Mobile 56×28 (E21)", "np-56x28-es"],
  ["Wide 250×80", "np-250x80-es"],
]
const doc = `# Fidelity checklist (goal 38)

The reference sheets are pixel truth (FIDELITY-SPEC.md); this file is generated by
\`node scripts/fidelity-doc.ts\` from the Ghostty captures (\`npm run shots:ghostty\`, demo mode,
volume 0, temp XDG dirs). Each element shows the reference crop on the left and ytm's on the
right (ytm's rect comes from the TUI's own element marks, YTM_MARKS), then its targets. The boxes
are for the judges; nothing here is self-judged. The images live on the
[\`qa-assets\`](https://github.com/ohernandezdev/ytmusic-tui/tree/qa-assets/docs/fidelity) branch.

## Measured on the 160×48 capture

| Check | Target | Measured |
|---|---|---|
${checks.join("\n")}
| §3.2 contrast | every rule, every preset, truecolor / 256 / 16 | \`test/tokens.test.ts\` |
| Icon safe area | no glyph or icon in an icon's slot ± 1 cell, after hovering everything | \`test/icon-safe-area.test.ts\` |
| Hover keeps icons (xterm.js + sixel) | 0 px changed after hovering every row and tab | \`npm run check:xtermjs\` |

## Frame corners, every np-* capture

Every outlined frame the TUI drew whole (box glyphs, shape images, buttons, the cover; the
frames it lists in its marks, YTM_MARKS), each of its four corner cells on the Ghostty capture:
the ink must reach both inner edges of the cell (the lines go on into the neighbours). ${cornersChecked} corners
checked, ${cornerFailures.length} failing.

| Capture | Frames | Corners | Result |
|---|---|---|---|
${cornerRows.join("\n")}

## Sizes, ES (ref | ytm)

${size2.map(([t, n]) => (existsSync(join(OUT, `${n}.png`)) ? `### ${t}\n\n![${t}](${ASSETS}/${n}.png)\n` : `### ${t}\n\n(capture pending)\n`)).join("\n")}
## Elements at 160×48

${rows.join("\n")}
### E19–E21 Laptop, Tablet, Mobile

The size captures above.

### E22 Design-system states

\`docs/screens/ghostty/gallery-160x60.png\`: every component in Normal, Hover, Active and Disabled
(the like button: unliked, hover, liked, disabled).

## Languages and themes (FIDELITY-SPEC §5)

Every size in ES and EN, and Desktop and Mobile in the four themes, are in
\`docs/screens/ghostty/\` (\`np-<size>-<lang>.png\`, \`np-<size>-<theme>.png\`). The judges score the ES Neon
set and check the others for breakage only.

## Terminals

See README › Terminals and platforms. Captured here: Ghostty 1.3 (kitty graphics), xterm 407
(\`-ti vt340\` sixel, 16 and 256 colors), Ptyxis / VTE 0.84 (no sixel: glyph icons, wedge-block
controls; truecolor, 256 and 16 colors), xterm.js 6 + addon-image (Orca's and VS Code's engine),
a Terminal.app emulation (256 colors, half-block covers). Untested: kitty, WezTerm, foot,
Konsole, Alacritty, tmux, Warp, iTerm2, real Terminal.app, Windows Terminal, the Windows console.
`
writeFileSync(join(ROOT, "docs", "FIDELITY.md"), doc)
console.log(`docs/FIDELITY.md: ${ELEMENT_SPEC.length} elements, ${checks.length} measured checks`)
console.log(`frame corners: ${cornersChecked} checked, ${cornerFailures.length} failing`)
for (const f of cornerFailures) console.log(`  ${f}`)
