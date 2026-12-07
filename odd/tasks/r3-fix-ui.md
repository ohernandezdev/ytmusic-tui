# QA round 3 fixes: the UI

## Goal
Every critical/high/medium UI finding of QA round 3 (flows, first run, visual, now playing/DJ/Arcade,
motion) re-checked on main and fixed with a deterministic offline test that fails without the fix;
lows of the same scope to docs/BACKLOG.md with their report id.

## Scope
- Flows: H1, H2, M4, M5.
- First run: M2, M3, M4, M5, M11, M12.
- Visual: H1, M1–M8 (H2, M9: macOS glyph worker).
- Now playing: H1, H4, M4, M5, M6, M7, M8, M9, M10.
- Motion: M1–M8; M9, M10 docs (BENCHMARK, README).

## Test approach
YTM_OFFLINE (test/offline.ts) + createTestApp; kitty paths with YTM_TERMINAL=ghostty and the
kitty store's writes. Visible changes captured with `npm run shots:ghostty`.

## Tasks / evidence
Table in docs/qa-round/r3-fix-ui.md (finding, status, commit, test).

## Next step
Work through the list; rebase on origin/main before each push.
