# Launch videos: well-known songs, clean audio edits

## Objective
Redo the audio of 02-hero, 05-agent-dj, 06-chat-control and 07-arcade with three songs the owner
chose (MEUTE - Reset; Bad Bunny - Otra Noche en Miami; Justice, Tame Impala - Flower In A
Hurricane), short excerpts (≤ ~15 s per song per video) at recognisable moments, every cut on a
bar boundary, outside vocals, with 300–500 ms fades / equal-power crossfades, -14 LUFS, ≤ -1 dBTP.
What is heard always matches what is on screen.

## Scope
- Hero: two live takes, one per song; visualizer changes on the song's downbeats; the edit cuts
  take A → take B on a downbeat with an equal-power crossfade of the takes' own live audio.
- Arcade: live with Reset (the notes fall on its beats); the results card crossfades into Otra
  Noche en Miami's chorus on a downbeat.
- Chat: "ponme Otra Noche en Miami de Bad Bunny desde el 1:22", then "baja a 35".
- Agent DJ: the demo project's CLAUDE.md names the user's songs per moment; Claude queues them
  through ytm's MCP tools; the real 10-minute agent window stays, as a labeled skip.
- The previous NCS versions kept aside; CREDITS.md; GIFs whose visuals changed.

## Tasks
1. Clean sources: each song captured through ytm (signed out, isolated XDG, null sink).
2. Analysis: beats/downbeats, demucs vocal activity, synced lyrics (lrclib) as a cross-check.
3. Scripts: song list + downbeat scheduler in stage.ts; the takes; audio builder (audio.py),
   encode.ts muxing the built WAV; QA (qa.py).
4. Takes, edits, QA (ebur128, silencedetect, cut list, vocal check, spectrogram, frames every 2 s,
   a WAV per video).
5. Deliver, credits, GIFs, commit.

## Evidence
- Songs: Reset 130.4 bpm, Otra Noche en Miami 90.9 bpm, Flower 125 bpm. Flower's chorus has
  singing (or its tail/breath, -12 dB rel.) at every downbeat but its start, so Flower plays from
  its drop (49.54 → 64.78). Miami's clean chorus downbeats: 82.68, 88.00, 93.34.
- Cue timing (calib.py): recorded audio ~175 ms behind mpv's clock; LEAD_MS = -95 → visualizer
  changes within one frame of the downbeat.
- QA (qa.py): all four at -14.0 LUFS, TP -1.2..-4.3 dBTP, no silence, every cut on a downbeat
  (beat_this grid; the measured kick lands 12–27 ms after it), no singing in any fade window.
- Agent DJ: Claude queued Reset 6 s after the first prompt ("3 tests failing in cart") and, after
  the fix and green tests, Otra Noche en Miami ("Cart tests green again"); both start on camera.
- Found: a TUI theme change reloads the settings and YTM_LANG wins over a language switched live
  (src/ui/settings.ts loadUi). The stage's Ghostty windows set XDG_CONFIG_HOME to Ghostty's own
  config dir, which the TUI inherited: the hero passes the stage's back.
- Machine noise: a parallel CPU stress test delayed the Now Playing repaint by 1.2 s; YouTube
  briefly asked signed-out requests to sign in (bot check). Both waited out.

## Next step
Done.
