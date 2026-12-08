# Platforms: Linux, macOS, Windows

Status, 2026-12-06: Linux is tested. macOS is audited and fixed from Linux, and waits for the
owner's test on a real Mac (§5). Windows isn't supported yet (WSL works): §4 lists what a native
port needs, and nothing added here makes it harder.

`npm run check:macos` (scripts/check-platform.ts, run by `npm test` in test/platform.test.ts)
fails when runtime code (src/, bin/ytm) adds a Linux-only call without a platform branch: /proc
and /sys, fixed Linux paths (/usr/bin, /run/user, /etc), freedesktop tools (xdg-open, fc-cache,
notify-send, playerctl, gdbus), D-Bus, process tools whose flags differ between GNU and BSD
(pgrep, ps, script, stty, which), GNU-only flags (sed -i, grep -P, readlink -f), POSIX ids
without `?.` (process.getuid), and signals Windows lacks. A hit passes when the line, or one of
the 8 above it, tests `process.platform`, or when the line says `platform-ok: <why>`; a file that
runs on one OS only says `platform-only: <os>` in its first 20 lines.

## 1. Summary

| Area | Found | Fixed here | Needs a real Mac | Handed off / by design |
|---|---|---|---|---|
| Paths and sockets (P) | 5 | 3 | 1 | 1 by design |
| Tools on PATH (T) | 5 | 4 | 1 | — |
| `ytm doctor` (D) | 5 | 4 | 1 | — |
| `ytm login` cookies (L) | 4 | 3 | 2 | — |
| Processes and signals (S) | 4 | 0 | 1 | 3 fine as is |
| Fonts (F) | 5 | 0 | 2 | 4 → feat/fidelity (F2 blocks `ytm fonts install`) |
| Terminals and keys (X) | 9 | 0 (D5 is the doctor hint) | 6 | 7 → feat/fidelity |
| Tests and scripts (Q) | 9 | 4 | 2 | 3 Linux-only dev tooling |
| Node APIs (N) | 5 | 2 | — | 3 fine as is |
| **Total** | **51** | **20** | | |

"Needs a real Mac" overlaps the other columns: a fix made here can still need the Mac to confirm.

## 2. Audit

Line numbers are on this branch (feat/macos); "was" points at main before it.

### P: paths and sockets

| # | Where | Linux | macOS | Fix |
|---|---|---|---|---|
| P1 | src/paths.ts:28 (was :10) | `$XDG_RUNTIME_DIR/ytm` (/run/user/1000) | No XDG_RUNTIME_DIR: the socket went to `$TMPDIR/ytm-<uid>/ytm`, and macOS's dirhelper deletes files in `$TMPDIR` nobody opened for 3 days, so a daemon playing for days would lose its socket and every client would start a second daemon. | **Fixed.** macOS: `${XDG_STATE_HOME:-~/.local/state}/ytm/run`. Linux unchanged (test: platform.test.ts "paths"). |
| P2 | src/paths.ts:9, :39 | `sun_path` is 108 bytes | 104 bytes; a long `$TMPDIR` or home made `listen()` fail with an unclear error. | **Fixed.** `pickRuntimeDir` takes the first candidate whose `ytm.sock` fits (XDG_RUNTIME_DIR, the state dir on macOS, `$TMPDIR`, `/tmp`). |
| P3 | src/player.ts:62 (was :62), src/paths.ts:64 | mpv's IPC socket in `$XDG_RUNTIME_DIR` | In `$TMPDIR` (~49 bytes + `ytm-<pid>.sock`: fits). dirhelper deleting it later is harmless: the daemon keeps its connection open. | **Fixed** (guard): falls back to `/tmp` if the name wouldn't fit. |
| P4 | src/config.ts:6, src/paths.ts:71, src/art.ts:54, src/ui/icons/raster.ts:20, src/ytmusic.ts:164 | XDG dirs | ~/.config/ytm, ~/.local/state/ytm, ~/.cache/ytm, not ~/Library/…. | **By design**, kept: the README, the skill and the agents' instructions name these paths, and CLI tools on macOS (gh, git, nvim) use the same. |
| P5 | src/paths.ts, src/daemon.ts:164 | Unix socket, chmod 0600 | Same (works). | Windows: §4 W1. |

### T: tools on PATH

