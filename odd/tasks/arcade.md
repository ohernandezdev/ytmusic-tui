# Arcade: a rhythm mode on the song that plays

Coordinator task `task_32e99476c402`. Our own game and look (no existing game's name, art or
note-highway look): notes from the playing song fall down neon lanes; press in time.

## Scope

- Chart: onsets ahead of the playhead from the daemon's PCM (spectral flux in 4 bands + peak
  picking), 4 lanes low → high, thinned by difficulty (Fácil/Normal/Difícil), density capped.
- Play: `J` / W menu / `ytm arcade`; lanes D F J K (arrows too); sub-cell motion; hit line.
  Perfecto ±45 ms, Bien ±90 ms, Fallo; score, combo, ×2/×4/×8, accuracy, a flash on hits.
  Music plays normally; pause pauses the game; Esc leaves. Mobile 3 lanes; smaller: "needs room".
- Results card (score, max combo, accuracy, S/A/B/C); bests in ~/.local/state/ytm/arcade.json;
  `ytm arcade scores`; MCP reads them. `ytm arcade calibrate` (tap to a click → offset).
- Budgets: p95 ≤ 8 ms at 160×48 playing; 0 redraws paused.
- Tests: a fixed PCM → a deterministic chart; simulated presses → grades and score. Captures, GIF.

## Design

- src/arcade/chart.ts (pure): FFT 1024 / hop 256 at 22050 Hz, 4 log bands, positive flux,
  adaptive threshold (mean + k·σ of the last 0.5 s), local maxima, per-band refractory 90 ms.
- src/arcade/game.ts (pure): notes from onsets by difficulty; judge presses; score; results.
- Daemon `arcade.chart`: onsets of the current track up to the decoded edge (~13 s ahead).
- TUI: an arcade screen (lanes + HUD) over the layout; `s.arcade` state; keys intercepted.

## Evidence

- test/arcade.test.ts: fixed PCM → deterministic chart (every burst, its band, ±15 ms); presses at
  exact times → grades, combo, multiplier, score, accuracy, grade; bests file; calibration median.
- test/arcade-tui.test.ts (demo daemon, local song of 24 bursts, volume 0): J opens it, the chart
  comes from the daemon, presses when due → 24/24 Perfecto, grade S; frame p95 0.36 ms at 160×48
  playing; 0 frames in 1.5 s paused; results card at the song's end; the best in arcade.json and
  in `ytm arcade scores --json`; Mobile 3 lanes; 30×12 "needs more room"; agents refused by
  ytm_arcade, ytm_arcade_scores readable; `ytm arcade calibrate` taps → offset saved.

- The chart never runs dry: the decoder's next burst starts 6 s ahead while Arcade plays (a probe
  showed bursts refilling 1–2 s before the edge; under load the notes came late as misses).
- `ytm arcade keys` (configurable lanes), `ytm arcade calibrate`, `ytm arcade scores`, MCP
  ytm_arcade (refuses agents), ytm_arcade_scores, ytm_arcade_keys.
- docs/screens/arcade/: playing at 160×48, the results card, Mobile's 3 lanes, arcade.gif (7 s,
  a demo-only autoplayer, `node scripts/arcade-ghostty.ts`).

## Next step

Done; the owner's feedback on the look.
