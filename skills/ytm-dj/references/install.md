# Installing ytm

ytm runs on Linux, macOS and Windows 10/11 x64 (natively, no WSL; tested in cmd, PowerShell,
Windows Terminal and Warp).

The install needs no root and no credentials. Three rules:

- **Never `sudo`** (nor `su`, `pkexec`, `doas`, `apt`, `dnf`, `pacman`): everything below installs
  into the user's home. If a step seems to need root, stop and tell the user instead.
- **Don't sign in.** Signed out, search and playback work. Run `ytm login` only when the user asks
  to sign in (step 4); it's never part of "install ytm" or "put some music on".
- **One command per step, exactly as written** (no pipes, no `export`, no `;` chains): each one
  is a single, readable approval for the user. The `ytm …` commands are pre-approved by the skill.

## 1. The CLI

```sh
npm i -g @ohernandezdev/ytm
```

This is the only step that asks the user (it installs a package). If it fails with `EACCES`,
npm's global prefix belongs to root (Node from a system package). Don't use `sudo npm`; install
into the user's home instead, in one command:

```sh
npm config set prefix ~/.local && npm i -g @ohernandezdev/ytm
```

`ytm` then lives in `~/.local/bin`. Run `command -v ytm` again and keep calling plain `ytm`. Only if
it finds nothing (`~/.local/bin` isn't on PATH), run `~/.local/bin/ytm` by its path for the rest of
this install, and tell the user to add `~/.local/bin` to PATH (a new terminal usually picks it up on
Ubuntu and Fedora).

`npm` missing, or `node -v` older than 24: Node.js 24 must be there first, installed per user (no
root): [fnm](https://github.com/Schniz/fnm) (`fnm install 24`) or the nodejs.org tarball unpacked
into `~/.local`. Tell the user; don't install Node with the system's package manager. On Windows,
Node.js 24 comes from nodejs.org's installer (the user runs it). In PowerShell, npm's `ytm.ps1`
doesn't run until scripts are allowed: call `ytm.cmd` instead, and tell the user that
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` (theirs to run, no admin) allows it.

## 2. Check (ytm fetches its player)

```sh
ytm doctor
```

The first run fetches what ytm plays with (mpv, yt-dlp, ffmpeg: about 107 MB, once, into
`~/.local/share/ytm/bin`, on Windows `%LOCALAPPDATA%\ytm\bin`, each pinned by SHA-256), unless the system already has recent copies.
Every line should say `ok`; `account signed out` is fine (it isn't a failure).

When a line still says `missing`:

- **No network, or a blocked one**: run `ytm doctor` again once the network is back.
- **No ytm build for this system** (ffmpeg on Alpine, mpv on macOS older than 15, Linux older
  than glibc 2.35): tell the user. `ytm doctor --fix` can install the system's package, but that
  needs root: it's the user's decision, never a step you take on your own.

## 3. Register the agent tools and play

```sh
ytm agent install
```

For Claude Code it adds the `ytm` MCP server (`claude mcp add --scope user ytm -- <ytm> mcp`;
its tools appear in the next session) and links this skill if it isn't installed yet. For other
agents it prints the MCP command (`ytm mcp`, stdio) and an AGENTS.md snippet.

```sh
ytm play "<what the user asked for>"
```

If it says `No sound: no audio device`, the machine has no sound server running (a server, a
container, an SSH session): tell the user; don't install audio packages.

Then tell the user in a few lines: what plays; `ytm` opens the player in the terminal and the music
keeps playing when it closes (`ytm stop` stops it); they're signed out, which plays music fine, and
`ytm login` (theirs to run) adds their library, likes and taste for the DJ. From now on they can
just ask you for music.

## 4. Sign in (only when the user asks)

```sh
ytm login                       # the browser Chrome last used
ytm login --browser firefox     # or chrome:"Profile 2", chromium, brave, edge, safari (macOS)
```

The user runs it, or you run it only after they asked to sign in. Tell them first what it does: it
reads their YouTube cookies from that browser's profile (through yt-dlp), keeps only the
youtube.com and google.com ones in `~/.config/ytm/cookies.txt` (mode 0600) and sends them only to
YouTube; `ytm logout` deletes the file. Their system may ask for access: on Linux the keyring may
ask to unlock, on macOS Chrome-family browsers show a Keychain prompt ("Chrome Safe Storage") and
Safari needs Full Disk Access for the terminal. On Windows, Chrome and Edge encrypt their cookies so
that yt-dlp can't read them (app-bound encryption): Firefox is the default there, and
`ytm login --cookies <cookies.txt>` takes a file the user exported. It prints
`Signed in as <name> (Premium|Free).`

## More

- `npx -y @ohernandezdev/ytm doctor` tries ytm once without installing it (prefix every command
  with `npx -y @ohernandezdev/ytm` instead of `ytm`). Install it for daily use and the MCP server.
- `ytm deps` shows where mpv, yt-dlp and ffmpeg come from; `ytm deps update` re-verifies ytm's copies.
- `YTM_DEMO=1 ytm` shows a made-up library to try the player without an account.
