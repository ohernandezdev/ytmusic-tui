import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { ROOT, YTM } from "./helpers.ts"

test("ytm doctor exits 0", () => {
  // Its own roots (test/guard.ts): signed out, and never the user's runtime dir or daemon.
  const r = spawnSync(YTM, ["doctor"], { encoding: "utf8", timeout: 30_000 })
  process.stdout.write(r.stdout)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /^ok {2}mpv /m)
})

test("tsc --noEmit is clean", () => {
  const r = spawnSync("npx", ["tsc", "--noEmit"], { cwd: ROOT, encoding: "utf8", timeout: 120_000 })
  assert.equal(r.status, 0, r.stdout + r.stderr)
})

test("views: no raw hex color and no UI string outside t() (src/tui)", async () => {
  const { lintViews, isText } = await import("./lint-views.ts")
  // The check itself catches what it should.
  assert.ok(isText("Play now") && isText("✓ QUEUED") && !isText("queue.add") && !isText("main") && !isText("https://x"))
  const found = lintViews(ROOT)
  assert.deepEqual(found.map((f) => `${f.file}:${f.line} [${f.rule}] ${f.text}`), [])
})

test("screens compose components only: no raw draw call in src/tui/screens", () => {
  const dir = join(ROOT, "src", "tui", "screens")
  const raw = /\bcv\.|\.(put|cell|fill|pix|hit|rput|cput|setClip)\(|\bsetCell\(|\bcanvas\b|ui\/canvas\.ts|\bbox\(|\bhline\(/
  const found: string[] = []
  for (const f of readdirSync(dir)) {
    readFileSync(join(dir, f), "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (raw.test(line.replace(/\/\/.*$|\/\*.*?\*\//g, ""))) found.push(`${f}:${i + 1} ${line.trim()}`)
      })
  }
  assert.deepEqual(found, [])
  // The lint itself bites.
  assert.ok(raw.test("ctx.cv.put(0, 0, x)") && raw.test("box(ctx, r)") && !raw.test("frame(v.ctx, r)"))
})

test("code, identifiers and comments are English: other languages only in the string tables", () => {
  const files: string[] = []
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name))
      else if (e.name.endsWith(".ts")) files.push(join(d, e.name))
    }
  }
  walk(join(ROOT, "src"))
  walk(join(ROOT, "test"))
  walk(join(ROOT, "scripts"))
  // Spanish-only letters and words, outside src/i18n/es.ts (moods' search seeds and test data may name Spanish songs).
  const spanish = /[ñ¿¡]|\b(canción|canciones|reproducir|siguiente|anterior|pulsa|añadir|quitar)\b/i
  const found = files
    .filter((f) => !f.endsWith(join("i18n", "es.ts")))
    .flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .map((l, i) => [f, i + 1, l] as const)
        .filter(([, , l]) => spanish.test(l) && !/acústico|ac\[uú\]stic|canciones\?|desenchufado|álbumes|sencillo|lista|reproducciones|Españ|español|Ñ|search: "|seed|regexp|RegExp|\/.*\/[gimsu]*/i.test(l)),
    )
  assert.deepEqual(
    found.map(([f, i, l]) => `${f.replace(ROOT + "/", "")}:${i} ${l.trim()}`),
    [],
  )
})
