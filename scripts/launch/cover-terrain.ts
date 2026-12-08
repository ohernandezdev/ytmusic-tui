/**
 * The cover's backdrop (`node scripts/launch/cover-terrain.ts`): ytm's own terrain (terrainMesh,
 * Ink, compose: the Ámbar/Midnight tokens) rendered offline at the cover's pixel size, into
 * masters/stills/cover-terrain.png (3000×1200).
 *
 * In the TUI a full-screen terrain is an image of at most 75 000 px (src/ui/surface.ts: ≈ 377×199
 * at 120×33) that the terminal scales up ×5: a still of it shows stair-stepped lines. Here the same
 * mesh, at the same density relative to its size, is drawn at 3000 px wide: the line widths and the
 * glow radius are the TUI's, times that scale, so it reads as the hero's terrain, with crisp edges.
 */
import { execFileSync } from "node:child_process"
import { join } from "node:path"
import { Ink } from "../../src/ui/components/lineart.ts"
import { TerrainMotion, terrainMesh } from "../../src/ui/components/viz.ts"
import { AMBER, derive, MIDNIGHT } from "../../src/ui/tokens.ts"
import { master } from "./stage.ts"

/** The cover's size; the terrain is rendered taller and cropped (the hero still's framing). */
export const W = 3000
export const H = 1200
/** The TUI's surface for a full-screen terrain at 120×33 (1819×960 px of cells, capped at 75 000 px). */
const TUI_W = 377
// The image at the panel's aspect (1819×960), its rows 17.5 %…95.8 % on the cover (compose.py's
// old crop of the hero still).
const FULL_H = Math.round((W * 960) / 1819)
const TOP = Math.round(FULL_H * 0.175)
const S = W / TUI_W

// A loud passage: 24 depth lines of a bass-heavy spectrum that moves a little from line to line
// (deterministic; the music only breathes the heights ±10 %).
const motion = new TerrainMotion()
for (let t = 0; t < 30; t++) {
  const bands = Array.from({ length: 48 }, (_, i) => {
    const bass = Math.exp(-i / 14)
    return Math.min(1, 0.3 + 0.5 * bass + 0.18 * Math.abs(Math.sin(i * 0.37 + t * 0.9)) + 0.08 * Math.sin(t * 1.7 + i * 0.11))
  })
  motion.step(bands, 0.8, 0.4)
}
motion.offset = 0.35

const tk = derive(MIDNIGHT, AMBER)
const ink = new Ink(W, FULL_H)
// The TUI's coarse density (viz.ts terrainImage) at its surface size, scaled.
// The mountains sampled every ≈ 3 px along their rows, as the TUI's image is (3 a column there).
const density = { colMin: 9 * S, rowMin: 9.95 * S, rows: 24, flatDepth: false, top: FULL_H * 0.08, horizon: 0.46, sub: Math.round(3 * S) }
// wu() with boost 1.3 is ≈ 1.15 px wide: the mesh lines that many surface pixels wide.
const LINE = 1.15 * S
const sky = terrainMesh(W, FULL_H, motion, density, (x0, y0, x1, y1, level, sk) => ink.line(x0, y0, x1, y1, LINE, Math.min(1, level), sk))
// The crest: the brightest line, a touch heavier (the TUI's two passes, 2.2 and 1.4 boost).
// Drawn on a layer of its own and merged by the strongest coverage: Ink.dot lets a brighter tone
// overwrite with less coverage, which the many overlapping segments of a wide crest show as speckle.
const crest = new Ink(W, FULL_H)
for (let x = 1; x < W; x++) if (sky[x]! < FULL_H - 1 && sky[x - 1]! < FULL_H - 1) crest.line(x - 1, sky[x - 1]! + 0.3 * S, x, sky[x]! + 0.3 * S, 1.6 * S, 0)
for (let i = 0; i < crest.cover.length; i++) {
  const c = crest.cover[i]!
  if (c > 0.01 && c >= ink.cover[i]! * 0.6) {
    ink.cover[i] = Math.max(ink.cover[i]!, c)
    ink.tone[i] = -1
  }
}
const rgba = new Uint8Array(W * FULL_H * 4)
ink.compose(rgba, tk, 0.45, Math.round(2 * S))

const out = join(master("stills"), "cover-terrain.png")
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${FULL_H}`, "-i", "-", "-vf", `crop=${W}:${H}:0:${TOP},format=rgb24`, "-frames:v", "1", out], { input: Buffer.from(rgba.buffer) })
console.log(out, `${W}×${H} (rendered ${W}×${FULL_H}, scale ${S.toFixed(2)})`)
