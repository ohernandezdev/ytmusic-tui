#!/usr/bin/env python3
"""
Cue timing on a take (`python calib.py <take.mkv> <song> <from s> <to s>`): aligns the take's
audio to the song's clean source, finds the frames where the picture changes (a visualizer or a
view switch) and prints each one's distance to the nearest downbeat heard in the take.
"""
import sys, json, subprocess, numpy as np
sys.path.insert(0, str(__import__("pathlib").Path(__file__).parent))
import audio
take, song, t_lo, t_hi = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
x = audio.load(take)
clean = audio.load(f"songs/{song}.wav")
g = audio.song(song)
for tt in (t_lo + 2, (t_lo + t_hi) / 2, t_hi - 2):
    k, m = audio.align(x, clean, tt)
    print(f"align at take {tt:.1f}: song = take + {k:.4f} (match {m:.3f})")
k, m = audio.align(x, clean, (t_lo + t_hi) / 2)
# Visual changes: mean abs diff between frames (160x90 gray).
W, H = 160, 90
raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-ss", str(t_lo), "-t", str(t_hi - t_lo), "-i", str(audio.MASTERS / take), "-vf", f"scale={W}:{H},format=gray", "-f", "rawvideo", "-"], capture_output=True).stdout
fr = np.frombuffer(raw, np.uint8).reshape(-1, H, W).astype(np.float32)
d = np.abs(np.diff(fr, axis=0)).mean(axis=(1, 2))
fps = 60
med = np.median(d)
spikes = [(t_lo + (i + 1) / fps, v) for i, v in enumerate(d) if v > max(8 * med, 3)]
# Merge consecutive
ev = []
for t, v in spikes:
    if ev and t - ev[-1][0] < 0.25: continue
    ev.append((t, v))
dbs = [db - k for db in g["downbeats"]]
for t, v in ev:
    near = min(dbs, key=lambda q: abs(q - t))
    print(f"visual change at take {t:.3f} (diff {v:.1f}): nearest downbeat at take {near:.3f} → {1000*(t-near):+.0f} ms")
