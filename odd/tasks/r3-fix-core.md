# QA round 3 fixes: daemon, CLI, MCP, agent policy, doctor, tests

## Goal
Every critical/high/medium of QA round 3 in this scope fixed on main, each with a deterministic
offline test that fails without the fix; lows of the same code to docs/BACKLOG.md.

## Scope
- Safety first: no test can reach the owner's account, config, state, cache or runtime dir
  (motion L4). Guard env + a check in src/paths/config that refuses the real roots under test.
- Flows: H3 queue numbering, H4 minimize message + ?1004l, M1 remove-playing key, M2 clear undo +
  stale undo, M3 library paging.
- First run: H1 orphan mpv, H2 play fails on fault, M1 (=H4), M6 pause state, M7 `ytm keys`,
  M8 `ytm help <cmd>`, M9 doctor language, M10 Ctrl+D, M13 view/panel/viz without a player.
- Now playing: H2 agent undo, H3 arcade keys policy, M1 radio self, M2 moods version dedupe.
- Motion: M11 mediakeys vs NP M2 decision.
- Harness: YTM_VOLUME + `ytm theme` saves nothing.

## Tasks / evidence
Done: the table (finding, status, commit, test) and the Ghostty captures are in
docs/qa-round/r3-fix-core.md; lows in docs/BACKLOG.md #35–#48.

## Next step
None for this task. Open: live tests hit YouTube's bot check signed out (backlog #48) until the
recorded suite lands.
