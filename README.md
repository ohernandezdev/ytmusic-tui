# ytm

YouTube Music in the terminal: a player that looks like a 2000s desktop media player, a CLI, and an
MCP server so your coding agent can DJ for you. It plays through `mpv`, with real-time
visualizers and a real equalizer driven by the actual audio, and builds mood queues from your own
taste.

![ytm, Now Playing](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/main/docs/screens/now-classic-160x48.png)

> **Unofficial.** ytm is not affiliated with, endorsed by or connected to Google or YouTube.
> It uses YouTube Music's private web API and plays streams outside YouTube's player, so it
> doesn't play YouTube's ads, which is against YouTube's Terms of Service. You use it at your own
> risk and are responsible for complying with YouTube's terms in your country.

## Install with your agent (one line)

```console
$ npx skills add ohernandezdev/ytmusic-tui
```

That installs the `ytm-dj` skill into your coding agents (Claude Code, Codex, Cursor, Amp…).
Then ask your agent for music: the first time, the skill installs the `ytm` CLI, tells you the
exact command for any missing system package (it asks before anything that needs `sudo`), runs
`ytm doctor`, signs you in with `ytm login` and registers the MCP server.

## Install by hand

```console
$ npm i -g @ohernandezdev/ytm
$ ytm doctor
ok  node 24.11.0
ok  mpv 0.41.0
ok  ffmpeg 8.0.1
ok  yt-dlp 2026.11.23
ok  yt-dlp-ejs 0.8.0
ok  secretstorage (reads Chrome's cookies)
--  account signed out — sign in: ytm login (or try YTM_DEMO=1 ytm)
ok  tier signed out
$ ytm login
$ ytm
```

`ytm doctor` prints the install command for anything missing on your system. The requirements:

| | Debian / Ubuntu | Fedora | Arch | macOS |
|---|---|---|---|---|
| Node.js ≥ 24 | [nodejs.org](https://nodejs.org) or `fnm install 24` | [nodejs.org](https://nodejs.org) or `fnm install 24` | `sudo pacman -S nodejs npm` | `brew install node` |
| mpv, ffmpeg | `sudo apt install mpv ffmpeg` | `sudo dnf install mpv ffmpeg-free` | `sudo pacman -S mpv ffmpeg` | `brew install mpv ffmpeg` |
| yt-dlp | `uv tool install yt-dlp --with yt-dlp-ejs --with secretstorage` | same | same | `uv tool install yt-dlp --with yt-dlp-ejs` |

(`pipx install yt-dlp && pipx inject yt-dlp yt-dlp-ejs secretstorage` works too.) yt-dlp needs
`yt-dlp-ejs` to solve YouTube's JavaScript challenges (without it there are no audio formats) and,
on Linux, `secretstorage` to decrypt Chrome's cookies. Distribution packages of yt-dlp are often
too old. Linux is tested; macOS should work but is untested; on Windows, use WSL.

Try it without an account: `YTM_DEMO=1 ytm` shows a made-up library (invented playlists of
well-known songs) and plays without signing in.

## Sign in and privacy

```console
$ ytm login                          # the Chrome profile Chrome last used
$ ytm login --browser chrome:"Profile 2"
$ ytm login --browser firefox        # also chromium, brave, edge
Signed in as Your Name (Premium).
```

`ytm login` reads your YouTube cookies from your browser through yt-dlp and keeps only the
`youtube.com` and `google.com` ones, in `~/.config/ytm/cookies.txt` (mode 0600). They're sent
only to YouTube, to act as your signed-in browser would. Your taste profile, history and the DJ's
measurements stay on your machine (`~/.local/state/ytm/`); ytm has no server and sends nothing
anywhere else. `ytm logout` deletes the cookies.

## Free, Premium or no account

ytm detects the account tier (cached for 24 h): `ytm doctor`, `ytm now`, the player's badge, and
`tier` in `ytm now --json` and the MCP status.

| | No account | Free | Premium |
|---|---|---|---|
| Search, play, queue, radio, visualizers, EQ | yes | yes | yes |
| Your library, playlists, likes | no | yes | yes |
| DJ moods from your taste | no (from your local plays only) | yes | yes |
| Audio quality | up to ~128 kbps (AAC) | best offered to Free (~128–160 kbps) | 256 kbps when offered (Opus or AAC) |

ytm streams only: there is no download or offline feature.

## The player

`ytm` opens the player in the **Classic 2026** skin: a 2000s desktop media player, drawn cell for
cell in the terminal (mockup: `docs/mockups/retro.html`).
Music plays in the daemon, so it keeps playing when the UI closes.

- **160×48 and up**: the Main window (7-segment clock, live kbps/kHz/stereo from mpv, mini spectrum,
  marquee, seek, transport, volume, balance), the Equalizer and the Visualization window on the
  left; the Media Library (search field, BROWSE tree, list) on the right. Now Playing (`5`) is four
  windows: Album Art, Now Playing, Visualization and Playlist.
- **Smaller (from 80×24)**: windowshade, a one-row player on top of the Media Library (or of a
  compact Now Playing). `w` toggles windowshade at full size.
- Screenshots (from the demo library): `docs/screens/`.
- The account badge next to the search field: **Premium** (accent outline), **Free** (dim
  outline) or *Not signed in*.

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

adds the `ytm` MCP server to Claude Code (`claude mcp add --scope user ytm -- <ytm> mcp`) and
links the `ytm-dj` skill into `~/.claude/skills/` unless `npx skills add` already put it there.
For other agents it prints the MCP command (`ytm mcp`, stdio) and an AGENTS.md snippet.
`ytm agent uninstall` reverses it. Then ask your agent for music ("put on something for
debugging", "skip this", "louder"), or let it set a mood when work starts and ends.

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
| `~/.local/state/ytm/` | `history.jsonl`, `taste.json`, `features.json`, `tier.json`, `agent.jsonl`, `daemon.log` |
| `$XDG_RUNTIME_DIR/ytm/` | The daemon's socket and pidfile |

## Development

```console
$ git clone https://github.com/ohernandezdev/ytmusic-tui && cd ytmusic-tui
$ npm install
$ ./bin/ytm doctor          # runs src/*.ts directly with Node 24+
$ npm run build             # dist/, what the npm package ships (Node won't strip types under node_modules)
$ YTM_DEMO=1 npm run screens   # regenerates docs/screens/ from the demo library
$ YTM_AUDIT_PATTERNS=~/private/patterns.txt npm run audit:public   # fails if a tracked file has a private string
```

Screenshots and examples use the demo library or well-known public songs, never a real account.

Real end-to-end tests against YouTube Music, mpv and the daemon (no mocks), at volume 0:

```console
$ npm test
```

They need `ytm login` first (the tier test checks the real account, whatever its tier). Each test file runs its own daemon (`YTM_RUNTIME_DIR`, a temporary
`XDG_STATE_HOME`), and with `YTM_VOLUME` set the daemon never writes `state.json`.

## License

MIT © 2026 Omar Hernández. See [LICENSE](LICENSE).
