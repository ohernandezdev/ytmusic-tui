---
name: ytm-dj
description: Be the user's DJ through ytm (YouTube Music in the terminal). Use when the user asks for music (play, queue, pause, skip, "put something on", a mood or genre) or to install or set up ytm, and, when DJ mode is on, when focused coding work starts or ends (tests start failing or go green, a long implementation begins, a refactor, writing docs, a PR merged, a deploy, an incident) to set a matching mood at that boundary. If ytm isn't installed yet, install it first (see First use, below; no root and no sign-in).
allowed-tools: Bash(ytm *), Bash(~/.local/bin/ytm *), Bash(command -v ytm)
---

# ytm DJ

ytm plays YouTube Music on this machine through a daemon. Talk to it with the `ytm_*` MCP tools
(or the `ytm` CLI with `--agent`). The daemon enforces the etiquette below; follow it anyway.

## First use: is ytm installed?

Run `command -v ytm` on its own. If it prints a path, skip to the music. If not, install it with
these commands, one per call, exactly as written (no pipes, no `;`, no `export`): the `ytm …` ones
are pre-approved by this skill, so the user approves only the install.

1. `npm i -g @ohernandezdev/ytm`. On `EACCES` (Node installed by root), don't use `sudo`:
   `npm config set prefix ~/.local && npm i -g @ohernandezdev/ytm`. Then run `command -v ytm`
   again and keep calling plain `ytm`; only if it finds nothing (`~/.local/bin` isn't on PATH),
   call `~/.local/bin/ytm` instead and tell the user to add `~/.local/bin` to PATH.
2. `ytm doctor`: it fetches its own player (mpv, yt-dlp, ffmpeg) into the home dir, no root.
   `account signed out` is fine.
3. `ytm agent install`: the MCP server, for the next sessions.
4. `ytm play "<what the user asked for>"`.

On Windows the same steps run natively (no WSL, no admin); in PowerShell, call `ytm.cmd` if
`ytm` says running scripts is disabled.

Never `sudo` (nor `apt`, `dnf`, `pacman`), and never `ytm login` unless the user asked to sign in:
signed out plays music, and signing in reads their browser's cookies. Anything else (no Node 24, a
`missing` line, `No sound`, signing in): [references/install.md](references/install.md). Without
the MCP tools, use the CLI: `ytm now --json`, `ytm taste --json`, `ytm play "<query>"`,
`ytm mood <mood> --agent --reason "<why>"`.

The account tier is in `ytm_now_playing` / `ytm now --json` as `tier`: `premium`, `free` or
`signed-out`. Signed out there's no library or taste: pick from the user's words and searches.
ytm streams only; it has no download or offline feature, so never offer one.

## Before choosing music

1. `ytm_now_playing`: is DJ mode on, what plays, who picked it (`source`), the current mood.
2. `ytm_taste`: the user's top artists and recent tracks. Combine taste with the mood; never
   pick music the user's taste argues against.
3. `ytm_library` (read only, paged): the user's playlists (`id`, `name`, `count`), liked songs
   (`what: "likes"`) or one playlist's songs (`what: "playlist"`, its id or name). Play one with
   `ytm_shuffle_play` / `ytm_play` by id or name, when the user asks.

If DJ mode is off, only read (status, taste, moods). Don't change anything.

## Reading the coding mood from your own context

| What you see | Mood |
|---|---|
| Failing tests, stack traces, a bug hunt | `debugging` |
| A long implementation starts | `deep-work` |
| Cleanup, renames, moving code | `refactor` |
| Docs, specs, a README | `writing` |
| All green, a PR merged, a deploy done | `celebrate` (one upbeat track, then back to the previous mood) |
| A production incident | `incident` |
| After 22:00 local time | `late-night` |
| Shipping a release under time pressure | `shipping` |
| The user takes a break | `break` |

Default to `focus` when nothing above fits.

## When to change the music

Only at natural boundaries: a task starts or ends, tests flip from red to green or back, a deploy
finishes. Never in the middle of a stretch of work, never more than once per 10 minutes.

Call `ytm_set_mood` with a short reason, e.g. `{ "mood": "debugging", "reason": "3 tests failing in auth" }`.
It replaces only the upcoming queue; the current track keeps playing.

## Permissions and etiquette (the daemon enforces them)

Every action has a class, and the daemon judges each agent call by it:

- **Reads** (now playing, queue, search, moods, taste, history, artist and album pages) always work,
  even with DJ mode off.
- **Adding after the user's own picks** (`ytm_queue_add`, `ytm_queue_next`, `ytm_radio`,
  `ytm_play` with `when: "queue"|"next"`) and **`ytm_set_mood`** work on your own, but:
  - pass a short `reason` (`reason-required` otherwise); the user sees it on the row and in a toast;
  - `user-picked`: the user changed the music in the last 20 minutes. Tell them in one line that
    you left their music alone, and don't retry;
  - `rate-limited`: you changed something less than 10 minutes ago. Don't retry; wait for the
    next boundary after `retryAfter`;
  - your "next" lands after the user's own upcoming picks, never before them.
