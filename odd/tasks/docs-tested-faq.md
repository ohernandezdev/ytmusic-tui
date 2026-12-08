# README "Tested on" + FAQ, launch images against current main

Coordinator task `task_e78d0c9042aa`. Branch `ohernandezdev/ytm-docs-assets` from main 76e807d5.
Out of scope: src/auth.ts and the login UI (the `ytm login` picker is another worker's).

## Goal

A newcomer reads in 10 s where ytm was tested (OS + terminal + version, evidence only), and a short
FAQ answers what may not work. The launch article's images match the current app.

## Tasks

- [x] README: "Tested on" after install (evidence: docs/qa-round/*, test:windows, launch captures)
- [x] README: "FAQ and known issues", every answer checked against code or QA docs
- [x] PLATFORMS.md line 3: no real-Mac run recorded anywhere in the repo → "not yet tested"
- [x] Launch stills re-rendered from main into qa/refresh-2026-12-08/now/, diffed with the delivered ones
- [x] Videos: hero A/B and arcade takes re-recorded from main, frames diffed at the same marks
- [x] 09-terminals.png: Ghostty, Ptyxis, Windows Terminal 1.25, Windows console (win11-lab, `node` snapshot)
- [x] README images on qa-assets: terminals.png replaced, every URL 200
- [x] Contact sheet old vs new: ~/Videos/ytm-launch/qa/refresh-2026-12-08/contact-sheet.png

## Evidence

- Stills (images, cover-np, cover-card, cover-viz, readme-mobile/neon/magenta, term-ghostty/ptyxis/
  xterm/xtermjs): 0.01–0.52 % of pixels differ, all in the clock, kbps, waveform, progress and
  visualizer (diffs/ in the refresh dir). No UI change since the delivered set.
- Videos: hero A (6 frames), hero B (7), arcade (5) at the same marks: same UI; differences are the
  live audio and the autoplayer's score. chat-control and agent-dj not re-recorded: the only src/
  changes after them are Windows-gated (win32 / Windows profiles) and doctor's text.
- Badge assets (04-account-badge, README desktop.png with the sidebar badge): left for after the
  login picker lands.
- Windows: the first `ytm doctor` after `npm i -g` hit `EPERM` renaming ffmpeg's temp dir into
  `%LOCALAPPDATA%\ytm\bin\ffmpeg\6.1.1-win32-x64`; the second run fetched it fine (transient, likely
  Defender scanning the fresh .exe). Not fixed here: reported.
- `npm test` 554/554; `audit:public` 27 patterns, 0 hits.

## Next step

After the login picker lands: recapture 04-account-badge.png and README desktop.png; add the
picker to the FAQ's Chrome/Edge answer.
