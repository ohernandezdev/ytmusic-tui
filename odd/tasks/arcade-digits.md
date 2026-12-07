# Arcade: readable score digits, a modal results card, the clip again

Coordinator task `task_338e091b09f1`. The owner's QA of `~/Videos/ytm-launch/07-arcade.mp4`: the
2-row block digits of 1e4fbd3 don't read as numbers ("0007250": 2 and 5 as Z-like shapes, 6 as G,
8 as A). Cause: 2 rows of half blocks are a 3×4 dot grid; a 7-segment digit needs a middle bar
apart from the top and bottom ones (3×5 at least), so 2/5/6/8 lose the bar that tells them apart.

## Scope

1. Digits (score and combo) in a 3-cell × 3-row box per digit, 1 column between digits (width
   `4n − 1`, as before), in the same place on every terminal:
   - **Images** (kitty, sixel, iTerm2; `ctx.pixImage`): one image per digit and color (cached:
     at most 10 per color), a 7-segment display drawn in process at 2× the cells' px:
     - inside the 3×3 box: padding 16 % of the width each side, 10 % of the height top and bottom;
     - segments are capsules (rounded ends), thickness `th = 22 %` of the inner width (17 % read thin at 10×21 px cells); the 7
       centre lines on the inner box's edges and its vertical middle (equal halves);
     - each segment's ends stop `0.85·th` short of the corners (a ~1 px gap between segments);
     - segments by digit: 0 abcdef, 1 bc, 2 abdeg, 3 abcdg, 4 bcfg, 5 acdfg, 6 acdefg, 7 abc,
       8 abcdefg, 9 abcdfg (6 with its top bar, 9 with its bottom bar); 1's b and c on the box's
       middle column (a right-hand 1 read "21" as "2 1" and "0010000" as "00 10000" in the clip);
     - color: the digit's color (score `ramp(tk, 1)`; combo `tk.accent`, `tk.text2` at 0) on
       `tk.panel`, anti-aliased (½ px ramp); a soft glow outside it in the same color:
       `0.5 · max(0, 1 − d / (2·th))²` of the way from the panel, `d` = px from the segment, faded
       to 0 (smoothstep) over the last `0.16·w − th/2` px before the image's edge (a glow cut at
       the edge showed a lighter box behind each digit).
   - **Without images**: 3 rows of `█ ▀ ▄` and spaces (in every glyph set, the macOS one too):
     a 3×6 dot grid, 7-segment shapes with the middle bar on dot row 2:

     ```
     0 █▀█  1 ▀█   2 ▀▀█  3 ▀▀█  4 █ █  5 █▀▀  6 █▀▀  7 ▀▀█  8 █▀█  9 █▀█
       █ █     █     █▀▀    ▀▀█    ▀▀█    ▀▀█    █▀█      █    █▀█    ▀▀█
       █▄█    ▄█▄    █▄▄    ▄▄█      █    ▄▄█    █▄█      █    █▄█    ▄▄█
     ```
   - The HUD block stays 12 rows (label + 3 rows + gap for score and combo, label + 1 accuracy),
     centered on the field. The ×N badge on the digits' middle row. When the digits don't fit
     left of the field (`pw < 4n − 1`), the score is one bold row of text.
2. Results card: a §6.12 modal like the quit menu and the name prompt: `backdrop` (60 % toward
   `bg`, images dimmed), the card's area covers images, accent frame with ` Resultados ` in the
   frame (bold accent), 40×12.
3. `ytm dev arcade-digits`: a sheet with 0123456789, "0007250" and a combo "128" with its badge,
   in three rows: this terminal's look (images where it shows them), glyphs ("any" set), glyphs of
   the macOS set. q / Esc close it. Captured in Ghostty (kitty) and Ptyxis (VTE, cells).
4. Re-record `07-arcade.mp4` with `scripts/launch/arcade.ts` + `deliver.ts arcade` (same spec:
   1920×1080, 12–20 s, sound, NCS), regenerate `docs/media/arcade.gif`.
5. QA: a frame every 2 s of the new mp4, each one looked at; a zoomed crop of the score.

## Evidence

- test/arcade-digits.test.ts: each glyph digit decodes (3×6 dots) to the segments its image
  lights; all 10 distinct; every glyph in the macOS set; image digits lit/unlit at each segment's
  middle; one image per digit, cached by digit and color; the results card dims the screen and
  carries its title in the accent frame. test/r3-ui.test.ts: the 160×48 HUD with 3-row digits.
- docs/qa-round/arcade-digits/: the sheet in Ghostty (kitty images + both glyph sets) and Ptyxis
  (cells), Arcade at 160×48 and 56×28 (Mobile's 1-row HUD unchanged), the zoomed score of the clip.
- Looked at and changed on the way: 17 % segments read thin at 10×21 px → 22 %; the glow cut at
  the image's edge showed a lighter box behind each digit → faded out before it; a right-hand 1
  read "21" as "2 1" and "0010000" as "00 10000" in the first take → centered.
- `~/Videos/ytm-launch/07-arcade.mp4`: re-recorded (Elektronomia "Sky High", NCS), 1920×1080
  60 fps, 19.3 s, AAC, −13.9 LUFS integrated; a frame every 2 s looked at (0–18 s): every score
  and combo reads, the results card is a modal over the dimmed field. `docs/media/arcade.gif`:
  1280×720, 15 fps, 10 s, 1.18 MB.

## Next step

Done; the owner's look at the clip.