| # | Where | Linux | macOS | Fix |
|---|---|---|---|---|
| T1 | src/doctor.ts:13 (was :8) | PATH + ~/.local/bin | Homebrew's bin (/opt/homebrew/bin on Apple Silicon, /usr/local/bin on Intel) is on PATH only in a login shell: Claude Desktop, an app from the Dock or launchd get `/usr/bin:/bin:/usr/sbin:/sbin`, so mpv, ffmpeg and yt-dlp were "missing". | **Fixed.** `extraBinDirs` adds `$HOMEBREW_PREFIX/bin`, /opt/homebrew/bin, /usr/local/bin, /opt/local/bin (MacPorts) on macOS. `YTM_PATH_ONLY=1` turns it off (tests). |
| T2 | src/doctor.ts:54, src/main.ts:93 | children inherit the session PATH | mpv runs yt-dlp, yt-dlp runs `node` (`--js-runtimes node`), and none of them search Homebrew's dir. | **Fixed.** `childPath()`: on macOS PATH gets the missing extra dirs and this Node's directory appended, once, at startup (so the daemon, mpv and yt-dlp inherit it). Linux PATH unchanged. |
| T3 | src/doctor.ts:24 | — | — | **Fixed** for Windows: `findExecutable` tries PATHEXT (`mpv.exe`). |
| T4 | src/launch.ts:32 (was :35) | `/(^|\/)node$/` on execPath | Same. Windows: `node.exe` and `\` failed it, so the daemon would run on a PATH lookup. | **Fixed.** `isNode()` on the basename; `windowsHide: true` on the detached daemon (no console window on Windows, ignored elsewhere). |
| T5 | src/launch.ts:16 | glibc `MALLOC_*` for the daemon | libmalloc ignores them. | Fine as is. Memory on macOS: the owner's run of `ytm now` / Activity Monitor (§5 step 10). |

### D: `ytm doctor`

| # | Where | Linux | macOS | Fix |
|---|---|---|---|---|
| D1 | src/doctor.ts:81 | apt/dnf/pacman hints | `brew install mpv` / `brew install ffmpeg` (already). Node: now `brew install node`. | **Fixed** (node hint). |
| D2 | src/doctor.ts:170 | `secretstorage` line | No line: Chrome's key is in the Keychain, read with `security`, no Python package. | Already right; now tested. |
| D3 | src/doctor.ts:108 | `uv tool install yt-dlp --with yt-dlp-ejs --with secretstorage` | `uv tool install yt-dlp --with yt-dlp-ejs`, prefixed `brew install uv && ` when uv is missing. | **Fixed.** |
| D4 | src/i18n/en.ts:150, es.ts:152, src/player.ts:72 | The mpv-missing help said `sudo apt install mpv` on every system (wrong on Fedora and Arch too). | Said apt. | **Fixed.** `{cmd}` from `installHint("mpv")` (src/tui/screens/parts.ts:241). |
| D5 | src/doctor.ts:124 | — | Option+letter types a character (⌥V is √) in Terminal.app, iTerm2, Ghostty and kitty by default, so every Alt shortcut (Alt+V, Alt+E, Alt+B, Alt+H, Alt+G) never arrives. | **Fixed (hint)**: on macOS `ytm doctor` prints `--  keys …` with the setting for the terminal it runs in (TERM_PROGRAM). WezTerm's left Option already sends Alt. The keys themselves: X7. |

### L: `ytm login` (yt-dlp `--cookies-from-browser`)

| # | Where | Linux | macOS | Fix |
|---|---|---|---|---|
| L1 | src/auth.ts:85, src/main.ts:15 | GNOME keyring / KWallet via secretstorage | Chrome, Brave, Edge, Chromium keep the cookie key in the Keychain ("Chrome Safe Storage"); macOS shows a password prompt for `security` the first time. Deny → cookies can't be decrypted → "not signed in". | **Fixed (messages)**: `ytm login` says the prompt is coming; a Keychain error and "not signed in" say to choose Allow. Needs the Mac: the prompt's real wording. |
| L2 | src/auth.ts:93, src/main.ts:79, src/actions/registry.ts:772 | — | `--browser safari` reads `~/Library/Containers/com.apple.Safari/Data/Library/Cookies/Cookies.binarycookies`, which needs Full Disk Access for the terminal app (EPERM "Operation not permitted" otherwise). | **Fixed (messages)**: `safari` in the usage, the login action and the skill; the EPERM error says how to grant Full Disk Access. Needs the Mac. |
| L3 | src/auth.ts:101 (was src/main.ts:34) | "open music.youtube.com in Chrome" for any browser | same | **Fixed**: names the browser used. |
| L4 | src/auth.ts:50, :64 | `~/.config/google-chrome/Local State` | `~/Library/Application Support/Google/Chrome/Local State` (already right, also Brave/Edge/Chromium). Firefox's profiles: yt-dlp finds `~/Library/Application Support/Firefox/Profiles` itself. | Fine as is. |

### S: processes and signals

| # | Where | Note |
|---|---|---|
| S1 | src/daemon.ts:47, src/tui/app.ts:2463 | SIGTERM/SIGINT/SIGHUP: same on macOS. Windows can't deliver SIGTERM to Node (`kill` there terminates): §4 W3. |
| S2 | src/player.ts:97, :307 | mpv is SIGKILLed when the daemon exits, SIGTERM then SIGKILL on quit: same on macOS. |
| S3 | src/launch.ts:45 | `detached: true` makes the daemon a process group leader on macOS too (test/helpers.ts kills `-pid`). |
| S4 | — | No `open` / `xdg-open` anywhere in runtime code (grep): nothing to branch. Needs the Mac: whether mpv (`--no-video --idle`) shows a Dock icon (§5 step 7). |

### F: fonts (src/fonts.ts belongs to feat/fidelity: report only, §3)

| # | Where | macOS |
|---|---|---|
| F1 | src/fonts.ts:15 | Installs to `$XDG_DATA_HOME/fonts/ytm-nerd-symbols` (~/.local/share/fonts): CoreText never looks there. macOS: `~/Library/Fonts`. |
| F2 | src/fonts.ts:27, :61 | **Blocker on macOS.** `nerdFontInstalled()` asks `fc-list`, which macOS doesn't have: it returns false, so `ytm fonts install` throws "fontconfig doesn't list Symbols Nerd Font" after installing, and Settings › Icons › Nerd never sticks (src/tui/app.ts falls back to Unicode). macOS: the font file exists in `~/Library/Fonts` (or `/Library/Fonts`), or `system_profiler SPFontsDataType` (slow) lists the family. |
| F3 | src/fonts.ts:60, :53 | `fc-cache`: not on macOS (its failure is ignored; CoreText picks a new file in ~/Library/Fonts up by itself, skip it on darwin). `tar -xJf`: macOS's bsdtar reads xz (also Windows 10+ tar.exe). check:macos tolerates fonts.ts as its only KNOWN entry. |
| F4 | src/fonts.ts:33 | EXDEV: fixed on main (work dir beside the destination, copy fallback). Fine on macOS. |
| F5 | — | Ghostty, kitty and WezTerm on macOS ship the Nerd Font symbols built in; Terminal.app and iTerm2 need the install (CoreText's fallback finds them in ~/Library/Fonts). The fc-list check would say "missing" even in Ghostty: on macOS those three can count as installed. |

### X: terminals and keys (terminal detection belongs to feat/fidelity: report only, §3)

| # | Terminal (TERM_PROGRAM / TERM) | Colors | Images | Notes |
|---|---|---|---|---|
| X1 | Terminal.app (`Apple_Terminal` / xterm-256color) | No COLORTERM → the renderer (tui `colorDepthOf`) uses 256 colors. macOS 26 Terminal is reported to draw 24-bit color, but reports conflict by build (466 vs 470) and nothing confirms it sets COLORTERM. | No kitty, no sixel → sextants. | Owner checks `echo $COLORTERM $TERM_PROGRAM_VERSION` (§5). |
| X2 | Terminal.app | | CONFIRMED (owner capture 2026-12-07): no macOS font has the legacy-computing blocks (U+1FB00…) or octants: "?" boxes on the button sides, the pause, shuffle/repeat, the waveform and the meters. | Profile `glyphs: "mac"`: only SF Mono or Menlo (their cmaps; Menlo ships with every macOS, test/fixtures/macos-fonts.json), braille, Nerd icons and song text (src/ui/glyphs.ts; test/macos-glyphs.test.ts). |
| X3 | iTerm2 (`iTerm.app`, LC_TERMINAL=iTerm2 / xterm-256color) | COLORTERM=truecolor | Same "?" boxes as X2 (Menlo). Images: its own OSC 1337 inline images from 3.5 on (stretched to the cells, `doNotMoveCursor`), never its sixel. | Needs the Mac: §5 step 0. |
| X10 | Orca's terminal (xterm.js + addon-image) | truecolor | CONFIRMED in xterm.js with SF Mono 14: CSI 16t says 9 px for an 8.66 px cell, so images overran their cells; erased images wiped the hint bar's new letters. ytm reads the exact cell from XTSMGRAPHICS and redraws erased cells. Homebrew's ffmpeg has no librsvg: icons fell back to glyphs; ytm now rasterizes them itself. | `npm run check:keycaps`. |
| X4 | Ghostty (`ghostty` / xterm-ghostty) | truecolor | kitty graphics (same as Linux). | Same code path as the owner's Linux Ghostty. |
| X5 | kitty (xterm-kitty) | truecolor | kitty graphics. | Same as Linux. |
| X6 | WezTerm (`WezTerm` / xterm-256color) | truecolor | tui sends kitty only for kitty/Ghostty → sextants (sixel when DA1 says so). | Could be `sixel` by profile. |
| X7 | all but WezTerm | | | Alt shortcuts need Option-as-Alt (D5). Fix in the key handling, beyond doctor's hint: either a non-Alt chord for each panel toggle (the Windows menu `W` already reaches them all) or accept the characters a US layout types (⌥V √, ⌥B ∫, ⌥H ˙, ⌥G ©; ⌥E is a dead key and can't be mapped). Owner's layout is Spanish ISO: only a real Mac tells which characters arrive. |
| X8 | Terminal.app | | | Focus reporting (?1004) and CSI 16t (cell size): unknown answers; the code has defaults for both. |
| X9 | tmux on macOS | | | Same as Linux (`mux` → no kitty images). |

### Q: tests and scripts

| # | Where | Note | Fix |
|---|---|---|---|
| Q1 | test/memory.test.ts:37 (was :37–71) | Read /proc (pid tree, VmRSS, comm, PSS). | **Fixed**: test/helpers.ts `processTable` and `rssMb` use `ps -A -o pid=,ppid=,comm=` and `ps -o rss=` off Linux (cross-checked against /proc in platform.test.ts); PSS is Linux-only (printed as 0). The budgets are calibrated on Linux; macOS counts RSS differently, so a miss there is a number to look at, not a bug. |
| Q2 | test/memory.test.ts:119 (was :136), scripts/bench.ts:125 | `script -qfec "<cmd>" /dev/null` is util-linux syntax; BSD script takes `script -q /dev/null sh -c "<cmd>"`. | **Fixed** in the test (`ptyCommand`); bench keeps util-linux syntax behind its Linux-only guard (Q5). |
| Q3 | test/faults.test.ts:62 (was :59) | Symlinked `/usr/bin/ffmpeg` (Homebrew's is elsewhere); expected `sudo apt` in the help. | **Fixed**: `findExecutable("ffmpeg")`, `YTM_PATH_ONLY=1`, the help checked against `installHint` off apt. |
| Q4 | test/helpers.ts:70 | `pkill -KILL -f -- <ERE>`: BSD pkill takes the same flags and extended regexes. | Fine; confirm on the Mac. |
| Q5 | scripts/bench.ts:14 | /proc, `getconf CLK_TCK`, Xvfb, /usr/bin/google-chrome. | **Fixed**: says it's Linux-only and exits 2 off Linux. |
| Q6 | scripts/ghostty.ts, shots-ghostty.ts, thumbs-ghostty.ts | Xvfb and /tmp/.X11-unix: Linux-only dev tooling (feat/fidelity's). | Untouched. |
| Q7 | scripts/ansi-png.ts:21 | `~/.cache/ms-playwright` and `chrome-headless-shell-linux64`; macOS: `~/Library/Caches/ms-playwright`, `chrome-headless-shell-mac-arm64`. | Report only (shots tooling). |
| Q8 | test/static.test.ts:8, test/public.test.ts, test/dj.test.ts, test/mcp.test.ts, test/queue.test.ts | Need the real account (cookies, taste): 9 tests fail signed out on main and on this branch alike. | Owner's run. |
| Q9 | test/dj.test.ts:16 | Reads ~/.local/state/ytm/history.jsonl: same path on macOS (P4). | Fine. |

### N: Node APIs

| # | Note |
|---|---|
| N1 | `fs.watch`: not used. |
| N2 | `process.getuid` only as `getuid?.()` (src/paths.ts; tui's agent/serve.js too): Windows-safe. check:macos enforces it. |
| N3 | Path separators: `isNode` (T4) was the only `/` assumption; check-platform normalizes `\`. |
| N4 | src/agent.ts:49: the skill symlink is a `junction` on Windows (no admin rights); the type is ignored elsewhere. **Fixed.** |
| N5 | `chmod`/`mode` 0600/0700: no-ops on Windows, effective on macOS. Fine. |

## 3. Handoff to feat/fidelity (fonts and terminal profiles)

What macOS needs, for the branch that owns src/fonts.ts and terminal detection:

1. **Fonts (F1, F2, F3, F5).** On darwin, `fontsDir()` = `~/Library/Fonts` (files directly in it,
   named `SymbolsNerdFont-Regular.ttf` / `SymbolsNerdFontMono-Regular.ttf`); no `fc-cache`.
   `nerdFontInstalled()` on darwin = a `SymbolsNerdFont*.ttf` in `~/Library/Fonts` or
   `/Library/Fonts` (no `fc-list`): today `ytm fonts install` throws on every Mac (F2). Then
   remove the `src/fonts.ts` KNOWN entry in scripts/check-platform.ts (the check fails on a stale
   entry, so it will say so). Icons `auto` → `nerd` without an install when TERM_PROGRAM is
   `ghostty` / `WezTerm` or TERM is `xterm-kitty` (built-in symbols).
2. **Profiles.** Keyed on TERM_PROGRAM (Apple_Terminal, iTerm.app, WezTerm, ghostty) plus TERM
   (xterm-kitty, xterm-ghostty) and LC_TERMINAL=iTerm2 (survives ssh):
   - Apple_Terminal: 256 colors unless COLORTERM says truecolor; images `half` (X2); no kitty, no sixel.
   - iTerm.app: truecolor; images: OSC 1337 once the renderer can send it, else sextants rather
     than DA1's sixel until the Mac shows sixel placing right (X3).
   - WezTerm: truecolor; sixel (DA1) or sextants.
   - Ghostty / kitty: unchanged (kitty graphics).
3. **Keys (X7).** The Alt panel toggles don't arrive on macOS by default; doctor now prints the
   per-terminal setting (D5). The real fix is in the key layer: see X7.

## 4. Windows (not now; nothing here blocks it)

| # | What | Native Windows needs |
|---|---|---|
| W1 | Daemon socket (src/paths.ts) | A named pipe, `\\.\pipe\ytm-<user>` (net.Server listens on it the same way); no chmod; no pidfile cleanup by path. |
| W2 | mpv IPC (src/player.ts) | mpv's `--input-ipc-server` takes a pipe name on Windows (`\\.\pipe\ytm-mpv-<pid>`). |
| W3 | Shutdown (src/daemon.ts:47) | SIGTERM can't be delivered: stop through the `quit` RPC; SIGINT/SIGBREAK for the console. |
| W4 | Cookies | yt-dlp reads Chrome's key through DPAPI; Chrome ≥ 127's app-bound encryption blocks it: Firefox or a cookies.txt. |
| W5 | Tools | `winget install mpv ffmpeg` (or scoop), `uv tool install yt-dlp --with yt-dlp-ejs`; findExecutable already tries PATHEXT. |
| W6 | Terminal | Windows Terminal: truecolor, sixel since 1.22; `TERM` is unset (detect WT_SESSION). |
| W7 | Media keys | SMTC through mpv's own `--media-controls` and the same key bindings (§6). |

Already Windows-neutral: `getuid?.()`, PATHEXT lookup, `isNode`, `windowsHide`, junction symlink,
`os.tmpdir()`, `path.join` everywhere, and check:macos rejects new Unix-only calls.

## 5. macOS test plan (owner, on the Mac)

**0. Terminal check, first (2026-12-07; odd/tasks/macos-terminals.md).** In each of Orca's
terminal, Terminal.app, iTerm2 and Ghostty, at 160×48 or larger, run:

```sh
echo "$TERM_PROGRAM $TERM_PROGRAM_VERSION $LC_TERMINAL $LC_TERMINAL_VERSION $COLORTERM"
ffmpeg -hide_banner -decoders | grep -i svg    # empty: no librsvg (Homebrew's ffmpeg); ytm draws its icons itself
ytm doctor --terminal                          # profile, cell px (CSI 16t vs exact), images, glyph set, raw replies
ytm dev keycaps                                # every keycap, button and transport control; q closes
ytm dev arcade-digits                          # Arcade's score digits 0-9: images, full glyphs, macOS glyphs
```

Screenshot the `ytm dev keycaps` sheet in each (`keycaps-orca.png`, `keycaps-terminal.png`,
`keycaps-iterm.png`, `keycaps-ghostty.png`) and paste the `ytm doctor --terminal` output. What each
should show:

| Terminal | `doctor --terminal` | The sheet |
|---|---|---|
| Orca (xterm.js) | profile `xtermjs`, images `sixel`, cell e.g. `8.656×16` with "CSI 16t said 9×16" | Every key letter inside its rounded cap and the word after it whole; ♡ + ⋯ as images of one size; shuffle, prev, next, repeat images of one size; no slivers of old caps after Tab moves the focus. |
| Terminal.app | profile `apple`, images `cells`, glyphs "SF Mono or Menlo only"; `echo $TERM_PROGRAM_VERSION` 470 or later → 24-bit color | No "?" boxes anywhere. Right half of the sheet: ♡ ♥ + ••• in equal rounded boxes; the transport five equal boxes `⇄ ◀◀ ▐ ▌ ▶▶ ↻`. Covers in half blocks: smooth with 24-bit color, dithered (not banded) at 256. |
| iTerm2 | profile `iterm`, images `iterm` (3.5+; `cells` before) | Covers and thumbnails sharp (inline images), no "?" boxes, buttons as images with **no white box behind any icon, keycap, heart or badge**. The visualizer stays braille (only kitty draws it as an image). |
| Ghostty | profile `ghostty`, images `kitty` | Same as Linux Ghostty. |

Anything else is a finding: send the screenshot and the `doctor --terminal` lines. To compare by
hand, `ytm config set images half` turns images off (back with `ytm config set images auto`).

Use a terminal you don't mind changing settings in. Screenshots: ⌘⇧4, then Space, then click the
window (keeps the window's own frame). Put them in `docs/screens/macos/` on the `qa-assets` branch, with the names below.

1. **Install.**
   ```sh
   npm i -g @ohernandezdev/ytm
   ```
   Before the release the repo is private, so install from a checkout instead of `npm i -g`:
   ```sh
   brew install gh
   gh auth login
   gh repo clone ohernandezdev/ytmusic-tui ~/ytmusic-tui
   cd ~/ytmusic-tui && npm ci && npm link
   ```
   To update it: `cd ~/ytmusic-tui && git pull && npm ci`.
   (Node must be ≥ 24: `node -v`.) Nothing else: ytm brings mpv, yt-dlp and ffmpeg
   (docs/PROVISIONING.md).
2. **ytm's own tools** (the macOS builds in src/deps-manifest.ts: mpv.io's `macos-15-arm` /
   `macos-15-intel` app, `yt-dlp_macos`, martin-riedl.de's ffmpeg 9.1). In a fresh HOME with
   Homebrew off PATH, so ytm can't use a brew copy:
   ```sh
   H=$(mktemp -d); N=$(dirname "$(which node)")
   env -i HOME="$H" PATH="/usr/bin:/bin:$N" TERM="$TERM" "$(which ytm)" doctor
   ```
   → `ytm: downloading mpv 0.42.0, yt-dlp 2026.12.06, ffmpeg 9.1 (…)`, then `ready`, then `ok`
   for mpv, yt-dlp, yt-dlp-ejs and ffmpeg, each `(ytm's copy)`. Screenshot `deps-doctor.png`.
   Write down: any Gatekeeper dialog ("can't be opened", "unidentified developer": a finding),
   and the time it took. Then, same `env -i …`: `"$(which ytm)" deps` (paths under
   `$H/.local/share/ytm/bin`), `YTM_DEMO=1 "$(which ytm)" play "daft punk get lucky"` → sound
   through the Mac's output (mpv from the .app), `"$(which ytm)" now`, `"$(which ytm)" seek 60`,
   `"$(which ytm)" eq "Full Bass"`, then `"$(which ytm)" stop` and `rm -rf "$H"`.
3. **Doctor with your own setup.** `ytm doctor` → every requirement `ok`, no `secretstorage` line, a `--  keys` line
   naming your terminal's Option setting. Screenshot `doctor.png`. If Homebrew has mpv, ffmpeg or
   yt-dlp (with yt-dlp-ejs) recent enough, those lines name no "(ytm's copy)": ytm uses yours.
   Then also from a minimal PATH, the way an app from the Dock starts it: `env -i HOME="$HOME" PATH=/usr/bin:/bin "$(which node)" "$(which ytm)" doctor` → still `ok` for mpv, ffmpeg and yt-dlp.
4. **Login with Chrome.** `ytm login` → it warns about the Keychain; macOS asks for "Chrome Safe
   Storage": choose Always Allow → "Signed in as … (Premium)". Screenshot the prompt (`keychain.png`).
   Then `ytm logout`, run `ytm login` again and choose **Deny** once: the message must say to
   choose Allow. Finish signed in.
5. **Login with Safari.** `ytm login --browser safari` without Full Disk Access → the error says how
   to grant it (`safari-fda.png`). Grant it to the terminal (System Settings › Privacy & Security ›
   Full Disk Access), quit and reopen the terminal, run it again → signed in.
6. **Play from the CLI.** `ytm play "daft punk get lucky"`, `ytm now`, `ytm pause`, `ytm resume`,
   `ytm next`, `ytm vol 30`. Audio plays through the Mac's output.
7. **Daemon and mpv.** `ls ~/.local/state/ytm/run/` → `ytm.sock` and `ytm.pid` (not in $TMPDIR).
   Check the Dock while music plays: an mpv icon there is a finding (`dock.png` if so). `ytm quit`
   → `pgrep -l mpv` prints nothing.
8. **The TUI, per terminal**, at 160×48 or larger (Desktop layout) and once at 100×30 (Laptop):
   `ytm`, play something, open the visualizer (Alt+V), the queue (Alt+E), Settings › Images.
   - **Terminal.app**: first `echo $COLORTERM $TERM_PROGRAM_VERSION` (write it down). Screenshot
     `terminal-desktop.png`, `terminal-laptop.png`. Look at: the cover (sextants or tofu?), colors
     banded (256) or smooth, icons. Do Alt+V with "Use Option as Meta key" **off** first (write
     down what happens), then on.
   - **iTerm2**: `iterm-desktop.png`, `iterm-laptop.png`. Look at the cover in Images `auto`
     (sixel): placed right, or offset/scrolling? Then Images `sextant` for comparison.
   - **Ghostty**: `ghostty-desktop.png`, `ghostty-laptop.png`: should match Linux Ghostty (kitty
     covers). Alt keys with `macos-option-as-alt = left`.
9. **Fonts.** `ytm fonts install` in Terminal.app, reopen, Settings › Icons `nerd`: icons drawn?
   (Expected to fail until §3.1 lands; screenshot `fonts-terminal.png` either way.)
10. **Agent.** `ytm agent install` → `~/.claude/skills/ytm-dj` links to the package's skill and
   `claude mcp list` shows `ytm`. In Claude Code: "put some focus music on". For Claude Desktop
   (a GUI app with a minimal PATH), register `"command": "/opt/homebrew/bin/node", "args":
   ["/opt/homebrew/bin/ytm", "mcp"]` (Intel: /usr/local/bin) and ask for music there too.
11. **Tests.** In a checkout: `npm ci && npm test` (the 9 account tests need your login) and
    `npm run check:macos`. Send the summary lines (`ℹ pass`, `ℹ fail`) and any failure. Memory
    budgets (test/memory.test.ts) are calibrated on Linux: send the numbers it prints even if green.
12. **Media keys** (§6). Music playing, TUI closed: the keyboard's play/pause, next, previous
    (F7–F9 on a Mac keyboard; the Keychron's own keys) act on ytm (`ytm now` says so). Control
    Center › Now Playing shows "Title — Artist" (`now-playing.png`). Play something in Music.app
    for a second, then come back to ytm and press play: who gets the key? Then
    `ytm mediakeys off`: the keys do nothing to ytm; `ytm mediakeys on` again.

## 6. Media keys

Terminals never see the keyboard's media keys: the OS gives them to the active media player. ytm
takes them in the daemon, so they work with the TUI closed. Each key acts as the user (the
20-minute agent lock starts, as if the owner pressed the player's own button). Setting:
Settings › DJ › Teclas multimedia (Media keys), `ytm mediakeys on|off`, the MCP tool
`ytm_mediakeys`; saved as `mediaKeys` in state.json, on by default. Test daemons keep it off
(YTM_TEST_CLOCK=1) unless `YTM_MEDIA_KEYS=1`, so they never take the owner's keys.

| Key | Action |
|---|---|
| Play/Pause | toggle (plays the queue from the start when nothing has played) |
| Play / Pause | resume / pause |
| Stop | pause at 0:00 (MPRIS shows Stopped until something plays) |
| Next / Previous | the queue's next / previous (Previous after 3 s: back to 0:00) |
| Forward / Rewind | ±10 s |

### Linux: MPRIS2 (done)

src/mpris.ts registers `org.mpris.MediaPlayer2.ytm` on the session bus (`.instance<pid>` when
another ytm holds it) at /org/mpris/MediaPlayer2: root (Identity "ytm", CanQuit, CanRaise false)
and Player (PlayPause, Play, Pause, Stop, Next, Previous, Seek, SetPosition; PlaybackStatus,
Metadata with mpris:trackid, xesam:title, xesam:artist, xesam:album, mpris:length, mpris:artUrl
from the cover cache file, xesam:url; Position, Volume, Shuffle, LoopStatus, Can*; PropertiesChanged
on every change, Seeked when the position jumps). GNOME and KDE then route the media keys to ytm
and show it in their media controls. No session bus (SSH, headless): skipped silently.

src/dbus.ts is a minimal D-Bus client written for this (SASL EXTERNAL, the wire format, calls,
replies, signals): `dbus-next`, the usual pure-JS library, pulls a native optional module
(`usocket`, node-gyp) and seven packages unmaintained since 2022. Both modules load only in the
daemon, only on Linux (`import()` behind `process.platform`), never in the TUI or the CLI.

Tested for real (test/mediakeys.test.ts): a daemon on the session bus, driven with `busctl`
(playerctl isn't installed here; it sends the same calls) through play-pause, next, previous,
SetPosition, Seek, Stop, Play, Shuffle, LoopStatus, the setting off/on and Quit, asserting the
daemon's state; `gdbus monitor` sees PropertiesChanged and Seeked; the agent lock after a key.

### macOS: mpv's own media keys (implemented; needs the Mac)

Options:

1. **mpv's built-in support (chosen).** Homebrew's mpv is built with Swift and registers with
   MPRemoteCommandCenter and MPNowPlayingInfoCenter when `--input-media-keys=yes` (its default).
   macOS gives the keys to the app that plays audio, and mpv is the process playing it: a helper
   that plays nothing may never become the Now Playing app. No extra binary, nothing to build.
2. A Swift helper built on first run: needs Xcode's command line tools (swiftc), signing quirks,
   and it doesn't play the audio. Kept as the fallback (below).
3. `nowplaying-cli`: a client of MediaRemote that reads and controls *other* apps' Now Playing; it
   doesn't register a player. Wrong direction.

How it works (src/mediakeys.ts, src/player.ts): mpv turns a media key into its PLAYPAUSE, PLAY,
PAUSE, STOP, NEXT, PREV, FORWARD or REWIND key; the daemon binds each over mpv's IPC to
`script-message ytm-key <action>` and runs the action on the `client-message` event, so a key
does what the player's button does (the queue, not mpv's one-file playlist). Turned off, the keys
are bound to `ignore` and mpv starts with `--input-media-keys=no`. mpv's `media-title` is set to
"Title — Artist" for each track (`force-media-title`), so Now Playing doesn't say "videoplayback".

Verified here: pressing PLAYPAUSE and NEXT inside mpv (IPC `keypress`) toggles and skips the
daemon (test/mediakeys.test.ts), and media-title is the song. Needs the Mac: that mpv registers
the remote commands with `--no-video --idle` and no window (PLAUSIBLE: mpv's macOS app hub sets up
input without a video output), that Now Playing shows "Title — Artist", and which app owns the
keys when Music or a browser played last. Fallback if mpv doesn't take them without a window: a
~80-line Swift helper (MPRemoteCommandCenter + MPNowPlayingInfoCenter + a silent AVAudioEngine
node so macOS treats it as playing), built with `swiftc` on first use, talking to the daemon's
socket.

### Windows: SMTC (notes only)

mpv ≥ 0.40 drives SystemMediaTransportControls itself (`--media-controls=yes`, the default),
turning the overlay's buttons and the keys into the same PLAYPAUSE/NEXT/PREV keys: the bindings
above already handle them, and `force-media-title` names the song in the overlay. `mpv --register`
makes the overlay say "mpv" with its icon instead of "Unknown app". A native port needs only the
named-pipe IPC (§4 W2).
