# Windows QA round (2026-12-08)

ytm on a real Windows 11, natively: the `win11-lab` VM (Incus on the owner's PC; Windows 11
Enterprise evaluation 26H2, build 26300.9457, from Microsoft's Evaluation Center, SHA-256 checked
against KB5130867), 4 vCPU, 8 GiB, an emulated HDA sound card (mpv decodes for real; the sound goes
nowhere). Everything ran as `ytm`, a standard user: no admin, no UAC. Node.js 24.23.0 from
nodejs.org's MSI. Images live on the qa-assets branch.

## `npm run test:windows` (clean snapshot → npm pack → npm i -g → checks)

```
ok   standard user (no admin, no UAC)
ok   ytm --version (cmd)
ok   ytm doctor: every requirement ok, tools are ytm's own      (118.9 MB fetched in 4.5 s)
ok   tools under %LOCALAPPDATA%\ytm\bin
ok   ytm play "Alan Walker Fade NCS"
ok   ytm now --json: playing, position advancing                ({"a":2.21,"b":7.29,"kbps":133,"khz":44})
ok   named pipes: the daemon's and mpv's                         (ytm-c2c9dc7c7af4fbad.daemon, ytm-4672.sock)
ok   state and runtime dirs under %LOCALAPPDATA%\ytm
ok   pause / resume
ok   MCP: initialize, tools/list, ytm_now_playing                (53 tools)
ok   PowerShell: ytm.cmd --version
ok   PowerShell: ytm (policy was Restricted; CurrentUser RemoteSigned, no admin)
ok   killed daemon: its mpv dies with it, the next command starts a new one
ok   ytm stop: no daemon pipe, no mpv pipe left
== 14/14 passed   (the last run after the round-2 fixes; 65-175 s, VM restore to stop)
```

## The TUI, per terminal

| Terminal | Screenshot | What it shows |
|---|---|---|
| cmd in the console (conhost) | [conhost-cmd.png](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/windows/conhost-cmd.png) | Fade playing 0:23 / 4:25 at 129 kbps; cover in half blocks; transport ↔ ◄◄ ▌▌ ►► ∞; no "?" box anywhere |
| cmd in the console, search | [conhost-search.png](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/windows/conhost-search.png) | `/ daft punk` typed through the keyboard; artists and songs |
| PowerShell in the console | [conhost-powershell.png](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/windows/conhost-powershell.png) | the same player from PowerShell (policy RemoteSigned for the user) |
| Windows Terminal 1.18 (inbox), PowerShell | [wt-1.18-powershell.png](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/windows/wt-1.18-powershell.png) | Fade playing; half-block cover; glyph transport |
| Windows Terminal 1.25 (portable zip), cmd | [wt-1.25-cmd.png](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/windows/wt-1.25-cmd.png) | sixel: the cover, the icons and the queue thumbnails as images |
| Warp v0.2026.12.02, cmd | [warp-cmd.png](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/windows/warp-cmd.png) | Spectre playing after a search typed in Warp; no blank glyphs |

Checked by hand in conhost: `/` and typing search, ↓ and Enter play, Esc, a mouse click on
play/pause (paused, then resumed), closing the window with music playing (it keeps playing: 8.9 s →
12.2 s). Media keys through mpv's SMTC session (driven with TryTogglePlayPause, TrySkipNext and
TrySkipPrevious): play/pause paused and resumed ytm, next moved to the queue's next song, previous
restarted the song (6 s in, as ytm's ⏮ does past 3 s); a song ending on its own moved on once.

## Glyph census

Every code point ytm draws, written at known cells and compared with the terminal's own
missing-glyph box (test/fixtures/windows-census.json):
[conhost](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/windows/census-conhost.png), [Windows Terminal 1.18](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/windows/census-wt-1.18.png),
[Windows Terminal 1.25](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/windows/census-wt-1.25.png), [Warp](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/windows/census-warp.png).

| Terminal | Not drawn | As color emoji |
|---|---|---|
| conhost | octants, legacy computing; and on rows without a "complex" character, anything outside Consolas ([A/B](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/windows/conhost-fallback-ab.png): rows A and D) | — |
| Windows Terminal 1.18 | octants, legacy computing | ⏮ ⏭ ⏸ ♨ ✈ |
| Windows Terminal 1.25 | octants, U+1FB95 and up | ⏮ ⏭ ⏸ ♨ ✈ |
| Warp | octants, legacy computing (drawn as nothing) | ⏮ ⏭ ⏸ ♫ ⚙ ✓ ✕ ♨ ✈ |

## Found and fixed on the way

1. mpv.io's MSVC build doesn't start on a clean Windows 11 (no vcruntime140.dll, exit
   0xC0000135): the MinGW build instead.
2. The win32 ffmpeg build is 6.1.1, and the install check wanted 9.1: per-build versions.
3. `findExecutable("ytm")` returned npm's shell script (no extension), so `ytm agent install`
   registered a command Windows can't run; Node also refuses `claude.cmd` without a shell.
4. conhost drew ⌕ and ♡ on one row and boxes on the next (GDI's font fallback runs only on rows with
   a complex character): Consolas-only glyphs there.
5. mpv's SMTC next/previous moved mpv's own playlist (nothing): sentinel entries.
6. `ytm mediakeys off` left mpv's SMTC session on.
7. Every console tool the windowless daemon starts would open a console window: hidden.
8. Stray-mpv detection asked WMI for command lines, which a standard user gets "Access denied" for
   over ssh: the listed pipe is the evidence instead. (Measured too: a terminated daemon takes its
   mpv with it, through libuv's job object, so a stray is unlikely on Windows.)

9. The first `ytm doctor` after `npm i -g` once failed with `EPERM` renaming ffmpeg's unpacked dir
   into `%LOCALAPPDATA%\ytm\bin` (a fresh file held by Defender or the indexer; the second run
   worked). Not reproduced in 7 fresh restores (with or without `ytm doctor` in the install's own
   command); provoked instead by holding a file in the dir the way Defender does (no
   FILE_SHARE_DELETE, 1.5 s): Node's `renameSync` fails with EPERM at once, ytm's `renameRobust`
   (retries with backoff, then copy and remove) renames after 3.1 s (scripts/windows/rename-hold.mjs).
   The first doctor passed in 6 of 6 fresh restores with it.

## Round 2: glyph and font bugs (the owner's review)

A screen-by-screen pass (home, help, settings, the windows menu, fullscreen visualizers, search) in
each terminal found icons drawn tiny by fallback fonts, conhost's flat waveform, hearts that look
the same liked or not, a Nerd Font option that can't work on Windows, and Warp's dashed frame sides.
Fixed (odd/tasks/windows.md round 2, R1–R6) and checked again in the VM:
[conhost after](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/windows/round2-conhost.png), [Windows Terminal 1.18 after](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/windows/round2-wt-1.18.png),
[Warp at line height 1.0](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/windows/round2-warp.png), [Warp's line heights: │ ┃ ║ at 1.2 and 1.0](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/windows/warp-line-height.png).

## Not supported, and why

- Chrome and Edge sign-in (`ytm login --browser chrome|edge`): app-bound cookie encryption,
  measured with Edge 158 ("Failed to decrypt with DPAPI", yt-dlp#10927). Firefox (the default on
  Windows) or `ytm login --cookies <cookies.txt>`.
- Images in conhost, Windows Terminal before 1.22 and Warp: they have no image protocol ytm speaks.
- Windows on ARM64: no pinned builds; tools on PATH are used if present.
