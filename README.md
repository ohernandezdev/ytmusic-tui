# ytm

YouTube Music in the terminal: a player daemon, a TUI on [`tui`](https://www.npmjs.com/package/tui),
a CLI, and an MCP server so coding agents can DJ for you. It signs in with your Chrome cookies and
plays through `mpv`, with real-time visualizers driven by the actual audio.

## Requirements

- Linux, Node.js 24 or later (`node app.ts` runs TypeScript directly).
- `mpv`, `ffmpeg`: `sudo apt install mpv ffmpeg`
- `yt-dlp` with its JavaScript challenge solver and keyring support:
  `uv tool install yt-dlp --with yt-dlp-ejs --with secretstorage`
  (or `pipx install yt-dlp && pipx inject yt-dlp yt-dlp-ejs secretstorage`).
  Without `yt-dlp-ejs`, signed-in playback finds no audio formats; without `secretstorage`,
  yt-dlp can't decrypt Chrome's cookies.
- Optional: `clang` to build a native binary with scriptc.

## Install

```console
$ git clone https://github.com/ohernandezdev/ytmusic-tui && cd ytmusic-tui
$ npm install
$ ln -s "$PWD/bin/ytm" ~/.local/bin/ytm
$ ytm doctor
ok  node 26.13.1
ok  mpv 0.41.0
ok  yt-dlp 2026.11.23
ok  cookies /home/you/.config/ytm/cookies.txt
$ ytm login            # reads Chrome's cookies (the profile Chrome last used)
Signed in as Your Name.
$ ytm
```

`ytm login --browser chrome:"Profile 2"` picks a profile; `--browser firefox` works too. Only
`youtube.com` and `google.com` cookies are kept, in `~/.config/ytm/cookies.txt` (mode 0600).
`ytm logout` deletes them.

## The player

`ytm` opens the player in the **Classic 2026** skin: a 2000s desktop media player, drawn cell for
cell in the terminal (spec: `odd/tasks/skin-classic-2026.md`, mockup: `docs/mockups/retro.html`).
Music plays in the daemon, so it keeps playing when the UI closes.

- **160×48 and up**: the Main window (7-segment clock, live kbps/kHz/stereo from mpv, mini spectrum,
  marquee, seek, transport, volume, balance), the Equalizer and the Visualization window on the
  left; the Media Library (search field, BROWSE tree, list) on the right. Now Playing (`5`) is four
  windows: Album Art, Now Playing, Visualization and Playlist.
- **Smaller (from 80×24)**: windowshade, a one-row player on top of the Media Library (or of a
  compact Now Playing). `w` toggles windowshade at full size.
- Screenshots: `docs/screens/`.

| Key | Action |
|---|---|
| `1`–`4` | Home, Search, Library, Queue (in the Media Library) |
| `5` | Now Playing (again: back) |
| `Tab` / `Shift+Tab` | Focus the next window (Main, EQ, Visualization, tree, list…) |
| `/` | Search (type, `↑`/`↓` through suggestions, `Enter`; `Esc` leaves) |
| `↑` / `↓`, `PgUp` / `PgDn` | Move in the focused list or tree; on Main/Now Playing: volume |
| `Enter` | Play the song (with its automix) or the playlist from that row; open a playlist |
| `a` | Add the song to the queue |
| `d` | Remove the queue row |
| `Esc` / `Backspace` | Back from a playlist; clear the search |
| `space` | Play / pause |
| `n` / `p` | Next / previous (`p` after 3 s restarts the track) |
| `←` / `→` | Seek −5 s / +5 s |
| `+` / `-` | Volume ±5 (saved) |
| `[` / `]` | Balance left / right |
| `t` | The clock shows remaining time (or click the clock) |
| `s` | Skin: Classic, Amber, Ice, Album (from the cover); 400 ms crossfade, saved |
| `w` | Windowshade (at 160×48 and up) |
| `e` | EQ on / off |
| EQ focused: `←`/`→`, `↑`/`↓`, `Enter`, `o`, `u` | Pick a band, ±1 dB, next preset, ON, AUTO |
| `r` / `h` / `l` | Repeat, shuffle, like (the song goes to your Liked songs) |
| `f` | Fullscreen visualizer (`Esc` or `f` leaves) |
| `v` | Visualizer mode: Bars, Scope, Plasma (saved) |
| `c` | Visualizer palette: Album, Winamp, Synthwave, Amber CRT, Game Boy, Vaporwave |
| `A` | Auto palette (changes every 32 beats; on by default) |
| `q`, `Ctrl+C` | Close the UI (the music keeps playing) |
| `Q` | Stop the music and the daemon |

The mouse works too: transport buttons, seek and volume bars (drag), EQ sliders, the tree, rows.

The EQ is real: a preamp and 10 bands through mpv's `af` (`lavfi=[volume, superequalizer]`, plus
`stereotools` for balance), with presets (Flat, Electronic, Rock, Pop, Dance, Club, Classical,
Full Bass, Full Treble, Vocal, Soft). AUTO picks a preset from the DJ mood. It's saved in
`state.json`.

