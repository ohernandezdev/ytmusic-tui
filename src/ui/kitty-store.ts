/**
 * What the terminal holds of ytm's kitty images, so placements are never left without their image.
 * tui sends an image once (`image.sent`) and never deletes it; ytm makes new images as looks change
 * (the progress bar every half cell: ~100 a song, ~200 kB each), so a long session filled Ghostty's
 * image storage (320 MB by default) and Ghostty evicted the oldest images, icons still on screen
 * among them: empty squares (the owner's bug, 2026-12-07). This keeps the account: bytes sent per
 * image; past `budget`, after a resize and on a theme change (`refresh`), every image ytm sent that
 * this frame doesn't place is deleted from the terminal; the ones on screen stay (only past the
 * budget with them alone are they deleted too and sent again in this frame).
 */
import type { Image } from "tui"

/** What the terminal is told for an image's data: base64 of RGBA. */
const bytesOf = (im: Image) => Math.ceil((im.width * im.height * 4 * 4) / 3)

export class KittyStore {
  /** Images sent to the terminal, by id: a weak handle (to mark it unsent) and its bytes. */
  private held = new Map<number, { ref: WeakRef<Image>; bytes: number }>()
  private total = 0
  private due = false
  readonly budget: number

  constructor(budget = 64 << 20) {
    this.budget = budget
  }

  /** The bytes the terminal holds for ytm (as far as it was told). */
  get bytes(): number {
    return this.total
  }

  /** At the next frame, the terminal's copies of what that frame doesn't place go. */
  refresh(): void {
    this.due = true
  }

  private later = ""
  /**
   * The deletes to write after the frame: an image that just left the screen is deleted once the
   * cells that showed it are drawn over, so nothing blanks in between.
   */
  takeAfter(): string {
    const out = this.later
    this.later = ""
    return out
  }

  /**
   * Before a frame is flushed, with the images it places: returns what to write first (deletes)
   * and accounts for the images this frame will send.
   */
  frame(images: Image[]): string {
    let out = ""
    const incoming = images.filter((im) => !im.sent && !this.held.has(im.id)).reduce((n, im) => n + bytesOf(im), 0)
    if (this.due || this.total + incoming > this.budget) {
      // What this frame doesn't place goes from the terminal; what it places stays there (QA r3
      // motion M1/M2: deleting the visible images too blanked them for ~270 ms after a resize
      // and a theme change, and sent megabytes again).
      const visible = new Set(images.map((im) => im.id))
      const drop = (all: boolean) => {
        for (const [id, { ref, bytes }] of this.held) {
          if (!all && visible.has(id)) continue
          // Off screen: deleted after this frame (its cells no longer show it); all of them: before
          // (the visible ones are sent again in this frame).
          if (all) out += `\x1b_Ga=d,d=I,i=${id},q=2\x1b\\`
          else this.later += `\x1b_Ga=d,d=I,i=${id},q=2\x1b\\`
          const im = ref.deref()
          if (im) im.sent = false
          this.held.delete(id)
          this.total -= bytes
        }
      }
      drop(false)
      // Still past the budget with only what's on screen: everything, and the visible ones again.
      if (this.total + incoming > this.budget) drop(true)
      this.due = false
    }
    for (const im of images) {
      if (this.held.has(im.id)) continue
      const bytes = bytesOf(im)
      this.held.set(im.id, { ref: new WeakRef(im), bytes })
      this.total += bytes
    }
    return out
  }
}
