# Backlog

Low-severity findings from the QA rounds, and known limits. Nothing here blocks a release.

| # | From | What | Notes |
|---|---|---|---|
| 1 | build | Sixel and iTerm2 inline images | The renderer (tui) has no path for them; covers fall back to sextants (DESIGN-ISSUES #12). |
| 2 | build | "Añadir a playlist (P)" in the song menu is disabled | Fixed in QA r3 (flows H2): P and the menu item open the + picker. |
| 3 | build | No-vocals moods can still be mostly vocal | When the owner's taste has few instrumental versions, the queue fills with the calmest vocal songs (energy cap holds). |
| 4 | R1 visual L1 | List row spacing: the artist runs into the heart; 1 col between thumb and title | §6.6 column widths. |
| 5 | R1 visual L2 | §3.2's default-value column doesn't match its formulas | DESIGN-ISSUES #7 covers on-accent; the rest is the doc's table. |
| 6 | R1 visual L3 | Theme panel draws the ratios in `disabled` and only 3 of the 5 rules | Caption rows in `text-3`, all rules (now 7 with text-2/3 on raise). |
| 7 | R1 visual L4 | Laptop rail: inactive items have no 5×3 box | §6.5. |
| 8 | R1 visual L5 | Status bar "— kbps" with nothing playing | Hide kbps with no track. |
| 9 | R1 visual L6 | A blank first row inside Now Playing (§2: 0 rows top padding) | Kept as breathing room above the cover; doc or remove. |
| 10 | R1 visual L7 | Frame titles without their §5 icon (visualizer overlay/fullscreen, Ventanas, EQ) | |
| 11 | R1 visual L8, R1 Now Playing #22 | Espectro bars don't span the whole width (fullscreen uses 96 of 156 columns) | Distribute bands over the width. |
| 12 | R1 visual L9, R1 first run F16 | Idle Micro: `■` (not in §7) and `0:00 ━━━` with nothing playing | `▶` disabled, no time/bar. Mini now shows `▶`. |
| 13 | R1 visual L11 | Compact track row "Active" lacks ▶, accent number and ▂▅▃ | Gallery sample. |
| 14 | R1 visual L12 | Gallery samples: ES agent tag "taste: Bonobo" unlocalized; status sample "v0.1.0" | Gallery only. |
| 15 | R1 first run F14 | While Home loads, "Home failed" flashes | Show `Cargando…` until the first answer. |
| 16 | R1 first run F15 | Audio fault: the playing row's indicator still animates | Fixed in QA r3 (visual M7; also r3 first run L2). |
| 17 | R1 first run F17 | The mpv-missing help shows literal backticks and assumes apt | Per-OS hint without markup. |
| 18 | R1 first run F18, R3 first run L11 | After R restarts a dead daemon the queue is gone; the toast lingers up to 6 s | Persist the queue in state.json; clear the toast on reconnect. R3: the orphaned mpv is stopped now (H1), the queue is still lost. |
| 19 | R1 first run F20 | With `?` open the hint bar still shows the player's hints | `Esc Cerrar` while an overlay is open. |
| 20 | R1 flows L1 | ES panel toasts with the wrong gender ("Cola oculto") | Fixed in QA r3 (flows L2): per-panel strings. |
| 21 | R1 flows L2 | Undo toast "↶ ✓ Cola restaurada": two glyphs | Fixed in QA r3 (flows L15, Now Playing L3). |
| 22 | R1 flows L3 | Shift+↑↓ (move) gives no toast | |
| 23 | R1 flows L7 | `ytm view queue` with no open player prints `{"delivered": 0}` and exits 0 | Fixed in QA r3 (first run M13). |
| 24 | R1 flows L8 | One thumbnail never loads (empty outline) | PLAUSIBLE, single URL. |
| 25 | R1 flows L9 | Right click on the Now Playing title/artist opens nothing | Only ⋯ does. |
| 26 | R1 Now Playing #19 | Agent mood names not translated or sentence-cased (free-form moods) | Known moods are; free text stays as the agent wrote it. |
| 27 | R1 Now Playing #20 | After `celebrate` the DJ row keeps saying celebrate | Clear the mood when its songs are gone. |
| 28 | R1 Now Playing #21 | Espectro leaves frozen `▁` stubs after the pause release | Draw nothing below 1/8. |
| 29 | R1 Now Playing #23 | Terrain at 160×48 reads as a solid mound of dots | Fewer depth lines or thinner near lines at large sizes. |
| 30 | R1 motion L1 | Osciloscopio and Ondas push 0.2–0.5 MB/s to the terminal | Braille diffs are large; lower their fps when unfocused (done) or cache cells. |
| 31 | R1 motion L3 | Below 12 columns ytm draws nothing but still wakes every second | |
| 32 | R1 motion L4 | Double frames 1–2 ms apart | Coalesce redraw requests. |
| 33 | R1 motion L6 | BENCHMARK compares different start points | ytm's clock starts at the play RPC, Chrome's at page load. |
| 34 | R1 queue flash | A queued row flashing (600 ms) puts text-3 at 3.7:1 for that moment | Transient; the rows at rest pass 4.5:1 on panel and raise. |
| 35 | R3 flows L3 | `A` then `N` on the same song queues it twice; the row keeps `Q2` while the toast says `#3` | `N` on an already queued song moves it instead of adding a copy. |
| 36 | R3 flows L7 | An agent that turned DJ off can't turn it on again, even with userAsked (`dj-off` is checked first), while the tool text lists the DJ switch under userAsked | Allow `dj on` with userAsked, or say "only the user turns DJ back on (D)" in the error and the description. |
| 37 | R3 flows L8 | MCP tools carry no annotations | `readOnlyHint` for the read class, `destructiveHint` for queue clear and stop, from the policy class. |
| 38 | R3 first run L8 | `ytm login --browser safari` on Linux: "unsupported platform: linux"; an unknown browser dumps yt-dlp's usage | List each platform's browsers in help; check the name before yt-dlp. |
| 39 | R3 first run L9 | Signed out, `ytm like` ends with a raw `{"error":"signed-out"}`; `ytm library` says "You must be signed in…" without `ytm login` | One sentence with the command. |
| 40 | R3 first run L12 | Signed-in `ytm doctor` takes ~12 s with no output until the end | Print each check as it finishes. |
| 41 | R3 first run L13 | `ytm` with stdout not a terminal writes the full-screen UI's escape codes into the pipe | "ytm needs a terminal; try ytm now / ytm play", exit 1. |
| 42 | R3 Now Playing L5 | Arcade keeps one best per song whatever the difficulty (an Easy run replaces a Hard best); `ytm arcade scores` prints max combo as "×24" | Key bests by id + difficulty; print "combo 24". |
| 43 | R3 Now Playing L6 | `ytm arcade keys 1234` is accepted: 1–3 then stop changing the difficulty while the HUD still says they do | Refuse the keys Arcade itself uses (1 2 3, Esc, Space). |
| 44 | R3 Now Playing L13 | `ytm_arcade` says "[settings: needs userAsked]" but always refuses agents; SKILL lists `ytm_dj` under userAsked though an agent can't turn DJ on | Per-action wording in the MCP description and the SKILL table. ("Mood coding: 1 tracks" fixed in r3.) |
| 45 | R3 Now Playing L14 | `ytm arcade calibrate` can save "+0 ms" from taps all > 300 ms off the click | Count only taps within ±300 ms. PLAUSIBLE (by code). |
| 46 | R3 Now Playing L15 | An agent's "play next" of a song already further down (autoplay) leaves the duplicate | Move the existing row instead of adding a copy. |
| 47 | R3 motion L3 | Flaky under load: images-perf (paused frames, 160×48 p95), tui-offline r2 NP M4/M6 toasts, tui.test frame p95, memory.test's ffmpeg burst | Wait on state, not time; frame budgets in CPU time (the test-split branch does this); a fixed decoder-burst allowance. |
| 48 | R3 live tests | Signed out (every test since r3: test/guard.ts), YouTube answers some stream requests with its bot check, so the live play / analysis / mood-quality tests fail when it does | The recorded suite (npm test replaying fixtures, npm run test:live for the real E2E) replaces them. |
| 49 | R3 flows L4 | Artist/album page pills (Reproducir · Aleatorio · Radio) can't be reached by keyboard; the page's hint bar lacks `H` | Make the pill row a focus stop above the list; `H Aleatorio` in song-list hints on pages. |
| 50 | R3 flows L10 | Reopening search with `/` shows the empty field over the previous results | Clear the results when the field empties, or show the first-run shelf. |
| 51 | R3 flows L11 | `Shift+↑/↓` (move) gives no feedback (same as #22) | `↕ {title} · posición {n}` toast. |
| 52 | R3 first run L1 | The fault keycap label `Reintentar` is warn for error faults (mpv, audio, daemon) | The label in the fault's color. |
| 53 | R3 first run L3, R1 F17 | fault.mpv help shows literal backticks (see #17) | No markup; the command as a keycap or code style. |
| 54 | R3 first run L4 | Offline: the status bar's network icon stays accent beside "● Sin conexión" | warn (or hidden) while offline. |
| 55 | R3 first run L5 | First run: closing `?` with Esc leaves the search field unfocused | Restore the previous focus on close. |
| 56 | R3 first run L6, visual L1, Now Playing L8 | Mini's up-next rows: the heart touches the truncated title/artist (§17 safe cell) | Title column one cell narrower. |
| 57 | R3 first run L7 | 20×1: `?` shows only "? Teclas", no keys | In Micro, `?` shows one scrolling line of keycaps. |
| 58 | R3 first run L14 | Mobile placeholder truncates to "…artists · /…" | Drop the "· / para buscar" suffix when it doesn't fit whole. |
| 59 | R3 first run L15 | Desktop's "Cola (0)" tab shows Home's shelf under the `# Título Artista Duración` header instead of the empty-queue line (§11.5) | The shelf without the queue's header, or the empty line. |
| 60 | R3 visual L2, Now Playing L12 | Laptop rail: each icon on a panel-colored tile over the rail's bg | Paint the slots with the rail's bg. |
| 61 | R3 visual L3 | Mini transport one column off-center (11 left / 13 right at 40×10) | Center on the inner width with ❚❚ as 2 cells. |
| 62 | R3 visual L4 | Library › Playlists: two rules in a row under the tab strip | Drop the second when there's no column header. |
| 63 | R3 visual L5 | Settings background swatches invisible (Medianoche = the panel; the others ≈ 1.1:1) | A 1-cell text-3 outline around each swatch. |
| 64 | R3 visual L8 | `images off`: a playing song's cover is the same empty outline as "nothing playing" | The ◉ album glyph centered in the outline. |
| 65 | R3 visual L9 | EN visualizer tabs: "Oscilloscope" ends 1 column from the frame (§2: 2) | Tighter gaps in EN (the ‹ › strip may already cover it). |
| 66 | R3 Now Playing L2 | Sidebar DJ queued row "◆ Focus · después" drops "DJ ·" when narrow | §6.13's short form; or fit "◆ DJ · Focus" first. |
| 67 | R3 Now Playing L4 | Arcade at 96×30: "3 Difícil" clipped, the paused/hint lines truncated though the right column has room | Wrap them in the right column. |
| 68 | R3 Now Playing L9 | DJ on/off from the CLI or MCP shows no toast in the open player (only `D` does) | A dj-changed event the TUI toasts. |
| 69 | R3 Now Playing L10 | `U` still undoes an agent mood 6.2 s after its toast (§6.13: 5 s) | Expire the agent undo with the toast. |
| 70 | R3 Now Playing L11 | The README never mentions Arcade (`J`, `ytm arcade`, calibrate/keys/scores) | A README section. |
| 71 | R3 motion L1 | The focused search field's caret redraws at 2 Hz while idle, also where no field is drawn (Mini, Micro) | A solid caret, or no blink while idle; never wake for a field off screen. |
| 72 | R3 motion L2 | Mobile's progress image is sent uncompressed (~213 kB a knob step) | Send it with o=z as the surfaces are, or draw the 1-row bar in cells. |
| 73 | R3 motion M10 (code part) | The next song's URL is prefetched only once the playhead passes 10 s or at URL time: a skip in the first seconds waits ~6 s signed out | Prefetch as soon as the autoplay/radio queue lands. |
