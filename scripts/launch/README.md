# Launch article media

The videos and screenshots of the launch article ("Os presento ytm"), recorded from real runs.
Everything lands in `~/Videos/ytm-launch/` (deliverables) and `~/Videos/ytm-launch/masters/`
(lossless takes, raw stills, marks and cut lists).

| Script | What it does |
|---|---|
| `stage.ts` | The shared stage: Xvfb at 1920×1080, a private D-Bus session, a PipeWire null sink only the stage's mpv plays into (recorded from its monitor; never the owner's output), real Ghostty windows (font 20, 120×33 cells full screen), an isolated ytm (temp XDG and runtime dirs, `YTM_TEST_FORBID` on the owner's roots), x11grab at 60 fps. `close()` stops every process it started and destroys the sink. |
| `sources.ts` | Each song's clean source: played whole by an isolated, signed-out ytm into the null sink, recorded to `masters/songs/<key>.raw.wav`. |
| `analyze.py` | Per song: beats and downbeats (beat_this), vocal activity (htdemucs' vocal stem), per-bar levels → `masters/songs/<key>.json`. |
| `hero.ts` | Asset 2, two live takes: Reset (Now Playing, then a visualizer per bar), Flower In A Hurricane (the last three, back, ES→EN, Ámbar→Neón). Every change sent on a downbeat over the daemon's socket. |
| `arcade.ts` | Asset 7: Arcade live on Reset's drop (ytm's demo autoplayer presses the notes); the round ends right after a downbeat, the results card shows. |
| `agent-project.ts` | The throwaway project for the agent takes: a cart module with a wrong discount (3 of 5 tests fail), the ytm-dj skill in `.claude/skills`, a `.mcp.json` whose `ytm mcp` talks to the stage's daemon, a CLAUDE.md with the user's music (a song for failing tests, one for green, one for deep work). |
| `agent-dj.ts` | Asset 5: a real `claude` session (Sonnet) and ytm side by side; the project's CLAUDE.md names the user's songs per moment. Flower plays, DJ on, "run the tests" → Claude queues Reset; the real 10-minute wait between agent changes; "fix it" → green → Claude queues Otra Noche en Miami. |
| `chat.ts` | Asset 6: "ponme Otra Noche en Miami de Bad Bunny desde el 1:22", then "baja a 35". |
| `stills.ts` | Raw captures for assets 1, 4, 8 and 9 (badge states, Desktop close-up, Ghostty, Ptyxis, xterm, xterm.js). |
| `cover-terrain.ts` | The cover's backdrop: ytm's terrain (its mesh, line art and glow) rendered offline at 3000 px wide, line widths and glow scaled from the TUI's 377 px image (which the terminal would upscale ×5). |
| `compose.py` | Builds `01-cover.png` (3000×1200, no layer scaled: the terrain above, "ytm" set at its size, the Now Playing card at 1:1), `04-account-badge.png`, `08-real-images.png`, `09-terminals.png` from the raw stills. 09 is Ghostty and Ptyxis (Ubuntu; Ptyxis at 120×33, Monospace 16) beside Windows Terminal 1.25 and the Windows console (cmd, Consolas 18 at 120×33), four equal tiles on one grid, each capture cropped to what ytm drew; its 3200×1800 master is `masters/stills/09-terminals-3200.png`. The Windows tiles are the `win11-lab` VM's screen in demo mode (`YTM_DEMO=1`, Sky High from 70 s), cropped to the terminal, as `masters/stills/term-wt125.png` and `term-conhost.png` (the full screens beside them, `-screen.png`). |
| `edits.py` | Each video's edit: takes aligned to their songs (cross-correlation with the clean source), cuts on downbeats → `masters/<asset>-cut.json` (picture) and `masters/<name>-audio.json` (music). |
| `audio.py` | Builds the music: segments from the takes' live audio or the clean sources, 400 ms fade-ins/outs and equal-power crossfades ending on the downbeat, each segment at the same loudness, then −14 LUFS / −1 dBTP (two-pass loudnorm, linear) → `~/Videos/ytm-launch/<name>.wav`. |
| `encode.ts`, `deliver.ts` | Picture from the parts (speed-ups labeled on screen) + that WAV → H.264 High + AAC, yuv420p, faststart. |
| `qa.py` | Per video in `qa/<name>/`: ebur128, silencedetect, the cut list (fade, distance to the downbeat, singing in the window), a spectrogram with the cuts, a frame every 2 s. |
| `calib.py` | A take's picture changes against the downbeats heard in it (how `LEAD_MS` was set). |

```sh
npm ci
uv venv -p 3.12 .venv-launch && . .venv-launch/bin/activate
uv pip install numpy scipy soundfile pyloudnorm matplotlib torch torchaudio demucs "git+https://github.com/CPJKU/beat_this"
node scripts/launch/sources.ts && python scripts/launch/analyze.py     # the songs: ~7 min + analysis
node scripts/launch/hero.ts && node scripts/launch/arcade.ts && node scripts/launch/chat.ts
node scripts/launch/agent-dj.ts            # ~25 min: warm-up, two prompts, the real 10-min wait
node scripts/launch/stills.ts && node scripts/launch/cover-terrain.ts && python3 scripts/launch/compose.py
python scripts/launch/edits.py && python scripts/launch/audio.py 02-hero-audio.json 05-agent-dj-audio.json 06-chat-control-audio.json 07-arcade-audio.json
node scripts/launch/deliver.ts hero arcade chat agent-dj
python scripts/launch/qa.py 02-hero 05-agent-dj 06-chat-control 07-arcade
```

Needs Xvfb, Ghostty, xdotool, xclip, xsetroot, ffmpeg, PipeWire (`pw-cli`), Ptyxis and xterm for
the grid, Playwright's chrome-headless-shell for xterm.js, Pillow, and a logged-in `claude` CLI.

## Notes

- **A refresh**: `YTM_LAUNCH_OUT=<dir>` sends every script's output (and `compose.py`'s, `media/` included) to
  `<dir>` instead of `~/Videos/ytm-launch`, so today's app can be rendered and diffed against the
  delivered set without touching it (`qa/refresh-2026-12-08/`: copy `masters/songs/` in first for the takes).

