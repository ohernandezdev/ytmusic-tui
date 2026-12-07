/**
 * The characters macOS's default terminal fonts have (test/fixtures/macos-fonts.json, from their
 * cmaps): SF Mono (Terminal.app's default) and Menlo (iTerm2's, the older Terminal default).
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"

type Ranges = [number, number][]
const fonts = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", "macos-fonts.json"), "utf8")) as { sfMono: Ranges; menlo: Ranges; both: Ranges; either: Ranges }

/** Whether `cp` is in the font (default: in SF Mono or Menlo, which every macOS has). */
export function macFontHas(cp: number, font: "sfMono" | "menlo" | "both" | "either" = "either"): boolean {
  const r = fonts[font]
  let lo = 0
  let hi = r.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (cp < r[mid]![0]) hi = mid - 1
    else if (cp > r[mid]![1]) lo = mid + 1
    else return true
  }
  return false
}
