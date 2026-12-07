# Judging #5 fixes (FAIL 2.52)

Coordinator msg_2252f921ce92. Judges: the coordinator's round-5 judge files (outside the repo).

## Tasks

1. E15/E14 thumbnails: centered by pixel in the row's inner area, clipped inside the outline (every
   row). A check: no image pixels outside the row's inner rect.
2. E22 gallery: navItem hover tint; hover for every component (progress: bigger knob); keycap
   1-col padding, active fill to the outline; primaryButton.big not clipped; real trackRow thumbs;
   no stray tick above the active nav icon. 4 states each, nothing clipped.
3. E8 waveform: one sample per bar (no pairs); floor ~8 %; a dotted baseline under the bars along
   the whole width. E3 mini wave: low, ragged, grey dashes at both ends, a swell in the middle.
4. E18 terrain: irregular peaks (heights, widths, asymmetric slopes, secondary ridges, crest
   noise); flat floor kept.
5. E6 track text at 160×48: wider text column, tighter stack.
6. E3 (Premium pill 1 row, YT Music/Conectado pale accent), E19 (empty band above the transport).

## Evidence

- a81a63b thumbnails: 3-row image centered on the content row, clipped to the band; the shared
  row carries the previous song's edge and outline. components.test "E15 thumbnails" checks the
  art inside the band, centered ±1 px, the outline under it.
- 9c9c4b8 waveform: one sample a bar, bars half the pitch, stubs as the dotted baseline, mini
  with grey dashes both ends; demo audio with uneven phrases.
- a8aa8c5 terrain: irregular range (uneven peaks, asymmetric slopes, shoulders, rough crests).
- 8d526cb gallery: navItem/progress hover, keycap room + active fill, pages break between
  entries, real thumbs, rail/bottom nav icons, 10x21 cell (no seam), icon render retries.
- cfd0e3a NP text: "(feat. …)" dropped when it doesn't fit, tight block when wrapped, 2-col gap;
  laptop cover 42 %; pale footer; tier pill room.
- Suite: components, tui, static, icon-safe-area, kitty-store, arcade-tui, images-perf, actions:
  286/286. images-perf 160x48 p95 5.4 ms, 250x80 6.1 ms.

## Next step

Report "Ready for judging #6"; then Arcade captures + GIF while judges run.
