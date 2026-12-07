#!/usr/bin/env python3
"""
The audio QA of a delivered video (`python qa.py 02-hero …`), into ~/Videos/ytm-launch/qa/<name>/:

- ebur128.txt: ffmpeg's EBU R128 scan of the MP4's audio (integrated, LRA, true peak);
- silencedetect.txt: gaps under -50 dBFS of 250 ms or more (there should be none);
- cuts.md: every cut (audio.py's report): its time, fade window and length, the distance to the
  nearest downbeat in each song it touches, and any singing inside its window;
- spectrogram.png: the whole track, the cuts and their fade windows marked, each song's detected
  vocal activity drawn under it (where it plays);
- frames/: a frame every 2 s, and contact.png with all of them.

Fails (exit 1) when the loudness, the true peak, a gap, a downbeat distance or a vocal overlap is
out of bounds.
"""
import json
import subprocess
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import soundfile as sf

OUT = Path.home() / "Videos" / "ytm-launch"
MASTERS = OUT / "masters"
SONGS = MASTERS / "songs"
MAX_DOWNBEAT_MS = 30.0
COLORS = {"reset": "#ffb23d", "miami": "#ff5c8a", "flower": "#5ce1e6"}


def run(args: list[str]) -> str:
    return subprocess.run(args, capture_output=True, text=True).stderr


