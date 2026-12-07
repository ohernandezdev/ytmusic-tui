#!/usr/bin/env python3
"""
A deliverable's music track (`python audio.py <edit.json>`), from an edit file in masters/:

  {"name": "02-hero", "duration": 29.0, "fade": 0.4,
   "segments": [{"song": "reset", "src": "hero-a.mkv", "offset": 12.31}, …],
   "cuts": [0.0, 13.9, 29.0]}

Segment i plays between cuts[i] and cuts[i+1] (output seconds); its source time is output time +
`offset`. `src` is a take (its own live audio: what the visualizer or the Arcade reacted to) or
songs/<key>.wav (a song's clean source, laid under video that shows no music reacting to it).

Every cut is a bar boundary and every fade window ends on it: the first cut fades in over
[0, fade] (the video starts `fade` before the downbeat), a cut between two segments is an
equal-power crossfade over [cut - fade, cut] (cos/sin), the last fades out over [end - fade, end].
Each segment is brought to the same loudness (-20 LUFS, BS.1770, over what it plays), then the
whole track to -14 LUFS / -1 dBTP with two passes of ffmpeg's loudnorm (linear: one gain; its
LRA target is set to the maximum so a volume change on screen doesn't push it into dynamic mode).

A take's audio is aligned to its song's clean source by cross-correlation, so every cut is checked
against the song's own beat grid and vocal activity (analyze.py): the report (<name>-cuts.json)
lists each cut with its fade, the distance to the nearest downbeat in each song it touches and
whether the fade window overlaps singing. Writes masters/<name>.wav (pre-loudnorm) and
~/Videos/ytm-launch/<name>.wav (the deliverable's audio, 48 kHz 24-bit).
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pyloudnorm as pyln
import soundfile as sf
from scipy.signal import fftconvolve, resample_poly

OUT = Path.home() / "Videos" / "ytm-launch"
MASTERS = OUT / "masters"
SONGS = MASTERS / "songs"
SR = 48000
SEG_LUFS = -20.0
# A fade window must stay this far from singing (seconds).
VOCAL_MARGIN = 0.05


def load(src: str) -> np.ndarray:
    p = MASTERS / src
    if p.suffix == ".wav":
        x, sr = sf.read(p, dtype="float32", always_2d=True)
        assert sr == SR
        return x
    wav = MASTERS / f"{p.stem}.audio.wav"
    if not wav.exists() or wav.stat().st_mtime < p.stat().st_mtime:
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(p), "-vn", "-ac", "2", "-ar", str(SR), "-c:a", "pcm_f32le", str(wav)], check=True)
    x, _ = sf.read(wav, dtype="float32", always_2d=True)
    # Sample 0 of the WAV is the audio stream's first sample; ffmpeg's filters (the video trim in
    # encode.ts) count from the file's earliest stream. Pad (or cut) so WAV time = master time.
    shift = audio_start(p)
    if shift > 0:
        x = np.concatenate([np.zeros((int(round(shift * SR)), 2), np.float32), x])
    elif shift < 0:
        x = x[int(round(-shift * SR)) :]
    return x


def audio_start(p: Path) -> float:
    """The audio stream's start minus the file's earliest stream start, in seconds."""
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,start_time", "-of", "json", str(p)], capture_output=True, text=True).stdout
    st = {s["codec_type"]: float(s.get("start_time", 0)) for s in json.loads(out)["streams"]}
    return st["audio"] - min(st.values())


def song(key: str) -> dict:
    return json.loads((SONGS / f"{key}.json").read_text())


def align(take: np.ndarray, clean: np.ndarray, take_t: float, approx: float | None = None, span: float = 8.0) -> tuple[float, float]:
    """The song time minus take time around `take_t` (`span` s of the take), and the match (0–1)."""
    ds = 6  # 8 kHz is enough for the coarse search
    a0 = max(0, int((take_t - span / 2) * SR))
    a = take[a0 : a0 + int(span * SR)].mean(axis=1)
    b = clean.mean(axis=1)
    if approx is not None:
        b0 = max(0, int((take_t + approx - 12) * SR))
        b = b[b0 : b0 + 24 * SR]
    else:
        b0 = 0
    a8, b8 = resample_poly(a, 1, ds), resample_poly(b, 1, ds)
    c = fftconvolve(b8, a8[::-1], mode="valid")
    k = int(np.argmax(np.abs(c)))
    # Refine at 48 kHz within ±2 coarse samples.
    best, bk = -1.0, k * ds
    for kk in range(k * ds - 2 * ds, k * ds + 2 * ds + 1):
        if kk < 0 or kk + len(a) > len(b):
            continue
        v = float(np.dot(b[kk : kk + len(a)], a))
        if v > best:
            best, bk = v, kk
    seg = b[bk : bk + len(a)]
    match = best / (np.linalg.norm(seg) * np.linalg.norm(a) + 1e-9)
    return (b0 + bk) / SR - a0 / SR, float(match)


def nearest(ts: list[float], t: float) -> float:
    arr = np.asarray(ts)
    return float(arr[np.argmin(np.abs(arr - t))] - t)


def overlaps(vocals: list[list[float]], a: float, b: float) -> list[list[float]]:
    return [v for v in vocals if v[0] < b + VOCAL_MARGIN and v[1] > a - VOCAL_MARGIN]


def build(edit_path: Path) -> dict:
    edit = json.loads(edit_path.read_text())
    name, dur, fade, cuts, segs = edit["name"], edit["duration"], edit["fade"], edit["cuts"], edit["segments"]
    assert len(cuts) == len(segs) + 1 and abs(cuts[-1] - dur) < 1e-6 and cuts[0] == 0
    n = int(round(dur * SR))
    mix = np.zeros((n, 2), np.float64)
    meter = pyln.Meter(SR)
    report = {"name": name, "duration": dur, "fade": fade, "segments": [], "cuts": []}
    songs = {}
    for i, s in enumerate(segs):
        x = load(s["src"])
        g = songs.setdefault(s["song"], song(s["song"]))
        clean = load(f"songs/{s['song']}.wav")
        a, b = cuts[i], cuts[i + 1]
        # Where the segment sounds: its fade-in window before its first cut (none at the start).
        lo = a - fade if i > 0 else 0.0
        # Take → song time (0 for a clean source).
        if s["src"].startswith("songs/"):
            to_song, match = 0.0, 1.0
        else:
            # Over what the segment plays at its recorded level (a volume change lowers the match).
            hi = s.get("measure_to") or b
            to_song, match = align(x, clean, (a + hi) / 2 + s["offset"], span=min(8.0, hi - a))
        s0, s1 = int(round((lo + s["offset"]) * SR)), int(round((b + s["offset"]) * SR))
        # Before a song's first sample (a song entering from its very start): silence.
        assert s1 <= len(x) and (s0 >= 0 or s["src"].startswith("songs/")), f"segment {i} runs outside {s['src']} ({s0 / SR:.2f}–{s1 / SR:.2f} of {len(x) / SR:.2f})"
        y = np.concatenate([np.zeros((max(0, -s0), 2)), x[max(0, s0) : s1]]).astype(np.float64)
        # Measured over the whole segment, or only up to `measure_to` (output seconds): a segment
        # whose volume is turned down on screen is matched on its level before that.
        mt = s.get("measure_to")
        loud = meter.integrated_loudness(y[: int(round((mt - lo) * SR))] if mt else y)
        gain = 10 ** ((SEG_LUFS - loud) / 20)
        # Envelope: sin in over [lo, lo+fade] (the start, or the crossfade), cos out over [b-fade, b].
        t = lo + np.arange(len(y)) / SR
        env = np.ones(len(y))
        fin = (t - lo) / fade
        env = np.where(fin < 1, np.sin(np.clip(fin, 0, 1) * np.pi / 2), env)
        fout = (b - t) / fade
        env = np.where(fout < 1, env * np.sin(np.clip(fout, 0, 1) * np.pi / 2), env)
        o0 = int(round(lo * SR))
        mix[o0 : o0 + len(y)] += (y * gain * env[:, None])[: n - o0]
        report["segments"].append({"i": i, "song": s["song"], "src": s["src"], "out": [round(lo, 3), b], "src_range": [round(lo + s["offset"], 3), round(b + s["offset"], 3)], "song_range": [round(lo + s["offset"] + to_song, 3), round(b + s["offset"] + to_song, 3)], "take_to_song": round(to_song, 4), "align_match": round(match, 3), "lufs_before": round(loud, 2), "gain_db": round(20 * np.log10(gain), 2)})
    # The cuts: each against the songs it touches.
    for j, c in enumerate(cuts):
        touching = []
        if j > 0:
            touching.append((j - 1, "out"))
        if j < len(segs):
            touching.append((j, "in"))
        entry = {"t": c, "fade": [round(max(0.0, c - fade), 3), c] if j > 0 else [0.0, fade], "kind": "fade-in" if j == 0 else "fade-out" if j == len(segs) else "crossfade", "songs": []}
        for si, role in touching:
            seg = report["segments"][si]
            g = songs[seg["song"]]
            k = segs[si]["offset"] + seg["take_to_song"]
            # The bar boundary: where the window ends (the first cut: the downbeat at `fade`).
            anchor = (fade if j == 0 else c) + k
            w0, w1 = (anchor - fade, anchor)
            # Leaving a song, the word must be over before its window; entering, none may start in it.
            sung = overlaps(g["vocals"], w0, w1 + (VOCAL_MARGIN if role == "out" else 0))
            entry["songs"].append({"song": seg["song"], "role": role, "song_t": round(anchor, 3), "to_downbeat_ms": round(1000 * nearest(g["downbeats"], anchor), 1), "window": [round(w0, 3), round(w1, 3)], "vocals_in_window": sung})
        if j == 0:
            entry["t"] = 0.0
            entry["downbeat_at"] = fade
        report["cuts"].append(entry)
    pre = MASTERS / f"{name}.mix.wav"
    sf.write(pre, mix.astype(np.float32), SR, subtype="FLOAT")
    final = OUT / f"{name}.wav"
    loudnorm(pre, final)
    report["final"] = str(final)
    (MASTERS / f"{name}-cuts.json").write_text(json.dumps(report, indent=1))
    return report


def loudnorm(src: Path, dst: Path) -> None:
    m = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(src), "-af", "loudnorm=I=-14:TP=-1:LRA=50:print_format=json", "-f", "null", "-"], capture_output=True, text=True).stderr
    j = json.loads(m[m.rindex("{") : m.rindex("}") + 1])
    af = f"loudnorm=I=-14:TP=-1:LRA=50:measured_I={j['input_i']}:measured_TP={j['input_tp']}:measured_LRA={j['input_lra']}:measured_thresh={j['input_thresh']}:offset={j['target_offset']}:linear=true:print_format=json,aresample={SR}"
    r = subprocess.run(["ffmpeg", "-hide_banner", "-y", "-i", str(src), "-af", af, "-c:a", "pcm_s24le", str(dst)], capture_output=True, text=True).stderr
    j2 = json.loads(r[r.rindex("{") : r.rindex("}") + 1])
    if j2.get("normalization_type") != "linear":
        raise SystemExit(f"loudnorm fell back to {j2.get('normalization_type')}: {j2}")


if __name__ == "__main__":
    for p in sys.argv[1:]:
        r = build(Path(p) if "/" in p else MASTERS / p)
        for c in r["cuts"]:
            print(f"{r['name']} cut {c['t']:7.3f} {c['kind']:9} fade {c['fade']}", "; ".join(f"{s['song']} {s['role']} @{s['song_t']} db {s['to_downbeat_ms']} ms voc {len(s['vocals_in_window'])}" for s in c["songs"]))
