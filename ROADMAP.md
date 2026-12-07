# Roadmap

What ytm will add next, in order. Each phase ships on its own. Small polish and bug fixes live in [docs/BACKLOG.md](docs/BACKLOG.md); this file lists features.

Status: ✅ done · 🔨 in progress · ⬜ planned

## 0.x · First public release

- 🔨 One blind QA round over the whole product, and its fixes
- 🔨 Deterministic `npm test` (recorded fixtures) plus `npm run test:live` against the real YouTube Music
- 🔨 Agents can read the library: liked songs, playlists and their tracks (`ytm library`, MCP `ytm_library`)
- ✅ Package ready: `npm run release:check`, fresh-install test, per-OS README
- ⬜ macOS checked on a real Mac ([docs/PLATFORMS.md](docs/PLATFORMS.md) §5)
- ⬜ Published as `@ohernandezdev/ytm` on npm; public repo

## 1.0 · Your library, complete

- ⬜ Playlists: add a song from anywhere (`P`), create, rename, reorder, remove songs
- ⬜ Like and dislike synced both ways, with a Liked songs view
- ⬜ Synced lyrics that follow the song, in a panel and fullscreen
- ⬜ Sleep timer: stop after N minutes or at the end of the song
- ⬜ Gapless playback and loudness normalisation, so songs and albums flow at an even volume
- ⬜ The queue survives a daemon restart
- ⬜ Sixel and iTerm2 images for covers and icons wherever the terminal supports them

## 1.1 · Everywhere you work

- ⬜ Native Windows: Windows Terminal, PowerShell and cmd, with media keys
- ⬜ One-line installs: Homebrew, AUR, Scoop and winget
- ⬜ A single native binary (scriptc), so Node is not needed to run it
- ⬜ Desktop notification on track change (optional)
- ⬜ A status-line module for tmux, waybar and polybar (`ytm now --format`)
- ⬜ A phone remote on the local network: a small web page with play, skip, volume and the queue

## 1.2 · Share and play

- ⬜ Scrobbling to Last.fm and ListenBrainz
- ⬜ Discord Rich Presence (optional)
- ⬜ Arcade: a practice mode, a chart preview and per-song leaderboards stored locally
- ⬜ More visualizers, and user themes loaded from a file

## 2.0 · DJ and agents

- ⬜ DJ schedules: moods by time of day ("focus at 9:00, chill after 18:00")
- ⬜ DJ explains each pick and learns from skips and likes
- ⬜ Mood playlists the agent can save to your library when you ask
- ⬜ Podcasts and episodes from YouTube Music

## Not planned

- Downloads or offline copies of songs
- Accounts other than YouTube Music
