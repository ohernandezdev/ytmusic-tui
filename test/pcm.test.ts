/** Regression: a chunk that arrives after Pcm.free() used to spin forever (0 × 2 never grows). */
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { test } from "node:test"
import { ROOT } from "./helpers.ts"

test("Pcm: a chunk after free() returns at once (no event-loop lock)", () => {
  const script = `
    import { Pcm } from "./src/analysis.ts"
    const pcm = new Pcm("/nonexistent.m4a", "ffmpeg")
    pcm.free()
    pcm["push"](Buffer.alloc(4096))
    const fresh = new Pcm("/nonexistent.m4a", "ffmpeg")
    fresh["push"](Buffer.alloc(RATE_BYTES))
    console.log("ok", fresh.length)
    fresh.free()
  `.replace("RATE_BYTES", String(22050 * 2 * 40))
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { cwd: ROOT, encoding: "utf8", timeout: 5000 })
  assert.equal(r.signal, null, "timed out: push spun after free()")
  assert.match(r.stdout, /^ok 882000/m, r.stderr)
})
