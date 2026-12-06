# ytmusic-tui v1: report (2026-12-06)

Code on main (ohernandezdev/ytmusic-tui). Spec with evidence table: `odd/tasks/ytmusic-tui-v1.md`. Screenshots: `docs/screens/` (31 PNGs).

## Test output (`npm test`, real YouTube Music + mpv + daemon + MCP, volume 0)

```
✔ ytm play → status shows it playing (4508.26352ms)
✔ analysis: bands are non-zero and ≥ 2 beats in 3 s (3012.993914ms)
✔ mood (agent) → ≥ 10 tracks after the current one, current unchanged; etiquette errors (7602.630503ms)
✔ dj off rejects agent calls except status, taste and moods (627.109812ms)
✔ ytm mcp: lists the tools, calls ytm_now_playing and ytm_set_mood (11655.217088ms)
✔ ytm doctor exits 0 (237.032194ms)
✔ tsc --noEmit is clean (211.015551ms)
✔ 1. search 'Daft Punk Get Lucky' → a Get Lucky row within 10 s (788.434113ms)
✔ 2. Enter → mpv time-pos > 1 s within 10 s; ▶ and the title on player line 1 (3614.122343ms)
✔ 3. space → mpv pause and ❚❚; space again → playing (207.423991ms)
✔ 4. n → a different video plays within 10 s (2450.343176ms)
✔ 5. + from 0 → Vol 5% and mpv volume 5 (206.437464ms)
✔ 6. resize to 60×20 → the size message (0.568169ms)
✔ 7. signed in: Library shows ≥ 1 playlist; opening one shows ≥ 1 track (2416.588473ms)
✔ 14. pause freezes the frame: no redraws for 1 s (1503.222835ms)
✔ 18. closing the TUI keeps the music playing; Q stops it (702.024217ms)
ℹ tests 16
ℹ suites 0
ℹ pass 16
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 40994.791285
```

Key lines from the run:

```
analysis: 185 frames in 3 s, max band 0.829, beats 5, fft max 1.196 ms
✔ analysis: bands are non-zero and ≥ 2 beats in 3 s (3012.993914ms)
tools: ytm_control, ytm_moods, ytm_now_playing, ytm_play, ytm_queue, ytm_search, ytm_set_mood, ytm_taste
search: results on screen 502 ms after Enter (daemon reply 488 ms)
Enter→audio (mpv time-pos > 0): 2611 ms
n→audio: 2450 ms (no prefetch: the track was < 50% in)
```

## Screen dumps (text, from the test run)

```
--- Search 80×24 (24 rows) ---
 ♪ ytm  Home  Search  Library  Queue  Now Playing
              ━━━━━━

  ╭──────────────────────────────────────────────────────────────────────────╮
  │ / Daft Punk Get Lucky                                                    │
  ╰──────────────────────────────────────────────────────────────────────────╯

      #  Title                                  Artist                  Time
  ───────────────────────────────────────────────────────────────────────────
  ▌   1  Get Lucky (feat. Pharrell Williams a…  Daft Punk, Pharrell…    6:10 ┃
      2  Get Lucky (Radio Edit - feat. Pharre…  Daft Punk, Pharrell…    4:09 ┃
      3  Gust of Wind                           Pharrell Williams       4:46 ┃
      4  Get Lucky                              Funk Punk               4:10 ┃
      5  Daft Punk                              Pentatonix              4:09 ┃
      6  Get Lucky (Originally Performed By D…  Sunfly Karaoke          4:15 ┃
      7  Get Lucky (Originally Performed by D…  Hey Hey DJ              4:19 ┃
      8  Get Lucky (We're up All Night)         Get Lucky               4:19 │
      9  Get Lucky                              Janaína                 3:12 │
     10  Despiertos Para Ponerla (Get Lucky C…  Dame Guita              4:25 │
     11  Get Lucky (Remix)                      I'm Jack                5:04 │
     12  Get Lucky (Karaoke Version) [Origina…                          4:09 │
 Nothing playing                                              vol ────────── 0%

 space play  n/p next/prev  ←/→ seek  +/- vol  / search  f vis  q close  Q stop
---
```