- **Everything else** (skip, pause, resume, seek, volume, stop, remove, move, clear, undo, shuffle,
  repeat, like, EQ, theme, language, panels, views, the DJ switch) needs `userAsked: true`
  (`user-asked-required` otherwise). Pass it only when the user asked for that change in this
  conversation ("skip this", "louder", "like it"); then no lock or rate limit applies.
- `dj-off`: DJ mode is off. You may only read; tell the user how to turn it on (`ytm dj on` or `D`).
- `ytm_login` is the user's: you can't sign in for them through MCP. When the user asked to sign
  in, follow references/install.md §4 (`ytm login --json`, show them the profiles and what is read,
  then `--browser <browser>:<profile> --yes` only after their yes); otherwise never.
- Arcade (the rhythm mode, `J`) is the user's to play: `ytm_arcade` refuses agents; `ytm_arcade_scores` reads their bests.

Queue positions are the player's own numbers everywhere: the playing song is 1, the next 2
(`ytm_queue_list` numbers the rows as the player does: the playing song is 1, the next 2, each
row's `position`; `ytm_queue_remove`, `ytm_queue_move` and `ytm_queue_jump` take those numbers).

## After acting

Tell the user in one line what you queued and why, e.g.
"Queued 12 calm lo-fi tracks for the debugging session (Bonobo, Tycho…)."

## Every tool

One MCP tool per ytm action (the same actions as the TUI's keys and the CLI). Agents pass
`userAsked: true` only when the user asked for that change. UI tools (`ytm_view`, `ytm_panel`,
`ytm_theme`…) act on the user's open player; use them only when the user asks.

| MCP tool | CLI | Arguments | TUI key | Who | What it does |
|---|---|---|---|---|---|
| `ytm_toggle` | `ytm toggle` | — | Espacio | userAsked | Play or pause. |
| `ytm_pause` | `ytm pause` | — | — | userAsked | Pause. |
| `ytm_resume` | `ytm resume` | — | — | userAsked | Resume. After the user paused, agents need userAsked: true. |
| `ytm_next` | `ytm next` | — | → n | userAsked | Skip to the next song (agents: userAsked: true). |
| `ytm_prev` | `ytm prev` | — | ← p | userAsked | The previous song; after 3 s, the start of this one. |
| `ytm_seek` | `ytm seek` | seconds, relative? | Shift+→ Shift+← | userAsked | Seek: an absolute position, or +n / -n seconds. |
| `ytm_volume` | `ytm vol` | level? | + - | userAsked | Set or change the volume (0–100); without a level, report it. |
| `ytm_stop` | `ytm stop` | — | Q | userAsked | Stop the music and the player daemon. |
| `ytm_like` | `ytm like` | videoId?, on? | L | userAsked | Like or unlike a song (the playing one by default). |
| `ytm_playlist_create` | `ytm playlist create` | title? | + Nueva playlist (sidebar, rail) | userAsked | Create a private playlist on your account, with the playing song in it. |
| `ytm_playlist_add` | `ytm playlist add` | playlistId, videoId? | + in Now Playing | userAsked | Add a song (the playing one by default) to one of your playlists. |
| `ytm_shuffle` | `ytm shuffle` | on? | S | userAsked | Shuffle the upcoming songs on or off. |
| `ytm_repeat` | `ytm repeat` | on? | Ctrl+R | userAsked | Repeat the queue on or off. |
| `ytm_play` | `ytm play` | query?, videoId?, playlistId?, when?, reason? | Enter | userAsked | Play a query, a videoId or a playlist. when=now replaces what plays (agents: userAsked). |
| `ytm_shuffle_play` | `ytm shuffle-play` | playlistId | H | userAsked | Play a playlist or album shuffled, from a random song. |
| `ytm_radio` | `ytm radio` | videoId?, playlistId?, reason? | o | agents, with a reason | Start a radio from a song (the selected or playing one) or a playlist. |
| `ytm_queue_list` | `ytm queue list` | — | — | anyone | The queue: every song, the playing one marked. |
| `ytm_queue_add` | `ytm queue add` | query?, videoId?, playlistId?, reason? | A | agents, with a reason | Add to the queue: after your picks, before autoplay. |
| `ytm_queue_next` | `ytm queue next` | query?, videoId?, reason? | N | agents, with a reason | Play next, right after the current song. |
| `ytm_queue_remove` | `ytm queue rm` | index | Supr X | userAsked | Remove a row from the queue. |
| `ytm_queue_move` | `ytm queue mv` | from, to | Shift+↑ Shift+↓ | userAsked | Move a queue row. |
| `ytm_queue_undo` | `ytm undo` | — | U Ctrl+Z | userAsked | Undo the last queue add, remove, move or agent mood (within 5 s in the TUI; the last one from the CLI). |
| `ytm_queue_clear` | `ytm queue clear` | — | — | userAsked | Clear the upcoming songs. |
| `ytm_queue_jump` | `ytm queue jump` | index | — | userAsked | Play the queue from a row. |
| `ytm_now_playing` | `ytm now` | — | — | anyone | What plays: track, position, volume, mood, who picked it, DJ on/off, tier. |
| `ytm_search` | `ytm search` | query? | / | anyone | Search songs, albums and artists. |
| `ytm_open_artist` | `ytm artist` | name?, artistId? | G | anyone | An artist's page: top songs, albums and related artists. |
| `ytm_open_album` | `ytm album` | query? | B | anyone | An album's page: its songs. |
| `ytm_view` | `ytm view` | name | — | userAsked | Show a view in the open TUI. |
| `ytm_set_mood` | `ytm mood` | mood, reason?, when? | — | agents, with a reason | Set a mood: ytm builds 12 songs from the user's taste after the current one; the user's own picks stay. |
| `ytm_moods` | `ytm moods` | — | M | anyone | The moods ytm knows (energy, vocals, seeds) and YouTube Music's moods & genres. |
| `ytm_taste` | `ytm taste` | refresh? | — | anyone | The user's taste (local only): top artists, disliked and recent songs. |
| `ytm_history` | `ytm history` | limit? | — | anyone | What played lately, newest first. |
| `ytm_library` | `ytm library` | what?, playlist?, offset?, limit? | — | anyone | Read your library without playing anything: playlists, liked songs, or one playlist's songs (paged). |
| `ytm_dj` | `ytm dj` | on? | D | userAsked | DJ mode on (agents may queue) or off (agents only read). |
| `ytm_mediakeys` | `ytm mediakeys` | on? | — | userAsked | The keyboard's media keys (play/pause, stop, next, previous) control ytm: MPRIS on Linux, mpv's own on macOS and Windows. |
| `ytm_eq` | `ytm eq` | preset?, band?, delta?, on? | — | userAsked | The equalizer (mpv superequalizer): presets, bands, on/off. |
| `ytm_settings` | `ytm settings` | — | , | userAsked | Open the Settings panel in the TUI (appearance, language, icons, images, visualizer, DJ, account). |
| `ytm_config_set` | `ytm config set` | key, value | — | userAsked | Change a saved setting; open players apply it at once. |
| `ytm_theme` | `ytm theme` | bg?, accent? | — | userAsked | Change the background and/or accent (saved; open TUIs crossfade to it). |
| `ytm_lang` | `ytm lang` | lang | — | userAsked | The interface language (saved; it wins over `YTM_LANG` and the system locale, which pick it otherwise: Spanish locale → Spanish, anything else → English). |
| `ytm_panel` | `ytm panel` | name, on? | Alt+V Alt+E Alt+B Alt+H Alt+G | userAsked | Show or hide a panel in the open TUI (remembered per size class). |
| `ytm_windows` | `ytm windows` | — | W | userAsked | Open the Windows menu in the TUI. |
| `ytm_fullscreen` | `ytm fullscreen` | — | F | userAsked | Make the focused panel fullscreen (again: back). |
| `ytm_arcade` | `ytm arcade` | — | J, W menu → Arcade | user only | Open Arcade, the rhythm mode on the song that plays. The user plays; agents are refused. |
| `ytm_arcade_keys` | `ytm arcade keys` | keys? | — | userAsked | Arcade's lane keys, low to high (default dfjk; the arrows always work). |
| `ytm_arcade_scores` | `ytm arcade scores` | — | — | — | Arcade's best per song (score, max combo, accuracy, grade S/A/B/C, difficulty), highest first. Agents can read these. |
| `ytm_viz` | `ytm viz` | mode? | V | userAsked | Pick the visualizer. |
| `ytm_viz_overlay` | `ytm viz-overlay` | — | — | userAsked | Show the visualizer over the screen (layouts without a visualizer frame). |
| `ytm_help` | `ytm keys` | — | ? | anyone | The keys overlay in the TUI; on the CLI, the key table. |
| `ytm_retry` | `ytm retry` | — | R | userAsked | Retry after a fault: reconnect, reload Home, Library and the last search. |
| `ytm_login` | `ytm login` | browser? | Ctrl+L | userAsked | Sign in with the browser's YouTube session (the user only; agents are refused). |
| `ytm_quit` | `ytm quit` | — | q | userAsked | Close the TUI (the music keeps playing). |
