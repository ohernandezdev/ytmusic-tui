#!/usr/bin/env python3
"""
The four videos' edits (`python edits.py [hero|arcade|chat|agent-dj]`): where each take is cut and
what music plays where, from the takes' marks and the songs' beat grids (analyze.py).

Each take's audio is aligned to its song's clean source (audio.align: sample-accurate, a match
near 1.0), so a song position is a take time; every cut is a downbeat of the song(s) it touches.
Writes, per asset, masters/<asset>-cut.json (the video parts deliver.ts encodes) and
masters/<name>-audio.json (the music audio.py builds: segments, cuts, a 400 ms fade).

  hero      take a (Reset, 29.80 → 42.82) then take b (Flower, 49.54 → 64.78), joined on the
            downbeat where radial starts; each take's own live audio.
  arcade    the take (Reset, live, 119.10 → 132.12), then the results card over Otra Noche en
            Miami's first chorus line (82.68 → 88.00, clean source).
  chat      Reset's first drop (clean source, a whole number of bars from 29.80) out where the
            cover changes, Otra Noche en Miami from its start (one intro bar), then its chorus
            live (82.68 → 93.34) where Claude's seek lands it.
  agent-dj  the take (masters/agent-dj-[12].mkv): Flower, then Reset and Otra Noche en Miami as
            Claude queues them (CLAUDE.md); each song heard while it shows, at normal speed under
            the sped-up parts, synced to the take where it plays in real time.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import audio  # noqa: E402

M = audio.MASTERS
FADE = 0.4


def song_offset(take: str, song: str, around: float, span: float = 8.0) -> float:
    """song time − take time for `take` playing `song` around take time `around`."""
    k, match = audio.align(audio.load(take), audio.load(f"songs/{song}.wav"), around, span=span)
    assert match > 0.95, f"{take} doesn't match {song} at {around} ({match:.3f})"
    return k


def downbeats(song: str) -> list[float]:
    return audio.song(song)["downbeats"]


def bar(song: str, at: float) -> float:
    """The downbeat at `at` (as written in the grid): guards against a typo'd cut."""
    d = min(downbeats(song), key=lambda x: abs(x - at))
    assert abs(d - at) < 0.011, f"{at} isn't a downbeat of {song} (nearest {d})"
    return d


def write(asset: str, name: str, parts: list[dict], segments: list[dict], cuts: list[float], note: str) -> None:
    (M / f"{asset}-cut.json").write_text(json.dumps({"note": note, "parts": parts}, indent=1))
    (M / f"{name}-audio.json").write_text(json.dumps({"name": name, "duration": cuts[-1], "fade": FADE, "segments": segments, "cuts": cuts}, indent=1))
    print(asset, f"{cuts[-1]:.3f} s", "cuts", [round(c, 3) for c in cuts])


def hero() -> None:
    a0, a1 = bar("reset", 29.80), bar("reset", 42.82)
    b0, b1 = bar("flower", 49.54), bar("flower", 64.78)
    ka = song_offset("hero-a.mkv", "reset", 14)
    kb = song_offset("hero-b.mkv", "flower", 14)
    c1 = FADE + (a1 - a0)
    end = c1 + (b1 - b0)
    oa = (a0 - ka) - FADE  # take a time at output 0
    ob = (b0 - kb) - c1
    parts = [{"file": "hero-a.mkv", "start": round(oa, 4), "end": round(oa + c1, 4)}, {"file": "hero-b.mkv", "start": round(ob + c1, 4), "end": round(ob + end, 4)}]
    segs = [{"song": "reset", "src": "hero-a.mkv", "offset": oa}, {"song": "flower", "src": "hero-b.mkv", "offset": ob}]
    write("hero", "02-hero", parts, segs, [0.0, c1, end], "Two live takes (hero.ts a, b) joined on Flower's drop downbeat (radial); the music under each is the take's own.")


def arcade() -> None:
    r0, r1 = bar("reset", 119.10), bar("reset", 132.12)
    m0, m1 = bar("miami", 82.68), bar("miami", 88.00)
    k = song_offset("arcade.mkv", "reset", 14)
    c1 = FADE + (r1 - r0)
    end = c1 + (m1 - m0)
    o = (r0 - k) - FADE
    parts = [{"file": "arcade.mkv", "start": round(o, 4), "end": round(o + end, 4)}]
    segs = [{"song": "reset", "src": "arcade.mkv", "offset": o}, {"song": "miami", "src": "songs/miami.wav", "offset": m0 - c1}]
    write("arcade", "07-arcade", parts, segs, [0.0, c1, end], "One live take (arcade.ts): Reset as recorded under the notes; the results card over Otra Noche en Miami's chorus line.")


