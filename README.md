# ytm

![ytm in Ghostty playing MEUTE's Reset: Now Playing with the cover art, then the terrain and spectrum visualizers full screen](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/media/hero.gif)

YouTube Music in the terminal: an amber-on-black player that adapts from a 160×48 desktop down to one line,
a CLI, and an MCP server so your coding agent can DJ for you. It plays through `mpv`, with
real-time visualizers driven by the actual audio, and builds mood queues from your own taste. It
uses a fraction of what a browser tab does ([benchmark](docs/BENCHMARK.md)).

Roadmap: [ROADMAP.md](ROADMAP.md)

> **Unofficial.** ytm is not affiliated with, endorsed by or connected to Google or YouTube.
> It uses YouTube Music's private web API and plays streams outside YouTube's player, so it
> doesn't play YouTube's ads, which is against YouTube's Terms of Service. You use it at your own
> risk and are responsible for complying with YouTube's terms in your country.

## Install with your agent (one line)

```console
$ npx skills add ohernandezdev/ytmusic-tui
```

That installs the `ytm-dj` skill into your coding agents (Claude Code, Codex, Cursor, Amp…). It
clones this repo with `git`; without git (Ubuntu's cloud and server images have none),
`npm i -g @ohernandezdev/ytm && ytm agent install` installs the same skill for Claude Code, and the
MCP server, from the package.
Then ask your agent for music ("put some music on"): the first time, the skill installs the `ytm`
CLI with one `npm i -g` you approve (it brings its own player: nothing else to install), runs
`ytm doctor`, registers the MCP server and plays. No `sudo`, and nothing reads your browser or
keyring: music plays signed out. Signing in (`ytm login`) is optional and yours to run, for your
library, likes and the DJ's taste.

## Install by hand

```console
$ npm i -g @ohernandezdev/ytm
$ ytm doctor
```

That's all, and none of it needs root: ytm needs Node.js ≥ 24 and nothing else. No Node yet, or
an older one? Install it per user: [fnm](https://github.com/Schniz/fnm) (`fnm install 24`) or the
[nodejs.org](https://nodejs.org) tarball unpacked into `~/.local`. The first time it runs (`ytm`, `ytm doctor`,
or any command that starts the player), it fetches the programs it plays with (mpv, yt-dlp and
ffmpeg: about 107 MB, once), with one progress line:

```console
$ ytm doctor
ytm: downloading mpv 0.42.0, yt-dlp 2026.12.06, ffmpeg 9.1 (106.6 MB)… 45%
ytm: mpv 0.42.0, yt-dlp 2026.12.06, ffmpeg 9.1 ready (106.6 MB in 6.4 s)
ok  node 24.23.0
ok  mpv 0.42.0 (ytm's copy)
ok  yt-dlp 2026.12.06 (ytm's copy)
ok  yt-dlp-ejs (bundled)
ok  secretstorage (only for ytm login with Chrome)
ok  ffmpeg 9.1 (ytm's copy)
--  account signed out — music plays signed out; ytm login adds your library (optional)
ok  terminal Ghostty · Bigger text: Ctrl+= now, or font-size = 14 in ~/.config/ghostty/config
ok  images kitty graphics (Ghostty detected)
ok  tier signed out
$ ytm                # plays signed out
$ ytm login          # optional: your library, likes and taste
```

It runs on Linux (x64 and arm64), macOS (15 or later for ytm's own mpv) and Windows 10/11 x64,
natively: in cmd, PowerShell, Windows Terminal and Warp, with Node.js 24 from
[nodejs.org](https://nodejs.org) and the line above, no admin rights. ytm brings mpv, yt-dlp and
ffmpeg itself there too (into `%LOCALAPPDATA%\ytm\bin`). Windows PowerShell blocks npm's `ytm.ps1`
(and `npm.ps1`) until scripts are allowed for your account, once, without admin:
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` (or type `ytm.cmd`). Windows Terminal 1.22
or later shows covers and icons as images; the classic console (cmd or PowerShell outside Windows
Terminal) draws with Consolas' symbols. Details and what isn't supported:
[docs/PLATFORMS.md](docs/PLATFORMS.md#4-windows).

`npm i -g` failing with `EACCES` means npm's global prefix needs root: don't use `sudo npm`, run
`npm config set prefix ~/.local` (with `~/.local/bin` on your PATH) and install again.

### Where mpv, yt-dlp and ffmpeg come from

For each one, ytm uses your system's copy when it's recent enough (mpv ≥ 0.34, ffmpeg ≥ 5,
yt-dlp ≥ 2025.11.12 with `yt-dlp-ejs`), and otherwise its own copy in
`~/.local/share/ytm/bin`. Its own copies are pinned in the package by version, URL, size and
SHA-256, fetched over HTTPS only, and nothing runs unless the hash matches; a system copy is
never touched. `ytm deps` shows where each one comes from; `ytm deps update` re-verifies ytm's
copies and fetches again any that changed. Without a network, ytm says which of mpv, yt-dlp or
ffmpeg is missing and how to install it by hand. `YTM_NO_DOWNLOAD=1` turns the fetching off.
Details: [docs/PROVISIONING.md](docs/PROVISIONING.md).

**Optional: use your system's copies.** If you'd rather have your package manager keep them up to
date, install them and ytm picks them up instead:

| | Debian / Ubuntu | Fedora | Arch | macOS |
|---|---|---|---|---|
| mpv, ffmpeg | `sudo apt install mpv ffmpeg` | `sudo dnf install mpv ffmpeg-free` | `sudo pacman -S mpv ffmpeg` | `brew install mpv ffmpeg` |
| yt-dlp | `uv tool install yt-dlp --with yt-dlp-ejs --with secretstorage` | same | same | `uv tool install yt-dlp --with yt-dlp-ejs` |

(`pipx install yt-dlp && pipx inject yt-dlp yt-dlp-ejs secretstorage` works too.) Distribution
packages of yt-dlp are often too old or lack `yt-dlp-ejs`: ytm then keeps using its own.

**Licenses of mpv, yt-dlp and ffmpeg.** ytm fetches these programs from their publishers onto
your machine; it doesn't redistribute them, and each keeps its own license: mpv (GPL-2.0-or-later; on
Linux the [pkgforge-dev/mpv-AppImage](https://github.com/pkgforge-dev/mpv-AppImage) build, on
macOS and Windows [mpv.io](https://mpv.io)'s official builds, the MinGW one on Windows), yt-dlp (Unlicense; the official
[standalone builds](https://github.com/yt-dlp/yt-dlp/releases), which bundle Python and their
dependencies under their own licenses) and ffmpeg (these builds are GPL-3.0-or-later;
[ffmpeg.martin-riedl.de](https://ffmpeg.martin-riedl.de) on Linux and macOS,
[eugeneware/ffmpeg-static](https://github.com/eugeneware/ffmpeg-static)'s 6.1.1 on Windows).

### Repairs

`ytm doctor` repairs what it can: cookies that stopped working (it offers to sign in again from the
browser profile you used last, always asking first: that reads its cookies), sockets and pidfiles left by a daemon that's gone, a second daemon on the same
runtime dir, and a copy of mpv, yt-dlp or ffmpeg whose files changed. A terminal asks first;
`ytm doctor --fix` repairs without asking (installing a system package always asks). `ytm help
<command>` lists a command's flags; `ytm --version` prints the version. Linux and Windows 11 are
tested; macOS is audited but not yet tested on a Mac ([Tested on](#tested-on)).

Try it without an account: `YTM_DEMO=1 ytm` shows a made-up library (invented playlists of
well-known songs) and plays without signing in.

### Run it locally

Every way below needs mpv, yt-dlp and ffmpeg: ytm uses your system's copies or fetches its own on
first run, as above.

From a checkout, without npx (Node runs the TypeScript sources directly):

```console
$ npm ci
$ npm start                                  # the player (or: node src/main.ts)
$ npm start -- doctor                        # any command after --
$ node src/main.ts play "daft punk get lucky"
$ node src/main.ts stop                      # stop the music and the daemon
$ npm link                                   # a global ytm that runs this checkout
$ npm unlink -g @ohernandezdev/ytm           # remove it
```

With npx, once it's on npm:

```console
$ npx @ohernandezdev/ytm
$ npx @ohernandezdev/ytm doctor
```

Before that, from GitHub (the repo must be readable to you; npm builds `dist/` on install):

```console
$ npx github:ohernandezdev/ytmusic-tui doctor
```

npx runs ytm once without installing a `ytm` command. To get the command, use
`npm i -g @ohernandezdev/ytm` (or `npm i -g github:ohernandezdev/ytmusic-tui` before it is on npm),
and remove it with `npm rm -g @ohernandezdev/ytm`.

## Tested on

| OS | Terminal | Result |
|---|---|---|
| Ubuntu 26.04 x64 | Ghostty 1.3 | works; covers and icons as images (kitty graphics) |
| Ubuntu 26.04 x64 | Ptyxis 50 (VTE 0.84) | works; covers drawn in blocks (no images in this VTE) |
| Ubuntu 26.04 x64 | xterm 407 | works; images with `xterm -ti vt340` (sixel) |
| Ubuntu 24.04 x64 (Docker, a VM) | none: install from zero, CLI and agent | music plays, no sudo |
| Windows 11 26H2 x64 (a VM) | Windows Terminal 1.25 | works; covers and icons as images (sixel) |
| Windows 11 26H2 x64 (a VM) | Windows Terminal 1.18 (inbox), cmd and PowerShell in the console | works; covers in blocks, no images |
| Windows 11 26H2 x64 (a VM) | Warp v0.2026.12.02 | works; no images; line height 1.0 for unbroken frames |
| — | xterm.js 6 + addon-image (Orca's and VS Code's engine) | works in a headless browser; not tested in Orca or VS Code themselves |
| macOS | Terminal.app, iTerm2, Ghostty | not tested yet (no Mac); Terminal.app emulated on Linux only |

Not tested yet: GNOME Terminal, kitty, WezTerm, foot, Konsole, Alacritty, tmux, Warp on Linux,
Windows 10, Linux on arm64.
Per terminal (frames, images, colors): [Terminals and platforms](#terminals-and-platforms);
evidence: [docs/qa-round/windows.md](docs/qa-round/windows.md),
[docs/qa-round/dogfood-install.md](docs/qa-round/dogfood-install.md),
[docs/FIDELITY.md](docs/FIDELITY.md#terminals).

## FAQ and known issues

**Chrome and Edge show as "locked" in `ytm login` on Windows.** Their app-bound cookie encryption
can't be read by yt-dlp ([yt-dlp#10927](https://github.com/yt-dlp/yt-dlp/issues/10927)), so ytm
lists them but won't read them. Three ways in: sign in to music.youtube.com in Firefox and pick
that profile; choose "New sign-in window…" (`ytm login --window`: a Firefox window on an empty
profile just for ytm; it's offered when Firefox is installed); or export music.youtube.com's
cookies as a cookies.txt and choose "From file…" (`ytm login --cookies <file>`, or
`ytm login --paste`).

**A profile shows "not signed in", or none shows at all.** `ytm login` lists the browser profiles it
finds and marks those without a YouTube sign-in in their cookies as "not signed in" (they can't be
picked). Open music.youtube.com in that profile, sign in, then press `R` in the list (or run
`ytm login` again). With no profile at all, "New sign-in window…" or "From file…". On Linux,
reading Chrome's (Chromium's, Brave's, Edge's) cookies may ask for your keyring's password;
`ytm login` says so just before when the keyring (Secret Service) is locked.

**Covers are blocks, not images.** Images need kitty graphics, sixel or iTerm2's protocol. The
Windows console, Windows Terminal before 1.22 (Windows 11's inbox 1.18), Warp and VTE terminals
(Ptyxis, GNOME Terminal) have none ytm speaks, so it draws blocks. The `images` line of
`ytm doctor` says what yours gets; Windows Terminal 1.22 or later shows images.

**Frames have gaps or dashed sides in Warp.** At Warp's default line height (1.2) box-drawing lines
don't meet. Set Settings › Appearance › Text › Line height to 1.0.

**Icons look odd or show as boxes.** Without the Symbols Nerd Font, ytm uses Unicode symbols from
your terminal's font, and some fonts draw them small or not at all. `ytm config set icons unicode`
pins the Unicode set; `ytm fonts install` (not on Windows) then Settings › Icons › Nerd uses the
Nerd icons.

**PowerShell says running scripts is disabled.** Windows blocks npm's `ytm.ps1` by default. Run
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once (no admin), or type `ytm.cmd`.

**The media keys don't control ytm.** The daemon takes them: on Linux as an MPRIS player
(`busctl --user list | grep mpris` lists `org.mpris.MediaPlayer2.ytm`; needs a desktop session),
on Windows through mpv's media session (the volume flyout shows it), on macOS through mpv (not yet
tested). The app that played last may own the keys. `ytm mediakeys on` turns them back on.

**No sound, or "mpv is missing".** Run `ytm doctor`: it checks mpv, yt-dlp and ffmpeg and offers
the repairs (`ytm doctor --fix` applies them without asking); `ytm deps update` re-fetches ytm's
own copies. On Linux, "No sound device found" means PipeWire or PulseAudio isn't running. Then `R`.

**YouTube asks to check you're not a bot, or a song won't play.** Signed out, YouTube's bot check
sometimes refuses a stream: wait a few minutes and press `R`, or sign in. Cookies that stopped
working: `ytm doctor` offers to sign in again (it asks first). If YouTube changed and nothing plays, update ytm (its
releases pin a newer yt-dlp) or install a current yt-dlp with yt-dlp-ejs, which ytm prefers.

**Windows on ARM64?** Not supported: ytm has no mpv, yt-dlp or ffmpeg builds for it. It would use
copies on your PATH, but that is untested.

**The terminal is small, or a split pane.** The layout follows the size down to 12 columns or one
row ([Sizes](#sizes)); panels toggle with `Alt+V` `Alt+E` `Alt+B` `Alt+H` `Alt+G` or `W`. The full
Desktop layout needs 150×40.

**macOS asks for a password on `ytm login`.** yt-dlp reads Chrome's (Brave's, Edge's) cookie key
from the Keychain ("Chrome Safe Storage"); `ytm login` says so just before: choose Allow (Always
Allow); Deny means it can't sign in. `ytm login --window` signs in without that prompt. Safari
needs Full Disk Access for the terminal. Not yet tested on a Mac.

**`Alt` shortcuts do nothing on macOS.** Option types characters there by default. `Ctrl+W` then
`V` `E` `B` `H` `G` toggles the same panels, and `ytm doctor` names the setting that makes Option
act as Alt in your terminal.

## Sign in and privacy

```console
$ ytm login
Looking for YouTube sign-ins in your browsers…

  1  Chrome   Personal         last used
  2  Firefox  default-release
  3  New sign-in window (a fresh browser profile just for ytm)
  4  From a cookies.txt file

Which one? [1] 1

ytm can reuse the YouTube Music sign-in you already have in Chrome · profile "Personal".
• It reads only the youtube.com and google.com cookies from that browser, using the key the browser keeps for its cookies.
• It saves them in ~/.config/ytm/cookies.txt (only you can read it) and sends them only to YouTube.
• It never opens your saved passwords or history, and never keeps other sites' cookies. `ytm logout` deletes them.

Use this sign-in? [Y/n] y
Signed in as Your Name (Premium) · from Chrome · Personal.
```

`ytm login` reuses the YouTube Music sign-in you already have in a browser: no Google Cloud, no
app to register. It lists your browser profiles and which hold a YouTube sign-in (it checks cookie names
only, nothing decrypted), says what it will read, and reads only after you say yes: that profile's
`youtube.com` and `google.com` cookies, through yt-dlp (it gets a copy of the profile's cookie
database holding only those), kept in `~/.config/ytm/cookies.txt` (mode 0600). They're sent only to YouTube, to act as your signed-in browser would. Your taste profile,
history and the DJ's measurements stay on your machine (`~/.local/state/ytm/`); ytm has no server
and sends nothing anywhere else. `ytm logout` deletes the cookies. In the player: Ctrl+L, or
Settings › Account.

Other ways: `ytm login --window` opens a browser window on a new, empty profile of ytm's (sign in
there and close it; your own profiles aren't read), `ytm login --paste` takes a cookies.txt on a
headless machine, `ytm login --cookies <file>` a file. On Windows, Chrome and Edge lock their
cookies (app-bound encryption): Firefox, the window, or a cookies.txt.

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

`ytm` opens the player. Its design is [docs/DESIGN.md](docs/DESIGN.md): one accent (amber by default) on a
near-black background, rounded outlines, covers and visualizers bringing the color. Music plays in
the daemon, so it keeps playing when the UI closes (`q` twice says so as it leaves). The language,
for the player and every command, is picked in this order: the one you chose in Settings (`,`) or
with `ytm lang en|es`; else `YTM_LANG=en|es`; else your system's locale (`LC_ALL`, `LC_MESSAGES`,
`LANG`, or the system setting on Windows): Spanish when it is Spanish, English otherwise.

### Sizes

The layout follows the terminal, on every resize:

| Layout | Terminal | What's on screen |
|---|---|---|
| Desktop | ≥ 150×40 | status bar · sidebar (nav, moods, DJ, tier) · Now Playing · visualizer · Queue / Recommended / Explore / Radio · hint bar |
| Laptop | ≥ 110×30 | icon rail · Now Playing · Queue / Explore |
| Tablet | ≥ 80×20 | tabs Now · Queue · Explore, the bottom nav |
| Mobile | ≥ 30×14 | the player column, an icon nav |
| Mini | 7–13 rows | one card: cover, title, time, progress, transport; then up next |
| Micro | 1–6 rows (or 20–35 cols) | `▶ 1:23 Title ━━●── Artist 4:09`, next, keys, a spectrum row |
| Nano | 12–19 cols | `▶ 1:23 ♪` |

Panels toggle at any size and are remembered per layout: visualizer `Alt+V`, queue `Alt+E`,
sidebar `Alt+B`, hint bar `Alt+H`, equalizer `Alt+G`, or the Windows menu (`W`). `F` makes the
visualizer fullscreen; `V` shows it over a layout that has no room for it.

| Desktop (160×48) | Mobile (56×28) | Neon | Magenta on Plum |
|---|---|---|---|
| ![Desktop layout: sidebar with moods and the Premium badge, Now Playing, the terrain visualizer, the queue with covers](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/media/desktop.png) | ![Mobile layout: the cover, title, progress and transport, an icon nav](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/media/mobile.png) | ![The Laptop layout with the Neon accent](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/media/theme-neon.png) | ![The Laptop layout with the Magenta accent on the Plum background](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/media/theme-magenta.png) |

More screenshots (demo library): [`docs/screens/`](https://github.com/ohernandezdev/ytmusic-tui/tree/qa-assets/docs/screens) on the `qa-assets` branch.

### Keys

One table drives the keys, the hint bar, the `?` overlay and the context menus
([src/actions/registry.ts](src/actions/registry.ts)); `?` shows it in the player.

| Key | Action |
|---|---|
| any letter | Search for it: a word typed by accident lands in the search field, never fires keys |
| `Space` | Play / pause (with nothing playing: plays the selected song) |
| `←` `→` (also `p` `n`) | Previous / next song (`←` after 3 s restarts it); in a list `→` opens the row's album, artist or playlist |
| `Shift+←` `Shift+→` | Seek −5 s / +5 s |
| `,` | Settings: appearance, language, icons, images, visualizer, DJ, account, about |
| `+` `-` | Volume ±5 (or drag the volume slider beside the transport) |
| `↑` `↓`, `Home` `End`, `PgUp` `PgDn` | Move in the focused list (headings are skipped) |
| `Enter` | Play the song (or the list from that row); open a playlist, album, artist or mood |
| `Tab` / `Shift+Tab` · `[` `]` | Next / previous panel · previous / next tab |
| `Shift+F10` | The selected row's menu (as a right click) |
| `/` | Search: type, `↑` `↓` through suggestions, `Enter`; `Esc` goes back |
| `A` | Add to the queue, after your own picks and before autoplay: `✓ Queued #2 · Title — Artist` |
| `N` | Play next |
| `H` | Shuffle play a playlist or album |
| `o` | On a song row or the player: start a radio from it (`U` undoes) |
| `G` · `B` | Go to the artist · the album |
| `Supr` `X` | Remove the queue row (on the playing row: press twice) |
| `Shift+↑` `Shift+↓` | Move the queue row |
| `U` `Ctrl+Z` | Undo the last add, removal, move, radio or agent change |
| `L` | Like / unlike (the selected song, else the playing one) |
| `S` · `Ctrl+R` | Shuffle on/off · repeat on/off |
| `D` | DJ mode on/off (agents may queue / only read) |
| `M` | Moods (Explore); a sidebar mood plays a fitting song at once and refines what comes next |
| `V` | Next visualizer: Terrain, Spectrum, Waves, Oscilloscope, Mirror, Radial, Spectrogram, Sun |
| `Alt+V` `Alt+E` `Alt+B` `Alt+H` `Alt+G` · `W` | Panels · the Windows menu (and the Theme menu in it) |
| `F` | Fullscreen visualizer |
| `R` | Retry, when something's broken (the player stopped, mpv missing, no network, YouTube's bot check) |
| `Ctrl+L` | Sign in with your browser's session |
| `?` | Keys |
| `q` · `Ctrl+C` | The quit menu: Minimize (the music keeps playing; `ytm` brings it back) or Stop and quit |
| `q` `q` | Minimize: close the UI; the music keeps playing |
| `Q` `Q` | Stop the music and quit |

### Media keys

The keyboard's play/pause, stop, next and previous keys control ytm, with the player open or
closed: on Linux the daemon is an MPRIS player (GNOME and KDE also show it in their media
controls); on macOS mpv takes the keys; on Windows mpv's media session (the volume flyout's
controls) does. `ytm mediakeys off` (or Settings › DJ) turns it off. Details: [docs/PLATFORMS.md](docs/PLATFORMS.md#6-media-keys).

### Mouse

| Mouse | Action |
|---|---|
| Click | Select a row, switch a tab or a nav item, press a button |
| Double click a row | What `Enter` does |
| Click an artist's or album's name | Open its page |
| Right click a row (or `⋯`) | Play, Play next, Add to queue, Start radio, Go to album, Go to artist, Like; on a playlist or album: Open, Play, Shuffle, Add all to queue, Start radio |
| Wheel | Scroll the list under the pointer |
| Progress and volume bars | Click to jump, drag to scrub (the time shows over the knob) |

### Theme, covers and visualizers

The background (Midnight, Pure black, Deep blue, Plum, Graphite, Warm or any `#RRGGBB`) and the
accent (Amber, the default; Neon, Cyan, Magenta, Red, Album: from the cover, or any hex) are yours:
the Theme menu in `W`, or `ytm theme cyan --bg plum`. Every other color is derived and checked for contrast
(the menu shows the ratios); changes crossfade in 300 ms.

Covers draw as sextant blocks (2×3 pixels a cell; `ytm config set images half|octant|sextant|off`),
or as sharp images in terminals with the kitty graphics protocol (kitty, Ghostty) or sixel (xterm.js,
xterm, WezTerm, foot, Konsole).
Nerd Font icons: `ytm config set icons nerd`.

The visualizers analyse the real audio: the daemon decodes the stream with ffmpeg, runs a 2048-point
FFT at the playback clock and detects beats from the bass. Nothing animates when nothing plays: a
paused player draws no frames.

![The eight visualizers full screen, a second each: terrain, spectrum, waves, oscilloscope, mirror, radial, spectrogram and sun](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/media/visualizers.gif)

### Arcade

Arcade is a rhythm mode on the song that plays: its notes fall down lanes to a hit line, and you
press each lane's key as a note reaches it. With the player open and a song playing, open it with
`Shift+J`, from the `W` menu (Más on Mobile), or with `ytm arcade`.

- Lanes: `D` `F` `J` `K`, or the arrows. `ytm arcade keys` shows the keys; `ytm arcade keys asdf`
  sets four others (low to high).
- Difficulty: `1` easy, `2` normal, `3` hard.
- `Esc` leaves.
- Mobile has 3 lanes.
- `ytm arcade calibrate`: tap along to a click and Arcade learns how late your audio arrives.
- `ytm arcade scores`: your best result per song (score, combo, accuracy, grade, difficulty).

![Arcade: notes falling down the D F J K lanes, the combo rising, then the results card with the score and grade](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/media/arcade.gif)

### Terminals and platforms

ytm detects the terminal (environment, XTVERSION, DA1) and draws what it draws well there: thick
frames with rounded corners only where the terminal draws matching box glyphs itself, thin ones
elsewhere (`ytm config set frames auto|light|heavy|pixel`, or Settings › Appearance › Borders);
images as kitty graphics or sixel when the terminal has them, glyphs otherwise; and the theme
quantized to 256 or 16 colors when that's all the terminal shows (roles and contrast kept).
`YTM_TERMINAL=<profile>` forces a profile, `YTM_COLORS=truecolor|256|16` a color depth.

| Terminal | Frames | Images | Colors | Tested |
|---|---|---|---|---|
| Ghostty | thick | kitty | truecolor | yes (Ghostty 1.3) |
| kitty | thick | kitty | truecolor | no |
| WezTerm, foot | thick | sixel if offered | truecolor | no |
| Orca, VS Code (xterm.js) | thin | sixel (addon-image) | truecolor | the engine only (xterm.js 6 + addon-image, headless browser) |
| Ptyxis, GNOME Terminal (VTE) | thin | none on Ubuntu's VTE 0.84 (no sixel) | truecolor | yes (Ptyxis, VTE 0.84) |
| xterm | thin | sixel with `-ti vt340` | 16, 256 or truecolor | yes (XTerm 407) |
| Konsole | thin | sixel if offered | truecolor | no |
| Alacritty | thin | none | truecolor | no |
| tmux, screen | thin | none | from TERM | no |
| macOS Terminal.app | thin | none | 256 | emulated only (no Mac yet) |
| iTerm2 | thin | iTerm2's inline images from 3.5 | truecolor | no (no Mac yet) |
| Warp | thin | none | truecolor | yes on Windows (v0.2026.12.02); no legacy-computing glyphs there; line height 1.0 for unbroken frames |
| Windows Terminal | thin | sixel from 1.22 (DA1); sextants from 1.22 | truecolor | yes (1.18 inbox, 1.25) |
| Windows console (cmd, PowerShell) | thin | none; Consolas' symbols only | truecolor | yes (Windows 11 26H2) |
| anything else | thin | sixel if offered | 256 unless COLORTERM | — |

The equalizer (`Alt+G`) is mpv's: a preamp and 10 bands (`lavfi=[volume, superequalizer]`), with
presets (Flat, Electronic, Rock, Pop, Dance, Club, Classical, Full Bass, Full Treble, Vocal, Soft);
`ytm eq Rock`.

## The CLI

Every command talks to the daemon and starts it if needed. Add `--json` for raw results. The
commands are the player's actions, one for one:

```console
$ ytm play "daft punk get lucky"        # --next, --queue, --id <videoId>, --playlist <id>
$ ytm now | search "bonobo" | artist "Daft Punk" | album "random access memories"
$ ytm queue | queue add "tycho awake" | queue next "…" | queue rm 3 | queue mv 4 2 | undo | queue clear
queued #2: Awake — Tycho                  # the player's numbers: the playing song is 1, the next 2
$ ytm radio | artist | album              # without arguments: from the playing song
$ ytm pause | resume | toggle | next | prev | seek 90 | seek +10 | vol 40 | vol -5
$ ytm like [on|off] | shuffle [on|off] | repeat [on|off] | radio [--id <videoId>]
$ ytm mood debugging --reason "tests failing" | moods | taste [--refresh] | history | dj on|off
$ ytm library | library likes | library playlist "Night Drive" --offset 50 --limit 50   # read only
$ ytm shuffle-play "Night Drive" | play --playlist "Night Drive"   # a playlist by id or by name
$ ytm theme cyan --bg plum | lang en | panel visualizer off | view library | viz scope | keys
$ ytm stop
```

`view`, `panel`, `viz`, `fullscreen`, `windows`, `retry` and `quit` act on the open player.
Queue positions count from the playing song, as the player shows them: `▶` is playing, 1 is next.
The daemon listens on `$XDG_RUNTIME_DIR/ytm/ytm.sock` (newline-delimited JSON-RPC 2.0) and exits
after 10 minutes with nothing playing and no clients.

## Agents: DJ mode

```console
$ ytm agent install
```

adds the `ytm` MCP server to Claude Code (`claude mcp add --scope user ytm -- <ytm> mcp`) and
links the `ytm-dj` skill into `~/.claude/skills/` unless `npx skills add` already put it there.
For other agents it prints the MCP command (`ytm mcp`, stdio) and an AGENTS.md snippet.
`ytm agent uninstall` reverses it. By hand, Claude Code:

```console
$ claude mcp add --scope user ytm -- ytm mcp
```

Any other MCP client takes the same stdio server in its MCP settings (Cursor's `mcp.json` and most
others use this shape):

```json
{ "mcpServers": { "ytm": { "command": "ytm", "args": ["mcp"] } } }
```

Then ask your agent for music ("put on something for debugging", "skip this", "louder"), or let
it set a mood when work starts and ends.

![Claude Code beside ytm: "ponme Otra Noche en Miami de Bad Bunny desde el 1:22" plays it from there, then "baja a 35" lowers the volume](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/media/chat-control.gif)

The MCP server has one tool per player action (`ytm_play`, `ytm_next`, `ytm_queue_add`,
`ytm_set_mood`, `ytm_queue_undo`, `ytm_open_artist`…), the same list as the keys and the CLI; the
full table is in [skills/ytm-dj/SKILL.md](skills/ytm-dj/SKILL.md). When an agent picks the music,
the player says so: `◆ Agent pick · taste: Bonobo · calm · no vocals` under the artist, a DJ row in
the sidebar, and a toast with the reason after every agent change, which `U` undoes.

Agents set a mood at natural boundaries (tests fail → `debugging`, a PR merges → `celebrate`…), and
ytm builds 12 tracks from your taste: your top artists' songs, similar artists (only when they're in
your library or their own similar artists overlap yours), radio from your liked songs; ranked by
the mood with the audio's measured energy (first 20 s, cached) and lyrics; content farms (sleep,
rain, "music for…", hours-long mixes) blocked; at least 70 % by your or similar artists. Every
track says why (`taste: Daft Punk · steady · no vocals`): `ytm queue`, and the player. The mood's
energy is a cap (its energy + 0.2), and moods without vocals prefer instrumental versions. Your own
queued songs stay in front of a mood's. The daemon enforces what agents may do:

- On their own, agents only read, add songs after your own picks (queue add, play next, radio)
  and set moods, each with a short reason you see on the row and in a toast.
- Those changes wait 20 minutes after you last changed the music (`user-picked`) and come at most
  once every 10 minutes (`rate-limited`).
- Anything else (skip, pause, seek, volume, remove, clear, undo, shuffle, like, theme…) happens
  only when you asked the agent for it (`userAsked: true`).
- `ytm dj off` (or `D`) turns agents into read-only observers.

![A real Claude Code session beside ytm: three tests fail and the agent queues the user's song for failing tests (MEUTE - Reset, from the project's CLAUDE.md); ten minutes later it fixes the bug, the tests pass and it queues the one for green (Bad Bunny - Otra Noche en Miami)](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/media/agent-dj.gif)

Taste (top artists from your liked songs, playlists and local plays) and history stay on this
machine, in `~/.local/state/ytm/`.

## Files

| Path | What |
|---|---|
| `~/.config/ytm/cookies.txt` | Cookies (0600) |
| `~/.config/ytm/state.json` | Volume, EQ; under `ui`: background, accent, language, icons, images, visualizer, the panels per layout |
| `~/.cache/ytm/art/` | Cover art, downloaded once and decoded to RGBA |
| `~/.local/state/ytm/` | `history.jsonl`, `taste.json`, `features.json`, `tier.json`, `agent.jsonl`, `daemon.log` |
| `$XDG_RUNTIME_DIR/ytm/` | The daemon's socket and pidfile |

## Benchmark

ytm (TUI + daemon + mpv) against YouTube Music in one Chrome tab, same song, 60 s, median of 3:
[docs/BENCHMARK.md](docs/BENCHMARK.md) (`npm run bench`). About 4 % of a core with the Terrain in a
cell terminal, about 15 % where it's a kitty image (Ghostty, kitty); time to audio 4–5 s cold, a
third of a second for a prefetched song.

## Development

```console
$ git clone https://github.com/ohernandezdev/ytmusic-tui && cd ytmusic-tui
$ npm install
$ ./bin/ytm doctor          # runs src/*.ts directly with Node 24+
$ ytm dev components        # every design-system component in every state, at your theme and language
$ npm run build             # dist/, what the npm package ships (Node won't strip types under node_modules)
$ npm run shots             # regenerates docs/screens/ from the demo library (images live on the qa-assets branch)
$ npm run bench             # docs/BENCHMARK.md
$ YTM_AUDIT_PATTERNS=~/private/patterns.txt npm run audit:public   # fails if a tracked file has a private string
$ npm run release:check     # packs, installs the tarball in a fresh HOME, runs it, scans tree and tarball for secrets
```

The code: `src/ui/components/` (the design system: every component draws from theme tokens and
`t()` strings), `src/tui/` (the controller and the screens, which compose components only),
`src/actions/` (every action once: the TUI's keys, the CLI and MCP are bound from it),
`src/daemon.ts` (playback, queue, moods), `src/i18n/` (the only place with other languages).

Screenshots and examples use the demo library or well-known public songs, never a real account.

Roadmap: [ROADMAP.md](ROADMAP.md) lists the features planned next, in order.

Two suites, both end to end through the real daemon, mpv (volume 0), the CLI, the TUI and MCP
(no mocks):

```console
$ npm test                  # deterministic: no network, no account, the same result every run
$ npm run test:live         # today's YouTube Music and real streams, signed out, before a release
$ npm run fixtures:record   # re-records what npm test replays (network on), then replays it with the network blocked
```

- **`npm test`** (`test/*.test.ts`) replays recorded YouTube Music answers (`test/fixtures/http/`,
  `src/fixtures.ts`): a request without a recording fails and is listed in `test/fixtures/misses.log`.
  It runs as the demo account (a made-up library), and every song streams from one of eight local
  test songs of known energy (no yt-dlp). The recordings are made signed out: a signed-in request,
  or an answer that holds an account's data, is refused, never written. Choices that are random in
  the app (a mood's seed artists, a shuffle) use a fixed seed under the recordings, and answers come
  at a network's pace (100 ms). Timing checks measure the test's own work (a frame's CPU time on the
  TUI's main thread, a held daemon), not wall time another process can steal.
- **`npm run fixtures:record`** runs `npm test` with the network on into a fresh
  `test/fixtures/http/`, scans the recordings' text (account data fails it; a hit on the private
  word list is printed by number for you to look at: a public song credit can match), then replays
  them with the network blocked (`bwrap --unshare-net`) and lists any request without a
  recording. A cold mood plays whichever of its first songs is measured within the cap first, so
  the covers the screen asks for depend on the machine's load: the covers of every song a recorded
  search answered are recorded too, and covers a replay still lacked are recorded before it
  replays again (three times at most); any other missing answer fails the recording. Inside that sandbox root's files aren't root's, so the two `test/deps.test.ts` checks
  of directory ownership are skipped there with that reason. Re-record after a change to what the
  app asks YouTube.
- **`npm run test:live`** (`test/live/*.test.ts`): today's YouTube Music, real streams through
  yt-dlp, signed out like every test (`test/guard.ts`: no test has your account). Its assertions are
  invariants only, never what YouTube happens to return: a search finds songs with video ids, a
  song plays within 30 s, pause reaches mpv, an agent's mood answers within the MCP client's 60 s,
  no queued song is over its mood's energy cap or unmeasured, the daemon stays within its 150 MB
  just after a DJ mood (`test/live/memory.test.ts`: that peak isn't steady enough for `npm test`),
  and the pinned mpv, yt-dlp and ffmpeg builds verify against their SHA-256
  (`test/live/deps*.test.ts`). When YouTube's bot check refuses a signed-out stream, the test that
  needed it is skipped with that reason, never passed. It isn't a gate on every push;
  `npm run release:check` reminds you of it.
- Invariants that caught real bugs are in both: the energy cap (`test/dj.test.ts` on recordings with
  made-up energies, `test/live/dj.test.ts` on today's YouTube) and the memory budgets while playing
  (`test/memory.test.ts`, run again by `test/live/memory.test.ts`).

They never use your account or your files: `test/guard.ts` gives every test process a config,
state, cache and runtime dir of its own (signed out; the demo account is the signed-in one), and
ytm stops any test process that reaches for yours. Each test file runs its own daemon in those
temporary dirs (`YTM_RUNTIME_DIR` with mpv's socket in it), never in `$XDG_RUNTIME_DIR` beside
yours, and kills it on the way out even after a failure. `npm run guard:isolation` runs the suite against a stand-in user daemon and checks it
was never touched. The tests read the English strings. They run without `--test-force-exit`: with
it, Node ended test files before their last tests ran and still reported a pass (16 of 24 runs of
`test/components.test.ts` lost tests).

- `test/components.test.ts`, `test/tokens.test.ts`: every component in every state; contrast over
  every background × accent preset.
- `test/actions.test.ts`: every action has a CLI and an MCP binding, keys don't collide.
- `test/tui.test.ts`, `test/faults.test.ts`, `test/queue.test.ts`: the player end to end (search,
  play, pause, keys, mouse, pages, panels, theme, every size from 12×1 to 300×100, frame time,
  faults and recovery, the queue's order and undo).
- `test/static.test.ts`: `tsc`, `ytm doctor`, screens draw only through components, no untranslated
  string, English everywhere but the string tables.

## License

MIT © 2026 Omar Hernández. See [LICENSE](LICENSE).
