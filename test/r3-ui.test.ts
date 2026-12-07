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
import { sleep, waitFor, ytm as cli } from "./helpers.ts"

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
/**
 * What a test sets on `remote`: applied again before each forced frame (the daemon's 1 Hz state
 * replaces `remote` whenever the test awaits). `pin({})` clears it.
 */
let pinned: Record<string, unknown> = {}
const pin = (patch: Record<string, unknown>) => {
  pinned = patch
  Object.assign(ytm.state.remote, patch)
}
/** A frame now, of the state as it is (a test changed it directly). */
const draw = () => {
  Object.assign(ytm.state.remote, pinned)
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
  await waitFor(() => ytm.state.booted && !ytm.state.home.loading, 20_000, "the TUI to reach the daemon")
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
    pin({ tier, kbps: 132, loading: false })
    draw()
    const at = find("132 kbps")
    assert.ok(at, `${tier}: the rate on the status bar`)
    assert.ok(!app.screen()[at.y]!.includes("⢀⣠⣴⣾"), `${tier}: no signal stair`)
    assert.ok(!app.screen()[at.y]!.includes("Hi-Fi"), `${tier}: no Hi-Fi`)
    assert.equal(fgAt(at.x, at.y), ytm.debug.tokens().text2, `${tier}: text-2`)
  }
  pin({})
})

test("QA r3 visual M7: in a fault the playing row's indicator freezes in text-2", async () => {
  await playing()
  await home()
  pin({ fault: "audio" })
  draw()
  const lines = app.screen()
  const y = lines.findIndex((l) => l.includes("Get Lucky") && /[▂▃▄▅▆▇█]{3}/.test(l.slice(l.indexOf("Get Lucky"))))
  assert.ok(y >= 0, "the playing row")
  const x = [...lines[y]!].findIndex((c, i, all) => i > 60 && /[▂▃▄▅▆▇█]/.test(c) && /[▂▃▄▅▆▇█]/.test(all[i + 1] ?? ""))
  assert.equal(fgAt(x, y), ytm.debug.tokens().text2, "frozen in text-2, not accent")
  pin({ fault: null })
  draw()
  pin({})
})

test("QA r3 Now Playing M9: an agent's song without a mood says what the agent did, never “◆ DJ · DJ”", async () => {
  await playing()
  await home()
  ytm.state.agentActed = true
  const track = ytm.state.remote.track!
  pin({ dj: true, mood: null, track: { ...track, by: "agent", reason: "more like this" } })
  draw()
  assert.ok(!screen().includes("DJ · DJ"), screen())
  assert.match(screen(), /◆ DJ · agent pick/)
  pin({ dj: true, mood: null, track })
  ytm.state.queue = ytm.state.queue.map((q, i) => (i === ytm.state.remote.index + 1 ? { ...q, by: "agent" as const } : q))
  draw()
  assert.match(screen(), /◆ DJ · 1 queued/)
  ytm.state.queue = ytm.state.queue.map((q) => ({ ...q, by: undefined }))
  pin({})
})

test("QA r3 first run M11: signed out, Library and Liked say how to sign in (not “Nothing here yet”)", async () => {
  const signedIn = ytm.state.signedIn
  const liked = ytm.state.library.liked
  const playlists = ytm.state.library.playlists
  ytm.state.signedIn = false
  pin({ demo: false })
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
  pin({})
  ytm.state.view = "home"
})

