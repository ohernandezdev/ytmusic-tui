/**
 * Captures a command running in a real Ghostty window (headless: its own Xvfb display, software
 * GL), for screenshots the way the owner's terminal draws them (kitty images, box drawing,
 * sextants). Every Xvfb and Ghostty it starts is killed by PID.
 *
 *   const png = await ghosttyShot({ cmd: ["node", "dist/main.js"], cols: 160, rows: 48, env, out, waitMs })
 */
import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export interface GhosttyShot {
  cmd: string[]
  cols: number
  rows: number
  out: string
  env?: Record<string, string | undefined>
  /** How long to let the app draw before the capture. */
  waitMs?: number
  /** Runs while the app is up, before the capture (e.g. an RPC that opens a view). */
  before?: () => Promise<void>
  fontSize?: number
  /** An X display number nobody uses. */
  display?: number
  /** The terminal: Ghostty (kitty graphics), xterm as a VT340 (sixel), or Ptyxis (VTE). */
  terminal?: "ghostty" | "xterm" | "ptyxis"
  /** xterm's TERM (`-tn`): xterm (16 colors), xterm-256color. */
  termName?: string
  /**
   * Steps after `before`, each followed by a capture to `out` with `-<name>` before `.png`: the
   * window resized to `cols`×`rows` cells (as a user drags it) and/or an action run.
   */
  steps?: { name: string; cols?: number; rows?: number; run?: () => Promise<void> | void; waitMs?: number }[]
  /** Keys pressed in the window after `before` (xdotool key names: "Right", "End", "q"). */
  keys?: string[]
  /** Extra Ghostty config lines (`image-storage-limit = …`). */
  config?: string[]
  /** A screen recording after the first capture (a GIF's frames): `seconds` at `fps` into `out` (.mp4). */
  video?: { out: string; seconds: number; fps: number }
  /** Called after each capture (the first and every step's) with its file. */
  onCapture?: (png: string) => void
}

