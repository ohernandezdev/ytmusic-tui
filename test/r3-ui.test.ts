/**
 * QA round 3, the UI: the TUI against a real daemon, offline (test/offline.ts), driven by keys,
 * clicks and resizes. Each test names the finding it covers (docs/qa-round/r3-fix-ui.md).
 */
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { after, before, test } from "node:test"
import { createTestApp } from "tui"
import { offline } from "./offline.ts"
import { sleep, waitFor } from "./helpers.ts"

const env = await offline("r3-ui")
const { createYtm } = await import("../src/tui/app.ts")
const { Client } = await import("../src/client.ts")
const { en } = await import("../src/i18n/en.ts")
const { es } = await import("../src/i18n/es.ts")
let ytm: ReturnType<typeof createYtm>
let app: ReturnType<typeof createTestApp>
let daemon: Awaited<ReturnType<typeof Client.connect>>
let quits = 0

const screen = () => app.screen().join("\n")
const tick = async (ms = 50) => {
  await sleep(ms)
  app.advance(16)
}
/** A frame now, of the state as it is (a test changed it directly). */
const draw = () => {
  app.frame.redraw()
  app.settle()
}
/** The canvas cell at (x, y): its text color. */
const fgAt = (x: number, y: number) => ytm.debug.canvas.fg[y * ytm.debug.canvas.cols + x]!
/** Where `text` starts on screen (column in cells), or null. */
const find = (text: string): { x: number; y: number } | null => {
  const lines = app.screen()
  for (let y = 0; y < lines.length; y++) {
    const i = lines[y]!.indexOf(text)
    if (i >= 0) return { x: [...lines[y]!.slice(0, i)].length, y }
  }
  return null
}

// What the TUI writes straight to the terminal (the kitty images' data, some of it after a
// compression lands): swallowed, never printed among the results.
const realWrite = process.stdout.write.bind(process.stdout)
process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => (String(chunk).includes("\x1b_G") ? true : realWrite(chunk, ...(rest as [])))) as typeof process.stdout.write

before(async () => {
  ytm = createYtm({ onQuit: () => quits++ })
  app = createTestApp({ ...ytm.options, columns: 160, rows: 48 })
  daemon = await Client.connect()
  await waitFor(() => ytm.state.connected && !ytm.state.home.loading, 20_000, "the TUI to reach the daemon")
})

after(async () => {
  ytm?.dispose()
  daemon?.close()
  await env.cleanup()
})

/**
 * A cover the offline catalog doesn't have (its songs carry no thumb): a test pattern put where the
 * art cache keeps a downloaded original (src/art.ts), so nothing is fetched.
 */
