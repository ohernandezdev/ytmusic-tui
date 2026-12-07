# Launch article media

The videos and screenshots of the launch article ("Os presento ytm"), recorded from real runs.
Everything lands in `~/Videos/ytm-launch/` (deliverables) and `~/Videos/ytm-launch/masters/`
(lossless takes, raw stills, marks and cut lists).

| Script | What it does |
|---|---|
| `stage.ts` | The shared stage: Xvfb at 1920×1080, a private D-Bus session, a PipeWire null sink only the stage's mpv plays into (recorded from its monitor; never the owner's output), real Ghostty windows (font 20, 120×33 cells full screen), an isolated ytm (temp XDG and runtime dirs, `YTM_TEST_FORBID` on the owner's roots), x11grab at 60 fps. `close()` stops every process it started and destroys the sink. |
| `hero.ts` | Asset 2: Now Playing, the 8 visualizers full screen, ES→EN, Ámbar→Neón. |
| `arcade.ts` | Asset 7: Arcade on an NCS song (ytm's demo autoplayer presses the notes), then the results card. |
| `agent-project.ts` | The throwaway project for the agent takes: a cart module with a wrong discount (3 of 5 tests fail), the ytm-dj skill in `.claude/skills`, a `.mcp.json` whose `ytm mcp` talks to the stage's daemon. |
| `agent-dj.ts` | Asset 5: a real `claude` session (Sonnet) and ytm side by side. NCS warm-up (the local taste), DJ on, "run the tests" → `debugging`; the real 10-minute wait between agent changes; "fix it" → green → `celebrate`. |
| `chat.ts` | Asset 6: "ponme Heroes Tonight de Janji", then "baja a 35". |
| `stills.ts` | Raw captures for assets 1, 4, 8 and 9 (badge states, Desktop close-up, Ghostty, Ptyxis, xterm, xterm.js). |
| `compose.py` | Builds `01-cover.png`, `04-account-badge.png`, `08-real-images.png`, `09-terminals.png` from the raw stills. |
| `encode.ts`, `deliver.ts` | Masters → H.264 High + AAC, yuv420p, faststart, −14 LUFS (two-pass loudnorm, linear). Cuts and speed-ups come from `masters/*-cut.json`; sped-up parts are labeled on screen. |

```sh
npm ci
node scripts/launch/hero.ts && node scripts/launch/arcade.ts && node scripts/launch/chat.ts
node scripts/launch/agent-dj.ts            # ~25 min: warm-up, two prompts, the real 10-min wait
node scripts/launch/stills.ts && python3 scripts/launch/compose.py
node scripts/launch/deliver.ts hero arcade chat agent-dj
```

Needs Xvfb, Ghostty, xdotool, xclip, xsetroot, ffmpeg, PipeWire (`pw-cli`), Ptyxis and xterm for
the grid, Playwright's chrome-headless-shell for xterm.js, Pillow, and a logged-in `claude` CLI.

## Notes

- **Music**: NCS releases only, played by ytm from YouTube Music (`ytm play --id`). Check every
  audible track on ncs.io before publishing: Tobu's "Hope" and "Cloud 9" are no longer in its
  catalog. The credits are in `~/Videos/ytm-launch/CREDITS.md`.
- **Claude**: the existing login, but `--setting-sources project,local --strict-mcp-config`: no user
  settings, plugins, hooks or global MCP servers (the owner's ytm server points at his own daemon).
  The first run in a project path asks to trust the folder (Claude records that in `~/.claude.json`).
- **Typing**: this Xvfb ignores keymap changes, so letters outside US ASCII ("é", "ú") are pasted
  one at a time through the clipboard; the rest is typed with xdotool.
- **Agent etiquette is real**: the daemon allows one agent change per 10 min and the skill says so;
  Claude can't see the clock, so the second prompt says the time that passed. A pause never locks
  the agent out, so the take pauses on an NCS track during the wait (what plays in the second part).
- **Sizes**: screen recordings of a terminal compress very well; even at CRF 1 some videos stay
  under 20 MB.