/** One capture: Xvfb + Ghostty at `cols`×`rows` cells, cropped to the window. */
export async function ghosttyShot(o: GhosttyShot): Promise<void> {
  // The first display number nobody uses (no socket, no lock).
  let display = o.display ?? 90
  while (existsSync(`/tmp/.X11-unix/X${display}`) || existsSync(`/tmp/.X${display}-lock`)) display++
  const conf = mkdtempSync(join(tmpdir(), "ytm-ghostty-"))
  writeFileSync(
    join(conf, "config"),
    [`font-size = ${o.fontSize ?? 12}`, "window-decoration = false", `window-width = ${o.cols}`, `window-height = ${o.rows}`, "background = #070b09", "foreground = #e5f4e9", "window-padding-x = 0", "window-padding-y = 0", "confirm-close-surface = false", "resize-overlay = never", ...(o.config ?? [])].join("\n") + "\n",
  )
  const procs: ChildProcess[] = []
  try {
    const xvfb = spawn("Xvfb", [`:${display}`, "-screen", "0", "2560x1600x24", "-nolisten", "tcp", "-nocursor"], { stdio: "ignore" })
    procs.push(xvfb)
    await sleep(800)
    const xterm = ["-ti", "vt340", ...(o.termName ? ["-tn", o.termName] : []), "-geometry", `${o.cols}x${o.rows}+0+0`, "-fa", "DejaVu Sans Mono", "-fs", String(o.fontSize ?? 11), "-bg", "#070b09", "-fg", "#e5f4e9", "-b", "0", "-xrm", "XTerm*numColorRegisters: 256", "-xrm", "XTerm*allowWindowOps: true", "-e", ...o.cmd]
    // Ptyxis: its own D-Bus session and dconf (in the temp config dir), a standalone instance,
    // never the owner's running one; the size and look set through its GSettings first.
    const ptyxis = [
      "--",
      "sh",
      "-c",
      [
        `gsettings set org.gnome.Ptyxis default-columns ${o.cols}`,
        `gsettings set org.gnome.Ptyxis default-rows ${o.rows}`,
        "gsettings set org.gnome.Ptyxis restore-session false",
        "gsettings set org.gnome.Ptyxis restore-window-size false",
        "gsettings set org.gnome.Ptyxis disable-padding true",
        ...(o.fontSize ? ["gsettings set org.gnome.Ptyxis use-system-font false", `gsettings set org.gnome.Ptyxis font-name 'Monospace ${o.fontSize}'`] : []),
        'exec ptyxis --standalone -- "$@"',
      ].join("; "),
      "sh",
      ...o.cmd,
    ]
    const [bin, args] = o.terminal === "xterm" ? ["xterm", xterm] : o.terminal === "ptyxis" ? ["dbus-run-session", ptyxis] : ["ghostty", ["--config-default-files=false", `--config-file=${join(conf, "config")}`, "-e", ...o.cmd]]
    const ghostty = spawn(bin, args, {
      env: { ...process.env, ...o.env, DISPLAY: `:${display}`, WAYLAND_DISPLAY: "", XDG_CONFIG_HOME: conf, LIBGL_ALWAYS_SOFTWARE: "1", GDK_BACKEND: "x11", ...(o.terminal === "ptyxis" ? { GSK_RENDERER: "cairo", DBUS_SESSION_BUS_ADDRESS: "" } : {}) },
      stdio: "ignore",
      detached: o.terminal === "ptyxis",
    })
    procs.push(ghostty)
    await sleep(o.waitMs ?? 6000)
    await o.before?.()
    if (o.before) await sleep(1500)
    if (o.keys?.length) {
      const xenv = { ...process.env, DISPLAY: `:${display}` }
      const id = spawnSync("xdotool", ["search", "--onlyvisible", "--class", o.terminal === "ptyxis" ? "ptyxis" : o.terminal === "xterm" ? "xterm" : "ghostty"], { encoding: "utf8", env: xenv }).stdout.trim().split("\n").at(-1)
      for (const k of o.keys) {
        spawnSync("xdotool", ["key", ...(id ? ["--window", id] : []), k], { env: xenv })
        await sleep(150)
      }
      await sleep(1000)
    }
    const raw = join(conf, "raw.png")
    const capture = (out: string) => {
      // -draw_mouse 0: no pointer in the shot (judging #3 saw the X cursor over the queue).
      execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "x11grab", "-draw_mouse", "0", "-video_size", "2560x1600", "-i", `:${display}`, "-frames:v", "1", raw])
      // Crop to the terminal's window: its geometry from the X server (no window manager, so it
      // sits at its own position). cropdetect cut dark rows off small windows; it stays the fallback.
      const crop = windowCrop(display) ?? cropDetect(raw)
      execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", raw, ...(crop ? ["-vf", `crop=${crop}`] : []), out])
      o.onCapture?.(out)
    }
    capture(o.out)
    if (o.video) {
      // Only the window, encoded as fast as possible: a heavy recorder starved the app it records.
      const [w, h, x, y] = (windowCrop(display) ?? "2560:1600:0:0").split(":").map(Number) as [number, number, number, number]
      const even = (n: number) => n - (n % 2)
      execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "x11grab", "-draw_mouse", "0", "-framerate", String(o.video.fps), "-video_size", `${even(w)}x${even(h)}`, "-i", `:${display}+${x},${y}`, "-t", String(o.video.seconds), "-c:v", "libx264", "-preset", "ultrafast", "-crf", "10", "-pix_fmt", "yuv444p", o.video.out])
    }
    let cur = [o.cols, o.rows]
    for (const step of o.steps ?? []) {
      if (step.cols && step.rows) {
        // The cell size from the window's current size and the shot's cols×rows.
        const win = windowCrop(display)?.split(":").map(Number)
        const [cw, ch] = win ? [win[0]! / cur[0]!, win[1]! / cur[1]!] : [10, 21]
        const id = spawnSync("xdotool", ["search", "--onlyvisible", "--class", "ghostty"], { encoding: "utf8", env: { ...process.env, DISPLAY: `:${display}` } }).stdout.trim().split("\n").at(-1)
        if (id) spawnSync("xdotool", ["windowsize", id, String(Math.round(step.cols * cw)), String(Math.round(step.rows * ch))], { env: { ...process.env, DISPLAY: `:${display}` } })
        cur = [step.cols, step.rows]
      }
      await step.run?.()
      await sleep(step.waitMs ?? 3000)
      capture(o.out.replace(/\.png$/, `-${step.name}.png`))
    }
  } finally {
    // Ghostty first, then Xvfb with SIGTERM (it removes its socket and lock), SIGKILL if it hangs.
    // A detached child (Ptyxis's D-Bus session) leads its own process group: signal the group.
    const signal = (p: ChildProcess, sig: NodeJS.Signals) => {
      try {
        if (p.spawnargs[0] === "dbus-run-session" && p.pid) process.kill(-p.pid, sig)
        else p.kill(sig)
      } catch {
        // Gone.
      }
    }
    for (const p of procs.reverse()) {
      signal(p, "SIGTERM")
      await new Promise((r) => {
        const t = setTimeout(() => {
          signal(p, "SIGKILL")
          r(null)
        }, 3000)
        p.once("exit", () => {
          clearTimeout(t)
          r(null)
        })
        if (p.exitCode !== null || p.signalCode !== null) {
          clearTimeout(t)
          r(null)
        }
      })
      if (p.spawnargs[0] === "dbus-run-session") signal(p, "SIGKILL")
    }
    rmSync(conf, { recursive: true, force: true })
  }
}

/** The largest mapped top-level window's `w:h:x:y` on the display, from xwininfo. */
function windowCrop(display: number): string | null {
  const r = spawnSync("xwininfo", ["-root", "-children", "-display", `:${display}`], { encoding: "utf8" })
  if (r.status !== 0) return null
  let best: [number, number, number, number] | null = null
  for (const id of String(r.stdout).matchAll(/^\s+(0x[0-9a-f]+)/gm)) {
    const info = spawnSync("xwininfo", ["-id", id[1]!, "-display", `:${display}`], { encoding: "utf8" }).stdout ?? ""
    if (!/Map State: IsViewable/.test(info)) continue
    const n = (k: string) => Number(new RegExp(`${k}:\\s+(-?\\d+)`).exec(info)?.[1] ?? NaN)
    const g: [number, number, number, number] = [n("Width"), n("Height"), n("Absolute upper-left X"), n("Absolute upper-left Y")]
    if (g.some(Number.isNaN) || g[0] < 50 || g[1] < 50) continue
    if (!best || g[0] * g[1] > best[0] * best[1]) best = g
  }
  return best ? `${best[0]}:${best[1]}:${Math.max(0, best[2])}:${Math.max(0, best[3])}` : null
}

/** The bounding box of what isn't the root window's black (cropdetect's last line covers it all). */
function cropDetect(raw: string): string {
  const detect = spawnSync("ffmpeg", ["-loglevel", "info", "-i", raw, "-vf", "cropdetect=limit=4:round=2:reset=0:skip=0", "-f", "null", "-"], { encoding: "utf8" })
  return [...String(detect.stderr).matchAll(/crop=(\d+:\d+:\d+:\d+)/g)].at(-1)?.[1] ?? ""
}
