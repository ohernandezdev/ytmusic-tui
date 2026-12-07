# Installing ytm

Follow these steps in order on the user's machine. ytm runs on Linux (tested) and macOS
(untested). Windows isn't supported: suggest WSL.

**Never run `sudo` without asking.** Show the exact command, say what it installs, and run it
only after the user agrees (or let them run it). Commands without `sudo` (npm, brew) can run
directly. Normally none is needed: `npm i -g @ohernandezdev/ytm` brings everything else.

## 1. The CLI

```sh
command -v ytm || npm i -g @ohernandezdev/ytm
```

- `npm i -g` fails with `EACCES`: npm's global prefix needs root. Don't use `sudo npm`; set a
  user prefix instead: `npm config set prefix ~/.local` (then `~/.local/bin` must be on PATH).
- For a single try without installing: `npx -y @ohernandezdev/ytm doctor` (prefix every command
  with `npx -y @ohernandezdev/ytm` instead of `ytm`). Install it for daily use and for the MCP
  server.

## 2. Requirements (ytm brings them)

```sh
ytm doctor
```

The first run fetches what ytm plays with (mpv, yt-dlp with yt-dlp-ejs, ffmpeg: about 107 MB,
once, into `~/.local/share/ytm/bin`, each pinned by SHA-256), unless the system already has a
recent-enough copy, which it uses instead. It prints one progress line, then one line per
requirement (`ok` or `missing`) and exits 1 when one is missing. `ytm doctor --json` gives the
same as JSON (`checks[].fix`). Only Node.js ≥ 24 must be there already: `node -v`; if older, from
[nodejs.org](https://nodejs.org), `fnm install 24`, `sudo pacman -S nodejs npm` (Arch) or
`brew install node` (macOS).

When a line still says `missing`:

- **No network, or a blocked one**: ytm says which of mpv, yt-dlp or ffmpeg it couldn't fetch. Run `ytm doctor` again once
  the network is back, or install the system's copy (the line's command).
- **No ytm build for this system** (ffmpeg on Alpine, mpv on macOS older than 15, a Linux older
  than glibc 2.35 for ffmpeg): `ytm doctor --fix` offers the system's package in one prompt
  (it needs `sudo`: ask the user first, as always).
- `ytm deps` shows where each tool comes from; `ytm deps update` re-verifies ytm's copies.

Run `ytm doctor` again until every line is `ok` (the `account` line may say `signed out`: that's
the next step, not a failure).

## 3. Sign in

```sh
ytm login                       # the Chrome profile Chrome last used
ytm login --browser firefox     # or chrome:"Profile 2", chromium, brave, edge, safari (macOS)
```

Tell the user what it does before running it: it reads their YouTube cookies from their browser
(through yt-dlp), keeps only the youtube.com and google.com ones in `~/.config/ytm/cookies.txt`
(mode 0600), and sends them only to YouTube. Nothing leaves the machine otherwise; `ytm logout`
deletes the file. They must be signed in to music.youtube.com in that browser first. On Linux
the keyring may ask to unlock. On macOS, Chrome-family browsers trigger a Keychain prompt
("Chrome Safe Storage": the user chooses Allow), and Safari needs Full Disk Access for the
terminal app.

It prints `Signed in as <name> (Premium|Free).` Signing in is optional: signed out, search and
playback work, but there's no library, likes or taste for the DJ. `YTM_DEMO=1 ytm` shows a
made-up library to try the player without an account.

## 4. Register the agent tools

```sh
ytm agent install
```

For Claude Code it adds the `ytm` MCP server (`claude mcp add --scope user ytm -- <ytm> mcp`) and
links this skill if it isn't installed yet. For other agents it prints the MCP command
(`ytm mcp`, stdio) to add in that agent's MCP settings, and an AGENTS.md snippet. Agents without
MCP can use the CLI with `--json`. A restart of the agent may be needed for new MCP tools.

## 5. Check

```sh
ytm doctor && ytm play "daft punk get lucky" && ytm now
```

Then tell the user: `ytm` opens the player in the terminal; the music keeps playing in the
background when it closes (`ytm stop` or `Q` stops it). From now on they can just ask you for
music.
