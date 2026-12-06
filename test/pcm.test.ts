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

test("Pcm: a ring around the playhead, filled in bursts, restarted after a seek", { timeout: 30_000 }, () => {
  const script = `
    import { spawnSync } from "node:child_process"
    import { mkdtempSync, rmSync } from "node:fs"
    import { tmpdir } from "node:os"
    import { join } from "node:path"
    import { Pcm, RATE, RING_SECONDS } from "./src/analysis.ts"
    const dir = mkdtempSync(join(tmpdir(), "ytm-pcm-"))
    const file = join(dir, "tone.ogg")
    spawnSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=90", "-c:a", "libopus", "-b:a", "64k", file])
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const until = async (check, ms) => { const t = Date.now(); while (!check()) { if (Date.now() - t > ms) return false; await sleep(20) } return true }
    const pcm = new Pcm(file, "ffmpeg")
    pcm.follow(0)
    // A burst: ~13 s ahead of a playhead at 0, then ffmpeg goes (not the whole 90 s track).
    console.log("stopped", await until(() => !pcm.decoding && pcm.end > RATE, 8000))
    await sleep(500)
    console.log("ahead", (pcm.end / RATE).toFixed(1))
    console.log("ring", pcm["ring"].length === RATE * RING_SECONDS)
    console.log("sample", Math.abs(pcm.at(RATE / 2 + 10)) > 0.01)
    // The playhead nears the end of what's decoded: the next burst carries on from there.
    const before = pcm.end
    pcm.follow(before / RATE - 2)
    console.log("next", await until(() => pcm.end > before + 5 * RATE, 8000), Math.abs(pcm.at(before + 100)) > 0.01)
    pcm.follow(60)
    const sought = await until(() => pcm.end > 60.2 * RATE, 5000)
    console.log("seek", sought, Math.abs(pcm.at(60 * RATE + 100)) > 0.01, pcm.at(RATE / 2 + 10) === 0)
    pcm.sleep()
    console.log("slept", !pcm.decoding)
    pcm.free()
    rmSync(dir, { recursive: true, force: true })
  `
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { cwd: ROOT, encoding: "utf8", timeout: 25_000 })
  assert.equal(r.signal, null, r.stderr)
  assert.match(r.stdout, /stopped true/, r.stdout + r.stderr)
  const ahead = Number(/ahead ([\d.]+)/.exec(r.stdout)?.[1])
  assert.ok(ahead >= 10 && ahead <= 16, `decoded ${ahead} s ahead of a playhead at 0\n${r.stdout}${r.stderr}`)
  assert.match(r.stdout, /ring true/)
  assert.match(r.stdout, /sample true/)
  assert.match(r.stdout, /next true true/, r.stdout + r.stderr)
  assert.match(r.stdout, /seek true true true/, r.stdout + r.stderr)
  assert.match(r.stdout, /slept true/)
})
