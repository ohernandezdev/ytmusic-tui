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

Never sign in on your own: signed out plays music, and signing in reads the user's browser cookies.
When the user asked to sign in, the best is that they run `ytm login` themselves in a terminal: it
lists their browser profiles with a YouTube sign-in, explains what it reads, and asks them.

If you run it for them, two steps, and the second only after their yes:

```sh
ytm login --json        # no cookie is read: which browser profiles hold a YouTube sign-in (cookie names only), as JSON (exit 2)
```

Show them the candidates (`label`, e.g. `Chrome · Personal`; `readable: false` means locked, as
Chrome and Edge on Windows) and tell them, in your words, exactly this: ytm reads only the
youtube.com and google.com cookies of that browser profile (through yt-dlp; for Chrome, Chromium,
Brave, Edge, Vivaldi and Opera with the key the browser keeps for its cookies), keeps them in
`~/.config/ytm/cookies.txt` (Windows: `%APPDATA%\ytm\cookies.txt`; only their user can read it)
and sends them only to YouTube; it never opens their saved passwords or history and never keeps
other sites' cookies; `ytm logout` deletes them. If Firefox is open while they sign in, ytm copies
its cookie file for a moment to read it and deletes the copy right after. Safari is the exception: ytm reads Safari's whole cookie file
and keeps only the youtube.com and google.com cookies. Their system may ask for access: macOS asks
to allow "Chrome Safe Storage" (Choose Allow), a locked Linux keyring asks for its password,
Safari needs Full Disk Access for the terminal. Then, after
they said yes to that profile:

```sh
ytm login --json --browser chrome:Default --yes   # the profile they chose (its `profile` or name)
```

It prints `{"signedIn":true,"name":"…","tier":"premium","source":"Chrome · Personal"}`. Other
ways, for the user: `ytm login --window` (a browser window on a new, empty profile: they sign in
there and close it; their own profiles aren't read), `ytm login --cookies <cookies.txt>` or
`--paste` (an exported cookies.txt; on Windows the way for Chrome and Edge users).

## More

- `npx -y @ohernandezdev/ytm doctor` tries ytm once without installing it (prefix every command
  with `npx -y @ohernandezdev/ytm` instead of `ytm`). Install it for daily use and the MCP server.
- `ytm deps` shows where mpv, yt-dlp and ffmpeg come from; `ytm deps update` re-verifies ytm's copies.
- `YTM_DEMO=1 ytm` shows a made-up library to try the player without an account.
