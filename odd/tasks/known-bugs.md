# Known bugs before the final blind QA round

## Goal
Every high/medium bug still open from QA round 2 (core flows, Now Playing/DJ), the twittero queue
bug, an agent read tool for the library, and the CLI-for-agents leftovers: checked on current main,
fixed with a test that fails without the fix, or marked "no longer reproduces" with how.

## Scope
- Core flows r2: H1, H2, H3, M1–M8.
- Now Playing/DJ r2: H1, M1–M10 (M7 belongs to the tests worker: skip if fixed there).
- Twittero: three userAsked `ytm_queue_add` land A, B, C with their own index/position.
- `ytm library [likes|playlists|playlist <id>]` + MCP `ytm_library`, read-only, paginated.
- CLI for agents: `play --help`, `help play`, usage text, doctor without a TTY.

## Test approach
Deterministic where possible: `YTM_OFFLINE=1` (only with `YTM_TEST_CLOCK=1` and `YTM_DEMO=1`)
gives the daemon an offline catalog built from the demo library (search, radio, artist, album,
home), and `YTM_TEST_STREAM_URL` plays a local file. No test anchors on live YouTube content.

Added mid-task by the coordinator: a fresh player's first q, signed-out moods.

## Tasks / evidence
Done. The table (bug, still reproduced?, fix, commit, test) and the Ghostty captures are in
`docs/qa-round/known-bugs.md`. Every fix's test was run without the fix and failed.

## Next step
None for this task: the final blind QA round.
