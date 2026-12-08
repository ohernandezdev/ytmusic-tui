# QA round 3 fixes: daemon, CLI, MCP, agent policy, doctor, tests

Every finding in this scope was checked again on main before its fix. Each fix has a deterministic
test (offline: `test/offline.ts`, or a stub) that fails without it. Visible changes were captured
in real Ghostty (`npm run shots:ghostty -- docs/qa-round/r3-fix-core r3c-…`) and looked at one by
one. Lows go to `docs/BACKLOG.md` (#35–#48) unless a fix touched the same code.

## Safety first

The tests could reach the owner's account and files: `test/queue.test.ts` liked and unliked a song
on his real account, `static.test`'s doctor read his runtime dir, and `dj.test` read his history
file straight from disk. Now `test/guard.ts` runs first in every test process (`npm test --import`,
and first in `helpers.ts` / `offline.ts`): each process gets its own config, state, cache and
runtime dir, and `YTM_TEST_FORBID` names his real ones. `src/paths.ts` stops any process that
resolves a ytm path inside one (exit 70, before anything is read or written), and stops any process
under `node --test` that runs without the guard. `test/guard.test.ts` points processes back at his
config, state, cache and runtime dir and checks that each one exits 70.

## Findings

| Report | Id | Status | Commit | Test |
|---|---|---|---|---|
| motion | L4 (safety) | fixed | bd846c9, 9561d61 | guard.test.ts |
| flows | H3 queue numbering | fixed (all numbers follow the screen: the playing song is 1, the next 2) | 191c69a | r3-core "flows H3", agent-offline twittero, daemon.test, tui.test |
| flows | H4 minimize: no message, `?1004l` missing | fixed | ec50c3a | minimize-pty.test.ts |
| flows | M1 remove-playing toast names `d` | fixed (also: a player's first 2.5 s removed the song with one Del) | 4d93545 | r3-core "flows M1" |
| flows | M2 clear not undoable; stale undo | fixed | 191c69a | r3-core "flows M2" |
| flows | M3 library paging loops | fixed | 0bca40f | r3-cli "flows M3" |
| first run | H1 mpv orphaned by a killed daemon | fixed | 748fef2 | orphan-mpv.test.ts |
| first run | H2 play says "Playing" with no mpv / no sound | fixed | 98f4881 | r3-cli "H2" ×2 |
| first run | M1 minimize message (= flows H4) | fixed | ec50c3a | minimize-pty.test.ts |
| first run | M6 pause/resume/toggle report the old state | fixed (the same change as the test-split branch's 6996742) | 621c31c | r3-core "first run M6" |
| first run | M7 `ytm keys` | fixed | 98f4881 | r3-cli "M7" |
| first run | M8 `ytm help <command>` | fixed | 98f4881 | r3-cli "M8" |
| first run | M9 doctor mixes languages | fixed (doctor is English throughout) | 98f4881 | r3-cli "M9" |
| first run | M10 doctor prompt crashes on Ctrl+D | fixed | 98f4881 | r3-cli "M10" (pty) |
| first run | M13 view/panel/viz with no player | fixed | 98f4881 | r3-cli "M13" |
| Now Playing | H2 Settings › DJ undo undoes the user's change | fixed (`queue.undo {by: "agent"}`; the item is off with no agent change) | 191c69a | r3-core "Now Playing H2" |
| Now Playing | H3 agents change Arcade keys | fixed (through the daemon's policy; the policy table now fails any change that skips the daemon) | 16a4ef7 | policy.test.ts, r3-cli "Now Playing H3" |
| Now Playing | M1 agent radio queues the playing song | fixed | dfeed77 | r3-core "Now Playing M1" |
| Now Playing | M2 moods queue another version of the playing song | fixed | dfeed77 | r3-moods.test.ts |
| Now Playing | M3 pause prints "Playing" (= first run M6) | fixed | 621c31c | r3-core "first run M6" |
| motion | M11 mediakeys.test vs NP M2 | fixed: the daemon was right (only changing the music locks agents), the test was stale | b8da8e1 | mediakeys.test.ts (3 runs green) |
| harness | YTM_VOLUME: `ytm theme` says saved, saves nothing | fixed (YTM_VOLUME only sets the volume; the guard protects state.json) | 6ebf5fa | r3-cli "harness" |
| flows | L9 `play --playlist --queue` names one song | fixed (same code) | 96b566e | r3-cli "lows in the same code" |
| Now Playing | L13 "1 tracks" | fixed (same code); the rest → backlog #44 | 96b566e | r3-cli "lows in the same code" |
| first run | L10 `ytm queue` `▶.`; `queue mv` without the song | fixed with H3 | 191c69a | r3-core "flows H3" |
| flows | L3, L7, L8 | moved to backlog #35–#37 | | |
| first run | L8, L9, L11, L12, L13 | moved to backlog #38–#41, #18 | | |
| Now Playing | L5, L6, L14, L15 | moved to backlog #42, #43, #45, #46 | | |
| motion | L3 flaky tests | moved to backlog #47 | | |
| motion | L5 no audio device | no longer applies here: the daemon has the `audio` fault, and `ytm play` now fails with it (H2) | 98f4881 | r3-cli "H2" (audio) |

## Captures (real Ghostty, demo)

- [`r3-fix-core/r3c-queue-160x48.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-core/r3c-queue-160x48.png): the queue tab, `▶ 1 Get Lucky`, `2 Awake` (the `queued #2` of `ytm queue add`).
- [`r3-fix-core/r3c-search-q-160x48.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-core/r3c-search-q-160x48.png): search "tycho awake": the queued Awake shows `Q2` in accent.
- [`r3-fix-core/r3c-mini-40x10.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-core/r3c-mini-40x10.png): Mini's up next starts at `2`.
- [`r3-fix-core/r3c-remove-again-160x48.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-core/r3c-remove-again-160x48.png): Del on the playing row: "Pulsa Supr otra vez para quitar la que suena".
- [`r3-fix-core/r3c-settings-dj-160x48.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-core/r3c-settings-dj-160x48.png): Settings › DJ › "Deshacer el último cambio del agente" off (no agent change).
- [`r3-fix-core/r3c-settings-dj-agent-160x48.png`](https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/docs/qa-round/r3-fix-core/r3c-settings-dj-agent-160x48.png): the same item on after an agent added Kerala.

## Open

- Full `npm test` after these fixes (518 tests, 503 pass): the 15 failures are live YouTube (signed
  out, the bot check refused streams: dj moods ×4, daemon/mcp/tui play, A3/A16/A32, input model,
  artist pages, queue positions waiting for a song to load), `static.test` "views" flagging
  `--optimize-for-size` in src/tui/app.ts (from a785e13, the memory fix, not this branch), and two
  of this branch's own (tui.test's toast number, check:macos on repair.ts's `ps`), fixed after.

- Live tests: with every test signed out, YouTube now answers some stream requests with its bot
  check, so the live play, analysis and mood-quality tests (daemon, dj, queue, faults…) fail when
  it does (backlog #48). The recorded suite on the test-split branch replaces them.