- **Music**: three songs the owner chose (`SONGS` in stage.ts): MEUTE - Reset, Bad Bunny - Otra
  Noche en Miami, Justice & Tame Impala - Flower In A Hurricane; excerpts of ≤ ~15 s per song per
  video, at a drop or the chorus. Every cut is a downbeat with no singing in its fade window
  (Flower's chorus has none at its exits, so it plays from its drop). Where a visualizer or the
  Arcade reacts to the music, the music is the take's own; under sped-up footage (the agent DJ)
  it's the song on screen, laid from its clean source at normal speed. In the agent DJ take
  Claude picks the songs itself from the project's CLAUDE.md. The cover's card plays Reset (its own art); the other stills still show NCS art.
- **Cue timing**: the recorded audio runs ~175 ms behind mpv's position (output and capture
  latency) while a ui action shows within a frame, so cues go 95 ms after the song clock's
  downbeat (`LEAD_MS`). A machine under heavy load delays the Now Playing repaint by over a second:
  record on an idle machine and check the cues (`calib.py`).
- **Claude**: the existing login, but `--setting-sources project,local --strict-mcp-config`: no user
  settings, plugins, hooks or global MCP servers (the owner's ytm server points at his own daemon).
  The first run in a project path asks to trust the folder (Claude records that in `~/.claude.json`).
- **Typing**: this Xvfb ignores keymap changes, so letters outside US ASCII ("é", "ú") are pasted
  one at a time through the clipboard; the rest is typed with xdotool.
- **Agent etiquette is real**: the daemon allows one agent change per 10 min and the skill says so;
  Claude can't see the clock, so the second prompt says the time that passed. A pause never locks
  the agent out, so the take pauses Reset near its end during the wait: it ends during the second
  segment and the song Claude queued then starts on camera.
- **Sizes**: screen recordings of a terminal compress very well; even at CRF 1 some videos stay
  under 20 MB.
