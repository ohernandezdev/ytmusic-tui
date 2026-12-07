/**
 * Encodes a take's lossless master(s) into a deliverable for X: H.264 High (yuv420p, 60 fps) +
 * AAC 48 kHz, faststart, loudness normalized to -14 LUFS (two passes of loudnorm), sized for the
 * 20–60 MB the article asks (two-pass bitrate). A deliverable is a list of parts cut from masters;
 * a part can be sped up and carry a label (a time skip, the speed-up).
 *
 * With `audioFile` (the launch videos' music, built by audio.py: cut on downbeats, faded,
 * already at -14 LUFS / -1 dBTP) the parts give only the picture and that WAV is the sound,
 * encoded as is (AAC 256 kb/s). Without it each part brings its own master audio (sped-up parts:
 * normal speed from the part's start) and the whole is loudness-normalized here.
 */
import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

export interface Part {
  file: string
  start: number
  end: number
  /** Played this many times faster (video only). */
  speed?: number
  /** A label drawn over the whole part (top center). */
  label?: string
}

const FONT = "/usr/share/fonts/truetype/noto/NotoSansMono-Bold.ttf"
const esc = (t: string) => t.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'").replace(/%/g, "\\%")

/** Seconds of a part in the output. */
export const partLength = (p: Part) => (p.end - p.start) / (p.speed ?? 1)

export function deliver(parts: Part[], out: string, o: { targetMB?: number; audio?: boolean; fadeOut?: number; audioFile?: string } = {}): void {
  const audio = (o.audio ?? true) && !o.audioFile
  const tmp = mkdtempSync(join(tmpdir(), "ytm-launch-enc-"))
  try {
    const inputs: string[] = []
    const files = [...new Set(parts.map((p) => p.file))]
    for (const f of files) inputs.push("-i", f)
    const chains: string[] = []
    const labels: string[] = []
    parts.forEach((p, i) => {
      const k = files.indexOf(p.file)
      const len = partLength(p)
      const speed = p.speed ?? 1
      let v = `[${k}:v]trim=start=${p.start}:end=${p.end},setpts=(PTS-STARTPTS)/${speed}`
      if (p.label) v += `,drawtext=fontfile=${FONT}:text='${esc(p.label)}':fontsize=44:fontcolor=0xffb23d:box=1:boxcolor=0x070b09@0.85:boxborderw=18:x=(w-text_w)/2:y=h-text_h-70`
      chains.push(`${v},fps=60,format=yuv420p[v${i}]`)
      if (audio) chains.push(`[${k}:a]atrim=start=${p.start}:duration=${len},asetpts=PTS-STARTPTS,afade=t=in:d=0.06,afade=t=out:st=${Math.max(0, len - 0.06)}:d=0.06[a${i}]`)
      labels.push(audio ? `[v${i}][a${i}]` : `[v${i}]`)
    })
    const total = parts.reduce((s, p) => s + partLength(p), 0)
    let graph = `${chains.join(";")};${labels.join("")}concat=n=${parts.length}:v=1:a=${audio ? 1 : 0}[v]${audio ? "[a]" : ""}`
    if (audio && o.fadeOut) graph += `;[a]afade=t=out:st=${total - o.fadeOut}:d=${o.fadeOut}[af]`
    const aOut = audio ? (o.fadeOut ? "[af]" : "[a]") : ""
    // 1. The cut, lossless-ish (video) with PCM audio.
    const cut = join(tmp, "cut.mkv")
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...inputs, "-filter_complex", graph, "-map", "[v]", ...(audio ? ["-map", aOut, "-c:a", "pcm_s16le"] : []), "-c:v", "libx264", "-preset", "veryfast", "-qp", "0", cut], { stdio: "inherit" })
    // 2. Loudness: measure, then apply (linear) to -14 LUFS, -1 dBTP.
    let af: string[] = []
    if (audio) {
      const m = spawnSync("ffmpeg", ["-hide_banner", "-i", cut, "-vn", "-af", "loudnorm=I=-14:TP=-1:LRA=11:print_format=json", "-f", "null", "-"], { encoding: "utf8" }).stderr
      const j = JSON.parse(m.slice(m.lastIndexOf("{"), m.lastIndexOf("}") + 1)) as Record<string, string>
      af = ["-af", `loudnorm=I=-14:TP=-1:LRA=11:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true,aresample=48000`]
    }
    // 3. H.264 at the best quality that lands in the size asked (20–60 MB for X): CRF, lowered
    // while the file comes out under the floor (screen content is cheap at any bitrate).
    const mb = o.targetMB ?? 30
    const floor = 21 * 1024 * 1024
    const ceil = 58 * 1024 * 1024
    const aIn = o.audioFile ? ["-i", o.audioFile] : []
    const aOpts = o.audioFile ? ["-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-shortest"] : audio ? [...af, "-c:a", "aac", "-b:a", "192k", "-ar", "48000"] : ["-an"]
    let crf = Number(process.env.CRF ?? 16)
    for (let i = 0; i < 8; i++) {
      execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", cut, ...aIn, "-c:v", "libx264", "-profile:v", "high", "-preset", "slow", "-crf", String(crf), "-pix_fmt", "yuv420p", "-r", "60", "-g", "120", ...aOpts, "-movflags", "+faststart", out], { stdio: "inherit" })
      const size = statSync(out).size
      console.log(`crf ${crf}: ${(size / 1048576).toFixed(1)} MB (want ~${mb})`)
      if (size < floor && crf > 1) crf = Math.max(1, crf - (size < floor / 2 ? 4 : crf > 4 ? 2 : 1))
      else if (size > ceil) crf += 2
      else break
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

/** The integrated loudness of a file, in LUFS. */
export function lufs(file: string): number {
  const m = spawnSync("ffmpeg", ["-hide_banner", "-i", file, "-vn", "-af", "ebur128", "-f", "null", "-"], { encoding: "utf8" }).stderr
  return Number(/I:\s+(-?[\d.]+) LUFS\s+LRA/.exec(m.slice(m.lastIndexOf("Summary")))?.[1] ?? NaN)
}
