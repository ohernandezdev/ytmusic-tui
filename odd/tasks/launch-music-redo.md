# Launch videos: well-known songs, clean audio edits

## Objective
Redo the audio of 02-hero, 05-agent-dj, 06-chat-control and 07-arcade with three songs the owner
chose (MEUTE - Reset; Bad Bunny - Otra noche en Miami; Justice, Tame Impala - Flower In A
Hurricane), short excerpts (≤ ~15 s per song per video) at recognisable moments, every cut on a
bar boundary, outside vocals, with 300–500 ms fades / equal-power crossfades, -14 LUFS, ≤ -1 dBTP.

## Scope
- Hero: re-take (visualizers must react to what is heard). Two live takes, one per song; viz
  changes scheduled on the song's downbeats; the edit cuts take A → take B on a downbeat with an
  equal-power crossfade of the takes' own live audio.
- Arcade: re-take live with the new song (notes on its beats); the results card crossfades into a
  second song's hook at a downbeat after the card appears.
- Chat: re-take ("ponme Otra noche en Miami de Bad Bunny", "baja a 35"): the old visuals name the
  NCS songs and show their covers.
- Agent DJ: keep the visuals (the mood's picks can't be limited to three songs, so a re-take
  can't satisfy the music rule either); the music is laid in post at normal speed, segment edges
  nudged onto bar boundaries.
- Old deliverables to ~/Videos/ytm-launch/old-ncs/; CREDITS.md; GIFs whose visuals changed.

## Tasks
1. Clean sources: each song captured through ytm (signed out, isolated XDG, null sink).
2. Analysis: beats/downbeats, demucs vocal activity, synced lyrics (lrclib) as a cross-check;
   pick excerpts.
3. Scripts: song list + downbeat scheduler in stage.ts; hero/arcade/chat takes; audio builder
   (scripts/launch/audio.py) + encode.ts muxing a built WAV; QA script (scripts/launch/qa.py).
4. Takes, edit, QA (ebur128, silencedetect, cut list, vocal check, spectrogram, frames /2 s, WAV).
5. Deliver, credits, GIFs, commit, fast-forward main.

## Evidence
- Songs analyzed: Reset 130.4 bpm, Otra Noche en Miami 90.9 bpm, Flower 125 bpm. Flower's chorus
  has singing (or its tail/breath, -12 dB rel.) at every downbeat but its start: Flower plays
  from its drop (49.54 → 64.78). Miami's clean chorus downbeats: 82.68, 88.00, 93.34.
- Cue timing (calib.py): recorded audio ~175 ms behind mpv's clock; LEAD_MS = -95 → visualizer
  changes within -6..+74 ms of the downbeat (hero a, b).
- QA (qa.py): all four at -14.0 LUFS, TP -1.2..-4.3 dBTP, no silence, every cut 0 ms from a
  downbeat (beat_this grid, 20 ms resolution), no singing in any fade window.
- Found: a TUI theme change reloads the settings and YTM_LANG wins over a language switched
  live (src/ui/settings.ts loadUi): the stage leaves YTM_LANG unset for hero b.
- Machine noise: another session's 16-process CPU stress delayed the Now Playing repaint by
  1.2 s; YouTube then started asking signed-out requests to sign in (bot check).

## Next step
Done: four videos delivered and QA'd; commits kept local until the coordinator says how to land them.
