/**
 * Arcade's chart: note onsets from a song's PCM (mono, 22050 Hz), found ahead of the playhead.
 * Each hop (128 samples, ~5.8 ms) a 1024-sample Hann FFT; its power summed into 4 log-spaced bands
 * (low, low-mid, high-mid, high: the 4 lanes); per band the positive spectral flux of the log
 * energy; an onset where the flux is a local maximum over the band's adaptive threshold (mean +
 * K·σ of its last ~0.5 s, and an absolute floor), at least REFRACTORY apart in a band. Pure and
 * deterministic: the same samples give the same onsets, however they're fed in.
 */

export const CHART_RATE = 22050
const N = 1024
const HOP = 128
/** Where a flux peak lands against the attack (measured on struck tones: 25 ms late before this). */
const BIAS = -0.006
/** Band edges in Hz: the lanes. */
export const BAND_EDGES = [40, 250, 1000, 4000, 11000]
const HISTORY = 86 // hops ≈ 0.5 s
const K = 1.6
const FLOOR = 0.6
/**
 * The band power under which a hop counts as silence (log floor). QA r3 Now Playing M4: at 1 a
 * hi-hat a mix leaves at −20 dB never rose above it, so the high lanes got no notes.
 */
const SILENCE = 0.01
/** A band's flux spread never counts as less than this (a steady band would make every blip a peak). */
const MIN_SD = 0.1
/** The flux compares a hop with the one LAG hops before (~23 ms): an attack spans several hops. */
const LAG = 4
const REFRACTORY = 0.09
/**
 * A sharp attack spills into every band: within ±SPILL_S an onset counts only when it stands out
 * of its own band at least SHARE as much as the band that stands out most there (each band's flux
 * as a z-score against its own last ~0.5 s: QA r3 Now Playing M4, raw power rises let the bass win
 * every time, and nearly every note landed in the first lane).
 */
const SPILL_S = 0.03
const SHARE = 0.25

export interface Onset {
  /** Seconds into the song. */
  t: number
  /** 0 low … 3 high. */
  band: number
  /**
   * How strong, for thinning by difficulty: the flux over its band's threshold in that band's
   * spreads (halved), so a quiet hi-hat and a loud kick that each stand out as much weigh the same.
   */
  s: number
}

/** Bit-reversal permutation for N, and the Hann window. */
const REV = (() => {
  const out = new Uint16Array(N)
  const bits = Math.log2(N)
  for (let i = 0; i < N; i++) {
    let r = 0
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b)
    out[i] = r
  }
  return out
})()
const HANN = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)))
const BIN_OF = (hz: number) => Math.max(1, Math.min(N / 2 - 1, Math.round((hz * N) / CHART_RATE)))

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1
    const step = (-2 * Math.PI) / size
    const wr = Math.cos(step)
    const wi = Math.sin(step)
    for (let start = 0; start < n; start += size) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < half; k++) {
        const a = start + k
        const b = a + half
        const tr = re[b]! * cr - im[b]! * ci
        const ti = re[b]! * ci + im[b]! * cr
        re[b] = re[a]! - tr
        im[b] = im[a]! - ti
        re[a] = re[a]! + tr
        im[a] = im[a]! + ti
        const next = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = next
      }
    }
  }
}

/**
 * Feeds on samples (by their index in the song) and keeps the onsets found so far. `feed(at, end)`
 * reads samples [processed, end) through `at(index)`; call it again as more is decoded.
 */
export class ChartBuilder {
  readonly onsets: Onset[] = []
  /** The next hop's first sample. */
  private next = 0
  private ago: number[][] = [[], [], [], []]
  private hist: number[][] = [[], [], [], []]
  /** Each band's last flux values, for the local-maximum test (one hop of look-ahead). */
  private last: { flux: number; thr: number; t: number; mean: number; sd: number }[] = [
    { flux: 0, thr: Infinity, t: 0, mean: 0, sd: 0 },
    { flux: 0, thr: Infinity, t: 0, mean: 0, sd: 0 },
    { flux: 0, thr: Infinity, t: 0, mean: 0, sd: 0 },
    { flux: 0, thr: Infinity, t: 0, mean: 0, sd: 0 },
  ]
  /** Onsets waiting SPILL_S for the other bands' before they're kept or dropped (`rise`: its z-score). */
  private pending: (Onset & { rise: number })[] = []
  private before = new Float64Array(4)
  private lastOnset = [-1, -1, -1, -1]
  private re = new Float64Array(N)
  private im = new Float64Array(N)
  private bins = BAND_EDGES.map(BIN_OF)