def chat() -> None:
    marks = json.loads((M / "chat-marks.json").read_text())
    t = {k: v for k, v in marks["marks"] if not isinstance(v, str)}
    m0, m1 = bar("miami", 82.68), bar("miami", 93.34)
    # Between the seek and the volume drop (a gain change lowers the match).
    km = song_offset("chat.mkv", "miami", (t["playing.t"] + t["volume35.t"]) / 2, span=4.0)
    tm = m0 - km  # take time of the chorus downbeat (live, after Claude's seek)
    # What happened live: Reset stops as the cover changes, Otra Noche en Miami starts from 0:00
    # (loading: ~0.6 s of silence), Claude seeks to 1:22. The edit follows it on the beat: Reset
    # leaves on a downbeat, the song enters from its first sample, its intro bar (instrumental)
    # meets the chorus on the next downbeat (2.66 s ↔ 82.68 s, where the seek's audio plays live).
    intro = bar("miami", 2.66)
    tx = tm - intro  # take time of the song's start in the edit (live: the cover changed ~0.2 s before)
    kr = song_offset("chat.mkv", "reset", t["p1"], span=6.0)
    tr = 29.80 - kr  # take time of Reset's drop, live
    r = [d for d in downbeats("reset") if d >= 29.79]
    best = None
    for n in range(2, 9):
        c1 = FADE + (r[n] - r[0])
        start = tx - c1
        if start + FADE > t["p1"] - 0.3 or c1 > 15.5:
            continue
        if best is None or abs(start + FADE - tr) < abs(best[1] + FADE - tr):
            best = (n, start, c1)
    assert best, "no whole number of Reset bars fits before the song change"
    n, start, c1 = best
    c2 = c1 + intro
    end = c2 + (m1 - m0)
    parts = [{"file": "chat.mkv", "start": round(start, 4), "end": round(start + end, 4)}]
    segs = [
        {"song": "reset", "src": "songs/reset.wav", "offset": r[0] - FADE},
        {"song": "miami", "src": "songs/miami.wav", "offset": -c1},
        {"song": "miami", "src": "chat.mkv", "offset": start, "measure_to": round(t["volume35.t"] - start - 0.6, 3)},
    ]
    write("chat", "06-chat-control", parts, segs, [0.0, c1, c2, end], f"One take (chat.ts), uncut. Reset: {n} bars from its drop (clean source; {abs(start + FADE - tr):.2f} s off the live position), out on the downbeat where the cover changes; Otra Noche en Miami from its first sample (clean, one intro bar), then live from Claude's seek (82.68 → 93.34).")


