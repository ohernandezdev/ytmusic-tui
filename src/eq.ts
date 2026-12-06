import type { EqState } from "./config.ts"

/** The EQ's band centers, in Hz, as its sliders are labeled. */
export const EQ_BANDS = [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000]
export const EQ_LABELS = ["PRE", "60", "170", "310", "600", "1K", "3K", "6K", "12K", "14K", "16K"]

/** Presets: preamp, then the 10 bands, in dB. */
export const PRESETS: { name: string; gains: number[] }[] = [
  { name: "Flat", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { name: "Electronic", gains: [-6, 8, 6, 2, -4, -4, -1, 3, 6, 8, 8] },
  { name: "Rock", gains: [-4, 5, 3, -3, -5, -2, 2, 5, 6, 6, 6] },
  { name: "Pop", gains: [-2, -1, 3, 5, 5, 3, -1, -2, -2, -1, -1] },
  { name: "Dance", gains: [-4, 6, 4, 1, 0, 0, -3, -4, -4, 0, 0] },
  { name: "Club", gains: [-2, 0, 0, 4, 3, 3, 3, 2, 0, 0, 0] },
  { name: "Classical", gains: [0, 0, 0, 0, 0, 0, 0, -4, -4, -4, -6] },
  { name: "Full Bass", gains: [-6, 7, 7, 7, 4, 1, -3, -5, -6, -6, -6] },
  { name: "Full Treble", gains: [-6, -6, -6, -6, -2, 2, 7, 10, 10, 10, 10] },
  { name: "Vocal", gains: [-2, -2, -3, -3, 1, 4, 4, 3, 1, 0, -2] },
  { name: "Soft", gains: [-3, 3, 1, 0, -1, 0, 2, 5, 6, 7, 8] },
]

/** What AUTO picks for a mood. */
export const MOOD_PRESETS: Record<string, string> = {
  focus: "Flat",
  "deep-work": "Flat",
  debugging: "Soft",
  refactor: "Soft",
  writing: "Soft",
  "late-night": "Soft",
  shipping: "Dance",
  celebrate: "Club",
  break: "Pop",
  incident: "Flat",
}

// superequalizer's 18 fixed bands, in Hz.
const SUPER = [65, 92, 131, 185, 262, 370, 523, 740, 1047, 1480, 2093, 2960, 4186, 5920, 8372, 11840, 16744, 20000]

/** A band's dB at `f` Hz, interpolated across the 10 sliders in log frequency. */
function dbAt(gains: number[], f: number): number {
  const bands = gains.slice(1)
  if (f <= EQ_BANDS[0]!) return bands[0]!
  for (let i = 0; i < EQ_BANDS.length - 1; i++) {
    const a = EQ_BANDS[i]!
    const b = EQ_BANDS[i + 1]!
    if (f <= b) {
      const t = Math.log(f / a) / Math.log(b / a)
      return bands[i]! + (bands[i + 1]! - bands[i]!) * t
    }
  }
  return bands[bands.length - 1]!
}

/** The mpv `af` chain for the EQ and balance: lavfi volume (preamp) + superequalizer + stereotools. */
export function afOf(eq: EqState): string {
  const filters: string[] = []
  if (eq.on && eq.gains.some((g) => g !== 0)) {
    if (eq.gains[0] !== 0) filters.push(`volume=${eq.gains[0]}dB`)
    const bands = SUPER.map((f, i) => `${i + 1}b=${Math.pow(10, dbAt(eq.gains, f) / 20).toFixed(3)}`)
    filters.push(`superequalizer=${bands.join(":")}`)
  }
  if (Math.abs(eq.balance) >= 0.01) filters.push(`stereotools=balance_out=${eq.balance.toFixed(2)}`)
  return filters.length ? `lavfi=[${filters.join(",")}]` : ""
}