The visualizers analyse the real audio: the daemon decodes the stream with ffmpeg, runs a 2048-point
FFT on the window at the playback clock, and detects beats from the bass energy. Agent and DJ
indicators are amber (in the Album skin, lit-white when the cover's color is orange or amber).

## The CLI

Every command talks to the daemon and starts it if needed. Add `--json` for raw results.

```console
$ ytm play "daft punk get lucky"        # --next, --queue
$ ytm now
$ ytm search "bonobo"
$ ytm queue | ytm queue add "tycho awake" | ytm queue rm 3 | ytm queue clear
$ ytm pause | resume | next | prev | seek 90 | seek +10 | vol 40 | vol -5
$ ytm mood debugging --reason "tests failing"
$ ytm moods | ytm taste [--refresh] | ytm history
$ ytm dj on|off
$ ytm stop
```

The daemon listens on `$XDG_RUNTIME_DIR/ytm/ytm.sock` (newline-delimited JSON-RPC 2.0) and exits
after 10 minutes with nothing playing and no clients.

## Agents: DJ mode

```console
$ ytm agent install
```

links the `ytm-dj` skill into `~/.claude/skills/` and adds the `ytm` MCP server to Claude Code
(`claude mcp add --scope user ytm -- …/bin/ytm mcp`). It prints an AGENTS.md snippet for other
agents. `ytm agent uninstall` reverses it.

Agents set a mood at natural boundaries (tests fail → `debugging`, a PR merges → `celebrate`…), and
ytm builds 12 tracks from your taste: your top artists' songs, similar artists (only when they're in
your library or their own similar artists overlap yours), radio from your liked songs; ranked by
the mood with the audio's measured energy (first 20 s, cached) and lyrics; content farms (sleep,
rain, "music for…", hours-long mixes) blocked; at least 70 % by your or similar artists. Every
track says why (`taste: Daft Punk`, `similar to Justice`, `radio from …`): `ytm queue`, and the
player's status line. The daemon enforces the etiquette:

- If you played, skipped or edited the queue in the last 20 minutes, agent mood changes fail with
  `user-picked`.
- One agent mood change per 10 minutes (`rate-limited`).
- Agents don't change the current track or resume after you paused unless you asked.
- `ytm dj off` turns agents into read-only observers.

Taste (top artists from your liked songs, playlists and local plays) and history stay on this
machine, in `~/.local/state/ytm/`.

## Files

| Path | What |
|---|---|
| `~/.config/ytm/cookies.txt` | Cookies (0600) |
| `~/.config/ytm/state.json` | Volume, visualizer mode, skin, EQ |
| `~/.cache/ytm/art/` | Cover art, downloaded once and decoded to RGBA |
| `~/.local/state/ytm/` | `history.jsonl`, `taste.json`, `agent.jsonl`, `daemon.log` |
| `$XDG_RUNTIME_DIR/ytm/` | The daemon's socket and pidfile |

## Tests

Real end-to-end tests against YouTube Music, mpv and the daemon (no mocks), at volume 0:

```console
$ npm test
```

They need `ytm login` first. Each test file runs its own daemon (`YTM_RUNTIME_DIR`, a temporary
`XDG_STATE_HOME`), and with `YTM_VOLUME` set the daemon never writes `state.json`.