def agent_dj() -> None:
    """
    The agent DJ take (agent-dj.ts): every song heard is the one on screen, picked by Claude from
    the project's CLAUDE.md. Sped-up stretches get the same song at normal speed; real-time
    stretches are synced to the take (its audio aligned to the clean sources).

      seg 1  typing ×4, the tests ×3, Flower playing on ×N (Flower's drop under them), then
             real time from where Reset (queued by Claude) starts: 3 bars from 0:00;
      skip   +9 min… (the daemon's 10 minutes between agent changes), Reset playing on: the
             fix ×4, Reset playing on ×N (Reset's main drop under them), to where it ends and
             Otra Noche en Miami (queued by Claude) starts: its first bar, live;
      skip   +1 min 20 s: the chorus, live (82.68 → 93.34).
    """
    ev = json.loads((M / "agent-dj-events.json").read_text())
    f0 = bar("flower", 49.54)
    fd = [d for d in downbeats("flower") if d >= f0 - 0.01]
    # Reset's first bars: beat_this marks two phases; the one in step with the regular grid (29.80 =
    # 64 beats from 0.02) is 0.02, 1.88, 3.74, 5.62.
    r_end1 = bar("reset", 5.62)
    rd = [d for d in downbeats("reset") if d >= 119.09]
    m_intro, m0, m1 = bar("miami", 2.66), bar("miami", 82.68), bar("miami", 93.34)
    # Song start times in each take (song time − take time = k).
    k1 = song_offset("agent-dj-1.mkv", "reset", ev["seg1.reset"] + 8, span=4.0)
    t_reset = 0.0 - k1  # take 1: Reset's first sample
    k2 = song_offset("agent-dj-2.mkv", "miami", ev["seg2.miami"] + 85, span=6.0)
    t_miami = 0.0 - k2  # take 2: Otra Noche en Miami's first sample
    # Take 2's recording started 6 s before the end of the 10.5-min window counted from the
    # agent's first change (agent-dj.ts): take-2 time 0 is take-1 time this.
    t2_in_t1 = ev["seg1.queued"] + 630 - 6
    a0, a1, b1 = ev["seg1.p1"], ev["seg1.sent"], 31.0  # typing, then the tests and the answer
    e0, e1 = ev["seg2.resumed"] + 0.5, 21.0  # the resume, the prompt, the fix and the answer
    # Flower: n bars from its drop under the sped-up seg 1, the last one ending where Reset starts.
    la, lb = (a1 - a0) / 4, (b1 - a1) / 3
    n = next(n for n in range(4, 12) if (FADE + fd[n] - fd[0]) - la - lb > 2.5)
    c1 = FADE + fd[n] - fd[0]
    sc = (t_reset - b1) / (c1 - la - lb)
    c2 = c1 + r_end1
    # Reset's drop: m bars under the sped-up seg 2, the last one ending where Miami starts.
    le = (e1 - e0) / 4
    m = next(m for m in range(3, 10) if rd[m] - rd[0] - le > 2.5)
    c3 = c2 + rd[m] - rd[0]
    sf = (t_miami - e1) / (c3 - c2 - le)
    c4 = c3 + m_intro
    end = c4 + (m1 - m0)
    skip1 = (t2_in_t1 + e0) - (t_reset + r_end1)
    skip2 = m0 - m_intro
    fmt = lambda sec: f"+{int(sec // 60)} min {int(round(sec % 60))} s" if sec >= 60 else f"+{int(round(sec))} s"  # noqa: E731
    parts = [
        {"file": "agent-dj-1.mkv", "start": round(a0, 4), "end": round(a1, 4), "speed": 4, "label": "×4"},
        {"file": "agent-dj-1.mkv", "start": round(a1, 4), "end": b1, "speed": 3, "label": "×3"},
        {"file": "agent-dj-1.mkv", "start": b1, "end": round(t_reset, 4), "speed": round(sc, 6), "label": f"×{round(sc)}"},
        {"file": "agent-dj-1.mkv", "start": round(t_reset, 4), "end": round(t_reset + r_end1, 4)},
        {"file": "agent-dj-2.mkv", "start": round(e0, 4), "end": e1, "speed": 4, "label": f"{fmt(skip1)} · ×4"},
        {"file": "agent-dj-2.mkv", "start": e1, "end": round(t_miami, 4), "speed": round(sf, 6), "label": f"×{round(sf)}"},
        {"file": "agent-dj-2.mkv", "start": round(t_miami, 4), "end": round(t_miami + m_intro, 4)},
        {"file": "agent-dj-2.mkv", "start": round(t_miami + m0, 4), "end": round(t_miami + m1, 4), "label": fmt(skip2)},
    ]
    segs = [
        {"song": "flower", "src": "songs/flower.wav", "offset": fd[0] - FADE},
        {"song": "reset", "src": "songs/reset.wav", "offset": -c1},
        {"song": "reset", "src": "songs/reset.wav", "offset": rd[0] - c2},
        {"song": "miami", "src": "songs/miami.wav", "offset": -c3},
        {"song": "miami", "src": "songs/miami.wav", "offset": m0 - c4},
    ]
    write("agent-dj", "05-agent-dj", parts, segs, [0.0, c1, c2, c3, c4, end], f"The agent-dj.ts take: the songs Claude picked from CLAUDE.md, each heard while it shows. Flower ({n} bars from its drop) under seg 1 sped up ×4/×3/×{sc:.1f}; Reset live from 0:00 (3 bars); {fmt(skip1)} skip; Reset's main drop ({m} bars) under the fix ×4/×{sf:.1f}; Otra Noche en Miami live from 0:00 (1 bar), {fmt(skip2)} skip, its chorus live.")


ASSETS = {"hero": hero, "arcade": arcade, "chat": chat, "agent-dj": agent_dj}
if __name__ == "__main__":
    for a in sys.argv[1:] or list(ASSETS):
        ASSETS[a]()
