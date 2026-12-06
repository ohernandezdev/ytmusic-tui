/**
 * Public-readiness check: fails when a tracked file contains a pattern from a private list.
 * The list lives outside the repo (it holds the very strings that must not be published):
 *
 *   YTM_AUDIT_PATTERNS=/path/to/patterns.txt npm run audit:public
 *
 * One pattern per line; `#` starts a comment. A line is a case-insensitive literal, or
 * `regex:<expr>` (a JavaScript regex; a leading `(?i)` makes it case-insensitive), or
 * `literal:<text>`. Anything after `==>` is ignored, so a `git filter-repo --replace-text` file
 * works as is. Hits print as `file:line  pattern #n`, never the matched text.
 */
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"

const root = resolve(import.meta.dirname, "..")
const listPath = process.env.YTM_AUDIT_PATTERNS
if (!listPath) {
  process.stderr.write("audit:public needs YTM_AUDIT_PATTERNS=<path to the private pattern list, outside the repo>\n")
  process.exit(2)
}
if (resolve(listPath).startsWith(root + "/")) {
  process.stderr.write("audit:public: the pattern list must live outside the repo\n")
  process.exit(2)
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

const patterns: RegExp[] = []
for (const raw of readFileSync(listPath, "utf8").split("\n")) {
  const line = raw.replace(/==>.*$/, "").trim()
  if (!line || line.startsWith("#")) continue
  if (line.startsWith("regex:")) {
    let source = line.slice("regex:".length)
    let flags = ""
    if (source.startsWith("(?i)")) {
      source = source.slice(4)
      flags = "i"
    }
    patterns.push(new RegExp(source, flags))
  } else patterns.push(new RegExp(escape(line.startsWith("literal:") ? line.slice("literal:".length) : line), "i"))
}
if (!patterns.length) {
  process.stderr.write("audit:public: the pattern list is empty\n")
  process.exit(2)
}

// Tracked files as they are in the working tree (what the next commit would publish).
const files = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean)
let hits = 0
let scanned = 0
for (const file of files) {
  let buffer: Buffer
  try {
    buffer = readFileSync(join(root, file))
  } catch {
    continue // Deleted in the working tree.
  }
  if (buffer.subarray(0, 8000).includes(0)) continue // Binary.
  scanned++
  const lines = buffer.toString("utf8").split("\n")
  lines.forEach((text, i) => {
    patterns.forEach((pattern, n) => {
      if (pattern.test(text)) {
        hits++
        process.stdout.write(`${file}:${i + 1}  pattern #${n + 1}\n`)
      }
    })
  })
}
process.stdout.write(`audit:public: ${patterns.length} patterns, ${scanned} text files, ${hits} hit${hits === 1 ? "" : "s"}\n`)
process.exit(hits ? 1 : 0)
