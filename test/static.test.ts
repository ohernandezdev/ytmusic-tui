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