test("QA r3 visual M3: Mini's cover is the sharp image where the terminal shows images", async () => {
  await playing()
  const term = process.env.TERM
  process.env.TERM = "xterm-ghostty"
  seedCover()
  pin({ track: { ...ytm.state.remote.track!, thumb: COVER } })
  try {
    await home(40, 10)
    await waitFor(() => {
      draw()
      return ytm.debug.canvas.images.some((im) => im.x === 2 && im.y === 1 && im.w === 6 && im.h === 3)
    }, 5000, "the 6×3 cover as an image")
  } finally {
    process.env.TERM = term
    pin({})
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
  pin({ track: { ...ytm.state.remote.track!, thumb: COVER } })
  await waitFor(() => {
    draw()
    return coverIn(ytm.debug.canvas.images)
  }, 5000, "the cover as an image")
  return () => pin({})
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

/** An element's rect from the frame's marks (FIDELITY's E1–E22). */
const markOf = (id: string) => ytm.debug.canvas.marks.get(id)

test("QA r3 visual H1: Tablet under 26 rows draws the 7×3 primary as the rounded image, its icon the biggest", async () => {
  await asGhostty(async () => {
    await playing()
    await home(81, 22)
    // The icons' masks are drawn off the frame the first time: a few frames.
    await waitFor(() => {
      draw()
      const e11 = markOf("E11")!
      return ytm.debug.canvas.images.some((im) => im.w === 7 && im.h === 3 && im.y === e11.y)
    }, 5000, "a 7×3 image primary on the transport row")
  })
  // Without images: a rounded box, the bars on its middle row (no inset glyph box).
  await home(81, 22)
  draw()
  const e11 = markOf("E11")!
  const rows = app.screen().slice(e11.y, e11.y + 3)
  assert.match(rows[1] ?? "", /█ █/, rows.join("\n"))
  assert.match(rows[0] ?? "", /╭─+╮/, rows.join("\n"))
})

test("QA r3 (Amber worker) / visual H1: at 80×20 and 81×22 the transport stays above Tablet's bottom nav", async () => {
  await playing()
  for (const ghostty of [false, true]) {
    const run = async () => {
      for (const [w, h] of [[80, 20], [81, 22], [90, 21]] as const) {
        await home(w, h)
        draw()
        const e11 = markOf("E11")
        assert.ok(e11, `${w}×${h}: a transport`)
        // The nav: its rule and 4 rows at the bottom of the shell.
        const navY = h - 6
        assert.ok(e11.y + e11.h <= navY, `${w}×${h}${ghostty ? " (images)" : ""}: the transport (rows ${e11.y}–${e11.y + e11.h - 1}) runs into the nav (row ${navY})\n${app.screen().join("\n")}`)
      }
    }
    if (ghostty) await asGhostty(run)
    else await run()
  }
})

test("QA r3 Now Playing H4 / review: Mobile keeps the big transport (framed primary) and shrinks the nav first; nothing overlaps", async () => {
  await playing()
  for (const [w, h, big] of [[56, 28, true], [56, 20, true], [56, 18, true], [56, 14, true], [79, 19, true], [40, 14, false], [30, 14, false]] as const) {
    await home(w, h)
    draw()
    const lines = app.screen()
    const e11 = markOf("E11")
    assert.ok(e11, `${w}×${h}: a transport\n${lines.join("\n")}`)
    // The big row (5 rows, the 10×4 primary) wherever the width holds it (≥ 40 columns inside).
    if (big) assert.equal(e11.h, 5, `${w}×${h}: the big transport\n${lines.join("\n")}`)
    // The nav: its labels or icons on rows of their own, under everything of the player's.
    const navTop = lines.findIndex((l, y) => y > e11.y && /Home|⌂/.test(l))
    assert.ok(navTop < 0 || navTop >= e11.y + e11.h, `${w}×${h}: the nav (row ${navTop}) over the transport\n${lines.join("\n")}`)
    const timeRow = lines.findIndex((l) => /\d:\d\d \/ \d:\d\d/.test(l))
    assert.ok(timeRow >= 0 && timeRow < e11.y, `${w}×${h}: the time above the transport\n${lines.join("\n")}`)
  }
})

test("QA r3 visual M4: Laptop's waveform is at most 4 rows", async () => {
  await playing()
  await home(128, 40)
  draw()
  const e8 = markOf("E8")
  assert.ok(e8, "a waveform")
  assert.ok(e8.h <= 4, `waveform ${e8.h} rows`)
})

test("QA r3 Now Playing M8: at 81×22 the agent's pick shows (◆ on the title when the tag doesn't fit)", async () => {
  await playing()
  for (const [w, h] of [[81, 22], [96, 30]] as const) {
    await home(w, h)
    // Set right before the frame: the daemon's 1 Hz state replaces `remote` between awaits.
    pin({ dj: true, track: { ...ytm.state.remote.track!, by: "agent", reason: "more like this" } })
    draw()
    assert.match(screen(), /◆/, `${w}×${h}\n${screen()}`)
  }
  pin({})
})

test("QA r3 Now Playing M10: at 250×80 the extra width goes to Now Playing until its cover is 40×20", async () => {
  await playing()
  await home(250, 80)
  draw()
  const e5 = markOf("E5")
  assert.deepEqual(e5 && [e5.w, e5.h], [40, 20])
  await home(160, 48)
  draw()
  const small = markOf("E5")!
  assert.ok(small.w < 40, "160×48 keeps its cover")
})

test("QA r3 first run M3: signed out, the sidebar shows the `! Not signed in` badge, and a click signs in", async () => {
  await home()
  pin({ tier: "signed-out", demo: false })
  try {
    draw()
    const at = find("! Not signed in")
    assert.ok(at, screen())
    assert.ok(at.x < 30, "in the sidebar")
    assert.equal(fgAt(at.x, at.y), ytm.debug.tokens().warn)
    assert.ok(ytm.debug.canvas.hits.some((h) => h.y <= at.y && at.y < h.y + h.h && h.x <= at.x && at.x < h.x + h.w), "clickable")
  } finally {
    pin({})
  }
})

test("QA r3 first run M5: the first run at 81×22 lists songs to pick under its prompt", async () => {
  await home(81, 22)
  const queue = ytm.state.queue
  // A first run: nothing playing, nothing queued, the search open on Home's first shelf.
  pin({ track: null, index: -1 })
  ytm.state.queue = []
  ytm.state.view = "search"
  ytm.state.search = { ...ytm.state.search, submitted: "", value: "", focused: true }
  ytm.state.focus = "search"
  try {
    draw()
    const lines = app.screen()
    const pick = lines.findIndex((l) => l.includes("Pick one"))
    assert.ok(pick >= 0, lines.join("\n"))
    const songs = (ytm.state.home.sections.find((sec) => sec.items.some((e) => e.kind === "song"))?.items ?? []).filter((e) => e.kind === "song").slice(0, 2)
    assert.equal(songs.length, 2, "the offline Home has a shelf of songs")
    for (const sg of songs) assert.ok(lines.some((l) => l.includes(sg.title.slice(0, 12))), `“${sg.title}” on screen\n${lines.join("\n")}`)
  } finally {
    pin({})
    ytm.state.queue = queue
    ytm.state.view = "home"
    ytm.state.search.focused = false
  }
})

test("QA r3 visual M2: the buttons' Normal outline is ≥ 3:1 on the panel in every theme", async () => {
  const { ACCENT_PRESETS, BG_PRESETS, contrast, derive } = await import("../src/ui/tokens.ts")
  for (const b of BG_PRESETS) {
    for (const a of ACCENT_PRESETS) {
      const tk = derive(b.hex, a.hex)
      assert.ok(contrast(tk.control, tk.panel) >= 3, `${a.id} on ${b.id}: ${contrast(tk.control, tk.panel).toFixed(2)}`)
    }
  }
})

/** The account's playlists as the daemon has them (the demo library, in memory). */
const playlists = async () => (await daemon.call("library")) as { id: string; name: string; count: string }[]

test("QA r3 flows H1: + New playlist asks for a name, creates it empty, and U deletes it", async () => {
  await playing()
  await home()
  const before = (await playlists()).length
  // The sidebar's + New playlist (the rail's + does the same).
  const plus = app.find("New playlist")
  assert.ok(plus, "the sidebar item")
  app.click(plus.x, plus.y)
  await tick()
  assert.equal(ytm.state.overlay?.kind, "prompt", "a name first, nothing created on the click")
  assert.equal((await playlists()).length, before)
  assert.match(screen(), /New playlist/)
  app.type("Road trip")
  app.press("enter")
  await waitFor(async () => (await playlists()).some((p) => p.name === "Road trip"), 5000, "Road trip created")
  const made = (await playlists()).find((p) => p.name === "Road trip")!
  assert.match(made.count, /^0\b/, `created empty, not with the playing song: ${made.count}`)
  await waitFor(() => /Playlist created: Road trip · U undoes/.test(ytm.state.toast?.text ?? ""), 3000, "the toast says U undoes")
  app.press("U")
  await waitFor(async () => !(await playlists()).some((p) => p.name === "Road trip"), 5000, "U deleted it")
  await waitFor(() => /Playlist deleted: Road trip/.test(ytm.state.toast?.text ?? ""), 3000, "the toast")
  // Esc cancels; an empty name is the placeholder, in the UI's language.
  app.click(plus.x, plus.y)
  await tick()
  app.press("escape")
  await tick()
  assert.equal(ytm.state.overlay, null)
  app.click(plus.x, plus.y)
  await tick()
  app.press("enter")
  await waitFor(async () => (await playlists()).length === before + 1, 5000, "the default-named playlist")
  assert.ok((await playlists()).some((p) => p.name === "New playlist"), "named in English (the UI's language), not “Nueva playlist”")
  app.press("U")
  await waitFor(async () => (await playlists()).length === before, 5000, "deleted again")
})

test("QA r3 flows H1: `ytm playlist create` names it in the UI's language", () => {
  const r = cli(["playlist", "create", "--user-asked"])
  assert.equal(r.code, 0, r.stderr)
  assert.match(r.stdout, /Created "New playlist"/)
})

test("QA r3 flows H2: P adds the playing song, or the selected song row's, through the + picker", async () => {
  await playing()
  await home()
  await waitFor(() => {
    draw()
    return ytm.state.library.playlists.some((p) => p.id !== "VLLM")
  }, 5000, "your playlists loaded")
  const target = ytm.state.library.playlists.find((p) => p.id !== "VLLM")!
  // On the player: the picker, titled Add to playlist, your playlists in it.
  app.press("P")
  await tick()
  const menu = ytm.state.overlay
  assert.ok(menu?.kind === "menu" && menu.title === "Add to playlist", JSON.stringify(menu && { kind: menu.kind }))
  assert.ok(menu.items.some((it) => it.label === target.name))
  app.press("escape")
  // On a queue row: that row's song.
  app.press("tab")
  await tick()
  assert.equal(ytm.state.focus, "list")
  app.press("down")
  app.press("down")
  await tick()
  // The selected row's song (the queue's rows start at the playing one).
  const row = ytm.state.queue[Math.max(0, ytm.state.remote.index) + ytm.state.lists.queue!.cursor]!
  assert.notEqual(row.id, ytm.state.remote.track!.id, "a row other than the playing song")
  app.press("P")
  await tick()
  const picker = ytm.state.overlay
  assert.ok(picker?.kind === "menu" && picker.title === "Add to playlist", "P on a row: the picker (it typed into the search)")
  assert.notEqual(ytm.state.view, "search")
  const i = picker.items.findIndex((it) => it.label === target.name)
  picker.selected = i
  app.press("enter")
  await waitFor(async () => {
    const v = (await daemon.call("playlist", { id: target.id, kind: "playlist" })) as { tracks: { id: string }[] }
    return v.tracks.some((t) => t.id === row.id)
  }, 5000, `${row.title} added to ${target.name}`)
  // The song menu's item is enabled and opens the same picker.
  ytm.state.focus = "player"
  app.press("shift+f10")
  await tick()
  const songMenu = ytm.state.overlay
  assert.ok(songMenu?.kind === "menu")
  const add = songMenu.items.find((it) => it.label === "Add to playlist")
  assert.ok(add && !add.disabled, "Add to playlist (P) is usable")
  app.press("escape")
  await tick()
})

test("QA r3 Now Playing H1: a round starts at the playhead: earlier onsets never become notes (nor misses)", async () => {
  const { ArcadeGame } = await import("../src/arcade/game.ts")
  // Onsets every half second from 2 s; Arcade opened at 7.3 s.
  const onsets = Array.from({ length: 30 }, (_, i) => ({ t: 2 + i * 0.5, band: i % 4, s: 2 }))
  const game = new ArcadeGame({ difficulty: "normal", startAt: 7.3 + 0.25 })
  game.addOnsets(onsets)
  assert.ok(game.notes.every((n) => n.t >= 7.55), "no note before the playhead")
  game.update(7.6)
  assert.equal(game.miss, 0, "nothing counted as missed on opening")
  // Every later note hit on time: an S.
  for (const n of game.notes) game.press(n.lane, n.t)
  game.update(100)
  assert.equal(game.results().grade, "S")
})

test("QA r3 Now Playing H1: Arcade opened mid-song, or a difficulty switch, starts at the playhead", async () => {
  await playing()
  await home()
  await daemon.call("seek", { seconds: 20 })
  await waitFor(() => ytm.state.remote.position >= 19, 5000, "at 0:20")
  await ytm.run("arcade")
  await tick()
  const a = ytm.debug.arcade()!
  assert.ok(a.game.startAt >= 19.5 && a.game.startAt <= 22, `starts at ${a.game.startAt}`)
  app.press("3")
  await tick()
  const b = ytm.debug.arcade()!
  assert.notEqual(b.game, a.game, "a new round")
  assert.ok(b.game.startAt >= 19.5, `the new difficulty's round starts at ${b.game.startAt}, not the song's start`)
  app.press("escape")
  await tick()
  assert.equal(ytm.debug.arcade(), null)
})

test("QA r3 Now Playing M4: Arcade's notes spread over the four lanes (≥ 10 % each, three mixes, every difficulty)", async () => {
  const { chartOf } = await import("../src/arcade/chart.ts")
  const { ArcadeGame } = await import("../src/arcade/game.ts")
  const { render, SONGS } = await import("./arcade-songs.ts")
  for (const spec of SONGS) {
    const onsets = chartOf(render(spec))
    for (const d of ["easy", "normal", "hard"] as const) {
      const g = new ArcadeGame({ difficulty: d })
      g.addOnsets(onsets)
      const n = [0, 0, 0, 0]
      for (const note of g.notes) n[note.lane]!++
      assert.ok(g.notes.length >= spec.seconds, `${spec.name} ${d}: ${g.notes.length} notes`)
      for (let l = 0; l < 4; l++) assert.ok(n[l]! / g.notes.length >= 0.1, `${spec.name} ${d}: lane ${l} has ${n[l]} of ${g.notes.length} (${n.join("/")})`)
    }
  }
})

test("QA r3 Now Playing M5: Arcade on Mobile shows its HUD (score, combo, accuracy, difficulty, Esc) above the lanes", async () => {
  await playing()
  await home(56, 28)
  await ytm.run("arcade")
  await tick()
  draw()
  const lines = app.screen()
  const hud = lines.findIndex((l) => /\d{7} · \d+/.test(l))
  assert.ok(hud >= 0, lines.join("\n"))
  assert.match(lines[hud]!, /%.*(Easy|Normal|Hard).*Esc quits/)
  app.press("escape")
  await tick()
})

test("QA r3 Now Playing M7: a player opened while the music is paused shows the song's loudness, not a flat line", async () => {
  await playing()
  // Six seconds of the song decoded (from its start), then paused.
  await daemon.call("seek", { seconds: 0 })
  await waitFor(() => ytm.state.remote.position > 0 && ytm.state.remote.position < 2, 5000, "back at the start")
  await waitFor(() => ytm.state.remote.position > 6, 15_000, "6 s in")
  await daemon.call("pause")
  await waitFor(() => ytm.state.remote.paused, 5000, "paused")
  const fresh = createYtm({ onQuit: () => undefined })
  const app2 = createTestApp({ ...fresh.options, columns: 160, rows: 48 })
  try {
    await waitFor(() => {
      app2.advance(16)
      return fresh.state.connected && fresh.state.remote.paused && ((fresh.debug as { loudness?: () => number }).loudness?.() ?? 0) > 10
    }, 5000, "the waveform's history seeded while paused")
  } finally {
    fresh.dispose()
    await daemon.call("resume")
  }
})

test("QA r3 motion M5: on pause Ondas releases over 400 ms (it froze at full height)", async () => {
  await playing()
  await home()
  await ytm.run("viz", { mode: "waves" })
  if (ytm.state.remote.paused) await daemon.call("resume")
  // Playing a moment: the ribbons up.
  const started = Date.now()
  while (Date.now() - started < 1500) {
    await sleep(16)
    app.advance(16)
  }
  const waves = () => (ytm.debug as { waves?: () => number[] }).waves?.() ?? [1]
  const up = Math.max(...waves())
  assert.ok(up > 0.05, `ribbons up while playing: ${up}`)
  await daemon.call("pause")
  await waitFor(() => ytm.state.remote.paused, 5000, "paused")
  const t0 = Date.now()
  while (Date.now() - t0 < 600) {
    await sleep(16)
    app.advance(16)
  }
  const down = Math.max(...waves())
  assert.ok(down < up * 0.1, `released: ${up.toFixed(3)} → ${down.toFixed(3)}`)
  await daemon.call("resume")
  await ytm.run("viz", { mode: "terrain" })
})

test("QA r3 motion M6: Ondas draws three separate ribbons, not one dotted block", async () => {
  const { Canvas } = await import("../src/ui/canvas.ts")
  const { WavesMotion, wavesRibbons } = await import("../src/ui/components/viz.ts")
  const { derive, MIDNIGHT, NEON } = await import("../src/ui/tokens.ts")
  for (const [W, H] of [[80, 20], [150, 9], [246, 60]] as const) {
    const cv = new Canvas()
    cv.begin(W, H)
    const m = new WavesMotion()
    // Loud in every band, on the beat: the ribbons at their widest.
    for (let i = 0; i < 60; i++) m.step(new Float32Array(48).fill(0.9), 0.6, 0.033)
    wavesRibbons({ cv, tk: derive(MIDNIGHT, NEON), icons: "unicode", now: 0 }, { x: 0, y: 0, w: W, h: H }, { motion: m })
    const ink = Array.from({ length: H }, (_, y) => {
      let n = 0
      for (let x = 0; x < W; x++) if (cv.ch[y * W + x]! > 0x2800 && cv.ch[y * W + x]! <= 0x28ff) n++
      return n / W
    })
    // Two empty bands (a row with at most a stray dot) with ink above and below each: three ribbons.
    const empty = (v: number) => v <= 0.02
    let valleys = 0
    for (let y = 1; y < H - 1; y++) if (empty(ink[y]!) && !empty(ink[y - 1]!) && ink.slice(0, y).some((v) => v > 0.05) && ink.slice(y + 1).some((v) => v > 0.05)) valleys++
    assert.ok(valleys >= 2, `${W}×${H}: ${valleys} gaps between ribbons (ink by row: ${ink.map((v) => v.toFixed(2)).join(" ")})`)
    // Tall panels: lines and a short glow, not a filled field (a short one is mostly its 3 lines).
    const fill = ink.reduce((a, v) => a + v, 0) / H
    if (H >= 20) assert.ok(fill < 0.33, `${W}×${H}: ${(fill * 100).toFixed(0)} % of the panel inked`)
  }
})

test("QA r3 motion M7: visualizer tabs that don't fit are marked ‹ / ›, and an arrow shows the next hidden one", async () => {
  await playing()
  await home(160, 48)
  const names = ["Visualizer", "Spectrum", "Waves", "Oscilloscope", "Mirror", "Radial", "Spectrogram", "Sun"]
  for (const mode of ["terrain", "waves", "spectrogram", "sun"]) {
    await ytm.run("viz", { mode })
    draw()
    const row = app.screen().find((l) => l.includes(names[ytm.state.viz]!) && names.filter((n) => l.includes(n)).length >= 2)!
    assert.ok(row, mode)
    const shown = names.filter((n) => row.includes(n))
    const hiddenLeft = names.indexOf(shown[0]!) > 0
    const hiddenRight = names.indexOf(shown.at(-1)!) < names.length - 1
    assert.equal(row.includes("‹"), hiddenLeft, `${mode}: ‹ for the hidden ones on the left: ${row}`)
    assert.equal(row.includes("›"), hiddenRight, `${mode}: › for the hidden ones on the right: ${row}`)
    if (hiddenRight) {
      const y = app.screen().indexOf(row)
      const x = [...row].lastIndexOf("›")
      app.click(x, y)
      await tick()
      assert.equal(ytm.state.viz, names.indexOf(shown.at(-1)!) + 1, `› picks the next hidden tab: ${row}`)
    }
  }
  await ytm.run("viz", { mode: "terrain" })
})

test("QA r3 motion M8: every visualizer draws in ≤ 1.3 ms (p95) at 250×80 (§10); the terrain image in ≤ 3 ms", async () => {
  const { Canvas } = await import("../src/ui/canvas.ts")
  const V = await import("../src/ui/components/viz.ts")
  const { Surfaces } = await import("../src/ui/surface.ts")
  const { derive, MIDNIGHT, NEON } = await import("../src/ui/tokens.ts")
  const W = 250
  const H = 80
  const r = { x: 1, y: 1, w: W - 2, h: H - 3 }
  const tk = derive(MIDNIGHT, NEON)
  let clock = 0
  // Music-like inputs, moving every frame (a fixed clock: the same frames every run).
  const bands = () => Float32Array.from({ length: 48 }, (_, i) => 0.3 + 0.5 * Math.abs(Math.sin(i * 0.3 + clock / 300)))
  const wave = () => Float32Array.from({ length: 500 }, (_, i) => Math.sin(i * 0.1 + clock / 50) * 0.7)
  type Draw = (ctx: Parameters<typeof V.terrain>[0]) => void
  // Each mode makes its own motion: every run below draws the same frames from the same state.
  const modes: [string, () => Draw][] = [
    ["terrain", () => { const m = new V.TerrainMotion(); return (ctx) => (m.step(bands(), 0.5, 0.033), V.terrain(ctx, r, { motion: m })) }],
    ["spectrum", () => (ctx) => V.spectrum(ctx, r, { bands: bands(), peaks: bands() })],
    ["waves", () => { const m = new V.WavesMotion(); return (ctx) => (m.step(bands(), 0.3, 0.016), V.wavesRibbons(ctx, r, { motion: m })) }],
    ["scope", () => { const m = new V.ScopeMotion(); return (ctx) => (m.step(wave(), 0.016), V.scope(ctx, r, { motion: m, beat: 0.3 })) }],
    ["mirror", () => (ctx) => V.mirrorBars(ctx, r, { bands: bands() })],
    ["radial", () => (ctx) => V.radial(ctx, r, { bands: bands(), beat: 0.3, energy: 0.5 })],
    ["spectrogram", () => { const m = new V.SpectrogramMotion(); return (ctx) => (m.step(bands(), 0.016, H * 2), V.spectrogram(ctx, r, { motion: m })) }],
    ["sun", () => { const m = new V.SunMotion(); return (ctx) => (m.step(bands(), 0.5, 0.3, 0.016), V.synthSun(ctx, r, { motion: m })) }],
  ]
  /**
   * p95 over 120 frames of each frame's best time in 5 runs of the same frames: another process
   * stretches a frame's clock time only when it lands on that frame in all 5 (the best run's p95
   * read 1.31 and 1.41 ms under 16 busy processes).
   */
  const realNow = performance.now.bind(performance)
  const p95 = (make: () => Draw, kitty: boolean) => {
    const best: number[] = []
    for (let run = 0; run < 5; run++) {
      // A run of its own: nothing cached from the run before.
      const cv = new Canvas()
      const surfaces = new Surfaces(() => undefined)
      const draw = make()
      clock = 0
      for (let i = 0; i < 140; i++) {
        clock += 16
        cv.begin(W, H)
        const ctx = { cv, tk, icons: "unicode" as const, now: clock, ...(kitty ? { surface: (key: string, c: number, rows: number) => surfaces.get(key, c, rows, { w: 10, h: 20 }) } : {}) }
        const t0 = realNow()
        draw(ctx)
        const ms = realNow() - t0
        if (i >= 20) best[i - 20] = Math.min(best[i - 20] ?? Infinity, ms)
        surfaces.frame()
      }
    }
    best.sort((a, b) => a - b)
    return best[Math.floor(best.length * 0.95)]!
  }
  const got: string[] = []
  for (const [name, draw] of modes) {
    const ms = p95(draw, false)
    got.push(`${name} ${ms.toFixed(2)}`)
    assert.ok(ms <= 1.3, `${name}: p95 ${ms.toFixed(2)} ms at 250×80 (§10: ≤ 1.3)`)
  }
  // Kitty: the terrain as an image (the gate lets every call render: 34 ms between them).
  let skew = 0
  performance.now = () => realNow() + skew
  try {
    const ms = p95(() => {
      const draw = modes[0]![1]()
      return (ctx) => {
        skew += 34
        draw(ctx)
      }
    }, true)
    got.push(`terrain image ${ms.toFixed(2)}`)
    assert.ok(ms <= 3, `terrain image: p95 ${ms.toFixed(2)} ms`)
  } finally {
    performance.now = realNow
  }
  console.log(`250×80 draw p95 (ms): ${got.join(" · ")}`)
})

test("QA r3 lows: panel toasts agree in gender (ES), one-song counts are singular, the undo toast has one glyph", async () => {
  // Spanish: Cola, Barra lateral, Barra de teclas are feminine.
  assert.equal(es["toast.hidden.queue"], "Cola oculta")
  assert.equal(es["toast.hidden.sidebar"], "Barra lateral oculta")
  assert.equal(es["toast.hidden.hints"], "Barra de teclas oculta")
  assert.equal(es["toast.hidden.visualizer"], "Visualizador oculto")
  await playing()
  await home()
  ytm.state.library.playlists = [{ id: "VLPLone", name: "One", count: "1 songs", thumb: "" }, ...ytm.state.library.playlists.filter((p) => p.id !== "VLPLone")]
  ytm.state.view = "playlists"
  draw()
  assert.match(screen(), /One\s.*1 song\b/)
  assert.ok(!/1 songs/.test(screen()))
  ytm.state.view = "home"
  // An undo: one glyph.
  await daemon.call("queue.add", { query: "awake" })
  await waitFor(() => ytm.state.queue.some((q) => q.title === "Awake"), 3000, "Awake queued")
  await ytm.run("queue.undo")
  await waitFor(() => /restored|Nothing/.test(ytm.state.toast?.text ?? ""), 3000, "the undo toast")
  assert.ok(!(ytm.state.toast?.text ?? "").includes("↶"), ytm.state.toast?.text)
})

test("QA r3 review: the name prompt is a menu-style modal: dimmed backdrop, framed title, a field box with a caret, keycaps", async () => {
  await playing()
  for (const [w, h] of [[160, 48], [56, 28], [81, 22]] as const) {
    await home(w, h)
    draw()
    const before = find("ytm")!
    const fgBefore = fgAt(before.x, before.y)
    await ytm.run("playlist.new")
    app.type("Road")
    draw()
    const lines = app.screen()
    const title = lines.findIndex((l) => l.includes("Road▏")) - 3
    assert.ok(title >= 0 && lines[title]!.includes("New playlist"), `${w}×${h}: the title in the frame\n${lines.join("\n")}`)
    // The field box under the title, the typed text and the caret inside it, the keycaps under it.
    assert.match(lines[title + 2]!, /╭─+╮/, `${w}×${h}: the field's box\n${lines.join("\n")}`)
    assert.match(lines[title + 3]!, /│ Road▏\s+│/, `${w}×${h}: the field\n${lines.join("\n")}`)
    assert.match(lines[title + 6] ?? "", /Enter.*creates.*Esc.*cancels/, `${w}×${h}: the keys\n${lines.join("\n")}`)
    // The keycaps are keycaps (their own fill), not plain text.
    const kx = [...lines[title + 6]!].indexOf("E", [...lines[title + 6]!].join("").indexOf("Enter"))
    assert.notEqual(ytm.debug.canvas.bg[(title + 6) * ytm.debug.canvas.cols + kx], ytm.debug.tokens().panel, "Enter on a keycap's fill")
    // Behind it the screen dims.
    assert.notEqual(fgAt(before.x, before.y), fgBefore, `${w}×${h}: the status bar dimmed`)
    app.press("escape")
    await tick()
  }
})

test("QA r3 review: behind a modal the images show as dimmed copies, never dropped", async () => {
  await asGhostty(async () => {
    await home()
    const restore = await withCover()
    const cover = coverOf(ytm.debug.canvas.images)!
    await ytm.run("playlist.new")
    draw()
    const now = ytm.debug.canvas.images.find((im) => im.x === cover.x && im.y === cover.y && im.w === cover.w && im.h === cover.h)
    const was = (cover as typeof now)!
    assert.ok(now, "the cover still placed")
    assert.notEqual(now.image.id, was.image.id, "a dimmed copy")
    // Darker: its pixels' mean below the original's.
    const mean = (px: Uint8Array) => px.reduce((a, v, i) => (i % 4 === 3 ? a : a + v), 0) / px.length
    assert.ok(mean(now.image.pixels as Uint8Array) < mean(was.image.pixels as Uint8Array) * 0.7)
    app.press("escape")
    restore()
  })
})

test("QA r3 review: Arcade at 160×48: the HUD centered, the score in 3-row digits, a multiplier badge, the song column level with it; judgements centered in their lane", async () => {
  await playing()
  await home(160, 48)
  await ytm.run("arcade")
  await tick()
  draw()
  const lines = app.screen()
  const scoreRow = lines.findIndex((l) => l.includes("Score"))
  assert.ok(scoreRow >= 0, lines.join("\n"))
  // Centered: about as many rows above the HUD as under it (within the field).
  const fieldTop = 3
  const fieldBottom = 48 - 6
  const hudMid = scoreRow + 6
  assert.ok(Math.abs(hudMid - (fieldTop + fieldBottom) / 2) <= 3, `HUD at row ${scoreRow}`)
  // 3-row digits under "Score" (odd/tasks/arcade-digits.md): "0000000" in half blocks.
  const hx = lines[scoreRow]!.indexOf("Score")
  for (let j = 0; j < 3; j++) assert.equal(lines[scoreRow + 1 + j]!.slice(hx, hx + 27), Array(7).fill(["█▀█", "█ █", "█▄█"][j]).join(" "))
  // The multiplier as a badge beside the combo, on the digits' middle row.
  const comboRow = lines.findIndex((l) => l.includes("Combo"))
  assert.equal(comboRow, scoreRow + 5)
  assert.match(lines[comboRow + 2]!, /▐ ×\d+ ▌/)
  // The song, level with the HUD, then the difficulties and the keys as keycaps.
  assert.ok(lines[scoreRow]!.includes("Get Lucky"), `the song's title on the HUD's first row: ${lines[scoreRow]}`)
  assert.ok(lines.slice(scoreRow, scoreRow + 10).some((l) => /1 Easy.*2 Normal.*3 Hard/.test(l)))
  assert.ok(lines.slice(scoreRow, scoreRow + 12).some((l) => /▐?Esc▌? leave.*Space▌? pause/.test(l) || /Esc.*leave.*Space.*pause/.test(l)))
  app.press("escape")
  await tick()
  // A judgement word in the middle of its lane (an even inside: equal room each side).
  const { arcadeArea } = await import("../src/ui/components/arcade.ts")
  const { ArcadeGame } = await import("../src/arcade/game.ts")
  const { Canvas } = await import("../src/ui/canvas.ts")
  const cv = new Canvas()
  cv.begin(156, 44)
  const game = new ArcadeGame({ difficulty: "normal" })
  arcadeArea({ cv, tk: ytm.debug.tokens(), icons: "unicode", now: 0 }, { x: 0, y: 0, w: 156, h: 44 }, { game, now: 1, difficulty: "normal", keys: ["D", "F", "J", "K"], flashes: [{ lane: 0, grade: "perfect", at: 1000 }], pressed: [], clock: 1100, title: "Song", artists: "Artist", state: "play", results: null, record: false })
  const rows = Array.from({ length: 44 }, (_, y) => Array.from({ length: 156 }, (_, x) => (cv.ch[y * 156 + x]! > 0 ? String.fromCodePoint(cv.ch[y * 156 + x]!) : " ")).join(""))
  const wy = rows.findIndex((l) => l.includes("Perfect"))
  assert.ok(wy >= 0)
  const wx = rows[wy]!.indexOf("Perfect")
  // The lane's edges: the box glyphs on that row left and right of the word.
  const left = rows[wy]!.lastIndexOf("│", wx)
  const right = rows[wy]!.indexOf("│", wx)
  const before = wx - left - 1
  const after = right - (wx + "Perfect".length)
  assert.ok(Math.abs(before - after) <= 1, `centered in its lane: ${before} | ${after}`)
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
