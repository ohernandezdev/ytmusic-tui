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

## 1.0 · Polish

- ⬜ Every item in [docs/BACKLOG.md](docs/BACKLOG.md) closed or explicitly dropped
- ⬜ A per-component polish pass against the reference design: every button, row, frame and icon in every size, theme, language and terminal profile
- ⬜ Playlists: add a song from anywhere (`P`), create, rename, reorder, remove songs
- ⬜ Like and dislike synced both ways, with a Liked songs view
- ⬜ The queue survives a daemon restart

## 1.1 · Near-zero dependencies

Goal: `npm i -g @ohernandezdev/ytm` installs ytm plus `tui` and nothing else; the only outside program is mpv.

- ⬜ Own MCP server over stdio (drops `@modelcontextprotocol/sdk`, `zod` and ~33 transitive packages)
- ⬜ Own InnerTube client for the calls ytm uses (drops `youtubei.js`), with recorded-response tests that flag YouTube changes
- ⬜ Own stream resolver: player JS challenge solved in Node (drops yt-dlp, yt-dlp-ejs and Python)
- ⬜ Cover art decoded in-process (JPEG/WebP to RGBA) and audio analysis fed by mpv's PCM output (drops ffmpeg)
- ⬜ `npm run deps:check` fails the build when a new runtime dependency appears
- Risk: yt-dlp is maintained by a team that tracks YouTube weekly; owning the resolver means ytm must follow those changes itself. The live test suite is the early warning.

## 1.2 · Arcade

- ⬜ Better charts: beat-grid aligned notes, hold notes for sustained sounds, chords on accents, density that follows the song's sections
- ⬜ A song picker inside Arcade, with a difficulty rating per song and the best score next to it
- ⬜ Game feel: hit flashes and particles per lane, combo fire, screen shake on misses, a hit sound
- ⬜ Life bar and failing out on Difícil; Fever mode (double score) after a long combo
- ⬜ Practice mode: slow speed, loop a section, no fail
- ⬜ A chart preview and per-song leaderboards stored locally
- ⬜ Calibration wizard on first play (audio and visual offset)

## 1.3 · Advanced mode

For people who like to play with the sound. Off by default; one key (`Alt+A`) or `ytm advanced on`.

- ⬜ Parametric EQ (frequency, gain, Q per band) next to the 11-band graphic EQ, saved per song, album or playlist
- ⬜ Compressor and limiter, stereo width, bass boost, all live on mpv's filter chain
- ⬜ Speed and pitch, independently (nightcore, slowed, key change in semitones)
- ⬜ A–B loop and precise seek by beat
- ⬜ BPM and key shown for every song; automix crossfades that match tempo and key
- ⬜ DJ deck: two songs, cue in the headphones, crossfader, beat sync
- ⬜ Stems: vocals, drums, bass and other separated on the GPU when available (karaoke, instrumental, drums only)
- ⬜ Signal view: the filter chain, levels and spectrum before and after the effects

## 1.4 · Skills

Agent skills shipped in `skills/` and installed with `npx skills add ohernandezdev/ytmusic-tui`.

- ✅ `ytm-dj`: the agent sets the mood around coding work
- ⬜ `ytm-setup`: installs ytm and its player, signs in, runs `ytm doctor --fix` until it is clean
- ⬜ `ytm-focus`: focus sessions (pomodoro) with music for the work and a change at each break
- ⬜ `ytm-discover`: a weekly digest of new songs from the artists you play, queued or saved as a playlist when you ask
- ⬜ `ytm-curator`: builds, cleans and orders playlists from a description ("2 h of instrumental for deep work")
- ⬜ `ytm-party`: a shared queue where several people or agents add songs, with fair turns
- ⬜ `ytm-arcade-coach`: picks Arcade songs by difficulty and reports progress

## 1.5 · Offline library

- ⬜ Your own music files (MP3, FLAC, Ogg, M4A) from folders you choose, mixed into search, queue, moods and the DJ
- No downloads of YouTube Music songs to files

## 1.6 · Everywhere you work

- ⬜ Native Windows: Windows Terminal, PowerShell and cmd, with media keys
- ⬜ One-line installs: Homebrew, AUR, Scoop and winget
- ⬜ A single native binary (scriptc), so Node is not needed to run it
- ⬜ Sixel and iTerm2 images for covers and icons wherever the terminal supports them
- ⬜ Desktop notification on track change (optional)
- ⬜ A status-line module for tmux, waybar and polybar (`ytm now --format`)
- ⬜ A phone remote on the local network: a small web page with play, skip, volume and the queue

## 1.7 · Listening extras

- ⬜ Synced lyrics that follow the song, in a panel and fullscreen
- ⬜ Sleep timer: stop after N minutes or at the end of the song
- ⬜ Gapless playback and loudness normalisation
- ⬜ Scrobbling to Last.fm and ListenBrainz; Discord Rich Presence (optional)
- ⬜ More visualizers, and user themes loaded from a file

## 2.0 · DJ and agents

- ⬜ DJ schedules: moods by time of day ("focus at 9:00, chill after 18:00")
- ⬜ DJ explains each pick and learns from skips and likes
- ⬜ Mood playlists the agent can save to your library when you ask
- ⬜ Podcasts and episodes from YouTube Music

## Not planned

- Accounts other than YouTube Music
- Downloading YouTube Music songs to files
