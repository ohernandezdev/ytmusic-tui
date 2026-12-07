# Deterministic `npm test`, live E2E in `npm run test:live`

Coordinator task_287b5fcb81a0 (msg_287a969975c0), after ebdff53.

## Goal

`npm test` never touches the network and never depends on what YouTube returns today, the
account's library or the machine's load. The real end-to-end runs stay, in `npm run test:live`,
asserting invariants only.

## Design

- **Replay layer** (`src/fixtures.ts`, active only with `YTM_FIXTURES=record|replay`): wraps
  `globalThis.fetch` in every process (daemon, CLI, MCP, TUI, the test process). Requests are keyed
  by method + host + path + the body without its volatile parts (`context`, `playbackContext`,
  `cpn`, attestation); responses are stored gzipped under `test/fixtures/http/`. Replay serves
  them and fails loudly on a miss (the miss names the key: re-record).
- **No personal data in fixtures**: recorded signed out, with the demo library (`YTM_DEMO=1`: a
  made-up account) for everything account-shaped. Search, artist, album, up next, lyrics and
  thumbnails are public responses.
- **Audio**: every stream is the test's local HTTP song (`YTM_TEST_STREAM_URL`, already used by the
  memory, arcade and image tests); yt-dlp never runs in `npm test`.
- `npm run fixtures:record` re-records (network on); `npm test` replays (network off).
- Tests that need the real account, real streams or YouTube's live ranking move to `test/live/`,
  their assertions reduced to invariants. The energy-cap invariant lives in both.
- Timing budgets: measured on the test's own work (frame times, the daemon's own clock), never
  on shared-machine wall time that another process can steal.

## Tasks

- [x] Inventory: every test file with the network off (bwrap --unshare-net), then under recording
- [x] src/fixtures.ts (record/replay, keys without volatile fields, seeded Math.random, signed-in
      requests and account-shaped answers refused, streamed bodies, 100 ms network pace)
- [x] test/helpers.ts: empty config for every test process, demo account, eight local test songs
- [x] scripts/record-fixtures.ts + `fixtures:record`; `test:live`; no `--test-force-exit`
- [x] Moved or split to test/live/ (invariants only): dj (real taste), doctor signed in + tier,
      search/play/pause/queue/MCP mood, TUI search+play, demo signed-out playback, memory budgets
- [x] Frame budgets on the main thread's CPU time (process.threadCpuUsage), 20 ms p95 in npm test
- [x] Under load: the pause test waits for late data before counting; the late-visualizer-answer
      regression is its own deterministic test (fails without 6edbd58's guard)
- [x] Product: the daemon's pause state as soon as mpv answers (Player.setPaused): MPRIS Stop
      reported Paused under load (reproduced 2/2 with a 300 ms event lag, 0/2 fixed)
- [x] The recordings' text scanned (account markers + the private list) by fixtures:record
- [x] After rebasing on main (22 commits): deps tests over real HTTPS moved to test/live (they use
      node's https, not fetch: npm test would have downloaded); mediakeys.test.ts expected a pause
      to lock agents out, which e0b53f7 (QA r2 M2) ended: it failed on origin/main itself; the lock
      is now checked after Next
- [x] Docs: README test section; release:check prints the test:live reminder
- [ ] Proof: `npm test` 3× green with the network blocked, under load; `npm run test:live` once

## Evidence

- `--test-force-exit` lost tests silently: 16 of 24 runs of test/components.test.ts ended early
  (210–241 of 246 tests) and passed; 0 of 8 without it. In the suite since b55c0b8.
- A first recording held the owner's account names (accounts_list, from public.test's signed-in
  tier test): deleted before any commit; signed-in requests and account-shaped answers are now
  refused by src/fixtures.ts.
- Replay answering instantly raised the TUI's memory peak 126 MB vs 105 MB live; 100 ms pace: 102.

## Open

- Daemon memory after a DJ mood on the recorded answers: 123–188 MB against its 150 MB budget
  (live: 109–113). Not explained by replay buffering (streamed bodies), versions concurrency or the
  network pace (100/150/250 ms). memory.test.ts runs live until it is.

## Next step

Re-record, then three replays with the network blocked, then test:live; commit, rebase, push.
