# macOS support (and nothing that blocks Windows)

Branch `feat/macos` from main. Coordinator task `task_3a8cc4764545`.

## Goal

ytm runs correctly on macOS (owner tests on his Mac afterwards); no new Unix-only assumptions.

## Scope

1. Audit every Linux-only assumption → `docs/PLATFORMS.md` (file:line, macOS behaviour, fix).
2. Fix what can be fixed and verified here; Linux behaviour identical.
3. `npm run check:macos`: static guard against new Linux-only calls in runtime code.
4. macOS test plan for the owner in `docs/PLATFORMS.md`.

Out of scope (owned by feat/fidelity): `src/fonts.ts`, terminal detection (`src/ui/engine.ts`,
image engine in `src/tui/app.ts`). Only reported in PLATFORMS.md §Handoff.

## Tasks

- [x] paths: macOS runtime dir off `$TMPDIR` (dirhelper deletes 3-day-old files), sun_path guard
- [x] PATH: Homebrew dirs (/opt/homebrew/bin, /usr/local/bin) + node's dir for GUI-launched ytm
- [x] doctor/login: brew hints, uv hint, Safari Full Disk Access + Keychain hints, `safari` in usage
- [x] mpv-missing help: per-OS install command, not hard-coded apt
- [x] launch/agent: node detection without `/`, windowsHide, junction symlink (Windows-neutral)
- [x] tests: portable pty (`script`), `ps` fallback for /proc, no `/usr/bin/ffmpeg`
- [x] scripts: Linux-only dev scripts say so and exit; playwright cache path on macOS
- [x] `check:macos` + test that it bites
- [x] PLATFORMS.md + test plan; handoff for fonts/terminal

## Evidence

- `npm test` signed out (temp XDG dirs, volume 0): 298 pass, 9 fail; the same 9 fail on main
  with the same env (moods "no-tracks", tier signed in, doctor cookies, MCP set_mood, A3): account-only.
- Memory budgets test green on Linux after the /proc → processTable change.
- `npm run check:macos`: 67 runtime files clean; test/platform.test.ts proves each rule bites.
- Audit: 51 findings, 20 fixed (docs/PLATFORMS.md §1).

## Next step

Owner runs docs/PLATFORMS.md §5 on a Mac; feat/fidelity takes §3 (fonts, profiles, Option keys).
