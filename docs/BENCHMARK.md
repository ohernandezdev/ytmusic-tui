# Benchmark: ytm vs YouTube Music in Chrome

`npm run bench` (scripts/bench.ts), 2026-12-06. Median of 3 runs, 60 s of playback each.

| | RSS (mean) | RSS (peak) | CPU | Time to audio |
|---|---|---|---|---|
| ytm (TUI + daemon + mpv) | 512 MB | 662 MB | 4.0 % | 4.28 s |
| YouTube Music, 1 Chrome tab | 2067 MB | 2335 MB | 7.5 % | 2.19 s |

CPU: 100 % is one core. Lower is better everywhere.

## Method

- **The track**: `4D7u5KF7SP8` (Daft Punk, *Get Lucky*), played by both from a cold start, signed out (ytm in demo mode, Chrome with a fresh profile), muted: ytm at volume 0, Chrome with `--mute-audio`.
- **ytm**: the real TUI, as `npm i -g` installs it (the compiled `dist/`; a git checkout runs the TypeScript sources, which costs Node ~30 MB more a process), in a 160×48 pseudo-terminal (`script`), on the Desktop layout with the Terrain visualizer, its own daemon (fresh temp XDG dirs, `YTM_DEMO=1`, `YTM_VOLUME=0`). Measured: the TUI's process tree plus the daemon's (mpv, the ffmpeg PCM decoder, yt-dlp while it runs).
- **Chrome**: Google Chrome 158.0.8127.88, headed (not headless-shell) on a virtual X display (Xvfb, 1600×1000), a fresh temp `--user-data-dir`, one tab on `music.youtube.com/watch?v=4D7u5KF7SP8`; the EU consent page is accepted as a person would. Measured: Chrome's whole process tree (browser, GPU, renderer, utility processes). Xvfb isn't counted. Chrome is closed and its profile deleted after each run.
- **RSS**: the sum of `VmRSS` over the tree, sampled at 1 Hz for 60 s after audio starts; mean and peak. Shared pages count once per process (as `ps` shows them), for both.
- **CPU**: user + system CPU time of every process in the tree during the 60 s, over wall time.
- **Time to audio**: ytm from the `play` RPC to mpv's `time-pos` > 0; Chrome from `page.goto` to the `<video>` element's `currentTime` > 0.
- Machine: AMD Ryzen 7 9800X3D 8-Core Processor, Linux. Each process is counted once (the daemon is the TUI's child). Runs alternate (ytm, Chrome, ytm…) to share any background load.

## Reading it

- ytm takes about a quarter of the memory and half the CPU of one Chrome tab, visualizer included.
- Time to audio is the one place Chrome wins here: signed out, ytm resolves YouTube's HLS audio
  through yt-dlp (about 2–3 s of the 4 s) before mpv starts; Chrome's own player has the stream at
  once. Signed in, ytm takes YouTube's direct stream URL and starts in about 1.5 s cold
  (`test/tui.test.ts`, "Enter→audio"), and under 0.3 s for a song it prefetched (the next one,
  or the row under the cursor).

## Every run

| Run | RSS (mean) | RSS (peak) | CPU | Time to audio |
|---|---|---|---|---|
| ytm #1 | 512 MB | 662 MB | 4.0 % | 4.28 s |
| ytm #2 | 483 MB | 662 MB | 4.0 % | 4.37 s |
| ytm #3 | 521 MB | 662 MB | 3.8 % | 3.94 s |
| chrome #1 | 2057 MB | 2332 MB | 7.5 % | 2.19 s |
| chrome #2 | 2067 MB | 2335 MB | 8.0 % | 4.32 s |
| chrome #3 | 2067 MB | 2338 MB | 6.6 % | 2.11 s |
