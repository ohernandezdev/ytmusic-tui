/**
 * Undrawable images (no pixels, a short buffer) noted in tui.log in the state dir: what the image
 * was, where and on which terminal. The owner's Mac had one (main f19f360: a modal killed the TUI
 * in Orca's terminal and iTerm2) that no Linux run reproduces; the TUI now drops such an image.
 */
import { appendFileSync } from "node:fs"
import { join } from "node:path"
import type { Image } from "tui"
import { stateDir } from "../paths.ts"

export function noteBrokenImage(im: { x: number; y: number; w: number; h: number; image: Image }, terminal: string, engine: string): void {
  const i = im.image as Partial<Image> | null | undefined
  const pixels = !i ? "" : i.pixels === undefined ? "undefined" : `${i.pixels?.constructor?.name}(${i.pixels?.length})`
  const what = i ? `${i.width}×${i.height} id ${i.id} pixels ${pixels}` : String(i)
  try {
    appendFileSync(join(stateDir(), "tui.log"), `${new Date().toISOString()} undrawable image at ${im.x},${im.y} ${im.w}×${im.h} cells: ${what}; terminal ${terminal}, images ${engine}\n`, { mode: 0o600 })
  } catch {
    // No state dir: the TUI's count is enough.
  }
}
