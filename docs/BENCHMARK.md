# Benchmark: ytm vs YouTube Music in Chrome

`npm run bench` (scripts/bench.ts), 2026-12-06. Median of 3 runs, 60 s of playback each.

| | RSS (mean) | RSS (peak) | CPU | Time to audio |
|---|---|---|---|---|
| ytm (TUI + daemon + mpv) | 309 MB | 536 MB | 5.0 % | 4.89 s |
| YouTube Music, 1 Chrome tab | 2077 MB | 2300 MB | 9.9 % | 2.01 s |

CPU: 100 % is one core. Lower is better everywhere. The 5.0 % is an xterm-like terminal (cells);
on a terminal with kitty images (Ghostty, kitty) the Terrain is an image redrawn 30 times a second
and the whole tree takes about 15 % (see "CPU by terminal" below).

## CPU by terminal (QA r3, 2026-12-07)

The real TUI (`dist/`) in a 160×48 pseudo-terminal, Desktop with the Terrain, playing a local
stream (demo mode, offline catalog), 15 s after 3 s of warm-up; user + system CPU of the TUI, its
daemon, mpv and the PCM decoder, over wall time. Two runs each, load average ~2, Ryzen 7 9800X3D.

| Terminal | CPU (TUI + daemon + mpv + decoder) |
|---|---|
| Cells (`TERM=xterm-256color`: sextants, braille) | 3.8–4.3 % |
| Kitty images (`TERM=xterm-ghostty`) | 15.4–15.5 % |

The kitty Terrain is an anti-aliased image with a glow, sent compressed 30 times a second (§13);
drawing it costs about 2.1 ms a frame (p95, `test/r3-ui.test.ts`), the rest is compressing and
writing it. Every other visualizer draws in ≤ 1 ms at 250×80 (§10's budget is 1.3 ms).

## ytm by process

| Process | RSS (mean) | RSS (peak) |
|---|---|---|
| TUI | 104 MB | 109 MB |
| daemon | 102 MB | 106 MB |
| mpv | 90 MB | 90 MB |
| ffmpeg | 5 MB | 58 MB |
| yt-dlp | 5 MB | 252 MB |
| script (pty) | 3 MB | 3 MB |

- **TUI**: the screen (Node). It loads no YouTube client: everything YouTube goes through the daemon.
- **daemon**: Node with youtubei.js (YouTube Music's API), the queue, the DJ, the music's analysis.
  The PCM it analyses is a 16 s ring around the playhead (700 kB), not the track.
- **mpv**: the audio player, its read-ahead capped at 16 MiB (a song is a few MB).
- **ffmpeg**: the PCM decoder, in bursts: it starts where the ring ends when less than 3 s is
  decoded ahead, stops at 13 s, so it lives ~0.4 s every ~10 s (1 Hz samples rarely catch it).
- **yt-dlp**: signed out, resolves a stream URL (seconds, once per song; the next one ahead of
  time), with the Node it runs YouTube's JS challenge in.
- Shared pages (the Node binary in the TUI and the daemon, FFmpeg's libraries in mpv and ffmpeg)
  count once per process here, as `ps` shows them; the proportional size (PSS) of the whole
  tree is about 40 % lower (`test/memory.test.ts` prints both).
- Budgets, enforced by `test/memory.test.ts` (the real app, 60 s, then a DJ mood): daemon
  ≤ 150 MB, TUI ≤ 120 MB, mpv ≤ 90 MB, the tree ≤ 330 MB playing and ≤ 380 MB after a mood.

## Method

- **The track**: `4D7u5KF7SP8` (Daft Punk, *Get Lucky*), played by both from a cold start, signed out (ytm in demo mode, Chrome with a fresh profile), muted: ytm at volume 0, Chrome with `--mute-audio`.
- **ytm**: the real TUI, as `npm i -g` installs it (the compiled `dist/`; a git checkout runs the TypeScript sources, which costs Node ~30 MB more a process), in a 160×48 pseudo-terminal (`script`), on the Desktop layout with the Terrain visualizer, its own daemon (fresh temp XDG dirs, `YTM_DEMO=1`, `YTM_VOLUME=0`). Measured: the TUI's process tree plus the daemon's (mpv, the ffmpeg PCM decoder, yt-dlp while it runs).
- **Chrome**: Google Chrome 158.0.8127.88, headed (not headless-shell) on a virtual X display (Xvfb, 1600×1000), a fresh temp `--user-data-dir`, one tab on `music.youtube.com/watch?v=4D7u5KF7SP8`; the EU consent page is accepted as a person would. Measured: Chrome's whole process tree (browser, GPU, renderer, utility processes). Xvfb isn't counted. Chrome is closed and its profile deleted after each run.
- **RSS**: the sum of `VmRSS` over the tree, sampled at 1 Hz for 60 s after audio starts; mean and peak. Shared pages count once per process (as `ps` shows them), for both.
- **CPU**: user + system CPU time of every process in the tree during the 60 s, over wall time.
- **Time to audio**: ytm from the `play` RPC to mpv's `time-pos` > 0; Chrome from `page.goto` to the `<video>` element's `currentTime` > 0.
- Machine: AMD Ryzen 7 9800X3D 8-Core Processor, Linux. Each process is counted once (the daemon is the TUI's child). Runs alternate (ytm, Chrome, ytm…) to share any background load.

## Reading it

- ytm takes 15 % of the memory and 50 % of the CPU of one Chrome tab, visualizer included.
- The peak is yt-dlp resolving the next song's URL when a track starts (signed out; with the Node
  it runs YouTube's JS challenge in): a few seconds per song. The mean is what stays.
- Time to audio is the one place Chrome wins here: signed out, ytm resolves YouTube's HLS audio
  through yt-dlp (about 2–3 s of the 4 s) before mpv starts; Chrome's own player has the stream at
  once. Signed in, ytm takes YouTube's direct stream URL: QA round 3 measured 4.65 s cold at load 4
  (7.3 s at load 20) and 0.35 s for a song it prefetched (the next one, or the row under the
  cursor); from a local file, 65–250 ms (mpv's own start). The 1.5 s cold this page said before
  wasn't reproduced.

## Every run

| Run | RSS (mean) | RSS (peak) | CPU | Time to audio |
|---|---|---|---|---|
| ytm #1 | 309 MB | 572 MB | 3.8 % | 4.89 s |
| ytm #2 | 312 MB | 536 MB | 5.1 % | 5.42 s |
| ytm #3 | 306 MB | 397 MB | 5.0 % | 4.47 s |
| chrome #1 | 2079 MB | 2305 MB | 7.1 % | 2.01 s |
| chrome #2 | 2077 MB | 2300 MB | 11.1 % | 3.30 s |
| chrome #3 | 2075 MB | 2297 MB | 9.9 % | 1.93 s |
