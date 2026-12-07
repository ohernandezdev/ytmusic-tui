# macOS terminals: lost letters in Orca, tofu in Terminal.app and iTerm2 (owner, 2026-12-07)

## Goal

macOS is a release gate. On the owner's Mac: Orca's terminal (xterm.js + addon-image, SF Mono)
loses hint-bar letters ("S pr", empty U and / caps, "? yuda"), leaves bits of old keycaps, and its
icons are uneven (tiny prev/next, big shuffle/repeat, glyphs in odd boxes); Terminal.app and iTerm2
show "?" boxes (button sides, pause, shuffle/repeat, waveform, meters), blocky covers.

## Evidence

- Owner captures: `the owner's mockups`,
  `owner-macos-terminal-app.jpg`, `owner-iterm2-macos.jpg`.
- Repro: `npm run check:keycaps` (scripts/keycaps-xtermjs.ts): xterm.js 6 + addon-image in
  chrome-headless-shell, SF Mono from Apple's SF-Mono.dmg (`YTM_SFMONO`) or DejaVu Sans Mono,
  160×48, DPR 1 and 2, the focus moved 4 times; a reference terminal fed the same output without
  the image blocks says which letters tui wrote.
- **B, CONFIRMED** (the lost letters): `queueSixel` erased the cells of gone images with ECH
  *after* tui wrote the frame's new text into them, and tui never rewrites cells it thinks current.
  Any hint change over an old keycap lost letters, on Linux metrics too (DejaVu 14: same losses).
  HEAD fails at every focus move with both metrics ("E pacio", "? yuda", the L cap empty).
- **A, CONFIRMED** (slivers, overrun): xterm.js and Orca answer CSI 16t with the css cell rounded
  (Orca: `Math.round(rect / cols)`): SF Mono 14 → 8.656 px said 9. addon-image places a sixel px
  per css px over `ceil(px / cell)` cells: every image overran its cells by 0.34 px a cell (a
  100-cell row outline: 4 cells past the scrollbar); erases missed the spill, slivers stayed.
- **C, REFUTED**: the same losses with Linux metrics; the font only adds A.
- **E, CONFIRMED** (uneven icons): Homebrew's ffmpeg 9.1 has no librsvg (formula deps: dav1d,
  lame, libvmaf, libvpx, openssl, opus, sdl2-compat, svt-av1, x264, x265, xz; homebrew-core
  #261303). Every Lucide icon failed to rasterize → glyph fallbacks: ♥ in boxed glyph buttons,
  shuffle/repeat as sextant art (big), prev/next as glyphs (tiny), the pause's tall frame. A fake
  ffmpeg that refuses SVG reproduces the owner's Orca capture exactly.