(The Library and Queue dumps from the owner's account are left out of the public report: they showed his playlists and a queue personalized by his account. `docs/screens/` has the same views from the demo library, `YTM_DEMO=1`.)

## Measured (`node scripts/measure.ts`, 160×48, own daemon)

```
idle CPU (nothing playing, 5 s): UI 0.01 %, daemon 0.00 %
Enter→audio cold (yt-dlp on the spot): 2710 ms (daemon: 2706 ms)
Enter→audio with the URL prefetched: 257 ms (daemon: 247 ms)
n→audio with the 50 % prefetch: 194 ms (daemon: 185 ms)
key → frame written: p50 13.96 ms, p95 15.02 ms, max 15.13 ms
fullscreen  Bars   160×48: 62.0 fps, frame p50 0.08 ms, p95 0.09 ms; CPU UI 1.2 %, daemon 0.6 %
fullscreen  Scope  160×48: 61.0 fps, frame p50 0.19 ms, p95 0.22 ms; CPU UI 2.9 %, daemon 0.8 %
fullscreen  Plasma 160×48: 61.4 fps, frame p50 0.91 ms, p95 0.97 ms; CPU UI 8.4 %, daemon 0.8 %
Now Playing Bars   160×48: 61.8 fps, frame p50 0.10 ms, p95 0.12 ms; CPU UI 1.4 %, daemon 0.6 %
Now Playing Scope  160×48: 61.4 fps, frame p50 0.15 ms, p95 0.16 ms; CPU UI 1.8 %, daemon 0.8 %
Now Playing Plasma 160×48: 61.0 fps, frame p50 0.25 ms, p95 0.27 ms; CPU UI 2.6 %, daemon 0.8 %
FFT 2048: 0.07 ms
paused (Now Playing, 5 s): 0 frames; CPU UI 0.00 %, daemon 0.00 %
first frame (pty, median of 7): node 210 ms; native (scriptc) 3 ms
search results on screen after Enter: 0.5–0.7 s
```

Frame time is the view (draw into cells), from `createYtm().frameTimes`; the terminal diff/write isn't in it, so the CPU per frame (UI CPU ÷ fps) is the fuller number: ≤ 1.4 ms for fullscreen Plasma.

## scriptc native build

- `npx scriptc build src/main.ts -o ytm` (scriptc 0.5.0, clang 21): fails, `SC1010: the '@modelcontextprotocol/sdk/...' package is not supported yet` (youtubei.js is behind the daemon too).
- The UI alone builds: `npm run build` = `scriptc build src/tui-native.ts -o ytm` → a 5.3 MB binary (after two small changes: no `Object.assign`, ffmpeg via `spawn`). First frame 3 ms; it talks to the Node daemon (starts it with `node src/main.ts daemon`) and loaded Home. Two scriptc warnings about object key order, harmless here.

## What `tui` couldn't do as written (and what I did)

- Tab/Shift+Tab are taken by tui's focus cycling whenever a focusable component is drawn. To make them switch tabs, the UI draws no focusable components: the search field uses tui's `createTextEditing` behavior and the tables/cards are drawn with `text`/`paint`/`setCell`.
- `Table` has no percentage widths, scrollbar, hover marker or playing indicator: tables are drawn by hand.
- Packed truecolor styles (`styles.rgb`, needed so 60 fps visualizers don't grow the style table) keep 32 levels per channel; the visualizer area paints its background packed too so glyph cells don't show as boxes. Visible as a very slight band at the top of the Now Playing visualizer over the gradient.
- `createTestApp().press("+")` can't press `+` (it splits shortcuts on `+`); tests use `type("+")`.
- Kitty graphics: `drawImage` supports it, but the screenshots are xterm.js, so they show half blocks; not verified in kitty/Ghostty.
- In a test app, springs/transitions only move with `advance()`; the toast slide and palette crossfade aren't asserted.

## Deviations and decisions

- Login defaults to the Chrome profile Chrome last used (from Chrome's `Local State`), not yt-dlp's default (`Default`), which may be another account. `--browser chrome:"<Profile>"` picks one.
- yt-dlp needed `secretstorage` (to decrypt Chrome's v11 cookies; without it yt-dlp silently wrote a partial file) and `yt-dlp-ejs` (with cookies, YouTube requires JS challenges; without it "Requested format is not available"). Both installed into yt-dlp's uv env; login now refuses partial exports.
- youtubei.js 18.3.0 `getHomeFeed` throws signed in (`MusicGridCarouselShelfView`): Home is parsed directly, skipping that shelf.
- Stream URLs: `yt-dlp -f bestaudio -g` with `--extractor-args youtube:player_client=web_music;player_skip=webpage,configs` (2.5 s instead of 4.5 s measured), falling back to defaults.
- The UI accent follows `palette[200]` (visualizer section) instead of the UI section's single dominant color; idle uses `#FF3B5C`.
- Daemon-side analysis: the UI asks `vis.frame` once per frame (≤ 60 fps, one request in flight).
- Etiquette tests move the daemon's lock clock with a test-only RPC (`debug.advance`, only with `YTM_TEST_CLOCK=1`); otherwise `ytm play` (a user action) would lock the agent call for 20 min. Also enforced: agents can't change the current track (play now, next, prev, jump) without `userAsked`.
- Mood "fit": for low-vocal/instrumental moods, taste-artist and radio results are kept only if title/album/artist says instrumental/lo-fi/ambient/etc., otherwise "debugging" queued reggaeton. Energy/vocals are descriptors; there's no audio-feature filter.
- With `YTM_VOLUME` set, state.json is read-only (tests never touch the owner's volume/mode). `YTM_RUNTIME_DIR` isolates a daemon's socket (changing `XDG_RUNTIME_DIR` breaks mpv's audio).
- "Enter on the player bar" for Now Playing isn't there (no mouse); `5` opens it.
- On Home and Library, ←/→ move between cards (spec), so they don't seek there.

## Not met

- Enter→audio ≤ 1.5 s from cold: 2.7 s (yt-dlp resolution). Met when the row was prefetched (257 ms).
- The screens are the pre-reskin design (the owner rejected these previews; reskin pending).

## Reskin: Classic 2026 (2026-12-06)

Every screen rebuilt in the approved skin. Spec copied to `odd/tasks/skin-classic-2026.md`, mockup to `docs/mockups/retro.html` (its `track.m4a` and `cover46.json` were not copied: a copyrighted track and cover; the page runs without them). Code: `src/ui/canvas.ts` (the mockup's cell engine on tui cells), `src/ui/skin.ts` (tokens, skins, 400 ms crossfade, Album skin), `src/ui/windows.ts` (every window, ported cell for cell), `src/app.ts` (model, keys, scheduling), `src/eq.ts` (EQ).

### What's in

- Library views (Search, Home, Library, Queue, plus the DJ's Mood and Taste profile nodes) in the Media Library window: search field, BROWSE tree, list; left stack Main + EQ + Visualization on every library view. Now Playing (`5`) is the 4-window layout. Below 160×48 it's windowshade + Media Library (or a compact Now Playing at 80×24, not in the mockup); `w` toggles windowshade at full size.
- Skins `s`: Classic, Amber, Ice, Album, 400 ms ease-in-out crossfade, saved in state.json.
- Live stream info from mpv (`audio-bitrate`, `audio-params/samplerate`, `audio-params/channel-count`), read with every analysis frame: 254–262 kbps, 44 kHz, stereo on Premium streams.
- Real EQ: mpv `af=lavfi=[volume=<pre>dB,superequalizer=1b…18b]` (the 10 sliders interpolated in log frequency onto superequalizer's 18 bands), balance via `stereotools=balance_out`. ON, AUTO (preset from the DJ mood), 11 presets, saved in state.json. Keys on the focused EQ window: ←/→ band, ↑/↓ ±1 dB, Enter preset, `o`, `u`; `e` toggles it anywhere.
- 7-segment clock: ghost segments, bloom, ×0.9 scanlines, 1 Hz blink while paused, `t` (or a click) for remaining time, 88:88 for 150 ms at power-on.
- Marquee (7 chars/s, 1.2 s hold) with toasts (`✓ ADDED TO QUEUE`, `VOL 5%`, `SEEK TO …`, `SKIN: AMBER`, `AGENT ▸ debugging` in amber, errors in red).
- Agent indicators in amber: AGENT line, window LEDs, agent-queued rows numbered in amber-2, `DJ · agent`, Mood in amber, `queued by agent (mood)`.
- Tab cycles window focus (Main → EQ → Visualization → tree → list; on Now Playing: Art → Now Playing → Visualization → Playlist). The mouse works: buttons, seek/volume/balance (drag), EQ sliders, tree, rows, the clock.
- Daemon additions: repeat (`r`), shuffle (`h`), like (`l`, writes to the account's Liked songs; the LIKE state comes from the first 500 liked songs), tracks queued by an agent carry `by: "agent"`.

### Fix asked for: agent colors in the Album skin

When Album's lit is orange or amber, agent/DJ indicators switch from amber to lit-white. I used hue 15–60°, not the 25–55° in the brief: Get Lucky's cover gives lit `#FF833D`, hue **21.5°** (measured), which is plainly orange next to amber's 36° and would have stayed amber with 25–55. Evidence: `docs/screens/now-album-agent-160x48.png` (Get Lucky, agent mood on: AGENT line, LEDs, up-next and footer in lit-white).

### Enter→audio cold: under 1.5 s now

Stream URLs are now deciphered by youtubei.js in the daemon (a client with the player, created once at start; ~170–230 ms per URL measured, itag 141/774 on Premium, full-track download and seeking checked with ffmpeg and mpv), with yt-dlp as the fallback. The UI also prefetches the top 3 results' URLs after 300 ms on the list (and the hovered row after 150 ms, as before).

| | before | now |
|---|---|---|
| Enter→audio, cold (nothing prefetched) | 2.7 s | **0.70 s** |
| Enter→audio, URL prefetched | 0.26 s | 0.56 s (mpv's own start dominates; noise between runs) |
| Enter→audio in the TUI test (Enter right after the results) | 2.6 s | **0.50 s** |
| n→audio with the 50 % prefetch | 0.19 s | 0.28 s |
| n→audio, no prefetch | 2.45 s | 0.48 s |

### Performance (`node scripts/measure.ts`, 160×48, playing)

```
idle (nothing playing, 5 s): 0 frames; CPU UI 0.01 %, daemon 0.20 %
key → frame written: p50 0.76 ms, p95 1.18 ms, max 1.45 ms
Library     Bars   160×48: 60.4 fps, frame p50 0.49 ms, p95 0.52 ms; CPU UI 4.5 %, daemon 0.8 %
Library     Scope  160×48: 60.2 fps, frame p50 0.50 ms, p95 0.52 ms; CPU UI 4.3 %, daemon 1.2 %
Library     Plasma 160×48: 61.8 fps, frame p50 0.66 ms, p95 0.70 ms; CPU UI 6.6 %, daemon 0.8 %
Now Playing Bars   160×48: 60.2 fps, frame p50 0.53 ms, p95 0.60 ms; CPU UI 4.4 %, daemon 1.0 %
Now Playing Scope  160×48: 60.0 fps, frame p50 0.55 ms, p95 0.58 ms; CPU UI 4.6 %, daemon 0.8 %
Now Playing Plasma 160×48: 62.6 fps, frame p50 0.80 ms, p95 0.83 ms; CPU UI 6.6 %, daemon 0.8 %
fullscreen  Bars   160×48: 61.0 fps, frame p50 0.33 ms, p95 0.34 ms; CPU UI 2.9 %, daemon 0.8 %
fullscreen  Scope  160×48: 67.4 fps, frame p50 0.41 ms, p95 0.43 ms; CPU UI 4.5 %, daemon 2.4 %
fullscreen  Plasma 160×48: 62.0 fps, frame p50 1.51 ms, p95 1.57 ms; CPU UI 13.2 %, daemon 0.8 %
paused (5 s; the clock blinks at 1 Hz): 10 frames; CPU UI 0.24 %, daemon 0.00 %
first frame (pty, median of 7): node 206 ms, native 4 ms
```

Frame time = composing the whole skin into the cell buffer and handing it to tui (tui's diff/write isn't in it; the CPU numbers include everything). Targets: p95 ≤ 8 ms met everywhere (worst 1.57 ms); idle 0 frames met; paused draws only the 2 Hz blink the skin asks for (10 frames in 5 s).

### Tests (`npm test`, real YouTube Music + mpv + daemon, volume 0)

```
✔ ytm play → status shows it playing (2943.336654ms)
✔ analysis: bands are non-zero and ≥ 2 beats in 3 s (3012.093697ms)
✔ mood (agent) → ≥ 10 tracks after the current one, current unchanged; etiquette errors (8724.088384ms)
✔ dj off rejects agent calls except status, taste and moods (784.612948ms)
✔ ytm mcp: lists the tools, calls ytm_now_playing and ytm_set_mood (9943.321097ms)
✔ ytm doctor exits 0 (293.580077ms)
✔ tsc --noEmit is clean (288.554786ms)
✔ 0. idle (nothing playing): no frames for 1 s; 80×24 opens in windowshade (6730.127915ms)
✔ 1. search 'Daft Punk Get Lucky' → a Get Lucky row within 10 s (608.880549ms)
✔ 2. Enter → mpv time-pos > 1 s within 10 s; ▶ and the track in the windowshade (1508.920258ms)
✔ 3. space → mpv pause and ❚❚; space again → playing (213.687494ms)
✔ 4. n → a different video plays within 10 s (482.755394ms)
✔ 5. + from 0 → VOL 5% in the marquee and mpv volume 5 (206.835286ms)
✔ stream info: live kbps, kHz and channels from mpv (2.006526ms)
✔ t → remaining time (−m:ss); s → the next skin, crossfaded; w toggles the windowshade at 160×48 (908.674305ms)
✔ EQ: a real mpv superequalizer, from the EQ window's keys (310.16802ms)
✔ 6. resize to 60×20 → the size message (0.762799ms)
✔ 7. signed in: Library shows ≥ 1 playlist; opening one shows ≥ 1 track (608.00699ms)
✔ 14. pause freezes the analysis: no visualizer frames, only the clock's 1 Hz blink (1506.610462ms)
✔ 18. closing the TUI keeps the music playing; Q stops it (703.292776ms)
ℹ tests 20
ℹ pass 20
ℹ fail 0

analysis: 185 frames in 3 s, max band 0.822, beats 6, fft max 1.103 ms
✔ analysis: bands are non-zero and ≥ 2 beats in 3 s (3012.093697ms)
search: results on screen 602 ms after Enter (daemon reply 534 ms)
Enter→audio (mpv time-pos > 0): 504 ms
n→audio: 482 ms (no 50 % prefetch yet)
stream: 262 kbps · 44 kHz · 2 ch
✔ 14. pause freezes the analysis: no visualizer frames, only the clock's 1 Hz blink (1506.610462ms)
```

New or changed TUI tests: idle → 0 frames in 1 s; the windowshade shows `▶`/`❚❚` and the track; `VOL 5%` in the marquee; live kbps/kHz/channels; `t` remaining time; `s` crossfades to Amber (the time cell's color becomes `#ffb000`) and back; `w` toggles windowshade at 160×48; EQ keys → mpv `af` holds `superequalizer`, `o` removes and restores it; pause → no analysis frames, ≤ 3 frames a second (the blink); Library → playlist → Queue at 160×48.

### Screenshots (`docs/screens/`, xterm.js 6 in chrome-headless-shell, DejaVu Sans Mono 14 px)

Classic at 160×48 and 80×24: `search-`, `home-`, `library-`, `queue-`, `now-classic-…`; Now Playing in `now-amber-`, `now-ice-`, `now-album-160x48.png`; `now-album-agent-160x48.png`; `too-small-60x20.png`. I looked at each and fixed what was off:
- the account name ran over the `Esc clear` keycap → fit to the room left;
- I had put the preset name over the EQ well's top bevel → removed (the mockup has none);
- the status text pushed RADIO under the keycaps → fit to the room left;
- the search field showed the query on every view → placeholder outside Search, as the mockup;
- the tree's selected node was grey when unfocused → select blue, as the mockup;
- a playlist named with `♥️` (VS16) shifted its row in xterm.js (terminals disagree on VS16 width) → VS16 dropped when drawing;
- the Album capture showed another palette (Auto had rotated it) → the capture script turns Auto off.

### scriptc

The UI-only build (`npm run build`) still compiles with the new skin (6.0 MB, warnings only); first frame 4 ms; it draws the skin and talks to the Node daemon.

### Deviations and limits

- Accepted in the brief: clock above the mini spectrum; EQ buttons stacked on the left; balance notch hidden under the centered knob.
- Mockup-only data replaced with real data: the tree lists the real Home sections, this session's searches, the real playlists, the queue count and the DJ nodes; "taste: electronic" becomes `taste: <top taste artist>`; `AGENT ▸ standby/off` when no agent queue.
- Not in the mockup, added: compact Now Playing at 80×24; the search suggestions dropdown under the field; fullscreen visualizer (`f`) as a full-screen Visualization window.
- The visualizer analyses the stream before the EQ (the daemon decodes its own copy), so EQ changes are heard but don't move the bars.
- Kitty graphics aren't used for the cover any more: the skin draws it as half-block pixels, as the mockup does.
- Repo hygiene: a 21 MB `tui-native.ll` (scriptc's LLVM output) was committed by mistake in 4cd4d3b and is now untracked and ignored, but it stays in history. Purging it needs a force-push to main; not done without your OK.

## History purge and DJ fix (2026-12-06)

### 1. The 21 MB scriptc file is out of history

`tui-native.ll` (scriptc's LLVM output, two versions: 21.6 MB and 16.1 MB) was removed from every commit with `git filter-repo --path tui-native.ll --invert-paths` on a fresh mirror clone, then `reflog expire --expire=now --all` + `gc --prune=now --aggressive`, then `git push --force-with-lease=main:2f2aef7 origin main` (2f2aef7 → d242360). `*.ll` stays in `.gitignore`.

| | before | after |
|---|---|---|
| fresh mirror of the GitHub repo (`du -sh`) | 8.9 MB | 4.6 MB |
| its pack (`count-objects`) | 8.78 MiB | 4.43 MiB |
| local `.git` (both checkouts share it) | 13 MB | 4.7 MB |
| objects over 5 MB (`git rev-list --objects --all \| git cat-file --batch-check`) | 2 (the `.ll` files) | **0** |

Checks: 11 commits before and after; every full commit message identical (same md5 of `git log --format=%B`); the final tree identical (`f6c1f7f…`), so only that file went. Both local checkouts were reset to the new main and the old objects pruned. Commit hashes changed from the first commit that had the file onward (expected with a rewrite).

### 2. The DJ builds mood queues from the owner's taste

The bug: the old resolver searched mood keywords and took a YT Music mood playlist, so `debugging` queued content-farm filler. The new resolver (`src/moods.ts`, `src/features.ts`):

1. **Taste seeds**: 6 artists picked from his top artists (weighted, farm-named "artists" skipped as seeds). For each: the artist page (`getArtist`) → up to 25 songs (`getAllSongs`, most played first) and "Fans might also like". A similar artist counts only if it's in his library, likes or history (389 known artists), or its own similar list overlaps his artists; otherwise it's rejected (and logged).
2. **Radio from taste**: `getUpNext(id, automix)` from 2 of his liked songs by his artists that fit the mood best.
3. **Mood fit**: keywords (instrumental, acoustic, unplugged, live, remix…; covers and karaoke penalized), official uploads preferred (ATV +, OMV +, UGC −), then for the best 30: lyrics (`getLyrics`) and measured audio energy (the first 20 s at 11 kHz: RMS and spectral centroid → 0–1 energy), cached per video id in `features.json`. Measured energy weighs most; lyrics are a weak signal because YT Music lacks lyrics for many songs (even "Lose Yourself"). At most 2 songs per artist and 3 per seed.
4. **Blocklist**: sleep/baby/lullaby/relaxing/study music/white noise/rain or nature sounds/"music for"/meditation/ASMR/Hz/hours-long mixes/no-copyright/8D/slowed+reverb, by title, album or artist; under 60 s or over 12 min. A track is exempt only if it's in his own library (a nature-sounds playlist of his own counts, not anything that matches).
5. **Quality gate**: ≥ 70 % by his or similar artists, else 6 more seeds (twice), then his and similar artists' instrumental/acoustic versions; never generic searches.
6. **Reasons**: every track carries `reason` (`taste: <artist>`, `similar to <artist>`, `with <artist>` for collaborations on his artist's page, `radio from <liked song>`). `ytm queue --json` has it; `ytm queue` and `ytm mood` print `← reason`; the player's status line (Queue view, Playlist window) shows the selected row's reason. `mood.set` returns it per track.

It takes 8–19 s per mood the first time (artist pages + measuring 30 songs), less once features are cached.

The queues themselves came from the owner's account and aren't in the public report. What they showed: every track by an artist in his library or a validated similar one, none a content farm; debugging and late-night around energy 0.33–0.5 (unplugged takes, ballads), shipping around 0.7–0.8. The old resolver's debugging queue, for contrast, was content-farm filler ("Calm Instrumental Music", "Música para dormir", "Gentle Rain For Quiet Nights").

Limits, so you can judge by ear:
- With a mostly vocal library, "vocals: no" moods (debugging, deep-work) come out low-energy and acoustic rather than instrumental; the instrumental fallback finds little by the library's artists, and I didn't fall back to generic instrumentals (that was the bug).
- The lyrics flag is missing for many songs on YT Music, so "no lyrics" doesn't always mean instrumental.
- A few picks still sit off the mood's energy when the pool is short.
- Seeds are random by weight, so two calls give different queues.
- Tests run with the real history (none in the last 7 days yet, so that check passes trivially); the local `taste.json` without the new fields is treated as stale and rebuilt on first use.

### Tests (`npm test`, real account, volume 0)

The full suite before the last reason fix (collaborations on similar artists' pages); the DJ tests were run again after it and the queues above are from that run (4/4 pass).

```
✔ ytm play → status shows it playing (2787.283862ms)
✔ analysis: bands are non-zero and ≥ 2 beats in 3 s (3012.775474ms)
✔ mood (agent) → ≥ 10 tracks after the current one, current unchanged; etiquette errors (21040.606004ms)
✔ dj off rejects agent calls except status, taste and moods (789.472025ms)
✔ mood debugging: ≥ 70 % his or similar artists, nothing blocklisted, no duplicates, nothing played in 7 days (18855.805469ms)
✔ mood deep-work: ≥ 70 % his or similar artists, nothing blocklisted, no duplicates, nothing played in 7 days (11154.818051ms)
✔ mood shipping: ≥ 70 % his or similar artists, nothing blocklisted, no duplicates, nothing played in 7 days (8863.666363ms)
✔ mood late-night: ≥ 70 % his or similar artists, nothing blocklisted, no duplicates, nothing played in 7 days (10102.533749ms)
✔ ytm mcp: lists the tools, calls ytm_now_playing and ytm_set_mood (22401.445948ms)
✔ ytm doctor exits 0 (288.744737ms)
✔ tsc --noEmit is clean (280.992329ms)
✔ 0. idle (nothing playing): no frames for 1 s; 80×24 opens in windowshade (7860.612365ms)
✔ 1. search 'Daft Punk Get Lucky' → a Get Lucky row within 10 s (507.60751ms)
✔ 2. Enter → mpv time-pos > 1 s within 10 s; ▶ and the track in the windowshade (1408.624007ms)
✔ 3. space → mpv pause and ❚❚; space again → playing (214.327149ms)
✔ 4. n → a different video plays within 10 s (501.978947ms)
✔ 5. + from 0 → VOL 5% in the marquee and mpv volume 5 (212.660576ms)
✔ stream info: live kbps, kHz and channels from mpv (2.135366ms)
✔ t → remaining time (−m:ss); s → the next skin, crossfaded; w toggles the windowshade at 160×48 (906.968361ms)
✔ EQ: a real mpv superequalizer, from the EQ window's keys (312.017458ms)
✔ 6. resize to 60×20 → the size message (0.722555ms)
✔ 7. signed in: Library shows ≥ 1 playlist; opening one shows ≥ 1 track (407.580063ms)
✔ 14. pause freezes the analysis: no visualizer frames, only the clock's 1 Hz blink (1504.364202ms)
✔ 18. closing the TUI keeps the music playing; Q stops it (703.978456ms)
ℹ tests 24
ℹ pass 24
ℹ fail 0
```

## Responsive (2026-12-06)

Spec and status: `odd/tasks/responsive.md`. The owner's requests in this round, shipped together: responsive down to 12×1 (his 81×22 now opens in the small layout instead of "Terminal too small"), joined window corners, no `– ×`, no duplicate buttons, mouse (double click plays), queue feedback, a right-click menu, a window manager, and i18n / theme-token prep. Mid-way the coordinator moved the per-size visuals to the coming neon design, so this ships the **generic** engine and renders the size classes with the Classic skin, unpolished.

### What's in

- **Layout table** (`src/ui/layout.ts`): large ≥ 150×44, medium ≥ 80×24, small ≥ 50×12 tile the windows; mini ≥ 36×5 (one card: 3×3 `█▀█` clock with ghost segments, marquee, artist, kbps · kHz, segmented progress, transport + volume + `● AGENT`), micro ≥ 20 cols (windowshade lines by priority; `next ▸`; keycaps; an 8-band spectrum row), nano 12–19 cols (`▶ 1:23 ♪`), and below 12 cols `too small` or blank. A new design drops in as new rows.
- **Window manager** (`src/ui/wm.ts`, pure): Main, EQ, Visualization, Browser, Playlist, Album Art; Alt+W/G/V/L/E/A, the Windows menu (`W`, right click on a title bar); docked stacks (left column from 120 cols, else on top); degrade EQ → windowshade, Main → windowshade, then a tab strip; the newest toggled window wins space; `F` maximizes any window, `f` the Visualization at any size (20×3 has no chrome); Ctrl+W / `w` / title double click for windowshade; picks saved per size class in state.json `ui.panels` (the format `src/ui/settings.ts` already uses).
- **Chrome**: `╭ ╮ ╰ ╯`, `│`, `─`, the bevel in the colors; no `– ×`; the windowshade bar starts with `◆` at col 1 and ends with the transport and 1 col of margin. Spec and mockup updated (`odd/tasks/skin-classic-2026.md` §2/§5, `docs/mockups/retro.html`).
- **Mouse**: click selects, double click (≤ 400 ms, same row) = Enter, wheel 3 rows, header sort (again reverses, `#` restores), tree nodes and `▾`/`▸`, buttons with the pressed look, seek / volume / balance click + live drag, clock, search field, tab strips.
- **Queue feedback**: `✓ QUEUED #N · Title · Artist` for 2.5 s (`✓ #N` in micro / nano), `Q1`… markers in every song list, a 600 ms flash on the queued rows, `+` for the user's rows in the Queue, `u` within 5 s undoes, `queue.add` returns `{ index, position, last, ids, track }`, `queue.move`, CLI `queued #N: Title — Artist`.
- **Context menu**: song / queue row / playlist / empty area (Paste link from wl-paste / xclip), a 1-row strip in micro / nano, `m` on the selected row, every action through its key's code path.
- **i18n / tokens**: every Classic string is in `src/i18n/{en,es}.ts` under `c.*` (182 ids, Spanish default, `L` switches, `ytm config set lang`); the views read colors only from the skin tokens. `test/lint-views.ts` fails on a 6-digit hex or a UI literal outside `t()` in `src/app.ts` / `src/ui/windows.ts`.

### Tests (`npm test`, real YouTube Music + mpv + daemon, volume 0)

Final run: **258 tests, 258 pass, 0 fail**, rebased on main (tier, demo mode, design tokens). Earlier runs caught two real bugs, fixed: `Q` racing the daemon's socket close into an unhandled rejection; and (pre-existing, found by the coordinator) `Pcm.push` looping forever on a late ffmpeg chunk after `free()`, which left test daemons spinning at 90 % CPU: a `freed` flag and a size floor in `src/analysis.ts`, and the test teardown (main's 3 s stop timeout + SIGKILL) now also kills the daemon's process group (its ffmpeg decoders) and runs on process exit. After the final run no test daemon or mpv was left. New files: `test/responsive.test.ts` (8), `test/interact.test.ts` (12); new tests in `test/static.test.ts` and `test/daemon.test.ts`. Key lines:

```
✔ every layout at its boundary sizes: the row, no size message from 12×1, cells inside regions, joined frames
sweep: 600 sizes, 600 frames; CPU p50 0.00 p95 1.01 max 3.01 ms; wall p50 0.34 p95 1.23 max 2.95 ms (load average 9.1)
✔ WM: no window outside the terminal or overlapping another, 12×1 … 300×100, every set   (158 004 tilings)
double click → audio (mpv time-pos > 0): 631 ms
✔ queue: a adds the selected result → toast with #N and the title, Q-marker, + in the Queue view, u removes it
✔ menu: right click opens it at the pointer; ↓ Enter on Play next makes that song #1
✔ no PLAY / QUEUE / RADIO buttons anywhere; one transport per screen
✔ views: no raw hex color and no UI string outside t()
```

The resize sweep asserts each frame's **CPU** time on the UI thread (≤ 8 ms; worst 3.3 ms in every run). Wall time is logged: on this machine, at load average 15–20 from other processes, a frame is now and then preempted (up to 14.8 ms wall with 3.2 ms of CPU). Two real in-frame costs the sweep found are fixed: the album palette (~10 ms, once per track) and the cover's decode at a new size (ffmpeg spawned inside the frame) now run after the frame; covers are decoded at multiples of 16 px and sampled, so a resize reuses them; the canvas buffers only grow.

### Screenshots (`docs/screens/responsive/`, demo library, playing, Classic)

xterm.js with `customGlyphs: false` (box drawing from DejaVu Sans Mono, as in a real terminal) for every size class at 160×48, 150×30, 120×30, 120×24, 89×24, 81×22, 60×20, 50×12, 49×8, 36×5, 35×4, 40×2, 30×1, 20×1, 19×1, 12×1, 11×1; the WM at 81×22 (Browser + Visualization, Visualization maximized), 120×30 (Main + EQ + Browser), 160×48 (all on); the menu over a song row at 160×48 and 81×22; a queue toast at 81×22. A real xterm under Xvfb rendered 160×48, 120×30 and 81×22 (`*-xterm.png`), with every window corner cropped and zoomed (`*-xterm-corners.png`, `large-160x48-xterm-main-corners-8x.png`): the corners meet their rails and edges. I looked at each and fixed: the fullscreen Visualization's keycaps ran into the PALETTE label at 81 cols (now dropped when they don't fit); the 120×30 shot had the Visualization on from the medium default (the script now turns it off). The 160×48 `docs/screens/*.png` were regenerated; the 80×24 and too-small shots are gone (those layouts no longer exist).

### Deviations and limits

- The per-size table I was first given (Full / Wide / Medium / Small…) became the WM's defaults per size class; the owner's later WM request and the scope change replaced it. With all six windows on at 160×48 the Browser is 70 cols, so Now Playing (`5`) shows as the mini card + UP NEXT inside it, and Album Art is small: correct per the WM rules, not polished.
- EQ minimum is 56×9, not 44×9: its sliders and labels need 54 cols; narrower it's a windowshade bar.
- Tabs mode lists every visible window (newest first), not only the ones that didn't fit.
- The windowshade bar has no 3-row form: no layout uses one.
- The Menu key does nothing: tui has no name for it (`m` opens the menu). Shift+Enter (Play next) works only where the terminal reports Shift with Enter.
- The queue view keeps its play order (no header sort there).
- Red-team: done by me, not a separate agent (the Orca worker rules forbid sub-agents); it found the `u` id race and the micro right click, both fixed and tested.

## DESIGN.md (2026-12-06)

Spec: `odd/tasks/design-goal.md`. Art bible: `docs/DESIGN.md` (v1.1: QA-MERGED section C, its
decisions and §15); gaps: `docs/DESIGN-ISSUES.md`.

- **Components** (`src/ui/components/`): every §6 component plus the visualizers, themed only by
  tokens (§3.2 formulas, contrast nudges, C13 collisions, OKLab crossfade) and strings only by
  `t()`. `ytm dev components` is the gallery. Tests: one per component × state (201), contrast
  over 6 backgrounds × 4 accents + 300 random pairs.
- **Actions** (`src/actions/`): 44 actions, one definition each; the TUI's keys, the CLI router and
  one MCP tool per action come from it. A parity test fails on any action without a CLI or MCP
  binding; `skills/ytm-dj/SKILL.md` lists every tool.
- **Screens** (`src/tui/`): a controller and screens that only compose components (a lint test
  greps them for raw draws). Desktop, Laptop, Tablet, Mobile, Mini, Micro, Nano; panel toggles;
  themes; ES/EN; sextant/half/octant covers and kitty images; Terrain, Spectrum, Waves,
  Oscilloscope; artist and album pages; Start radio. The Classic 2026 UI is gone.
- **QA section A**: all 36 in, with tests where feasible (`queue`, `faults`, `tui`, `dj`, `pcm`).
  Found on the way: `Pcm.push` spun forever on a chunk after `free()`, which left every daemon at
  90 % CPU (fixed, A/B'd regression test).
- **Numbers**: frame p95 ~1 ms at 160×48 playing with the visualizer (limit 8 ms); paused: 0 frames;
  every size 12×1…300×100 draws its layout. Benchmark (`docs/BENCHMARK.md`): ytm 512 MB / 4.0 %
  CPU vs one Chrome tab 2067 MB / 7.5 %; time to audio 4.3 s vs 2.2 s signed out (yt-dlp HLS).
- **Screenshots**: `docs/screens/` (demo library).
