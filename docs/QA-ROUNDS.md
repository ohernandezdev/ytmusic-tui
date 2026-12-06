# Blind QA rounds

The coordinator runs each round as 5 fresh workers (first run; visual craft vs DESIGN.md; core
flows; motion/performance; Now Playing, visualizers and the agent DJ). Each gets only the repo,
`docs/DESIGN.md` and how to run ytm isolated, and rates every finding critical/high/medium/low with
a demo-mode screenshot and a fix. Medium and worse get fixed before the next round; lows go to
`docs/BACKLOG.md`. Done after 3 consecutive rounds with zero medium+ (at most 10 rounds).

| Round | Date | Critical | High | Medium | Low | Fixed after the round |
|---|---|---|---|---|---|---|
| 0 (input) | 2026-12-06 | — | — | — | — | QA-MERGED.md (5 reports on the old UI): every section A item fixed, section C written into DESIGN.md |
| 1 | 2026-12-06 | 3 | 21 | 58 | 46 | Every critical, high and medium below; lows in BACKLOG #4–#34 |

Round 1 counts per report (critical / high / medium / low): core flows 1/5/14/9, visual craft
0/4/18/13, first run 1/5/7/7, Now Playing + DJ 1/4/12/10, motion 0/2/7/7. The coordinator added one
high: the daemon's memory (390 MB RSS).

## Round 1: what changed

**Input model (critical: a word typed on Home liked the song and wiped the queue).** A letter with
no field focused opens Search with it; only safe single keys remain (Space, `n` `p`, arrows,
`,` `.`, `+` `-`, `?`, `/`, `[` `]`, `q` twice, `o` on a song). Account and queue changes moved to
Shift or a modifier (`L`, `A`, `N`, `X`/`Supr`, `U`, `S`, `Ctrl+R`, `G`, `B`, `M`, `V`, `Q` twice;
`R` only in a fault). Focus never enters an empty list; after "No results" it stays in the field;
Backspace on a selected query deletes one character. Test: "lofi", "queen", "radio", "love" typed on
every view and focus change nothing but the search text (`test/tui.test.ts`). Found on the way:
during the first 1.5 s after launch any letter read as "q + letter" (the quit timer started at 0).

**Agent permissions (critical/high: agents could like, clear, skip).** Every action has a class
(`src/policy.ts`): read, safe-queue, mood, user-queue, now-playing, account, settings. Agents read;
add after the user's picks and set moods with a reason, under the 20-min lock and the 10-min rate
limit; everything else needs `userAsked: true`; DJ off = read only. Enforced in the daemon;
`test/policy.test.ts` runs every registry action × userAsked through it. Theme and language
settings are judged before they're written.

**Queue position (high).** One numbering: the playing song is `▶`, the next is 1, in the TUI, `ytm
queue` and MCP; `queue rm/mv/jump` take those positions; the playing-row frame follows the track
(test over track changes).

**Bot check (high).** Two refused streams in a row stop playback on a `blocked` fault with `R`
(signed out, demo or signed in each get their own help), instead of skipping through the queue.

**Memory (high, from the coordinator).** Daemon 401 → 106 MB, TUI 135 → 109 MB, mpv 99 → 69 MB,
tree 500+ → 283 MB playing (308 MB after a DJ mood): the player's JavaScript was parsed in demo /
signed out where it's never used (~200 MB of garbage that grew the heap for good), the TUI loaded
youtubei.js through a static import, PCM was a whole-track array (now a 16 s ring filled by ffmpeg
in bursts), art caches were counted in entries (now ≤ 8 MB in bytes), mpv read ahead 150 MiB.
`test/memory.test.ts` enforces the budgets on the real app.

**Screens and motion.** Tablet's degrade never drops the transport (§15.2 order); Desktop/Laptop's
Now Playing shrinks before the visualizer loses its 6 rows, and centers when there's room; one tab
strip on Tablet; toasts never on a border; Mini/Micro/Mobile fault lines and blocks; Mini's
play glyph; loading blink in Mini/Micro/Nano; §11.3 hints by row kind in every layout; `?` shows
all groups in two columns and scrolls; volume slider and toast; album accent applies when the
art arrives; text-2/3 ≥ 4.5:1 on raise; warn `#FF5A8C` under Ámbar (§16); Terrain enters at the
horizon and releases on pause; Ondas is a waveform line with a fill; the fullscreen info row
(4 s, on track change and with toasts, agent line); focus reporting (blurred ≤ 20 fps); flashes
expire off screen; unchanged frames write nothing; no audio analysis when nothing drawn uses it;
the next URL resolves when a track starts; YouTube's shelves in the UI's language; playlists and
albums carry their icon instead of a song number; context menus with icons and the new keys.
