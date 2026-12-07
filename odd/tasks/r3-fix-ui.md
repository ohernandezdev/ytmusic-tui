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
Done. Every finding in scope fixed; the table (finding, status, commit, test) and the Ghostty
captures are in docs/qa-round/r3-fix-ui.md. Each test was run without its fix and failed. Lows
left are BACKLOG rows 49–73.

## Next step
None for this task. Open: the kitty terrain image draws in 2.1 ms (over §10's 1.3; cells are
within it); backlog #73 (prefetch the next URL as soon as the queue lands).