const COVER = "https://offline.test/cover.jpg"
function seedCover(): void {
  const dir = join(process.env.XDG_CACHE_HOME!, "ytm", "art")
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${createHash("sha1").update(COVER).digest("hex")}.img`)
  spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=256x256", "-frames:v", "1", "-f", "image2", "-c:v", "png", file])
}

/** Get Lucky playing (each test can run alone). */
const playing = async () => {
  if (ytm.state.remote.track?.title.startsWith("Get Lucky") && !ytm.state.remote.loading) return
  await daemon.call("play", { query: "get lucky", when: "now" })
  await waitFor(() => ytm.state.remote.track?.title.startsWith("Get Lucky") && !ytm.state.remote.loading && ytm.state.queue.length > 5, 10_000, "Get Lucky playing")
}

/** Puts the TUI on Home with the player focused, at a size. */
const home = async (w = 160, h = 48) => {
  app.resize(w, h)
  ytm.state.view = "home"
  ytm.state.page = null
  ytm.state.pages = []
  ytm.state.tabletTab = "now"
  ytm.state.search.focused = false
  ytm.state.search.value = ""
  ytm.state.focus = "player"
  ytm.state.overlay = null
  ytm.state.toast = null
  await tick()
}

test("QA r3 first run M4: the empty queue names the key that adds (A), in both languages", () => {
  assert.match(en["empty.queue"], /press A on a song/)
  assert.match(es["empty.queue"], /pulsa A en una canción/)
})

test("QA r3 Now Playing M6: Arcade's judgements are in sentence case (§4: never ALL CAPS)", () => {
  for (const table of [en, es]) {
    for (const id of ["arcade.perfect", "arcade.good", "arcade.miss"] as const) {
      const s = table[id]
      assert.notEqual(s, s.toUpperCase(), `${id}: ${s}`)
      assert.equal(s[0], s[0]!.toUpperCase(), `${id}: ${s}`)
    }
  }
})

test("QA r3 first run M2: Q Q from the first run's empty search stops; Q then a letter is a word", async () => {
  await home()
  ytm.state.view = "search"
  ytm.state.search.focused = true
  ytm.state.search.value = ""
  ytm.state.focus = "search"
  await tick()
  app.press("Q")
  await tick()
  assert.equal(ytm.state.search.value, "", "Q typed nothing into the field")
  assert.match(ytm.state.toast?.text ?? "", /Press Q again/)
  app.press("u")
  await tick()
  assert.equal(ytm.state.search.value, "Qu", "Q then u: the word goes back to the field")
  // (Q Q itself stops the daemon: the last test of the file.)
})

test("QA r3 first run M12: Free and signed out show the rate in text-2, no Premium signal", async () => {
  await home()
  await playing()
  for (const tier of ["free", "signed-out"] as const) {
    ytm.state.remote.tier = tier
    ytm.state.remote.kbps = 132
    ytm.state.remote.loading = false
    draw()
    const at = find("132 kbps")
    assert.ok(at, `${tier}: the rate on the status bar`)
    assert.ok(!app.screen()[at.y]!.includes("⢀⣠⣴⣾"), `${tier}: no signal stair`)
    assert.ok(!app.screen()[at.y]!.includes("Hi-Fi"), `${tier}: no Hi-Fi`)
    assert.equal(fgAt(at.x, at.y), ytm.debug.tokens().text2, `${tier}: text-2`)
  }
})

test("QA r3 visual M7: in a fault the playing row's indicator freezes in text-2", async () => {
  await playing()
  await home()
  ytm.state.remote.fault = "audio"
  draw()
  const lines = app.screen()
  const y = lines.findIndex((l) => l.includes("Get Lucky") && /[▂▃▄▅▆▇█]{3}/.test(l.slice(l.indexOf("Get Lucky"))))
  assert.ok(y >= 0, "the playing row")
  const x = [...lines[y]!].findIndex((c, i, all) => i > 60 && /[▂▃▄▅▆▇█]/.test(c) && /[▂▃▄▅▆▇█]/.test(all[i + 1] ?? ""))
  assert.equal(fgAt(x, y), ytm.debug.tokens().text2, "frozen in text-2, not accent")
  ytm.state.remote.fault = null
})

test("QA r3 Now Playing M9: an agent's song without a mood says what the agent did, never “◆ DJ · DJ”", async () => {
  await playing()
  await home()
  ytm.state.agentActed = true
  ytm.state.remote.dj = true
  ytm.state.remote.mood = null
  const track = ytm.state.remote.track!
  ytm.state.remote.track = { ...track, by: "agent", reason: "more like this" }
  draw()
  assert.ok(!screen().includes("DJ · DJ"), screen())
  assert.match(screen(), /◆ DJ · agent pick/)
  ytm.state.remote.track = track
  ytm.state.queue = ytm.state.queue.map((q, i) => (i === ytm.state.remote.index + 1 ? { ...q, by: "agent" as const } : q))
  draw()
  assert.match(screen(), /◆ DJ · 1 queued/)
  ytm.state.queue = ytm.state.queue.map((q) => ({ ...q, by: undefined }))
})

test("QA r3 first run M11: signed out, Library and Liked say how to sign in (not “Nothing here yet”)", async () => {
  const signedIn = ytm.state.signedIn
  const demo = ytm.state.remote.demo
  const liked = ytm.state.library.liked
  const playlists = ytm.state.library.playlists
  ytm.state.signedIn = false
  ytm.state.remote.demo = false
  ytm.state.library.liked = []
  ytm.state.library.playlists = []
  for (const view of ["library", "liked", "playlists"] as const) {
    await home()
    ytm.state.view = view
    draw()
    assert.match(screen(), /Sign in for that · Ctrl\+L/, view)
    assert.ok(!screen().includes("Nothing here yet"), view)
  }
  Object.assign(ytm.state, { signedIn })
  Object.assign(ytm.state.library, { liked, playlists })
  ytm.state.remote.demo = demo
  ytm.state.view = "home"
})

test("QA r3 visual M3: Mini's cover is the sharp image where the terminal shows images", async () => {
  await playing()
  const term = process.env.TERM
  process.env.TERM = "xterm-ghostty"
  seedCover()
  const track = ytm.state.remote.track!
  ytm.state.remote.track = { ...track, thumb: COVER }
  try {
    await home(40, 10)
    await waitFor(() => {
      draw()
      return ytm.debug.canvas.images.some((im) => im.x === 2 && im.y === 1 && im.w === 6 && im.h === 3)
    }, 5000, "the 6×3 cover as an image")
  } finally {
    process.env.TERM = term
    ytm.state.remote.track = track
  }
})

test("QA r3 visual M6: the selected menu item is marked with an accent bar, never a solid accent block", async () => {
  await home()
  app.press("q")
  await tick()
  const at = find("Minimize")
  assert.ok(at, "the quit menu")
  const line = [...app.screen()[at.y]!]
  const bar = line.lastIndexOf("▌", at.x)
  assert.ok(bar >= 0 && at.x - bar <= 2, `▌ before the selected item: ${line.join("")}`)
  assert.equal(fgAt(bar, at.y), ytm.debug.tokens().accent)
  assert.notEqual(ytm.debug.canvas.bg[at.y * ytm.debug.canvas.cols + at.x], ytm.debug.tokens().accent, "no accent fill")
  app.press("escape")
  await tick()
})

test("QA r3 flows M5 / visual M5: Settings › Appearance scrolls to the contrast captions, with a §6.14 bar", async () => {
  for (const [w, h] of [[160, 48], [81, 22]] as const) {
    await home(w, h)
    await ytm.run("settings")
    await tick()
    assert.ok(!screen().includes("Contrast on panel"), `${w}×${h}: below the fold at first`)
    app.press("right")
    // Down to the last choice (Frames' last): ↓ once more wraps to the first, ↑ comes back.
    const item = () => (ytm.state.overlay?.kind === "settings" ? ytm.state.overlay.item : -1)
    let last = -1
    while (item() > last) {
      last = item()
      app.press("down")
    }
    app.press("up")
    await tick()
    assert.equal(item(), last)
    assert.match(screen(), /Contrast on panel/, `${w}×${h}: the captions reachable`)
    assert.match(screen(), /text \d+\.\d/, `${w}×${h}: the measured ratios`)
    // The thumb (┃) and its track (│) at the items' right edge.
    const o = ytm.state.overlay
    assert.ok(o?.kind === "settings" && (o.top ?? 0) > 0, `${w}×${h}: scrolled`)
    const bar = w === 160 ? Math.floor((160 - 64) / 2) + 64 - 3 : w - 3
    const col = app.screen().map((l) => [...l][bar] ?? "")
    assert.ok(col.includes("┃") && col.includes("│"), `${w}×${h}: a thumb and its track at col ${bar}`)
    app.press("escape")
    await tick()
  }
})

test("QA r3 visual M8: the Settings title is its icon in accent, a blank cell, then the name", async () => {
  await home()
  await ytm.run("settings")
  await tick()
  const at = find("Settings ")
  assert.ok(at, screen())
  const line = [...app.screen()[at.y]!]
  // icon (2 cells) and a blank cell before the name: "⚙  Settings".
  assert.equal(line[at.x - 1], " ")
  assert.equal(line[at.x - 3], "⚙", line.join(""))
  assert.equal(fgAt(at.x - 3, at.y), ytm.debug.tokens().accent, "the icon in accent")
  app.press("escape")
  await tick()
  // The Windows menu's Settings item: the same 2-cell icon slot and blank cell.
  await ytm.run("windows")
  await tick()
  const item = app.screen().find((l) => /⚙.*Settings/.test(l))
  assert.match(item ?? "", /⚙  Settings/, "the menu item's icon apart from its label")
  app.press("escape")
  await tick()
})

/** Runs `fn` as in Ghostty (kitty images: covers, icons, the terrain as images). */
async function asGhostty(fn: () => Promise<void>): Promise<void> {
  const term = process.env.TERM
  process.env.TERM = "xterm-ghostty"
  try {
    await fn()
  } finally {
    process.env.TERM = term
  }
}
/** The playing song with a cover (the seeded test pattern); the cover drawn as an image. */
async function withCover(): Promise<() => void> {
  await playing()
  seedCover()
  const track = ytm.state.remote.track!
  ytm.state.remote.track = { ...track, thumb: COVER }
  await waitFor(() => {
    draw()
    return coverIn(ytm.debug.canvas.images)
  }, 5000, "the cover as an image")
  return () => {
    ytm.state.remote.track = track
  }
}
/** The cover's image (its rect is the frame drawn as "cover") in a list of placed images. */
const coverOf = (list: { x: number; y: number; w: number; h: number }[]) => {
  const f = ytm.debug.canvas.frames.find((fr) => fr.kind === "cover")
  return f ? list.find((im) => im.x === f.x && im.y === f.y && im.w === f.w && im.h === f.h) : undefined
}
const coverIn = (list: { x: number; y: number; w: number; h: number }[]) => !!coverOf(list)

test("QA r3 visual M1: an overlay hides only the part of an image under it, never the whole image", async () => {
  await asGhostty(async () => {
    await home()
    const restore = await withCover()
    const cover = coverOf(ytm.debug.canvas.images)!
    await ytm.run("help")
    draw()
    const cv = ytm.debug.canvas
    const o = cv.occluders.at(-1)!
    assert.ok(cover.x < o.x && cover.x + cover.w > o.x, `the overlay (${o.x},${o.y} ${o.w}×${o.h}) covers part of the cover (${cover.x},${cover.y} ${cover.w}×${cover.h})`)
    assert.ok(cv.placed.some((im) => im.x === cover.x && im.y === cover.y && im.w === cover.w && im.h === cover.h), "the cover stays placed (its visible part shows)")
    assert.match(screen(), /Keys/, "the overlay is drawn over it")
    // The overlay's own cells win over the image's: its frame is whole on the cover's rows.
    const row = app.screen()[o.y + 2]!
    assert.equal([...row][o.x], "┃", row)
    app.press("escape")
    restore()
  })
})

test("QA r3 flows M4: with the queue hidden, a toast shows over the terrain image", async () => {
  await asGhostty(async () => {
    await home()
    await playing()
    await ytm.run("viz", { mode: "terrain" })
    if (ytm.state.panels.desktop?.queue === false) await ytm.run("panel", { name: "queue", on: true })
    await waitFor(() => {
      draw()
      return ytm.debug.canvas.images.some((im) => im.w > 40 && im.h > 4)
    }, 5000, "the terrain as an image")
    app.press("alt+e")
    // Past its 150 ms slide-in, the whole toast on screen.
    await sleep(200)
    draw()
    assert.match(screen(), /Queue hidden/, app.screen().slice(36).join("\n"))
    app.press("alt+e")
    await tick()
  })
})

test("QA r3 motion M1: a theme crossfade makes its images once, not in every step's colors", async () => {
  await asGhostty(async () => {
    await home()
    await playing()
    const ids = (surfaces = false) => new Set(ytm.debug.canvas.images.filter((im) => surfaces || !(im.w > 20 && im.h > 3)).map((im) => im.image.id))
    await ytm.run("theme", { accent: "cyan" })
    const union = new Set<number>()
    let most = 0
    const started = performance.now()
    while (performance.now() - started < 250) {
      await sleep(20)
      draw()
      const now = ids()
      most = Math.max(most, now.size)
      for (const id of now) union.add(id)
    }
    // The progress knob can move a step meanwhile: a couple of new images at most.
    assert.ok(union.size <= most + 3, `images over the fade: ${union.size} distinct, ${most} a frame`)
    await ytm.run("theme", { accent: "amber" })
    await sleep(400)
  })
})

test("QA r3 motion M2: after a resize the cover shows in the first frame (no blank while it decodes)", async () => {
  await asGhostty(async () => {
    await home()
    const restore = await withCover()
    const before = coverOf(ytm.debug.canvas.images)!
    // Laptop: a smaller cover (art decoded at another size).
    app.resize(128, 40)
    draw()
    const after = coverOf(ytm.debug.canvas.images)
    assert.ok(after, "the cover drawn from the size already loaded")
    assert.notEqual(after.w, before.w, "a cover of another size")
    app.resize(160, 48)
    draw()
    restore()
  })
})

test("QA r3 motion M4: the terrain image is redrawn at 30 fps (the gate is under a 33 ms frame)", async () => {
  const { Canvas } = await import("../src/ui/canvas.ts")
  const { terrain, TerrainMotion } = await import("../src/ui/components/viz.ts")
  const { derive, MIDNIGHT, NEON } = await import("../src/ui/tokens.ts")
  const cv = new Canvas()
  cv.begin(80, 20)
  let commits = 0
  let shows = 0
  const motion = new TerrainMotion()
  motion.step(new Float32Array(48).fill(0.5), 0.5, 0.033)
  const surface = (at: number) => ({ w: 200, h: 100, rgba: new Uint8Array(200 * 100 * 4), at, commit: () => void commits++, show: () => void shows++ })
  const ctx = { cv, tk: derive(MIDNIGHT, NEON), icons: "unicode" as const, now: 0 }
  // The last image 34 ms ago (one 30 fps frame): a new one; 10 ms ago: the last one stays.
  terrain({ ...ctx, surface: () => surface(performance.now() - 34) }, { x: 0, y: 0, w: 80, h: 20 }, { motion })
  terrain({ ...ctx, surface: () => surface(performance.now() - 10) }, { x: 0, y: 0, w: 80, h: 20 }, { motion })
  assert.deepEqual({ commits, shows }, { commits: 1, shows: 1 })
})

test("QA r3 first run M2: Q Q from the empty search field stops the music and quits", async () => {
  await home()
  ytm.state.view = "search"
  ytm.state.search.focused = true
  ytm.state.focus = "search"
  await tick()
  const before = quits
  app.press("Q")
  app.press("Q")
  await waitFor(() => quits > before, 5000, "the player to quit")
  assert.equal(ytm.state.stopped, true, "the music stopped")
})
