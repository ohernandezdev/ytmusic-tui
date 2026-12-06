# Backlog

Low-severity findings from the QA rounds, and known limits. Nothing here blocks a release.

| # | From | What | Notes |
|---|---|---|---|
| 1 | build | Sixel and iTerm2 inline images | The renderer (tui) has no path for them; covers fall back to sextants (DESIGN-ISSUES #12). |
| 2 | build | "Añadir a playlist (P)" in the song menu is disabled | No playlist-edit RPC yet. |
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
| 16 | R1 first run F15 | Audio fault: the playing row's indicator still animates | The fault freezes it. |
| 17 | R1 first run F17 | The mpv-missing help shows literal backticks and assumes apt | Per-OS hint without markup. |
| 18 | R1 first run F18 | After R restarts a dead daemon the queue is gone; the toast lingers up to 6 s | Persist the queue in state.json; clear the toast on reconnect. |
| 19 | R1 first run F20 | With `?` open the hint bar still shows the player's hints | `Esc Cerrar` while an overlay is open. |
| 20 | R1 flows L1 | ES panel toasts with the wrong gender ("Cola oculto") | Per-panel strings. |
| 21 | R1 flows L2 | Undo toast "↶ ✓ Cola restaurada": two glyphs | §6.13 says "✓ Cola restaurada". |
| 22 | R1 flows L3 | Shift+↑↓ (move) gives no toast | |
| 23 | R1 flows L7 | `ytm view queue` with no open player prints `{"delivered": 0}` and exits 0 | "No open player · run ytm", exit 1. |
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