  /** Starts over at sample `from` (a seek): what was found before it is kept. */
  restart(from: number): void {
    this.next = Math.max(0, from)
    this.ago = [[], [], [], []]
    this.before.fill(0)
    this.flush()
    this.hist = [[], [], [], []]
    for (const l of this.last) {
      l.flux = 0
      l.thr = Infinity
    }
  }

  /** The sample index processed up to. */
  get processed(): number {
    return this.next
  }

  feed(at: (index: number) => number, end: number): void {
    while (this.next + N <= end) {
      const start = this.next
      for (let i = 0; i < N; i++) {
        const j = REV[i]!
        this.re[j] = at(start + i) * HANN[i]!
        this.im[j] = 0
      }
      fft(this.re, this.im)
      const t = (start + N / 2) / CHART_RATE + BIAS
      
      for (let b = 0; b < 4; b++) {
        let p = 0
        for (let k = this.bins[b]!; k < this.bins[b + 1]!; k++) p += this.re[k]! ** 2 + this.im[k]! ** 2
        // Floored: from near-silence a window edge grazing a note would read as a huge jump.
        const e = Math.log10(Math.max(SILENCE, p / (this.bins[b + 1]! - this.bins[b]!)))
        const back = this.ago[b]!
        const flux = Math.max(0, e - (back.length >= LAG ? back[0]! : e))
        back.push(e)
        if (back.length > LAG) back.shift()
        const h = this.hist[b]!
        const mean = h.length ? h.reduce((a, x) => a + x, 0) / h.length : 0
        const sd = h.length ? Math.sqrt(h.reduce((a, x) => a + (x - mean) ** 2, 0) / h.length) : 0
        const thr = Math.max(FLOOR, mean + K * sd)
        // The previous hop is an onset when it peaked over its threshold (above the hops on both sides).
        const l = this.last[b]!
        if (l.flux > l.thr && l.flux >= this.before[b]! && l.flux > flux && l.t - this.lastOnset[b]! >= REFRACTORY) {
          const sd = Math.max(l.sd, MIN_SD)
          this.pending.push({ t: Math.round(l.t * 1000) / 1000, band: b, s: Math.round(((l.flux - l.thr) / sd) * 500) / 1000, rise: (l.flux - l.mean) / sd })
          this.lastOnset[b] = l.t
        }
        this.before[b] = l.flux
        l.flux = flux
        l.thr = thr
        l.mean = mean
        l.sd = sd
        l.t = t
        h.push(flux)
        if (h.length > HISTORY) h.shift()
      }
      this.settle(t - 2 * SPILL_S)
      this.next += HOP
    }
  }

  /** Keeps or drops the pending onsets older than `until` (every rise near them is known). */
  private settle(until: number): void {
    const keep: (Onset & { rise: number })[] = []
    for (const o of this.pending) {
      if (o.t > until) {
        keep.push(o)
        continue
      }
      const top = Math.max(...this.pending.filter((q) => Math.abs(q.t - o.t) <= SPILL_S).map((q) => q.rise))
      if (o.rise >= top * SHARE) this.onsets.push({ t: o.t, band: o.band, s: o.s })
    }
    this.pending = this.pending.filter((o) => o.t > until || keep.includes(o))
  }

  /** The end of the song (or a seek): what's pending is settled now. */
  flush(): void {
    this.settle(Infinity)
    this.pending = []
  }
}

/** All onsets of a whole buffer at once (tests, a decoded file). */
export function chartOf(samples: ArrayLike<number>): Onset[] {
  const b = new ChartBuilder()
  b.feed((i) => samples[i] ?? 0, samples.length)
  b.flush()
  return b.onsets.sort((x, y) => x.t - y.t || x.band - y.band)
}
