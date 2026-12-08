# `ytm login`: reuse the browser's session, explained, with the user's OK

Branch `ohernandezdev/ytm-login` from main at 76e807d5 (the Windows port). Coordinator task
`task_497a8c358bc4`.

## Goal

`ytm login` (and the TUI's Ctrl+L / Settings › Account) finds the browser profiles that already
hold a YouTube sign-in, says in plain words what it will read, where it keeps it and where it
sends it, and reads the cookies only after the user says yes. No OAuth client, no Google Cloud.
Same mechanism as today (yt-dlp `--cookies-from-browser`); the change is consent and clarity.

## Scope

1. Step 0: the Windows port changed src/ui/glyphs.ts and src/ui/terminal.ts: check Linux
   (Ghostty, Ptyxis, demo mode) for regressions first.
2. Screen spec (docs/qa-round/login-picker.md) and a 4x sheet of the TUI picker and the CLI list
   (docs/qa-round/login-picker/, images on qa-assets). **Stop for approval.**
3. After approval: detection without decrypting (Chromium `Cookies` and Firefox `cookies.sqlite`
   read-only through node:sqlite, copied to a temp file when locked), the picker (TUI modal and
   plain-terminal list), `--window`, `--paste`, `--json --browser … --yes`, doctor/logout, the
   skill's rule for agents.
4. Tests: a real Chromium launch on a throwaway profile seeded with a fake youtube.com cookie
   (no account); unit tests for prompts and copy; `npm run dogfood` stays green; the Windows VM
   with Firefox through its screen.

## Evidence

### Step 0 (2026-12-08): no Linux regression

13 screens captured with `scripts/shots-ghostty.ts` on main (76e807d5) and on the commit before
the Windows port (941139bd), same script, same demo daemon: np-160x48-en, np-56x28-es,
settings-160x48, r3-help-160x48, r3-windows-menu-160x48, kb-album-page-160x48, kb-eq-160x48,
nerd-ghostty-160x48 (Ghostty); ptyxis-160x48, ptyxis-56x28, kb-cover-ptyxis-96x30,
r3-tablet-ptyxis-81x22, nerd-ptyxis-160x48 (Ptyxis). Pixel diff (threshold 24/255): every
difference is live content (the demo radio's queue order, the waveform, the visualizer, the
clock and kbps); frames, icons, transport, hearts, settings, menus and help are identical. The
code agrees: Linux profiles keep `glyphs: "any"`, so `glyphMapper` returns null and the new
Windows branches (glyph transport, gray hearts, braille waveform, Nerd option hidden) never run.
Compared with the qa-assets screenshots too: same chrome. Nothing to fix.

### Spec and sheet (2026-12-08)

- Spec: docs/qa-round/login-picker.md (sources, order, sizes, every state, EN/ES copy, CLI, JSON).
- Drawn with the real components, not a mockup: src/ui/components/login.ts (frame §6.12, search
  §6.15, pills §6.3, keycaps, scrollbar), src/login/view.ts (state → view), src/login/model.ts
  (order, filter, warnings, OS line, CLI text). Made-up profiles in src/login/fixtures.ts;
  `YTM_DEV_LOGIN=<state> ytm` draws a state over the player, `ytm dev login-cli <name>` prints
  `ytm login`'s output. Nothing reads a browser yet.
- Sheet: `node scripts/login-sheet.ts` → docs/qa-round/login-picker/ (26 TUI states in Ghostty and
  Ptyxis, EN/ES, Desktop and Mobile; 9 CLI transcripts), each at 1× and 4× (`-4x.png`), plus
  sheet-tui.png and sheet-cli.png. Every crop looked at 1:1; fixed on the way: keycaps row too
  wide with the search field, 10 profiles overflowing 24 rows, Mobile dropping Esc, the waiting
  line cut by its Cancel pill, the list jumping while searching, warnings about hidden rows, the
  CLI's Windows line naming a "From file…" entry it doesn't have.
- npm test 554/554; audit:public 0 hits (a fixture profile name matched the private list: renamed).

### Approval and build (2026-12-08)

Approved with five changes, all done: the path the copy names is `cookiesPath()` at run time on
every system (macOS `~/.config/ytm`, P4; a test checks it's the file written); red only for
errors (notes, the OS line and "locked" are text with an accent mark: Ámbar's warn token is a
pink); "Más reciente", and the ES table reread; Mobile keeps R (the arrows go first) and every
state is sized to its content at every size (tested at 6 sizes); one not-signed-in profile is
named, several get one line.

Built: src/login/ (detect, model, view, tui, cli, window, source), the TUI wiring (Ctrl+L, the
badge, Settings › Account with the source, Re-import, Sign out), `ytm login` (list, confirm,
`--json`, `--yes`, `--window`, `--paste`, `--cookies`), doctor (the source), logout (the source
too), the skill and install.md (two steps for agents), README, PLATFORMS.md. Evidence:
docs/qa-round/login-picker.md §7 (Linux real flow, Windows VM, tests, what the real tests found).

### Done (2026-12-08): on main, ff-only

- Changed crops after the approval (qa-assets, docs/qa-round/login-picker/): tui-list-{en,es},
  tui-list-windows-{en,es}, tui-confirm-mac-{en,es}, tui-confirm-windows-en (the real path from
  config.ts), tui-confirm-keyring-en, tui-list-mobile-en and tui-confirm-mobile-es (sized to
  content, R kept), tui-list-tablet-en, tui-list-many-{en,es}, tui-not-signed-in-en; new:
  tui-file-en, tui-window-error-en; every `-4x.png` beside them; sheet-tui.png, sheet-cli.png.
- Real runs: flow-* (Linux, Ghostty, EN/ES), windows-* (Windows 11 VM, Windows Terminal).
- Fixed on the way, from the real runs and review: yt-dlp read every cookie (now a copy cut to
  youtube.com/google.com), Firefox's WAL and millisecond expiries, the window's profile removal
  crashing the player on Windows (EPERM), any picker failure now a "Sign-in failed" state.
- Extra (coordinator handoff): the first `ytm doctor`'s EPERM on Windows: renameRobust (retry,
  then copy). Not reproduced naturally in 7 fresh restores; provoked (a held file): renameSync
  EPERM at once, renameRobust renames after 3.1 s; first doctor 6/6 with the fix.
- npm test 579/579, audit:public 0, `npm run dogfood -- --local --scenario a` PASS (no credential
  access, browser profiles untouched). Not run: a red-team subagent (worker rules: no subagents).

### Assets and red-team (2026-12-08, task_55c1286a7d90)

- 04-account-badge.png recaptured (stills.ts badge-*, compose.py badge): the badge didn't change
  with the login (only the live waveform differs); old kept as 04-account-badge.old.png, the raw
  masters as masters/stills/badge-*.png (and .old.png). README desktop.png unchanged (Premium
  badge, no Settings › Account); its 9 image URLs answer 200. FAQ answers rewritten for the picker.
  Stale remote branch ohernandezdev/ytm-login deleted.
- Red-team H1–H6 and the plausible items fixed, tests in test/login-redteam.test.ts (they fail on
  main before the fix: A/B in a worktree). Windows 11: icacls by SID (WORKGROUP\user gave 1332),
  the ACL shows only the user; the Firefox read keeps SAPISID/NID, drops other sites.

## Next step

Omar: the real sign-in with his Google account: `ytm login` (pick the profile, `y`), then
`ytm doctor` shows `cookies … (from Chrome · <profile>)`; in the player Ctrl+L. macOS also
`ytm login --window` (untested on a Mac: the mock Keychain's password, "mock_password").
