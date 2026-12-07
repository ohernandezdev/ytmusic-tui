/**
 * The daemon writes a DJ pick's reason in English words (`taste: X · calm · no vocals`, C5); the
 * TUI shows it in the UI's language through these string ids.
 */
import { type StringId, t } from "./index.ts"

const PREFIX: [RegExp, StringId][] = [
  [/^taste: (.*)$/, "reason.taste"],
  [/^similar to (.*)$/, "reason.similar"],
  [/^radio from (.*)$/, "reason.radio"],
  [/^with (.*)$/, "reason.with"],
  [/^search: (.*)$/, "reason.search"],
]
const WORD: Record<string, StringId> = {
  calm: "reason.calm",
  steady: "reason.steady",
  lively: "reason.lively",
  intense: "reason.intense",
  vocals: "reason.vocals",
  "no vocals": "reason.noVocals",
  "from your liked songs": "reason.liked",
}

export function translateReason(reason: string): string {
  return reason
    .split(" · ")
    .map((part) => {
      for (const [re, id] of PREFIX) {
        const m = re.exec(part)
        if (m) return t(id, { name: m[1]! })
      }
      return WORD[part] ? t(WORD[part]!) : part
    })
    .join(" · ")
}
