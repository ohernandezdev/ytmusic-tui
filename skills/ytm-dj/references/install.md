# Installing ytm

Follow these steps in order on the user's machine. ytm runs on Linux (tested) and macOS
(untested). Windows isn't supported: suggest WSL.

**Never run `sudo` without asking.** Show the exact command, say what it installs, and run it
only after the user agrees (or let them run it). Commands without `sudo` (npm, uv, pipx, brew)
can run directly.

## 1. The CLI

```sh
command -v ytm || npm i -g @ohernandezdev/ytm
```

- `npm i -g` fails with `EACCES`: npm's global prefix needs root. Don't use `sudo npm`; set a
  user prefix instead: `npm config set prefix ~/.local` (then `~/.local/bin` must be on PATH).
- For a single try without installing: `npx -y @ohernandezdev/ytm doctor` (prefix every command
  with `npx -y @ohernandezdev/ytm` instead of `ytm`). Install it for daily use and for the MCP
  server.

## 2. System requirements

```sh
ytm doctor
```

It prints one line per requirement (`ok` or `missing` with the install command for this system)
and exits 1 when one is missing. `ytm doctor --json` gives the same as JSON (`checks[].fix`). It
needs:

| Requirement | Why |
|---|---|
| Node.js ≥ 24 | runs ytm |
| mpv | plays the audio |
| ffmpeg | decodes the stream for the visualizers and the DJ's energy measure |
| yt-dlp with `yt-dlp-ejs` | resolves streams; without `yt-dlp-ejs` YouTube offers no audio formats |
| `secretstorage` (Linux) | lets yt-dlp decrypt Chrome's cookies for `ytm login` |

The commands, per system (`ytm doctor` picks the right one):

| System | Node.js ≥ 24 | mpv + ffmpeg |
|---|---|---|
| Debian, Ubuntu (apt) | `node -v`; if older, from [nodejs.org](https://nodejs.org) or `fnm install 24` | `sudo apt install mpv ffmpeg` |
| Fedora (dnf) | same as above | `sudo dnf install mpv ffmpeg-free` |
| Arch (pacman) | `sudo pacman -S nodejs npm` | `sudo pacman -S mpv ffmpeg` |
| macOS (Homebrew) | `brew install node` | `brew install mpv ffmpeg` |

yt-dlp: distribution packages are often too old and lack the challenge solver. Install it per
user with uv or pipx (no sudo):

```sh
# Linux
uv tool install yt-dlp --with yt-dlp-ejs --with secretstorage
# or
pipx install yt-dlp && pipx inject yt-dlp yt-dlp-ejs secretstorage

# macOS
uv tool install yt-dlp --with yt-dlp-ejs
```

No uv or pipx? `curl -LsSf https://astral.sh/uv/install.sh | sh` (uv, no sudo), or the
package: `sudo apt install pipx` / `sudo dnf install pipx` / `sudo pacman -S python-pipx` /
`brew install uv`.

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
