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
  /** The terminal: Ghostty (kitty graphics), or xterm as a VT340 (sixel). */
  terminal?: "ghostty" | "xterm"
}

/** One capture: Xvfb + Ghostty at `cols`×`rows` cells, cropped to the window. */
export async function ghosttyShot(o: GhosttyShot): Promise<void> {
  // The first display number nobody uses (no socket, no lock).
  let display = o.display ?? 90
  while (existsSync(`/tmp/.X11-unix/X${display}`) || existsSync(`/tmp/.X${display}-lock`)) display++
  const conf = mkdtempSync(join(tmpdir(), "ytm-ghostty-"))
  writeFileSync(
    join(conf, "config"),
    [`font-size = ${o.fontSize ?? 12}`, "window-decoration = false", `window-width = ${o.cols}`, `window-height = ${o.rows}`, "background = #070b09", "foreground = #e5f4e9", "window-padding-x = 0", "window-padding-y = 0", "confirm-close-surface = false", "resize-overlay = never"].join("\n") + "\n",
  )
  const procs: ChildProcess[] = []
  try {
    const xvfb = spawn("Xvfb", [`:${display}`, "-screen", "0", "2560x1600x24", "-nolisten", "tcp", "-nocursor"], { stdio: "ignore" })
    procs.push(xvfb)
    await sleep(800)
    const xterm = ["-ti", "vt340", "-geometry", `${o.cols}x${o.rows}+0+0`, "-fa", "DejaVu Sans Mono", "-fs", String(o.fontSize ?? 11), "-bg", "#070b09", "-fg", "#e5f4e9", "-b", "0", "-xrm", "XTerm*numColorRegisters: 256", "-xrm", "XTerm*allowWindowOps: true", "-e", ...o.cmd]
    const ghostty = spawn(o.terminal === "xterm" ? "xterm" : "ghostty", o.terminal === "xterm" ? xterm : ["--config-default-files=false", `--config-file=${join(conf, "config")}`, "-e", ...o.cmd], {
      env: { ...process.env, ...o.env, DISPLAY: `:${display}`, WAYLAND_DISPLAY: "", XDG_CONFIG_HOME: conf, LIBGL_ALWAYS_SOFTWARE: "1", GDK_BACKEND: "x11" },
      stdio: "ignore",
    })
    procs.push(ghostty)
    await sleep(o.waitMs ?? 6000)
    await o.before?.()
    if (o.before) await sleep(1500)
    const raw = join(conf, "raw.png")
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "x11grab", "-video_size", "2560x1600", "-i", `:${display}`, "-frames:v", "1", raw])
    // Crop to the window: the bounding box of what isn't the root window's black (cropdetect
    // reports on stderr; its last line covers the whole frame).
    const detect = spawnSync("ffmpeg", ["-loglevel", "info", "-i", raw, "-vf", "cropdetect=limit=4:round=2:reset=0:skip=0", "-f", "null", "-"], { encoding: "utf8" })
    const crop = [...String(detect.stderr).matchAll(/crop=(\d+:\d+:\d+:\d+)/g)].at(-1)?.[1] ?? ""
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", raw, ...(crop ? ["-vf", `crop=${crop}`] : []), o.out])
  } finally {
    // Ghostty first, then Xvfb with SIGTERM (it removes its socket and lock), SIGKILL if it hangs.
    for (const p of procs.reverse()) {
      try {
        p.kill("SIGTERM")
      } catch {
        // Gone.
      }
      await new Promise((r) => {
        const t = setTimeout(() => {
          p.kill("SIGKILL")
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
    }
    rmSync(conf, { recursive: true, force: true })
  }
}
