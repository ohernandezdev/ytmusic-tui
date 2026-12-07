/**
 * `node scripts/arcade-ghostty.ts [out-dir]`: Arcade in a real Ghostty (headless Xvfb), for the
 * owner: a beat track made here (struck tones in the four bands over a soft pad, 120 BPM), played
 * by an isolated demo daemon at volume 0; `ytm arcade` opens it, a demo-only autoplayer presses
 * the notes (YTM_ARCADE_AUTOPLAY). Captures: playing at 160×48, the results card after the song,
 * Mobile's 3 lanes; a short GIF of the play. Every process it starts is killed.
 */
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { build, demoEnv, MAIN, ROOT } from "./demo-env.ts"
import { type GhosttyShot, ghosttyShot } from "./ghostty.ts"

const out = resolve(process.argv[2] ?? join(ROOT, "docs", "screens", "arcade"))
mkdirSync(out, { recursive: true })

// The beat track: 16th steps at 120 BPM; kick (110 Hz), snare (2.1 kHz), hats (6.3 kHz) and a
// riff (520 Hz) as struck tones, a quiet two-chord pad under them; 44 s, then it ends.
const RATE = 44100
const SECONDS = 44
const STEP = 0.125
const pattern: Record<number, string> = { 0: "K", 2: "H", 4: "S", 6: "H", 7: "R", 8: "K", 10: "KH", 11: "R", 12: "S", 14: "H", 15: "R" }
const tones: Record<string, number> = { K: 110, R: 520, S: 2100, H: 6300 }
const pcm = new Float32Array(SECONDS * RATE)
for (let s = 0; s * STEP < SECONDS - 4; s++) {
  const t0 = 2 + s * STEP
  // Bars 1–2 kick and snare only; the hats and the riff come in after.
  const hits = (pattern[s % 16] ?? "").split("").filter((h) => s >= 32 || h === "K" || h === "S")
  for (const h of hits) {
    const f = tones[h]!
    const start = Math.round(t0 * RATE)
    for (let i = 0; i < 0.4 * RATE && start + i < pcm.length; i++) {
      const env = Math.min(1, i / (0.002 * RATE)) * Math.exp(-i / ((h === "H" ? 0.03 : 0.07) * RATE))
      pcm[start + i]! += 0.35 * env * Math.sin((2 * Math.PI * f * i) / RATE)
    }
  }
}
for (let i = 0; i < pcm.length; i++) {
  const t = i / RATE
  const chord = Math.floor(t / 4) % 2 ? [174.6, 220, 261.6] : [196, 246.9, 293.7]
  pcm[i]! += 0.04 * chord.reduce((a, f) => a + Math.sin(2 * Math.PI * f * t), 0) * Math.min(1, t / 2, (SECONDS - t) / 2)
}
const dir = mkdtempSync(join(tmpdir(), "ytm-arcade-song-"))
const wav = join(dir, "beat.wav")
const song = join(dir, "beat.webm")
{
  const n = pcm.length
  const head = Buffer.alloc(44)
  head.write("RIFF", 0)
  head.writeUInt32LE(36 + n * 2, 4)
  head.write("WAVEfmt ", 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(RATE, 24)
  head.writeUInt32LE(RATE * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write("data", 36)
  head.writeUInt32LE(n * 2, 40)
  const body = Buffer.alloc(n * 2)
  for (let i = 0; i < n; i++) body.writeInt16LE(Math.round(Math.max(-1, Math.min(1, pcm[i]!)) * 32767), i * 2)
  writeFileSync(wav, Buffer.concat([head, body]))
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", wav, "-c:a", "libopus", "-b:a", "128k", song])
}

const { env, ytm, cleanup } = await demoEnv({ song })
try {
  build()
  ytm("daemon", "--detach")
  const shot = async (name: string, cols: number, rows: number, wait: number, extra: Partial<GhosttyShot> = {}) => {
    ytm("play", "daft punk get lucky")
    await ghosttyShot({ cmd: [process.execPath, MAIN, "arcade"], cols, rows, env: { ...env, YTM_ARCADE_AUTOPLAY: "1" }, out: join(out, `${name}.png`), waitMs: wait, ...extra })
    console.log("captured", name)
  }
  // Playing (mid-song, a combo going), a 7 s recording for the GIF, then the results card.
  await shot("arcade-160x48", 160, 48, 16_000, {
    video: { out: join(dir, "play.mp4"), seconds: 7, fps: 15 },
    steps: [{ name: "results", waitMs: 26_000 }],
  })
  await shot("arcade-56x28", 56, 28, 14_000)
  // The GIF: 960 px wide, its own palette.
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", join(dir, "play.mp4"), "-vf", "fps=15,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=sierra2_4a", join(out, "arcade.gif")])
  console.log("gif", join(out, "arcade.gif"))
} finally {
  await cleanup()
  rmSync(dir, { recursive: true, force: true })
}
