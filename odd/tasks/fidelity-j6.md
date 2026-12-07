# Judging #6 margin fixes (PASS 2.67; one more pass closes the goal)

Coordinator msg_bfc766531018. Judges: the coordinator's round-6 judge files (outside the repo).
Surgical: only these; nothing that scored 3 changes.

## Tasks

1. E8 (+ Tablet): dotted baseline (dots) under quiet stretches; ragged irregular peaks; bars ~1/3 pitch.
2. E14: 2–3 cols between title and artist columns.
3. E19 Laptop: buttons under the album line; waveform/time/progress packed; no band over the
   transport; leftover ≤ 1 row per gap.
4. E3: mini wave ~2 rows, ragged bars from the left edge over ~70 %, dashes only right;
   "Conectado" pale text.
5. E5: rounded cover corners (~8 px at 12 pt), lighter outline.
6. E18: crests to 75–80 % of the panel, ~1.5× line density, brighter crests.
7. E22: stronger hovers (navItem, trackRow tint; tab hover pill tint; rounded hover shapes).
8. E7 top edge as bright as the rest; E17 1-char caps key + 1 cell each side; Mobile stray dark
   cell by the clock (themes); E20 "Ahora" pill wider.

## Evidence

- 6844656: all eight items, each checked 1:1 in Ghostty (wave/mini/tablet crops, cover corner
  zoom, button edge pixels top = bottom (51,108,65), terrain crest ~78 %, laptop packed, Ahora
  pill 230 px vs ref 228 px, amber 56×28 clock row clean, gallery hovers).
- images-perf: 160×48 p95 5.8–6.3 ms, 250×80 6.4–6.7 ms (the big cover was evicted from a 4 MB
  cache and remade every frame: 43 ms); memory test green with the 12 MB cache.
- Suite: components, static, tui, icon-safe-area, kitty-store, arcade-tui, actions, memory green
  (A32 flaky on real YouTube, green on rerun).

## Next step

Regenerate, ff main, "Ready for judging #7".
