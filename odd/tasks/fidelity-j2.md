# Fidelity: judging #2 fixes → judging #3

Coordinator task `task_90eef72ebef7` (took over from a worker at its usage limit). Fix list:
the coordinator's fix list from the three judges' reports of judging #2.
Pass = every element ≥ 2 and mean ≥ 2.6 in 2 consecutive judgings. The ref is pixel truth.

## Scope (all of j2-fixes)

E18 terrain + 4 viz tabs at 160×48 · E17 8 groups in ES, rounded caps, `← →` `↑ ↓` · E7 transparent
buttons, round ⋯ · E11 dark pause + glow · E2/E15 full fill · E15 `▶ 1`, white duration, rising eq ·
E12 rounded 1.5-row pill · E14 2-row thumbs · E3 2-row mini wave + dotted tail, rounder Premium,
Conectado not bold · E8 smooth envelope, dotted baseline, glow · E1 2-row logo · E6 title > artist,
disc icon · E19 no viz at Laptop by default, 3-row wave · E20 tabs spread · E22 header icon, hover ≠
normal · E4 header inside the panel + rule · E9 time in text.

## Approach

- Rounded outlines with a full fill: nine-slice kitty images (`shapeBox`, src/ui/components/shape.ts):
  the border cells are image slices of one SDF rounded rect, the interior cells text on the fill.
  Glyph terminals (Ptyxis) keep the box-drawing forms.
- Terrain: a true perspective heightfield (floor + mountains), lines thinned by screen spacing.

## Evidence

- Ghostty matrix (ES/EN × 5 sizes, 3 themes × 160×48/56×28, gallery) and Ptyxis 160×48/56×28 recaptured
  and checked 1:1; `node scripts/fidelity-doc.ts` regenerated docs/FIDELITY.md and docs/fidelity/.
- Terrain checked with a braille preview (scratchpad) at 51×7, 77×37, 156×40 over several scroll
  phases, then in Ghostty at 160×48 and 250×80.
- Found and fixed: the gallery's images assumed 10×20 cells (seams between nine-slice slices in
  Ghostty's 10×21); a skipped terrain row's skyline hid the depth lines behind it (an empty band).
- `npm run audit:public`: 0 hits. Suite: see the commit message.

## Next step

Report "Ready for judging #3"; then the Arcade rhythm mode on the coordinator's go.

## Judging #3 → #4

Done: E18 denser terrain (rows about every second braille row, peaks at the top, bright crest
with a dim glow row), tabs spread without ‹ ›; E8/E3 the song's loudness over time (thin bars,
continuous dotted baseline); E2/E12/E16 one-row icons full-size with a heavier stroke, 2-row tab
pill; E6 artist near-white; E9 soft accent time; E14 2 rows a song (16 at 160×48) with a 1.4-row
thumbnail; E19 card top-aligned; E21 margins, gap, outlined logo, thicker progress; E22 rounded
pill caps, 4×2 heart; no pointer in captures. Suite 372/374 then 2 fixed (a test regex, a
borderline frame count that passes on rerun); audit 0 hits; matrix + FIDELITY.md regenerated.
