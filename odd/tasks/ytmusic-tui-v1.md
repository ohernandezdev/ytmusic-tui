# ytmusic-tui v1

## Goal

`ytm`: a YouTube Music client for the terminal, built on `tui` (npm, vercel-labs/tui). It signs in to the owner's account with cookies from Chrome, shows Home, Search, Library and Queue, and plays audio through `mpv`, with a queue, play/pause, next/prev, seek, volume and a progress bar.

## Verified facts (2026-12-06, this machine)

- Node v26.13.1; `tui` 0.2.1 runs with `node app.ts` (Node 24 or later).
- `youtubei.js` 18.3.0: `Innertube.create({ cookie })`, `yt.music.search(q, { type: "song" })` works signed out (returned `Rgrt_8mXrK8` "Get Lucky (Radio Edit …)" 4:09). The music client has `getHomeFeed`, `getLibrary`, `getPlaylist`, `getAlbum`, `getArtist`, `getUpNext(id, automix)`, `getLyrics`, `getSearchSuggestions`.
- `yt-dlp` 2026.11.23 at `~/.local/bin/yt-dlp`: `-f bestaudio` gives format 251 (webm/opus ~134 kbps). Without a JS runtime it warns that formats may be missing: pass `--js-runtimes node`.
- Chrome profile at `~/.config/google-chrome`. Session is Wayland.
- `mpv` and `clang` are NOT installed yet (the owner was asked to run `sudo apt install -y mpv clang`). No sudo is available to agents.

## Scope

In: the TUI, cookie login, Home, Search, Library (playlists), playlist view, Queue, mpv playback, persisted volume, README, real E2E tests.
Out (v1): lyrics view, album art, liking/editing playlists, downloads, OAuth, Windows/macOS.

## Stack

- TypeScript, ES modules (`"type": "module"`), `strict: true`, run with `node src/main.ts`. `bin` entry `ytm`.
- `tui` for UI, `youtubei.js` for data, `mpv` (spawned once, controlled over its JSON IPC Unix socket) for playback, `yt-dlp` used by mpv's ytdl hook and by `ytm login`.
- npm. No other UI or state framework.

## CLI

| Command | Behaviour |
|---|---|
| `ytm` | Open the TUI. |
| `ytm login [--browser chrome]` | Export cookies from the browser (default `chrome`) and verify the session. |
| `ytm logout` | Delete the saved cookies. Prints `Signed out.` |
| `ytm doctor` | Check `node`, `mpv`, `yt-dlp`, cookies; one line each: `ok  mpv 0.x` or `missing  mpv — install: sudo apt install mpv`. Exit 1 if any is missing. |

Config dir: `${XDG_CONFIG_HOME:-~/.config}/ytm/`. Files: `cookies.txt` (Netscape format, mode 0600), `state.json` (`{ "volume": 80 }`).

### Login

