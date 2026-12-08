# Known bugs before the final blind QA round

Every bug from QA round 2 (core flows, Now Playing/DJ), the twittero queue bug, the agents' read
tool, the CLI-for-agents list and the two the publish worker found, checked against current main
first. Each fix has a test that fails without it (checked by reverting the fix); tests are offline
where possible (`YTM_OFFLINE=1`, test/offline.ts: the demo account with an offline catalog and a
local audio file, so no test anchors on live YouTube content).

## Bugs

| Bug | Still reproduced on main? | Fix | Commit | Test |
|---|---|---|---|---|
| Core H1 · hiding a panel leaves the focus on it | Yes (Alt+E with the queue focused: focus stayed `list`) | The focus goes to the player when its panel hides or a size doesn't draw it | 3385da2 | test/tui-offline.test.ts "QA r2 H1" |
| Core H2 · Mobile can't reach the queue | Yes (Tab → `focus=list`, screen unchanged; Alt+E toasted "Cola visible") | Tab, `]`, Alt+E show the queue in place of the player, Esc back; Windows menu's Cola works; a panel a size can't draw toasts "{name}: no cabe a este tamaño" | 3385da2 | "QA r2 H2" |
| Core H3 · CLI/MCP can't play or shuffle the user's playlists or list the library | Yes (`ytm library` unknown, no MCP tool) | `ytm library [playlists\|likes\|playlist <id\|name>] --offset --limit`, MCP `ytm_library`; `shuffle-play` / `play --playlist` take a name | 3d21070 | test/agent-offline.test.ts "library", "QA r2 H3" |
| Core M1 · radio from a queued song plays it twice | Yes (by code and test) | A pick that starts playing leaves the queue | 67a730f | test/queue-offline.test.ts "M1" |
| Core M2 · jumping to a row drops your picks above it | Yes | Skipped picks play right after the jumped-to row | 67a730f | queue-offline "M2" |
| Core M3 · toasts cover the hint bar's keycaps, ? Ayuda, the clock | Yes (drawn on the hint frame's bottom border at 160×48; over row 0's border in Tablet/Mobile) | Desktop/Laptop: last content row above the hint frame; others: the status bar left of its rate/clock/? Ayuda | 3385da2 | tui-offline "core M3 / Now Playing M5" (5 sizes) |
| Core M4 · artist/album pages have no frame title | Yes | Frame titled `◉ {album}` / `{artist}` (§16 #2) | 4b36372 | tui-offline "QA r2 M4" |
| Core M5 · "Ir al artista/álbum" has no CLI/MCP twin that opens the page | Yes | `ytm artist … --show`, `ytm album … --show`, MCP `show: true` (agents need userAsked) | 374ffad | tui-offline "QA r2 M5" |
| Core M6 · clicking the second artist opens the first | Yes | The click opens the artist under it (band names kept whole) | 4b36372 | tui-offline "QA r2 M6", taste-artists "artistAt" |
| Core M7 · EQ: player's hints, no band labels, presets cut | Yes | Hints `← → Banda · ↑ ↓ ±1 dB · Esc Salir` (Esc leaves the EQ), labels `Pre 31 … 16k`, presets keep the active one in view | 4b36372 | tui-offline "QA r2 M7" |
| Core M8 · keys overlay truncates descriptions | Yes ("Reproducir a continua…", "Página arriba /…") | Per-group keycap width; long descriptions wrap to a second row | 4b36372 | tui-offline "QA r2 M8" |
| NP H1 · taste splits "Earth, Wind & Fire" | Yes (`artistsOf` split on `,` and `&`) | Names YouTube gives as one artist (runs) and well-known ones stay whole | 0e3618b | test/taste-artists.test.ts |
| NP M1 · a failed agent call uses the 10-min slot | Yes | The rate clock starts after the change happened | e0b53f7 | agent-offline "M1" |
| NP M2 · DJ on / volume / theme lock the agent out | Yes | Only changing the music locks agents; DJ on clears the lock | e0b53f7 | agent-offline "M2" |
| NP M3 · `ytm_set_mood` without a reason accepted | Yes | `reason-required` for moods too | e0b53f7 | agent-offline "M3" |
| NP M4 · every refusal says "elegiste tú" | Yes | Per error: "ya cambió hace poco", "quiso {cambiar lo que suena…} · no se lo pediste", "no dijo por qué" | 6a79b89 | tui-offline "Now Playing M4" |
| NP M5 · toasts over ? Ayuda / clock | Yes (same as core M3) | See core M3 | 3385da2 | tui-offline "core M3 / Now Playing M5" |
| NP M6 · the mood's reason disappears after the toast | Yes | `“{reason}”` in text-3 under the DJ row (sidebar, Tablet/Mobile Explorar) | 6a79b89 | tui-offline "Now Playing M6" |
| NP M7 · energy cap lets unmeasured tracks through | Skipped: fixed by the tests worker in 99e6a4a | — | 99e6a4a | test/dj.test.ts (theirs) |
| NP M8 · "who picked it" wrong after an agent mood | Yes | `source` follows the playing song's `by` (status and history) | e0b53f7 | agent-offline "M8" (test/daemon.test.ts updated: the mood is the agent's, the playing song the user's) |
| NP M9 · covers stretched ~10 % wide | Yes (24×11 art in a 26×13 cover) | The art is 2 cols a row, centered in the outline | ff2e17a | test/cover-square.test.ts |
| NP M10 · an agent mood takes 27–41 s with nothing on screen | Yes | "◆ El agente prepara {mood}…" (warn) and the sidebar spinner at once, until it lands or fails. Not done: answering the agent before the mood is built (the MCP call still waits, within the 45 s budget of 1588c2d) | 6a79b89 | tui-offline "Now Playing M10" |
| Twittero · asked-for adds land C, B, A with index 1 each | Yes (reproduced: three adds → `[1,1,1]`) | An add the user asked for is a pick like their own; CLI/MCP queue results return `index` = position (QA r2 L10 too) | ff4142e | agent-offline "twittero" |
| Agent read tool · no way to list likes or a playlist's songs | Yes | `ytm library` / `ytm_library` (read, paged, works with DJ off); registry parity and SKILL.md updated | 3d21070 | agent-offline "library", test/actions.test.ts parity |
| CLI · `ytm play --help` unknown option | No longer reproduces (ac2d241): prints the command's usage in 0.05 s | — | ac2d241 | — |
| CLI · `ytm help play` hangs 30–60 s | No longer reproduces (ac2d241): 0.05 s, no daemon | — | ac2d241 | — |
| CLI · usage text omits real flags | Yes (26 commands, flags and view/panel names missing) | `ytm --help` names every registry command and flag, and `--agent`, `--user-asked`, `--reason` | 374ffad | test/cli-usage.test.ts (reads it against the registry) |
| CLI · doctor without a TTY should say agent mode | No longer reproduces: `ok terminal no terminal (agent mode)` with stdin from /dev/null | — | ac2d241 | — |
| New · a fresh player's first q goes into the search | Yes (fresh offline daemon: q → value "q") | With the field empty q opens the quit menu; a letter after it goes back to the search ("queen") | ecb5965 | test/first-run-offline.test.ts |
| New · signed-out `ytm mood` "found nothing" | Yes (fresh signed-out daemon: 1st call failed, later calls played one 2-h mix and "refine failed: no tracks") | Cause: 99e6a4a's cold pick waited 2.5 s for 4 measurements that need yt-dlp signed out (~3 s), and with no taste the resolution had no candidates. First fit within 8 s; no taste → the mood's own searches; mixes > 15 min skipped. Live check signed out: first song in 3.9 s, 9 queued | cf13f96 | test/moods-signed-out.test.ts |

## Screenshots

Ghostty captures (`npm run shots:ghostty -- docs/qa-round/known-bugs kb-…`, the `kb-*` shots in
scripts/shots-ghostty.ts), in [`docs/qa-round/known-bugs/`](https://github.com/ohernandezdev/ytmusic-tui/tree/qa-assets/docs/qa-round/known-bugs) (branch `qa-assets`):

| Capture | Shows | Bugs |
|---|---|---|
| ![](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/known-bugs/kb-eq-160x48.png) `kb-eq-160x48.png` | The EQ's band labels (Pre 31 … 16k), the active preset (Dance) in view; the toast "Ecualizador visible" on the last row above the hint bar | core M7, core M3 |
| ![](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/known-bugs/kb-album-page-160x48.png) `kb-album-page-160x48.png` | `ytm album … --show` opened the page in the player; the frame titled `◉ Random Access Memories` | core M5, M4 |
| ![](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/known-bugs/kb-artist-page-160x48.png) `kb-artist-page-160x48.png` | `ytm artist "Daft Punk" --show`; the frame titled `Daft Punk` | core M5, M4 |
| ![](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/known-bugs/kb-mobile-queue-56x28.png) `kb-mobile-queue-56x28.png` | Mobile shows the queue (Alt+E / `ytm panel queue on`); the toast on the status bar, the clock kept | core H2, M3 |
| ![](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/known-bugs/kb-toast-128x40.png) `kb-toast-128x40.png` | Laptop without a hint bar: the toast left of the rate, clock and `? Ayuda`; the EQ's labels at Laptop size | core M3, NP M5, M7 |
| ![](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/known-bugs/kb-toast-96x30.png) `kb-toast-96x30.png` | Tablet: "Barra lateral: no cabe a este tamaño" (never "visible"), left of the clock and `? Ayuda` | core H2, M3, NP M5 |
| ![](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/known-bugs/kb-toast-56x28.png) `kb-toast-56x28.png` | Mobile: the toast truncated, the clock whole | core M3, NP M5 |
| ![](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/known-bugs/kb-keys-160x48.png) `kb-keys-160x48.png` | The keys overlay: per-group keycap columns, long descriptions on a second row ("Reproducir a / continuación", "Página arriba / abajo", "Escribe para / buscar"), no "…" | core M8 |
| ![](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/known-bugs/kb-agent-refused-160x48.png) `kb-agent-refused-160x48.png` | `ytm next --agent`: "◆ El agente quiso cambiar lo que suena · no se lo pediste" above the hint bar | NP M4, M5 |
| ![](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/known-bugs/kb-mood-reason-160x48.png) `kb-mood-reason-160x48.png` | An agent's Workout mood: `“a long refacto…”` under the DJ row after the toast; Earth, Wind & Fire whole in the queue | NP M6, H1 |
| ![](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/known-bugs/kb-cover-ptyxis-96x30.png) `kb-cover-ptyxis-96x30.png` | Ptyxis (VTE, cell images): the cover's art square inside its outline | NP M9 |

Not captured (no state the CLI can reach, covered by the tests): the EQ's focused hints (tui-offline
"M7"), the second-artist click (M6), "◆ El agente prepara {mood}…" (NP M10, shown for the mood's
build time), the first-run quit menu.

## Not done / notes

- Lows from both reports were out of scope, except L8 (usage text) and L10 (index = position), which
  the CLI-for-agents and twittero items covered.
- NP M10: the player now shows the mood being built; the MCP call itself still waits for the
  whole mood (returning early would change the tool's contract).
- My working branch `ohernandezdev/ytm-known-bugs` was force-pushed after rebases (never main).
- The shots harness ran CLI commands with `spawnSync` while the local audio server lives in the same
  process, so an agent's mood in a shot could never measure a song ("No se pudo preparar"): a
  shot's `live` commands now run without blocking it.