def qa(name: str) -> list[str]:
    mp4 = OUT / f"{name}.mp4"
    cuts = json.loads((MASTERS / f"{name}-cuts.json").read_text())
    d = OUT / "qa" / name
    (d / "frames").mkdir(parents=True, exist_ok=True)
    problems: list[str] = []

    eb = run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(mp4), "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"])
    summary = eb[eb.rindex("Summary:") :]
    (d / "ebur128.txt").write_text(summary)
    i_lufs = float(summary.split("I:")[1].split("LUFS")[0])
    tp = float(summary.split("Peak:")[1].split("dBFS")[0])
    if abs(i_lufs + 14) > 0.5:
        problems.append(f"integrated {i_lufs} LUFS")
    if tp > -1.0:
        problems.append(f"true peak {tp} dBTP")

    sd = run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(mp4), "-vn", "-af", "silencedetect=noise=-50dB:d=0.25", "-f", "null", "-"])
    gaps = [l.split("] ", 1)[1] for l in sd.splitlines() if "silence_" in l]
    (d / "silencedetect.txt").write_text("silencedetect=noise=-50dB:d=0.25\n" + ("\n".join(gaps) if gaps else "no silence") + "\n")
    if gaps:
        problems.append(f"{len(gaps)} silence lines")

    dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(mp4)], capture_output=True, text=True).stdout)
    rows = ["| # | time (s) | kind | fade window (s) | fade (ms) | song | role | song time (s) | to downbeat (ms) | singing in window |", "|---|---|---|---|---|---|---|---|---|---|"]
    for k, c in enumerate(cuts["cuts"]):
        fl = round(1000 * (c["fade"][1] - c["fade"][0]))
        if not 300 <= fl <= 500:
            problems.append(f"cut {k} fade {fl} ms")
        for s in c["songs"]:
            if abs(s["to_downbeat_ms"]) > MAX_DOWNBEAT_MS:
                problems.append(f"cut {k} {s['song']} {s['to_downbeat_ms']} ms from a downbeat")
            if s["vocals_in_window"]:
                problems.append(f"cut {k} {s['song']} singing {s['vocals_in_window']}")
            rows.append(f"| {k} | {c['t']:.3f} | {c['kind']} | {c['fade'][0]:.3f}–{c['fade'][1]:.3f} | {fl} | {s['song']} | {s['role']} | {s['song_t']:.3f} | {s['to_downbeat_ms']:+.1f} | {'none' if not s['vocals_in_window'] else s['vocals_in_window']} |")
    seg_rows = ["| segment | song | output (s) | song time (s) | source | take↔song match | gain (dB) |", "|---|---|---|---|---|---|---|"]
    for s in cuts["segments"]:
        seg_rows.append(f"| {s['i']} | {s['song']} | {s['out'][0]:.3f}–{s['out'][1]:.3f} | {s['song_range'][0]:.3f}–{s['song_range'][1]:.3f} | {s['src']} | {s['align_match']} | {s['gain_db']:+.2f} |")
    (d / "cuts.md").write_text(f"# {name} ({dur:.3f} s)\n\n## Segments\n\n" + "\n".join(seg_rows) + "\n\n## Cuts\n\n" + "\n".join(rows) + "\n\n## Checks\n\n" + ("\n".join(f"- {p}" for p in problems) if problems else "- all within bounds") + "\n")

    # The spectrogram, from the MP4's own audio.
    wav = d / "audio.wav"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(mp4), "-vn", "-ac", "1", "-ar", "48000", str(wav)], check=True)
    x, sr = sf.read(wav)
    wav.unlink()
    fig, (ax, av) = plt.subplots(2, 1, figsize=(18, 7.5), sharex=True, gridspec_kw={"height_ratios": [5, 1]})
    fig.patch.set_facecolor("white")
    ax.specgram(x, NFFT=2048, Fs=sr, noverlap=1536, cmap="magma", vmin=-130, vmax=-20, scale="dB")
    ax.set_yscale("symlog", linthresh=200)
    ax.set_ylim(30, 20000)
    ax.set_ylabel("Hz")
    ax.set_title(f"{name}: {dur:.2f} s, {i_lufs:.1f} LUFS, {tp:.1f} dBTP · cuts (white) and fade windows (shaded)")
    for c in cuts["cuts"]:
        for a in (ax, av):
            a.axvspan(c["fade"][0], c["fade"][1], color="white", alpha=0.25)
            a.axvline(c["t"] if c["kind"] != "fade-in" else c["fade"][1], color="white" if a is ax else "black", lw=1.2)
        ax.text(c["t"] + 0.05, 16000, f"{c['kind']} {c['t']:.2f}s", color="white", fontsize=8, rotation=90, va="top")
    # Vocal activity per segment, in output time.
    for s in cuts["segments"]:
        g = json.loads((SONGS / f"{s['song']}.json").read_text())
        shift = s["song_range"][0] - s["out"][0]
        av.axvspan(s["out"][0], s["out"][1], ymin=0.55, ymax=0.95, color=COLORS[s["song"]], alpha=0.6)
        av.text(s["out"][0] + 0.1, 0.75, s["song"], fontsize=8, va="center")
        for v0, v1 in g["vocals"]:
            a, b = v0 - shift, v1 - shift
            if b > s["out"][0] and a < s["out"][1]:
                av.axvspan(max(a, s["out"][0]), min(b, s["out"][1]), ymin=0.05, ymax=0.45, color="black")
        for db in g["downbeats"]:
            t = db - shift
            if s["out"][0] <= t <= s["out"][1]:
                ax.axvline(t, color="#7fffb0", lw=0.5, ls=":")
    av.set_yticks([0.25, 0.75], ["vocals", "song"])
    av.set_ylim(0, 1)
    av.set_xlabel("seconds (dotted green: downbeats)")
    av.set_xlim(0, dur)
    fig.tight_layout()
    fig.savefig(d / "spectrogram.png", dpi=110)
    plt.close(fig)

    for f in (d / "frames").glob("*.png"):
        f.unlink()
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(mp4), "-vf", "fps=1/2:start_time=0,scale=640:-1", str(d / "frames" / "t%02d.png")], check=True)
    n = len(list((d / "frames").glob("*.png")))
    cols = 4
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(mp4), "-vf", f"fps=1/2,scale=480:-1,drawtext=fontfile=/usr/share/fonts/truetype/noto/NotoSansMono-Bold.ttf:text='%{{pts\\:hms}}':x=8:y=8:fontsize=20:fontcolor=white:box=1:boxcolor=black,tile={cols}x{(n + cols - 1) // cols}", "-frames:v", "1", str(d / "contact.png")], check=True)
    (d / "result.json").write_text(json.dumps({"name": name, "duration": dur, "lufs": i_lufs, "true_peak": tp, "gaps": gaps, "problems": problems}, indent=1))
    return problems


if __name__ == "__main__":
    bad = 0
    for n in sys.argv[1:]:
        p = qa(n)
        print(n, "OK" if not p else p)
        bad += bool(p)
    sys.exit(1 if bad else 0)