1. Run `yt-dlp --cookies-from-browser <browser> --cookies <tmpfile> --skip-download --simulate --js-runtimes node https://music.youtube.com/` (yt-dlp handles Chrome's keyring decryption).
2. yt-dlp writes every browser cookie: keep ONLY lines whose domain ends in `youtube.com` or `google.com`; write them to `cookies.txt` with mode 0600; delete the tmp file.
3. Build the `Cookie` header from the `youtube.com` cookies and create `Innertube` with it. Verify signed in (account info or `getLibrary` succeeds).
4. Print `Signed in as <account name>.` or `Not signed in: open music.youtube.com in Chrome, sign in, and run ytm login again.` (exit 1).
- Never print, log or commit cookie values. `.gitignore` covers `cookies.txt`.

## Layout (minimum 80×24)

```
 ytm   Home   Search   Library   Queue                       Omar Hernández
──────────────────────────────────────────────────────────────────────────────
 <main area: the active tab>
──────────────────────────────────────────────────────────────────────────────
 ▶ Get Lucky (Radio Edit) · Daft Punk                                Vol 80%
 1:23 ━━━━━━━━━━━━━━━━━━━━━━━━━──────────────────────────────────────── 4:09
 space play/pause  n next  p prev  ←/→ seek  +/- vol  / search  q quit
```

- Row 0: ` ytm ` in accent bold, then the tabs; the active tab in text color bold with an accent underline or `▸` marker, the others muted. Right-aligned: account name, or `Signed out` in muted.
- Rows 1 and h-5: `─` separators in border color.
- Bottom 3 rows: the player. Line 1: `▶` when playing, `⏸` when paused, `■` when idle; `Title · Artists`, truncated with `…` with `widthOf`/`truncate`; right-aligned `Vol NN%`. Line 2: elapsed `m:ss`, bar filling the width, duration `m:ss` (`h:mm:ss` from 1 h); while loading, show `Loading…` in muted instead of the bar. Line 3: the key hints, in muted.
- If idle with an empty queue, line 1 reads `Nothing playing` in muted and line 2 is empty.
- Below 80×24: clear and draw centered `Terminal too small: need 80×24, have W×H`.

### Colors (hex)

| Token | Hex |
|---|---|
| accent (brand, progress filled, playing marker) | `#FF0033` |
| text | `#F1F1F1` |
| muted | `#AAAAAA` |
| border, progress empty | `#3F3F3F` |
| selection background | `#2A2A2A` with text `#FFFFFF` |
| error | `#FF5C5C` |
| success | `#2BA640` |

Do not paint the global background (use the terminal's). If `tui`'s theme API cannot take hex, map these to its closest truecolor style and say so in the report.

## Tabs

1. **Home**: `getHomeFeed()` sections; each section title in muted bold, then its items as `Title · Subtitle`. Enter on a song plays it (queue = song + `getUpNext(id, true)`); on a playlist/album opens it in the playlist view.
2. **Search**: an `Input` at the top, placeholder `Search songs, albums, artists`. Enter runs `search(q, { type: "song" })`; results in a `Table` with columns `Title` (flex), `Artist` (30%), `Album` (25%), `Time` (6, right-aligned). Enter plays the song now (queue as in Home); `a` appends it to the queue and flashes `Added to queue` for 1.5 s in success color on player line 1. While loading: `Searching…`. No results: `No results for "<q>"`.
3. **Library**: signed in: `getLibrary()` playlists as `Name · N songs`; Enter opens the playlist view. Signed out: centered `Sign in to see your library: run ytm login`.
4. **Queue**: table with `#`, `Title`, `Artist`, `Time`; the current row marked `▶` in accent. Enter jumps to that track; `d` removes the row (removing the current one plays the next).

**Playlist view** (inside Home or Library): header `<Name> · <N> songs` and a table like Search's. Enter plays the playlist starting at that row (queue = the playlist from there); `a` appends the row; `Esc` or `Backspace` returns to the list.

Errors (network, unavailable video) show for 4 s on player line 1 in error color as `Error: <short message>`; an unplayable track is skipped.

## Keys

| Key | Action |
|---|---|
| `1` `2` `3` `4`, `Tab` / `Shift+Tab` | Switch tab |
| `/` | Go to Search and focus the input |
| `space` | Play/pause (types a space when the input is focused) |
| `n` / `p` | Next / previous (`p` after 3 s into a track restarts it) |
| `←` / `→` | Seek −5 s / +5 s (when the input is not focused) |
| `+` / `-` | Volume ±5, clamped 0–100, saved to `state.json` |
| `Enter`, `a`, `d`, `Esc` | As in Tabs |
| `q`, `Ctrl+C` | Quit: stop mpv, remove its socket, restore the terminal |

## Playback

- Spawn one `mpv --idle=yes --no-video --no-terminal --input-ipc-server=$XDG_RUNTIME_DIR/ytm-<pid>.sock --volume=<v> --ytdl-format=bestaudio --script-opts=ytdl_hook-ytdl_path=<yt-dlp path> --ytdl-raw-options=cookies=<cookies.txt>,js-runtimes=node` (skip the cookies option when signed out).
- `loadfile https://music.youtube.com/watch?v=<id>`; `observe_property` `time-pos`, `duration`, `pause`, `idle-active`; on `end-file` with reason `eof`, play the next queue entry; at the end of the queue, go idle.
- If mpv is missing, the TUI still opens and player line 1 says `mpv not found: sudo apt install mpv` in error color.
- Targets: first frame < 300 ms after launch; audio < 5 s after Enter on a search result; the UI never blocks while loading (all network calls async with loading states).
- `YTM_VOLUME` env overrides the start volume (tests use `0`).

## Tasks

1. Scaffold: `package.json`, `tsconfig.json` (strict), `.gitignore` (`node_modules`, `cookies.txt`, `*.sock`), `src/` modules: `main.ts` (CLI), `app.ts` (view/state), `ytmusic.ts` (youtubei.js wrapper), `player.ts` (mpv IPC), `auth.ts` (login/cookies), `config.ts`.
2. `ytm doctor`, `ytm login`, `ytm logout`.
3. Layout, colors, tabs, player bar, size guard.
4. Search + play through mpv; queue, next/prev, seek, volume.
5. Home, Library, playlist view, Queue tab.
6. Real E2E tests (below), README (deps, install, usage, keys).
7. Try `npx scriptc build src/main.ts -o ytm` if clang exists; report the result, not required for done.

## Evidence (done means)

Real tests, no mocks, with `node --test` and `tui`'s `createTestApp`, against real YouTube Music and real mpv (`YTM_VOLUME=0`):

1. Search "Daft Punk Get Lucky" → a row whose title contains `Get Lucky` within 10 s.
2. Enter on it → mpv `time-pos` > 1 s within 10 s; the screen shows `▶` and the title on player line 1.
3. `space` → mpv `pause` is true and the screen shows `⏸`; `space` again → playing.
4. `n` → a different video id is playing within 10 s.
5. `+` from 0 → `Vol 5%` and mpv `volume` 5.
6. Resize the test terminal to 60×20 → the size message.
7. Signed in (after `ytm login` with the owner's Chrome cookies): Library shows ≥ 1 playlist; opening one shows ≥ 1 track. Skip with a clear message only if Chrome has no YouTube session, and report it.
8. `ytm doctor` exits 0.
9. `tsc --noEmit` clean.

Report: test output, a text dump of the screen for Search, Library and Queue, measured times (first frame, Enter→audio), and anything in this spec that `tui` could not do as written.

## Status (2026-12-06, worker)

Built and pushed to main. `npm test`: 16/16 pass (real YouTube Music, mpv, daemon, MCP; volume 0).

### Evidence results

| # | Result |
|---|---|
| 1 | Search → Get Lucky row; results on screen 0.5–0.7 s after Enter |
| 2 | Enter → mpv time-pos > 1 s (2.6 s to audio, URL still resolving); `▶ Get Lucky…` on the player line |
| 3 | space → mpv pause true and `❚❚`; again → playing |
| 4 | n → different video id playing (2.45 s without prefetch) |
| 5 | `+` from 0 → `5%` on screen and mpv volume 5 |
| 6 | 60×20 → `Terminal too small` / `need 80×24 · have 60×20` |
| 7 | Signed in (the owner's account): Library 9 playlists; a playlist shows its tracks |
| 8 | `ytm doctor` exits 0 |
| 9 | `tsc --noEmit` clean |
| 10 | 31 PNGs in `docs/screens/` (xterm.js 6 under chrome-headless-shell, truecolor, half blocks) |
| 11/13 | 160×48 while playing: 60–62 fps in every mode; view p95 0.09–0.97 ms (fullscreen Plasma worst); UI CPU 1.2–8.4 %, daemon 0.6–0.8 %; FFT 0.07 ms; idle and paused: 0 frames, ≤ 0.05 % CPU; first frame 210 ms (node), 3 ms (native); key → frame written p95 15 ms |
| 12 | Bars/Scope/Plasma × Album/Synthwave × fullscreen/Now Playing in `docs/screens/vis-*` |
| 13 | Enter→audio: 257 ms with the URL prefetched, 2.7 s cold; n→audio with the 50 % prefetch: 194 ms |
| 14 | ≥ 2 beats and non-zero bands in 3 s (5–6 beats, max band 0.83); paused → no frames for 1 s |
| 15 | play → status playing; agent mood → 12 tracks, current unchanged; rate-limited; user-picked after a manual next (lock clock moved with the test-only `debug.advance`) |
| 16 | MCP: 8 tools listed; `ytm_now_playing` and `ytm_set_mood` called |
| 17 | `ytm agent install` from a checkout: skill symlink exists; `claude mcp list` → `ytm ✔ Connected` |
| 18 | q closes the UI and music keeps playing; Q stops the daemon |

### Known gaps

- Enter→audio cold (row not prefetched yet) is 2.5–3.3 s: yt-dlp's URL resolution alone takes 1.8–3 s. The UI prefetches the first result and the hovered row (150 ms), so Enter after a moment on the row is ~0.25 s.
- `getHomeFeed` in youtubei.js 18.3.0 throws signed in (`MusicGridCarouselShelfView`): Home is parsed directly and that shelf ("Speed dial") is skipped.
- yt-dlp needed `secretstorage` (Chrome keyring) and `yt-dlp-ejs` (JS challenges with cookies), installed into its uv env.

## Next step

Done 2026-12-06: the Classic 2026 reskin (`odd/tasks/skin-classic-2026.md`; report section "Reskin" in `odd/reports/ytmusic-tui-v1.md`). Open: purging the 21 MB `tui-native.ll` from history needs the owner's OK for a force-push.

## UI v1 — priority (supersedes "Layout" and "Colors"; album art moves into scope)

The owner's top priority: it must look beautiful in the terminal. Build exactly this; don't add or polish beyond it. Where `tui` can't do something as written, do the closest thing and list it in the report.

Verified in tui's source: styles take `#rrggbb` for `fg`/`bg`; `runApp({ theme })` takes a Theme (primary, success, destructive, muted, highlight, selected, border, match…); `createImage(rgba, w, h)` + `drawImage(frame, rect, image)` draw real images with the kitty graphics protocol (kitty, Ghostty) and half blocks elsewhere. `ffmpeg` is at /usr/bin/ffmpeg.

### Palette (paint the whole screen; never rely on the terminal's own colors)

| Token | Hex | Use |
|---|---|---|
| bg | `#0E0E10` | whole screen |
| surface | `#16161A` | sidebar, player bar, input box fill |
| surface-2 | `#222228` | hovered row, skeletons |
| border | `#2C2C34` | rules, box borders |
| text | `#EDEDF0` | titles |
| text-2 | `#A0A0AB` | artists, secondary |
| text-3 | `#62626E` | durations, hints, placeholders, empty track |
| accent | `#FF3B5C` default; dynamic (below) | active nav, progress, playing row, focus border, spinner |
| success | `#3DDC97` | toasts like "Added to queue" |
| error | `#FF6B6B` | errors |

Dynamic accent: from the playing track's art (64×64 RGBA), take the most common color among pixels with HSL saturation ≥ 0.35 and lightness 0.25–0.85, then set saturation to max(s, 0.55) and lightness to clamp(l, 0.58, 0.70). No such pixel → default accent. Animate the change over 400 ms with `createTransition` (ease-out), interpolating in RGB.

### Glyphs (single-cell only; no Nerd Font, no emoji)

Active marker `▌`, play `▶`, pause `❚❚`, prev `◀◀`, next `▶▶`, progress filled `━`, knob `●`, empty `─`, box `╭╮╰╯│─`, spinner `⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏` at 80 ms, playing-row indicator cycling `▁▃▅` → `▃▅▁` → `▅▁▃` every 300 ms (only while playing; frozen `▃▃▃` in text-3 when paused). Every string goes through `widthOf`/`truncate`; truncation ends in `…`.

### Layouts

**Wide (≥ 100×30)**: left sidebar 24 cols on surface; main pane on bg; player bar 5 rows on surface across the full width at the bottom; a 1-col `│` border between sidebar and main.

Sidebar, from row 1: `  ♪ ytm` (`♪` accent, `ytm` text bold), blank row, then nav rows `  Home`, `  Search`, `  Library`, `  Queue`, `  Now Playing`. Active row: `▌` in accent at col 0, label text bold, row bg surface-2. Inactive: text-2. At the sidebar's bottom (above the player): account name in text-2 truncated to 20, or `Signed out` in text-3.

**Compact (80–99 cols or 24–29 rows)**: no sidebar; row 0 is a tab bar on surface: ` ♪ ytm ` then the tabs separated by two spaces; active tab text bold with `━` in accent under it on row 1; others text-2. Player bar shrinks to 3 rows (no art).

**Too small (< 80×24)**: bg, centered two lines: `Terminal too small` (text bold) and `need 80×24 · have W×H` (text-3).

### Player bar (wide: 5 rows)

- Col 2–11, rows 0–4: album art 10×5 cells (kitty: the image; else half blocks = 10×10 px). No art yet: a surface-2 box with `♪` centered in text-3.
- Col 14+: row 0 title bold text; row 1 artist text-2 (`Artist · Album`); row 3 the progress line: elapsed (text-3, `m:ss`) · bar · duration (text-3). Bar: filled `━` accent, knob `●` accent at the current position, rest `─` text-3. The knob moves smoothly: interpolate position between mpv `time-pos` updates at 30 fps while playing.
- Right block (last 22 cols): row 1 controls `◀◀   ▶   ▶▶` centered (play shows `❚❚` while playing), `▶`/`❚❚` in accent, others text-2; row 3 volume `vol ` text-3 + 10-cell bar (`━` text-2 filled, `─` text-3 empty) + ` 80%` text-2.
- Idle with empty queue: title row `Nothing playing` text-3, artist row `Press / to search` text-3, no bar.
- Loading a track: the bar is replaced by the spinner + ` Loading…` in text-3.
- Toasts appear right-aligned on the bar's row 0 for 1.5 s (success) or 4 s (error), sliding in from the right over 150 ms with a spring.

Compact (3 rows, no art): row 0 `▶ Title · Artist` + right-aligned volume; row 1 the progress line; row 2 key hints in text-3.

### Lists and tables (Search results, playlists, queue)

- Row height 1. Columns: `#` (4, right-aligned, text-3), Title (flex, text), Artist (28%, text-2), Album (22%, text-2; hidden in compact), Time (6, right-aligned, text-3). Header row in text-3, no bold, then a `─` rule in border.
- Hovered row: bg surface-2, `▌` accent at the row's first column.
- Playing row: the `#` cell shows the playing indicator in accent; the title is accent.
- Scroll: keep 3 rows of context above/below the cursor; a 1-col scrollbar at the right edge (track `│` border, thumb `┃` text-3) only when the list overflows.
- Loading: 8 skeleton rows — bars of `▀▀▀` blocks in surface-2 at widths 60%, 45%, 70%, 50%… of the title column — with the spinner and `Loading…` above them.
- Empty states centered in text-3: Search before typing `Search songs, albums, artists`; no results `No results for "<q>"`; empty queue `Queue is empty · press a on a song to add it`.

### Search

Input box 3 rows, rounded border (`╭╮╰╯`), border color border; focused → accent. Inside: `⌕ ` is NOT allowed (width risk); use `/ ` in text-3 then the text; placeholder `Search songs, albums, artists` in text-3. Suggestions: `getSearchSuggestions` debounced 250 ms, max 6, shown under the input in a box on surface; ↑/↓ moves, Enter picks; Esc closes.

### Home

Shelves: each section title in text bold with a blank row above; under it a row of cards. Card = 18 cols: art 18×9 cells (18×18 px half blocks; kitty: the image), then title (text, 1 line, truncated), then subtitle (text-2, 1 line). 2 cols between cards. ←/→ moves between cards, ↑/↓ between shelves; the focused card's title is accent and an accent `▔` line of 18 cols sits under it. Shelves scroll vertically; the focused shelf scrolls horizontally to keep the card visible.

### Library

Grid of playlist cards, same card as Home, wrapped to the pane width; subtitle `N songs`. Enter opens the playlist view.

### Playlist view

Header 7 rows: art 14×7 cells at left; right of it `PLAYLIST` text-3, the name in text bold, `Owner · N songs · total time` in text-2. Then the track table. Esc/Backspace back.

### Now Playing (`5`, or Enter on the player bar)

Background: vertical gradient from mix(accent, bg, 0.18) at the top row to bg at the bottom row (per row, interpolated in RGB). Left: the art as large as fits in a square of up to 44×22 cells (kitty: the image), 4 cols from the left, vertically centered. Right of it (gap 4): title bold text (up to 2 lines), artist text-2, `Album · Year` text-3, a blank row, a progress line like the player bar's at the full remaining width, the controls row, then `UP NEXT` text-3 and the next 5 queue entries (title text, artist text-2). The player bar stays at the bottom.

### Album art pipeline

- Thumbnail URLs from youtubei.js; request the size you need (Google image URLs take `=w<N>-h<N>`), download once, decode with `ffmpeg -loglevel error -i <file> -vf scale=W:H:flags=lanczos -f rawvideo -pix_fmt rgba -` to RGBA, `createImage`.
- Cache files in `${XDG_CACHE_HOME:-~/.cache}/ytm/art/<sha1(url)>-<W>x<H>.rgba`; in memory LRU of 200 images.
- Decode off the render path; until ready, draw the placeholder (surface-2 box with `♪`).

### Motion and performance

- Animations only where listed (accent transition, toast, knob interpolation, spinner, playing indicator). No other motion.
- Redraw only on state change or while an animation runs; idle CPU < 1%.
- Every frame ≤ 16 ms at 160×48; first frame < 300 ms.

### Visual QA evidence (added to Evidence)

10. PNG screenshots of the real rendered terminal (colors and images visible, not text dumps): Home, Search with results, Library, a playlist, Queue, Now Playing — each at 160×48 and 80×24 — plus the too-small screen. Render the app's ANSI output in xterm.js under Playwright's `chrome-headless-shell` (or an equivalent that renders truecolor and half blocks faithfully) and screenshot it. Close every browser you start; `pgrep -fc chrome-headless-shell` must be 0 at the end (don't touch the owner's normal Chrome).
11. Measured: frame time p95 at 160×48 while playing, idle CPU, first frame.

## Visualizer (supersedes "Album art pipeline" only where they conflict)

Reference prototype (exact math): a local HTML prototype (`vis.html`, not in the repo).

### Audio pipeline (real analysis, no fake animation)

- Per track, run `yt-dlp -f bestaudio -g --js-runtimes node <url>` once (plus cookies when signed in); cache the direct URL in memory for its lifetime.
- Give that direct URL to mpv (`loadfile <direct url>`), which skips mpv's ytdl hook and starts faster.
- In parallel, decode the same URL: `ffmpeg -loglevel error -i <direct url> -ac 1 -ar 22050 -f s16le -` streamed into a growing in-memory Int16Array. Measured here: a 4:08 track decodes in 0.46 s (10.9 MB). Free it when the track leaves the queue window (current, previous, next).
- Clock: the last mpv `time-pos`, plus the time elapsed since that update while playing (frozen when paused). On seek, use the new `time-pos`. Read the PCM window ending at the clock.
- FFT: radix-2, 2048 samples, Hann window, written in TS (no native deps), run once per rendered frame.
- Bands, all log-spaced from 40 Hz to 16 kHz:
  - Width and count: bar width `BW` = 2 cols when the area is ≥ 120 cols, else 1; gap 1; count = min(64, max(16, floor((cols − 1) / (BW + 1)))).
  - Value: the max magnitude in the band, mapped from dB −85…−12 to 0…1, then raised to the power 1.5.
  - Smoothing: rising `v += (x − v) · 0.55`, falling `· 0.12` per frame.
  - Peaks: hold 300 ms, then fall at 0.9 of the full height per second.
- Beat: bass energy is the mean of squared magnitudes from 40 to 150 Hz. A beat fires when it is > 1.45 × the mean of the last 43 frames, > 0.02, and ≥ 250 ms after the previous beat. `beat` jumps to 1 and decays linearly to 0 over 200 ms.
- Energy: the mean of all bands, smoothed `e += (x − e) · 0.2`.

### Modes (`v` cycles; remembered in state.json)

1. **Bars**: each bar is `BW` cols wide, built from full blocks `█` plus a top cell in eighth blocks `▁▂▃▄▅▆▇` for sub-cell height. A cell at height r takes color `palette[60 + 195·r/maxH]`, so bars run dark at the bottom and bright at the top. The peak cap is `▔` in `palette[255]`.
2. **Scope**: a braille oscilloscope (2×4 dots per cell, U+2800 block).
   - Points: 2·cols samples taken evenly across the 2048-sample window, centered vertically.
   - Amplitude: rows · 0.42 · (1.2 + 0.6·beat).
   - Line: consecutive points joined vertically. The current frame uses `palette[255]`; the 6 previous frames are drawn as a trail, frame t in `palette[255 − 30t]` mixed toward bg by t/7.
3. **Plasma**: half blocks `▀` (fg = top pixel, bg = bottom pixel), so the pixel grid is cols × 2·rows.
   - Pattern: `v = sin(x·0.11 + p) + sin(y·0.17 + 1.3p) + sin((x+y)·0.08 + 0.7p) + sin(d·0.16 − 2p)`, where d is the distance to (cols/2, rows) in pixels.
   - Phase: `p += dt · (0.6 + 3.2·energy)`.
   - Color: index `((v+4)/8·2 + 0.12p)·255 mod 510`, mirrored back over 255, so the palette cycles as in a classic demoscene plasma. Multiply its brightness by `0.5 + 0.45·band(x) + 0.25·beat`, with band(x) interpolated across the first 24 bands. Clamp to 255.

### Palettes (`c` cycles; `A` toggles Auto, which rotates the palette every 32 beats; on by default)

Each palette is a 256-entry ramp interpolated across its stops. A palette change crossfades over 600 ms with ease-out cubic.

| Name | Stops |
|---|---|
| Album | 4 stops from the track's art: k-means (k=4) on the 64×64 RGBA, sorted by luminance; saturation boosted to ≥ 0.45 |
| Winamp | `#003000` `#00C000` `#E0E000` `#FF2020` |
| Synthwave | `#1A0B3B` `#7A1FA2` `#D53A9D` `#36E2F5` |
| Amber CRT | `#1A0E00` `#8A4B00` `#FF9A00` `#FFE3A3` |
| Game Boy | `#0F380F` `#306230` `#8BAC0F` `#9BBC0F` |
| Vaporwave | `#B967FF` `#FF71CE` `#01CDFE` `#05FFA1` |

The UI accent (active nav marker, progress bar, playing row, focus border) is `palette[200]` of the current palette, through the same crossfade, so the whole app re-tints with the music. When a track starts, the palette switches to Album, unless the user picked one with `c`.

### Where it shows

- **Fullscreen** (`f` from anywhere; `Esc` or `f` exits): the visualizer fills all 48 rows. Overlay: row 0 holds the title (bold) and artist (text-2). The last row holds the compact progress line. Both hide after 4 s without input and reappear on any key.
- **Now Playing**: the bottom 10 rows of the main pane, under UP NEXT, show the current mode, full pane width.
- **Player bar** (wide layout): a 16-band mini spectrum in eighth blocks, 1 row, in the right block's row 0, in the accent color.
- Paused: the loop stops and the last frame stays. Idle with an empty queue: no visualizer, just the empty states.

### Speed and smoothness targets (measure and report each)

- Render at 60 fps only while a visualizer is visible and playing. Otherwise redraw on change only; idle CPU < 1%.
- Frame time p95 ≤ 8 ms at 160×48 in every mode, analysis included (FFT ≤ 1 ms). Only diff-changed cells are written (tui does this; don't defeat it).
- Key press to updated frame ≤ 16 ms.
- Enter on a search result to audible audio ≤ 1.5 s. When the current track passes 50%, prefetch the next track's direct URL, PCM and art, so `n` reaches audio in ≤ 0.5 s.
- Search results on screen ≤ 1 s after Enter, with a 250 ms debounce on suggestions.
- First frame ≤ 150 ms (native build) or ≤ 300 ms (node).

### Evidence (add to the list)

12. PNG screenshots of the real rendered terminal for each mode (Bars, Scope, Plasma) in Album and Synthwave, at 160×48 fullscreen and in Now Playing.
13. Measured: fps and frame p95 per mode at 160×48, Enter→audio, n→audio with prefetch, idle CPU.
14. A real E2E test: play a track, sample the analysis for 3 s, and assert that bands are non-zero and at least 2 beats were detected. Also assert that pause freezes the frame (no redraws for 1 s).

## Agents and DJ mode

(Owner note, 2026-12-06: the screens are being reskinned to a 2000s desktop-media-player look; hold polish on Home/Search/Library/Queue until the skin spec lands. Keep the layout code thin.)

### Architecture

- `ytm daemon` owns mpv, the queue, PCM analysis, history and taste. It listens on `$XDG_RUNTIME_DIR/ytm/ytm.sock` (dir 0700, socket 0600) with newline-delimited JSON-RPC 2.0.
- `ytm` (the TUI) and every CLI command connect to it. If it isn't running, they start it detached (`ytm daemon --detach`, pidfile beside the socket).
- The daemon exits after 10 min with nothing playing and no clients.
- Music keeps playing when the TUI closes: `q` closes the UI only; `Q` stops playback and the daemon. Update the Keys table.
- Events go to subscribed clients: `track-changed`, `state-changed`, `queue-changed`, `mood-changed`, `agent-action`.

### RPC methods (each also a CLI command; `--json` prints the raw result)

| Method | CLI | Notes |
|---|---|---|
| `status` | `ytm now [--json]` | track, position, duration, paused, volume, mood, source of the queue (user/agent), dj on/off |
| `search {query, type=song, limit=10}` | `ytm search "<q>" [--json]` | |
| `play {query \| videoId \| playlistId, when=now\|next\|queue}` | `ytm play "<q>" [--next\|--queue]` | `query` plays the top song result |
| `queue.list` / `queue.add` / `queue.remove` / `queue.clear` | `ytm queue [add\|rm\|clear]` | |
| `pause` / `resume` / `toggle` / `next` / `prev` / `seek {seconds}` / `volume {level}` | `ytm pause\|resume\|next\|prev\|seek\|vol` | |
| `mood.set {mood, reason, source=user\|agent, when=next\|now}` | `ytm mood <mood> [--reason "..."] [--now]` | the CLI sends source=user unless `--agent` |
| `moods` | `ytm moods` | the fixed moods below plus YT Music's "Moods & genres" (getExplore) |
| `taste {refresh=false}` | `ytm taste [--json] [--refresh]` | |
| `history {limit=50}` | `ytm history [--json]` | |
| `dj {on\|off}` | `ytm dj on\|off` | default on |

### Moods

Each mood is a recipe: energy (0–1), vocals (yes/low/no), YT Music category to match in Moods & genres, and keyword seeds.

| Mood | Energy | Vocals | Seeds |
|---|---|---|---|
| focus | 0.5 | low | focus, instrumental, electronic |
| deep-work | 0.55 | no | deep focus, instrumental, downtempo |
| debugging | 0.3 | no | calm, ambient, lo-fi |
| refactor | 0.4 | no | lo-fi beats, chillhop |
| writing | 0.35 | low | acoustic, piano, chill |
| shipping | 0.75 | yes | upbeat, indie electronic |
| celebrate | 0.9 | yes | one upbeat taste track, then back to the previous mood |
| late-night | 0.35 | low | late night, synthwave, chill |
| incident | 0.15 | no | ambient, drone; or pause if the user's state says so |
| break | 0.7 | yes | the user's favorites |

Resolving a mood builds 12 tracks after the current one:
- Sources: taste artists × mood seeds (song search), the matching YT Music mood playlist, and the radio (`getUpNext` automix) of a top taste track that fits.
- Filtering: dedupe, skip anything played in the last 7 days, skip anything disliked.
- Order: interleave by taste weight.

### Taste (local only, never sent anywhere)

- Top 20 artists, weighted:
  - liked songs ("LM" playlist) ×3
  - library playlists ×1
  - local plays in the last 90 days ×2
  - a skip under 30 s counts −1
- Disliked: tracks skipped under 30 s at least twice.
- Also kept: the last 20 tracks.
- Stored at `${XDG_STATE_HOME:-~/.local/state}/ytm/taste.json`, refreshed daily. History goes to `.../ytm/history.jsonl` (track, start, end, skipped, source).

### Etiquette (enforced by the daemon, not only the skill)

- An agent's `mood.set` with `when=now` is rejected unless the call says `userAsked: true`. The default `when=next` replaces only the upcoming queue.
- Manual lock: any user play, skip or queue edit in the last 20 min makes agent mood changes fail with `{error: "user-picked", until}`. Agents must tell the user, not retry.
- At most one agent mood change per 10 min (`{error: "rate-limited", retryAfter}`).
- When the user paused, agents can't resume without `userAsked: true`.
- `dj off` rejects every agent call except `status`, `taste` and `moods`.
- Every agent action is logged with its reason. The TUI shows a 4 s toast `Agent · <mood> · <reason>`, and an `AGENT` indicator in the player while the queue came from an agent.

### MCP and skill

- `ytm mcp`: a stdio MCP server (`@modelcontextprotocol/sdk`) with tools `ytm_now_playing`, `ytm_search`, `ytm_play`, `ytm_queue`, `ytm_control`, `ytm_set_mood`, `ytm_taste`, `ytm_moods`. Each tool description states the etiquette above. Agent calls send source=agent.
- `skills/ytm-dj/SKILL.md` in the repo: a Claude Code skill, with a description that triggers on music requests and on starting or finishing focused coding work when DJ mode is on. It explains:
  - how to read the coding mood from the agent's own context:
    - failing tests or stack traces → debugging
    - long implementation → deep-work
    - cleanup → refactor
    - docs or specs → writing
    - all green, a PR merged or a deploy done → celebrate, then back
    - a production incident → incident
    - after 22:00 local → late-night
  - to read `taste` first and combine it with the mood.
  - to change music only at natural boundaries (a task starts or ends, a state change).
  - to tell the user in one line what it queued and why.
  - to never fight the manual lock.
- `ytm agent install`: symlinks the skill into `~/.claude/skills/ytm-dj`. If `claude` is on PATH, it runs `claude mcp add --scope user ytm -- <absolute ytm path> mcp`. It prints an AGENTS.md snippet for other agents (Codex). `ytm agent uninstall` reverses it.

### Evidence (add)

15. Real E2E, daemon and CLI:
    - `ytm play "daft punk get lucky"` → `status` shows it playing.
    - `ytm mood debugging --agent --reason "tests failing"` → ≥ 10 tracks after the current one, current track unchanged.
    - After a manual `ytm next`, an agent mood call → `user-picked`.
    - A second agent call within 10 min → `rate-limited`.
16. MCP: spawn `ytm mcp`, list the tools, call `ytm_now_playing` and `ytm_set_mood`.
17. `ytm agent install` → the skill symlink exists and `claude mcp list` shows `ytm`. Leave it installed; the owner wants it.
18. Closing the TUI keeps the music playing; `Q` stops it.
