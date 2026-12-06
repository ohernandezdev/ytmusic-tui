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

## Next step

Hand to a worker.
