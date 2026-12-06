import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { test } from "node:test"
import { ROOT, YTM } from "./helpers.ts"

test("ytm doctor exits 0", () => {
  const r = spawnSync(YTM, ["doctor"], { encoding: "utf8", timeout: 30_000 })
  process.stdout.write(r.stdout)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /^ok {2}mpv /m)
  assert.match(r.stdout, /^ok {2}cookies /m)
})

test("tsc --noEmit is clean", () => {
  const r = spawnSync("npx", ["tsc", "--noEmit"], { cwd: ROOT, encoding: "utf8", timeout: 120_000 })
  assert.equal(r.status, 0, r.stdout + r.stderr)
})

test("views: no raw hex color and no UI string outside t() (src/app.ts, src/ui/windows.ts)", async () => {
  const { lintViews, isText } = await import("./lint-views.ts")
  // The check itself catches what it should.
  assert.ok(isText("Play now") && isText("✓ QUEUED") && !isText("queue.add") && !isText("main") && !isText("https://x"))
  const found = lintViews(ROOT)
  assert.deepEqual(found.map((f) => `${f.file}:${f.line} [${f.rule}] ${f.text}`), [])
})

test("i18n: Spanish is the default; the Classic strings (c.*) exist in both tables", async () => {
  const { en } = await import("../src/i18n/en.ts")
  const { es } = await import("../src/i18n/es.ts")
  const i18n = await import("../src/i18n/index.ts")
  const classic = Object.keys(en).filter((k) => k.startsWith("c."))
  assert.ok(classic.length > 150)
  assert.deepEqual(classic.filter((k) => !(k in es)), [])
  i18n.setLang("es")
  assert.equal(i18n.t("c.ml.title"), "BIBLIOTECA")
  assert.equal(i18n.t("c.toast.queued", { a: 3, b: "Get Lucky" }), "✓ EN COLA #3 · Get Lucky")
  i18n.setLang("en")
  assert.equal(i18n.t("c.toast.queued", { a: 3, b: "Get Lucky" }), "✓ QUEUED #3 · Get Lucky")
})

