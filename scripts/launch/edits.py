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
  agent-dj  the existing takes (masters/agent-dj-[123].mkv, unchanged footage); music laid at
            normal speed under the sped-up parts: Reset's drop (debugging), Flower's drop (the
            fix, over the 10-minute skip), Otra Noche en Miami's chorus (celebrate's song).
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
    r0, r1 = bar("reset", 119.10), bar("reset", 132.12)
    f0, f1 = bar("flower", 49.54), bar("flower", 64.78)
    m0, m1 = bar("miami", 82.68), bar("miami", 88.00)
    c1 = FADE + (r1 - r0)
    c2 = c1 + (f1 - f0)
    end = c2 + (m1 - m0)
    # The take-3 footage (unchanged from the NCS cut): its real-time tail ends where the music
    # changes; segment ends nudged so each lands on the crossfade (the speeds and labels stay).
    p = [
        {"file": "agent-dj-1.mkv", "start": 4.1, "end": 16.4, "speed": 4, "label": "×4"},
        {"file": "agent-dj-1.mkv", "start": 16.4, "end": 46.5, "speed": 6, "label": "×6"},
        {"file": "agent-dj-1.mkv", "start": 46.5, "end": None},
        {"file": "agent-dj-2.mkv", "start": 2.1, "end": 10.2, "speed": 3, "label": "+10 min 37 s · ×3"},
        {"file": "agent-dj-2.mkv", "start": 10.2, "end": 16.0, "speed": 3, "label": "×3"},
        {"file": "agent-dj-2.mkv", "start": 16.0, "end": 33.5, "speed": 6, "label": "×6"},
        {"file": "agent-dj-2.mkv", "start": 33.5, "end": None},
        {"file": "agent-dj-3.mkv", "start": 5.9, "end": 7.4, "label": "+1 min 44 s"},
        {"file": "agent-dj-3.mkv", "start": 7.4, "end": None},
    ]
    length = lambda q: (q["end"] - q["start"]) / q.get("speed", 1)  # noqa: E731
    p[2]["end"] = round(p[2]["start"] + c1 - length(p[0]) - length(p[1]), 4)
    p[6]["end"] = round(p[6]["start"] + (c2 - c1) - sum(length(q) for q in p[3:6]) - length(p[7]), 4)
    p[8]["end"] = round(p[8]["start"] + (end - c2), 4)
    segs = [{"song": "reset", "src": "songs/reset.wav", "offset": r0 - FADE}, {"song": "flower", "src": "songs/flower.wav", "offset": f0 - c1}, {"song": "miami", "src": "songs/miami.wav", "offset": m0 - c2}]
    write("agent-dj", "05-agent-dj", p, segs, [0.0, c1, c2, end], "The NCS take's footage, real-time tails nudged so the cuts fall on the music's crossfades: Reset ends at the +10 min skip, Flower runs through the fix to celebrate's song, which starts on Otra Noche en Miami's chorus. Music at normal speed under the sped-up parts.")


ASSETS = {"hero": hero, "arcade": arcade, "chat": chat, "agent-dj": agent_dj}
if __name__ == "__main__":
    for a in sys.argv[1:] or list(ASSETS):
        ASSETS[a]()
