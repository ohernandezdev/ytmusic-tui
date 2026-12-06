# ytm: in line with DESIGN.md, every known UX bug fixed

Owner's goal (2026-12-06), coordinator task `task_606206f2ab7b`. Source of truth: `docs/DESIGN.md`
(v1.1 = the art bible + QA-MERGED section C + its Decisions). Gaps: `docs/DESIGN-ISSUES.md`.

## Scope

1. `docs/DESIGN.md` + section C. ✔
2. Component library `src/ui/components/` (every §6 component × state, tokens only, `t()` only),
   unit test per component × state, `ytm dev components` gallery, contrast test over every bg × accent.
3. Action registry `src/actions/`: one definition per action → TUI keys/mouse, CLI, MCP; parity test;
   `skills/ytm-dj/SKILL.md` lists them.
4. Screens composed only from components (lint test for raw draws), §8 layouts, panel toggles, themes,
   ES/EN, §9 image engines, §10 visualizers, artist/album pages, Start radio. Needs item 33 (responsive)
   on main first.
5. QA-MERGED section A, a test each where feasible.
6. `npm run bench` → `docs/BENCHMARK.md` (ytm tree vs one Chrome tab, RSS/CPU/time to audio, median of 3).
7. README.

Acceptance: `npm test` green with real YouTube Music + mpv at volume 0; frame p95 ≤ 8 ms at 160×48;
0 redraws paused; no crash or "too small" from 12×1 to 300×100; English everywhere but the string tables.
QA gate: 3 consecutive blind rounds (5 fresh agents each) with zero medium+; log in `docs/QA-ROUNDS.md`.

## Status

- [x] 1 DESIGN.md
- [x] 2 components (683df42)
- [x] 3 actions
- [x] 4 screens
- [x] 5 section A
- [ ] 6 bench
- [x] 7 README
- [ ] QA gate

## Evidence

- Phase 1: 52160ec (+ §15 synced in 683df42).
- Phase 2: 683df42. 40 catalog components × 4 states = 160 tests + 16 detail tests; contrast over 6 bg × 4 accents + 300 random; gallery PNG checked 1:1.
- Phase 3: registry of 44 actions → CLI (generic router), MCP (one tool each), TUI keymap (src/actions/keys.ts); parity test; SKILL.md table.
  Daemon: queue.add after your picks (A3), queue.move (A18), queue.undo (adds, removes, moves, moods: A12), radio (A17), like by id fixed (A6), artist/album pages, grouped search (A32), ui.do relay, faults (A4), error ids (A7), PCM retry (A23), analysis A24–A27/A29, duration source (A30), album subtitle artist (A33), Liked count (A36).
  Found: Pcm.push spun forever on a chunk after free() (every daemon at 90 % CPU); fixed, regression test A/B'd.
- Phase 4: src/tui (controller + screens composed of components; lint test), §8 layouts, panels, themes, ES/EN, cell + kitty images, §10 visualizers, artist/album pages, Start radio. tui.test 11/11 real E2E; frame p95 0.9–1.0 ms at 160×48 playing; paused: 0 frames; 12×1…300×100 sweep clean. Screens 1:1 against the v3 mockup (docs/screens/).
- Phase 5: every A item is in (daemon in phase 3, TUI in phase 4); tests: queue.test (A2 A3 A6 A17 A18 A32 undo), faults.test (A4 A5 A7 A8 A9 A16), tui.test (A1 A15 A20 A21), dj.test (A11), pcm.test.
- Phase 6: scripts/bench.ts → docs/BENCHMARK.md (dist JS, Chrome headed on Xvfb, temp profile).

## Next step

Report to the coordinator; it runs the blind QA rounds and sends medium+ findings.