- **D, CONFIRMED** (Terminal.app, iTerm2 "?" boxes): SF Mono (Apple's dmg) and Menlo 2.0 cmaps
  (fonttools): box drawing and block elements yes; braille, legacy computing (U+1FB00…), octants,
  media symbols no. No macOS font has U+1FB00… → LastResort "?" boxes. Before the fix: 114
  characters outside SF Mono ∩ Menlo under the apple profile at 140×40…56×28 (an audit of the
  canvas); test/macos-glyphs.test.ts fails on them without the mapping.

## Fixes

- B: after erasing a gone image (and its spill), the cells are written again from the canvas
  (`Canvas.ansiCells`); images over an erase or under a resent image's spill are resent,
  top-left first.
- A: `CSI ? 2 ; 1 S` (XTSMGRAPHICS) at start and on resize; on the xtermjs profile its canvas over
  the grid is the cell when it agrees with CSI 16t to the px (`exactCell`). Sixels sized from the
  grid's px edges; `pixImage` keeps whole px a cell; `fitPixels` stretches near-same-aspect images.
- E: src/ui/icons/svg-raster.ts rasterizes the Lucide icons when ffmpeg can't (within 8 % of
  librsvg's ink, 15 % for ⋯ at 24 px). Linux keeps librsvg.
- D: profiles `apple` and `iterm` have `glyphs: "mac"`: `Canvas.mapGlyphs(macGlyph)` before each
  flush (sextants/octants → quadrants, eighth blocks → nearest block element, icons → ICON_SUBS);
  allowed: SF Mono ∩ Menlo, braille (Apple Braille, drawn in both captures), Nerd PUA, song text.
  iTerm2 has no sextants either.
- iTerm2 ≥ 3.5: OSC 1337 inline images (src/ui/iterm.ts), stretched to their cells,
  `doNotMoveCursor=1`, sent like sixel. Smoke-tested through xterm.js' IIP; not on a real iTerm2.
- `ytm doctor --terminal` (live replies, profile, cell px, images, glyphs) and `ytm dev keycaps`
  (every keycap, button and transport control). docs/PLATFORMS.md §5 step 0.

- QA r3 M9: the image-less buttons (VTE, Terminal.app, iTerm2 < 3.5…) are rounded single-line
  boxes (`╭───╮`) instead of eighth-block squares; the primary's play without wedges is a bold ▶;
  + where the terminal doesn't draw blocks itself. Real Ptyxis capture before/after: rounded.
- QA r3 H2: closed as a design decision. Lucide auto-rasterized to sextants (8×6 px) is unreadable
  (prototype), and the owner had rejected sextant bitmaps: image-less terminals keep centered
  single-cell glyphs. DESIGN.md §17 says so.
- Unchanged: Ghostty and xterm -ti vt340 captures before/after match (only the demo queue's
  order differs; xterm's old sliver by the playing row is gone).

## Mac retest 2 (owner, main ~594fe24): iTerm2 white boxes, Terminal.app glyph buttons

- iTerm2: every inline image had a white box behind it. ytm sent the pixels equal to the cell's
  background as transparent (alpha 0, as sixel's P2 = 1); iTerm2 shows an inline image's
  transparent pixels white, not as the cell's color (xterm.js' IIP showed the cell, so the smoke
  test passed). PLAUSIBLE by code: the white is exactly where alpha was 0. Fix: every OSC 1337
  image is opaque, any alpha composited onto the cell's background (the icons are already tinted
  on their own row's fill, highlighted rows included). Test: the PNG decodes fully opaque.
- iTerm2's visualizer stays braille, as intended: only kitty draws it as an image (an animated
  surface redrawn in place); an inline PNG a frame at 30 fps would be MBs a second.
- Terminal.app glyphs: the allowlist is SF Mono **or** Menlo (both cmaps), not both: Menlo ships
  with every macOS, so a glyph SF Mono lacks falls back to it, never to "?". The intersection had
  turned ♡ into ○ ("nothing"). Only ＋ ⏮ ⏭ (in neither) are replaced.
- Transport without images on a mac profile: 4 variants captured (xterm.js, SF Mono + Menlo, DPR
  2, glyphs from the fonts): A "boxes" ⇄ ▕◀ ▌▌ ▶▏ ↻; B "arrows" ⇆ ◀◀ ▐▐ ▶▶ ↺; C "bare" (glyphs
  alone, play/pause boxed); D "labels" (Aleatorio / Repetir in boxes). Picked: five equal 7×3
  rounded boxes `⇄ ◀◀ ▐ ▌ ▶▶ ↻`. ◀◀ ▶▶ weigh what the pause weighs (▕◀ read thin: the owner's
  "tiny prev/next"); ⇄ ↻ are the toasts' glyphs and read in a box; D doesn't fit the Now
  Playing panel at 160×48 (~46 cols) and would change shape by size; C loses the equal widths;
  the pause as "▐ ▌" is centered ("▌▌" sat left).
- Terminal.app color: 24-bit from TERM_PROGRAM_VERSION 470 (macOS 26; 466 lacks it; zsh-workers
  2026/202, /252), else 256 with covers dithered across the xterm-256 palette (renderCells snaps
  each cell's two colors to it before the error diffusion: no bands).
- `ytm dev keycaps`: both looks side by side (this terminal's images; the mac glyph forms).

## Tests

- test/macos-terminals.test.ts (A, B, D, E, iTerm2 PNG/OSC), test/macos-glyphs.test.ts (every
  character at every layout under apple and iterm ∈ the allowlist; fails without the mapping),
  test/terminal.test.ts, `npm run check:keycaps`.

## Next step

The owner runs PLATFORMS.md §5 step 0 on the Mac in the four terminals.
