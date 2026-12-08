# QA round 3 fixes: the UI

Every critical, high and medium UI finding of the five r3 reports (flows, first run, visual, Now
Playing/DJ/Arcade, motion), checked on main and fixed. Each fix has a deterministic test that was
run without the fix and failed: `test/r3-ui.test.ts` (the TUI against the offline daemon,
`test/offline.ts`; kitty paths with `TERM=xterm-ghostty`), plus `test/kitty-store.test.ts` and
`test/memory.test.ts`. No test reads live YouTube content. Visual H2 and M9 belong to the macOS
glyph worker. Captures: real Ghostty 1.3 (`npm run shots:ghostty -- docs/qa-round/r3-fix-ui r3-…`),
in [`docs/qa-round/r3-fix-ui/`](https://github.com/ohernandezdev/ytmusic-tui/tree/qa-assets/docs/qa-round/r3-fix-ui) (branch `qa-assets`), each one looked at before its commit (group A's three captures
came one commit later, with group B).

Tests named below are in `test/r3-ui.test.ts` unless another file is given.

## Highs

| Finding | Status | Commit | Test |
|---|---|---|---|
| Flows H1 · + Nueva playlist created a playlist in one click | fixed: a name prompt (Enter creates, Esc cancels, empty = the placeholder in the UI's language), created empty, U deletes it within 5 s; `ytm playlist create` names it from i18n | bad8f0c, 064cfbd | "flows H1: + New playlist asks for a name…", "flows H1: `ytm playlist create` names it…" |
| Flows H2 · P was a dead end | fixed: P on the player or a song row, and the menu item, open the + picker | bad8f0c | "flows H2: P adds the playing song, or the selected song row's…" |
| Visual H1 · Tablet's 7×3 primary | fixed: the rounded image shape with the fill to its rim, the icon the row's biggest; glyphs: a rounded box, bars on its middle row | c1948da | "visual H1: Tablet under 26 rows draws the 7×3 primary…" |
| Amber worker · 80×20 pause over the nav (same root) | fixed: the cover shrinks below 6 rows instead; docs/screens/tablet-now-80x20 regenerated | c1948da | "(Amber worker) / visual H1: at 80×20 and 81×22 the transport stays above…" |
| Now Playing H1 · Arcade mid-song counted misses | fixed: the round starts at the playhead + 0.25 s (opened mid-song, a difficulty switch, or before the song arrived) | fbf13e1 | "Now Playing H1: a round starts at the playhead…", "…Arcade opened mid-song, or a difficulty switch…" |
| Now Playing H4 · Mobile under 20 rows | fixed: the cover goes first, then the big transport, then Mini's one-row glyph transport; time and transport always, never over the nav | c1948da | "Now Playing H4: Mobile under 20 rows keeps the time and a transport…" |

## Mediums

| Finding | Status | Commit | Test |
|---|---|---|---|
| Flows M4 · toasts under the terrain image | fixed differently: kitty images are placeholder text, so a toast (any occluder) writes its cells back over the images drawn before it; the toast stays where §6.11 puts it | 25f3565 | "flows M4: with the queue hidden, a toast shows over the terrain image" |
| Flows M5 · Settings contrast rows unreachable | fixed: the items scroll (the last choice shows the end), wheel, Home/End, long info rows wrap to 2 | 58bda2d | "flows M5 / visual M5: Settings › Appearance scrolls…" |
| First run M2 · Q Q typed "QQ" | fixed: Q Q stops from the empty field; Q then a letter is a word | 7be47ce | "first run M2" (two tests) |
| First run M3 · signed-out badge never fit | fixed: `! Sin cuenta` (warn, click logs in) in the mini waveform's rows | c1948da | "first run M3: signed out, the sidebar shows the badge…" |
| First run M4 · "press a" | fixed: A, ES/EN and DESIGN §11.5 | 7be47ce | "first run M4" |
| First run M5 · 81×22 first run showed 0 songs | fixed: one-row rows when the shelf and two tall rows don't fit | c1948da | "first run M5: the first run at 81×22 lists songs…" |
| First run M11 · signed-out Library/Liked empty | fixed: "Inicia sesión para eso · Ctrl+L" | 7be47ce | "first run M11" |
| First run M12 · Premium styling on Free | fixed: Free and signed out show `N kbps` in text-2, no signal | 7be47ce | "first run M12" |
| Visual M1 · overlays dropped whole images | fixed: occluders in drawing order; a half-covered image keeps its visible part (sixel still drops) | 25f3565 | "visual M1: an overlay hides only the part of an image under it" |
| Visual M2 · outlines under 3:1 | fixed: `control` nudged to 3:1 on panel, a §3.2 rule (Settings captions and tests check it) | c1948da | "visual M2: … ≥ 3:1 on the panel in every theme" |
| Visual M3 · Mini cover blurry | fixed: sharp image with rounded corners | 7be47ce | "visual M3" |
| Visual M4 · Laptop waveform 7 rows | fixed: ≤ 4 rows, spare rows over the time | c1948da | "visual M4: Laptop's waveform is at most 4 rows" |
| Visual M5 · Settings 81×22 no scrollbar | fixed: §6.14 bar a cell in from the border | 58bda2d | "flows M5 / visual M5" |
| Visual M6 · menu selection | fixed differently: the owner's rule (dad0f60: no solid accent block outside the active tab) stays; the tint gets an accent `▌` and bold accent text; DESIGN §6.12 updated to say so | 7be47ce | "visual M6" |
| Visual M7 · fault.audio queue row playing | fixed: frozen in text-2 in a fault or while loading | 7be47ce | "visual M7" |
| Visual M8 · Settings gear glued and dim | fixed: a 2-cell icon in accent and a blank cell, in the title and the Windows menu (menu icons all get a 3-cell slot) | 58bda2d | "visual M8" |
| Now Playing M4 · Arcade lanes | fixed: per-band z-scores for the spill rule and strength, a lower silence floor, near-simultaneous onsets go to the lane that waited longest; 13–32 % a lane on three synthetic mixes (was 61–100 % in lane 1). Real songs not re-measured: YouTube's bot check blocks signed-out streams here | fbf13e1 | "Now Playing M4" (`test/arcade-songs.ts`) |
| Now Playing M5 · Arcade HUD on Mobile | fixed: one row above the lanes | fbf13e1 | "Now Playing M5" |
| Now Playing M6 · ALL CAPS judgements | fixed: Perfecto / Bien / Fallo | 7be47ce | "Now Playing M6" |
| Now Playing M7 · flat waveform opened paused | fixed: daemon `vis.loudness` (what it decoded up to the playhead, decoding it again if no UI followed), asked while the history is empty | 2e1de2f | "Now Playing M7" |
| Now Playing M8 · no agent mark at 81×22 | fixed: ◆ in warn on the title when the tag doesn't fit | c1948da | "Now Playing M8" |
| Now Playing M9 · "◆ DJ · DJ" | fixed: "◆ DJ · elegida por el agente" / "◆ DJ · N en cola" | 7be47ce | "Now Playing M9" |
| Now Playing M10 · 250×80 width to the queue | fixed: Now Playing grows until its cover is 40×20 | c1948da | "Now Playing M10" |
| Motion M1 · theme change on kitty | fixed: a first pass in the target theme records the frame's images, the fading pass reuses them; no store refresh blanks them | 25f3565 | "motion M1: a theme crossfade makes its images once…" |
| Motion M2 · images blank after resize | fixed: only images the new frame doesn't place are deleted, after the frame; the cover shows a size already decoded while the new one loads | 25f3565 | "motion M2", `test/kitty-store.test.ts` |
| Motion M3 · TUI memory on kitty | fixed: 207 → 100 MB peak (40 s, two theme changes, two resizes); V8 favors size (`--optimize-for-size`, set in src/launch.ts), surfaces reuse their copy buffer | a785e13, 2d9dde8 | `test/memory.test.ts` "memory budget on a kitty terminal…" |
| Motion M4 · Terrain 15 fps | fixed: the image gate is 28 ms | 25f3565 | "motion M4" |
| Motion M5 · Ondas froze on pause | fixed: released over 400 ms | e0f2a2c | "motion M5" |
| Motion M6 · Ondas a dotted block | fixed: three ribbons, each in its third, short dim glow | e0f2a2c | "motion M6" |
| Motion M7 · hidden viz tabs | fixed: ‹ › (DESIGN §10 v1.4 over judging #3), an arrow picks the next hidden tab | e0f2a2c | "motion M7" |
| Motion M8 · 250×80 draw p95 | fixed for every visualizer in cells: terrain 1.9 → 0.9 ms, spectrogram 1.5 → 1.0, the rest ≤ 0.55 (§10: 1.3). The terrain as a kitty image 4.0 → 2.1 ms (held under 3 ms by the test; over §10's 1.3) | 153ee4f | "motion M8" |
| Motion M9 · BENCHMARK CPU | documented: cells 3.8–4.3 %, kitty 15.4–15.5 % (measured, two runs each) | 805e30d | — (docs) |
| Motion M10 · time to audio | documented: QA's 4.65 s cold signed in replaces the unreproduced 1.5 s; the prefetch-timing code change is backlog #73 (signed-in timing can't be measured here: no account in tests) | 805e30d | — (docs) |

## Lows

Fixed (same code): flows L1 ("1 canción"), L2 (gendered panel toasts), L13 (⚙Ajustes, visual M8),
L14 (coarse cover after a toggle: the art stand-in, motion M2), L15 / Now Playing L3 (one glyph on
the undo toast); first run L2 (visual M7); visual L6 (Settings help text wraps), L7 (250×80:
every tab fits, ‹ › otherwise); Now Playing L1 (visual H1), L7 (visual M3). In `docs/BACKLOG.md`
with their ids: rows 49–73, and rows 2, 16, 20, 21 marked fixed. Not in this scope (CLI, MCP,
README, daemon): the other worker's.

## Captures (Ghostty unless named)

- Settings scrolled to its end, bar, gear: [`r3-settings-81x22.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-settings-81x22.png), [`r3-settings-160x48.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-settings-160x48.png), [`r3-settings-en-56x28.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-settings-en-56x28.png)
- Mini sharp cover: [`r3-mini-40x10.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-mini-40x10.png); menu selection bar and ⚙ slot: [`r3-windows-menu-160x48.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-windows-menu-160x48.png)
- Overlay crop: [`r3-help-160x48.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-help-160x48.png); toast over the terrain: [`r3-toast-terrain-160x48.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-toast-terrain-160x48.png)
- Tablet 81×22 and 80×20, Ptyxis: [`r3-tablet-81x22.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-tablet-81x22.png), [`r3-tablet-80x20.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-tablet-80x20.png), [`r3-tablet-ptyxis-81x22.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-tablet-ptyxis-81x22.png)
- Mobile under 20 rows: [`r3-mobile-56x18.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-mobile-56x18.png), [`r3-mobile-56x14.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-mobile-56x14.png)
- Laptop waveform: [`r3-laptop-128x40.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-laptop-128x40.png); 250×80: [`r3-desktop-250x80.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-desktop-250x80.png)
- New playlist prompt and P picker: [`r3-new-playlist-160x48.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-new-playlist-160x48.png), [`r3-playlist-picker-160x48.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-playlist-picker-160x48.png)
- Arcade (HUD on Mobile, sentence case): [`r3-arcade-56x28.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-arcade-56x28.png), [`r3-arcade-160x48.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-arcade-160x48.png)
- Opened on paused music: [`r3-paused-open-160x48.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-paused-open-160x48.png)
- Ondas, the ‹ › tabs, terrain and spectrogram after M8: [`r3-viz-waves-160x48.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-viz-waves-160x48.png), [`r3-viz-tabs-160x48.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-viz-tabs-160x48.png), [`r3-viz-terrain-250x80.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-viz-terrain-250x80.png), [`r3-viz-spectrogram-160x48.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-ui/r3-viz-spectrogram-160x48.png)
- `npm run check:images` (real Ghostty, resizes, a theme change, a long session): 0 empty images at every step.

## Coordinator review of the captures (1e4fbd3)

- Mobile 56×14: the big transport with its framed primary stays; the nav shrinks to one row first (`r3-mobile-56x14.png`).
- Modals dim what's behind them, images included as dimmed copies (`r3-quit-menu-160x48.png`, `r3-help-160x48.png`, `r3-settings-160x48.png`).
- The name prompt is a menu-style modal: framed title, a field box with a caret, keycaps (`r3-new-playlist-160x48.png`, `-56x28`, `-81x22`).
- Arcade at 160×48: the HUD centered, 2-row score digits, a ×N badge, the song column level with it, judgements centered (`r3-arcade-160x48.png`).
- Tests: "Now Playing H4 / review", and the three "review" tests in `test/r3-ui.test.ts`; each fails on cb88a3d.

## Not covered / known

- Live-YouTube tests (`tui.test`, `faults` A16, `dj`) fail signed out on YouTube's bot check here; they are environmental (backlog #48).
- `tui-offline` r2 "toast covers neither a border…" failed once in a combined run and passed 3/3 alone (backlog #47).
- No capture for the Free status bar, the signed-out library and badge, or the DJ row (the demo is Premium and signed in); their tests check the cells and colors.
