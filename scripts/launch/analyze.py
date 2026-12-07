#!/usr/bin/env python3
"""
The songs' beat grids and vocal activity (`python analyze.py [key…]`), from the clean sources
sources.ts recorded (masters/songs/<key>.raw.wav):

- trims the recording's leading silence (the song's position 0 is then t = 0) → <key>.wav;
- beats and downbeats: beat_this (CPJKU, 2024), the downbeats where its bar phase lands;
- vocal activity: htdemucs' vocal stem, RMS per 20 ms, active within 20 dB of the stem's own
  loud level (its 98th percentile) and above -50 dBFS, held 120 ms, gaps under 150 ms filled, runs
  under 100 ms dropped (singing, not a click); a reverb tail or a breath sits lower;
- per bar: the mix level (dBFS RMS), the vocal share, the low-band level (the kick and bass).

Writes masters/songs/<key>.json (bpm, beats, downbeats, vocals [[start, end]…], bars) and
<key>.vocals.wav. Needs numpy, soundfile, torch, demucs, beat_this (a venv: see README).
"""
import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

SONGS = Path.home() / "Videos" / "ytm-launch" / "masters" / "songs"
SR = 48000
HOP = 0.02


def device() -> str:
    """The GPU only when it has room (a local model may hold it): CPU otherwise."""
    import torch

    if torch.cuda.is_available() and torch.cuda.mem_get_info()[0] > 4 * 1024**3:
        return "cuda"
    return "cpu"


def trim(raw: Path, out: Path) -> float:
    x, sr = sf.read(raw, dtype="float32", always_2d=True)
    assert sr == SR, sr
    level = np.abs(x).max(axis=1)
    first = int(np.argmax(level > 10 ** (-60 / 20)))
    # The end: the last sound (the take pauses after the song).
    last = len(level) - int(np.argmax(level[::-1] > 10 ** (-60 / 20)))
    sf.write(out, x[first:last], SR, subtype="PCM_16")
    return first / SR


def rms_db(x: np.ndarray, hop: int) -> np.ndarray:
    n = len(x) // hop
    m = x[: n * hop].reshape(n, hop, -1)
    return 10 * np.log10(np.mean(m.astype(np.float64) ** 2, axis=(1, 2)) + 1e-12)


def vocals(wav: Path, out: Path) -> np.ndarray:
    if out.exists() and out.stat().st_mtime > wav.stat().st_mtime:
        return sf.read(out, dtype="float32", always_2d=True)[0]
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model

    model = get_model("htdemucs")
    model.eval()
    x, sr = sf.read(wav, dtype="float32", always_2d=True)
    import torchaudio.functional as F

    t = torch.from_numpy(x.T.copy())
    t44 = F.resample(t, sr, model.samplerate)
    dev = device()
    with torch.no_grad():
        src = apply_model(model, t44[None].to(dev), device=dev, split=True, overlap=0.25)[0]
    v = src[model.sources.index("vocals")].cpu()
    v48 = F.resample(v, model.samplerate, sr).numpy().T
    v48 = v48[: len(x)]
    sf.write(out, v48, sr, subtype="PCM_16")
    return v48


def activity(v: np.ndarray) -> list[list[float]]:
    hop = int(HOP * SR)
    db = rms_db(v, hop)
    loud = np.percentile(db, 98)
    on = (db > max(loud - 20, -50)).astype(int)
    # Hold 120 ms, fill gaps under 150 ms.
    hold = int(0.12 / HOP)
    held = on.copy()
    for i in np.flatnonzero(on):
        held[i : i + hold + 1] = 1
    segs: list[list[float]] = []
    i = 0
    while i < len(held):
        if held[i]:
            j = i
            while j < len(held) and held[j]:
                j += 1
            segs.append([i * HOP, j * HOP])
            i = j
        else:
            i += 1
    merged: list[list[float]] = []
    for s in segs:
        if merged and s[0] - merged[-1][1] < 0.15:
            merged[-1][1] = s[1]
        else:
            merged.append(s)
    # Breaths and bleed: under 100 ms isn't singing.
    return [[round(a, 3), round(b, 3)] for a, b in merged if b - a >= 0.1]


def beats(wav: Path) -> tuple[list[float], list[float]]:
    from beat_this.inference import File2Beats

    f2b = File2Beats(checkpoint_path="final0", device=device(), dbn=False)
    b, d = f2b(str(wav))
    return [round(float(t), 4) for t in b], [round(float(t), 4) for t in d]


def lowband_db(x: np.ndarray) -> np.ndarray:
    from scipy.signal import butter, sosfilt

    sos = butter(4, 150, "lowpass", fs=SR, output="sos")
    return rms_db(sosfilt(sos, x.mean(axis=1))[:, None], int(HOP * SR))


def analyze(key: str) -> None:
    raw = SONGS / f"{key}.raw.wav"
    wav = SONGS / f"{key}.wav"
    old = SONGS / f"{key}.json"
    cached = json.loads(old.read_text()) if old.exists() and wav.exists() and old.stat().st_mtime > raw.stat().st_mtime else None
    lead = cached["lead"] if cached else trim(raw, wav)
    x, _ = sf.read(wav, dtype="float32", always_2d=True)
    b, d = (cached["beats"], cached["downbeats"]) if cached else beats(wav)
    v = vocals(wav, SONGS / f"{key}.vocals.wav")
    voc = activity(v)
    hop = int(HOP * SR)
    mix = rms_db(x, hop)
    low = lowband_db(x)
    vmask = np.zeros(len(mix), bool)
    for a, e in voc:
        vmask[int(a / HOP) : int(e / HOP)] = True
    bars = []
    for i, t in enumerate(d):
        e = d[i + 1] if i + 1 < len(d) else len(x) / SR
        a0, a1 = int(t / HOP), max(int(t / HOP) + 1, int(e / HOP))
        bars.append({"i": i, "t": t, "len": round(e - t, 3), "db": round(float(np.mean(mix[a0:a1])), 1), "low": round(float(np.mean(low[a0:a1])), 1), "voc": round(float(vmask[a0:a1].mean()), 2)})
    ibi = np.diff(b)
    bpm = round(60 / float(np.median(ibi)), 2)
    out = {"key": key, "lead": round(lead, 4), "duration": round(len(x) / SR, 3), "bpm": bpm, "beats": b, "downbeats": d, "vocals": voc, "bars": bars}
    (SONGS / f"{key}.json").write_text(json.dumps(out, indent=1))
    print(f"{key}: {out['duration']} s, {bpm} bpm, {len(b)} beats, {len(d)} downbeats, {len(voc)} vocal runs, lead {lead:.3f} s")
    meter = np.round(np.diff(d) / np.median(ibi)).astype(int)
    print("  beats per bar:", dict(zip(*np.unique(meter, return_counts=True))))


if __name__ == "__main__":
    for k in sys.argv[1:] or ["reset", "miami", "flower"]:
        analyze(k)
