/**
 * The views' i18n and theming rules, as a check the tests run: no raw hex color and no
 * user-facing string literal outside t() in the TUI (src/tui).
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"

import { readdirSync } from "node:fs"

/** The TUI's files: the controller and the screens. */
export const VIEWS = ["src/tui/app.ts", "src/tui/layout.ts", "src/tui/state.ts", ...readdirSync(join(import.meta.dirname, "..", "src", "tui", "screens")).map((f) => `src/tui/screens/${f}`)]

/** Strips comments, keeping line numbers. */
function code(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1")
}

/** A literal that reads as UI text: two letters in a row, not an identifier, key, id or URL. */
export function isText(s: string): boolean {
  if (!/[A-Za-z]{2}/.test(s)) return false
  if (/^[.a-z][a-zA-Z0-9._:+-]*$/.test(s)) return false // ids, keys, RPC methods, shortcuts, id suffixes
  if (/^https?:\/\//.test(s)) return false
  if (/^[A-Z0-9_]+$/.test(s)) return false // ids like VLLM
  if (/\.ts$/.test(s)) return false // module paths
  if (/^[CMS]-[a-z]+$/.test(s)) return false // key specs (S-up, C-l)
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return false // caught by the hex rule
  if (/^SIG[A-Z]+$/.test(s)) return false // process signals
  return true
}

export interface Finding {
  file: string
  line: number
  text: string
  rule: "hex" | "i18n"
}

export function lintViews(root: string): Finding[] {
  const out: Finding[] = []
  for (const file of VIEWS) {
    const src = code(readFileSync(join(root, file), "utf8"))
    const lines = src.split("\n")
    lines.forEach((ln, k) => {
      for (const m of ln.matchAll(/["'`]#[0-9a-fA-F]{6}["'`]|\b0x[0-9a-fA-F]{6}\b/g)) {
        // Glyph code points (0x2588…) are 4–5 hex digits; a 6-digit literal is a color.
        out.push({ file, line: k + 1, text: m[0], rule: "hex" })
      }
      // String literals not passed straight to t(…) or used as an import path / object key.
      for (const m of ln.matchAll(/((?:\bt|\bmsg)\(\s*)?(["'])((?:\\.|(?!\2).)*)\2/g)) {
        if (m[1]) continue
        const s = m[3]!
        const before = ln.slice(0, m.index)
        if (/\bfrom\s*$|\bimport\s*$|\brequire\(\s*$/.test(before)) continue
        if (/case\s*$/.test(before)) continue
        if (isText(s)) out.push({ file, line: k + 1, text: s, rule: "i18n" })
      }
      // Template literals: their static parts.
      for (const m of ln.matchAll(/`((?:\\.|[^`])*)`/g)) {
        const statics = m[1]!.split(/\$\{[^}]*\}/)
        for (const part of statics) if (isText(part.trim()) && /[A-Za-z]{2}/.test(part)) out.push({ file, line: k + 1, text: part.trim(), rule: "i18n" })
      }
    })
  }
  return out
}

if (import.meta.main) {
  const f = lintViews(join(import.meta.dirname, ".."))
  for (const x of f) console.log(`${x.file}:${x.line} [${x.rule}] ${x.text}`)
  console.log(f.length, "findings")
}
