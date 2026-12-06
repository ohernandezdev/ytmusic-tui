/**
 * The system clipboard, best effort: wl-copy / wl-paste on Wayland, xclip on X11. The TUI also
 * copies through the terminal (OSC 52), which works over SSH.
 */
import { spawn, spawnSync } from "node:child_process"

const wayland = () => !!process.env.WAYLAND_DISPLAY
const x11 = () => !!process.env.DISPLAY

export function copyToSystem(text: string): void {
  const cmd = wayland() ? ["wl-copy", []] : x11() ? ["xclip", ["-selection", "clipboard"]] : null
  if (!cmd) return
  try {
    const p = spawn(cmd[0] as string, cmd[1] as string[], { stdio: ["pipe", "ignore", "ignore"] })
    p.on("error", () => undefined)
    p.stdin.on("error", () => undefined)
    p.stdin.end(text)
    p.unref()
  } catch {
    // No clipboard tool: OSC 52 is all there is.
  }
}

/** The clipboard's text, or "" (no tool, nothing there, or slower than 300 ms). */
export function readClipboard(): string {
  const tries: [string, string[]][] = []
  if (wayland()) tries.push(["wl-paste", ["--no-newline"]])
  if (x11()) tries.push(["xclip", ["-selection", "clipboard", "-o"]])
  for (const [cmd, args] of tries) {
    try {
      const r = spawnSync(cmd, args, { encoding: "utf8", timeout: 300 })
      if (r.status === 0 && r.stdout) return r.stdout.slice(0, 2000)
    } catch {
      // Try the next one.
    }
  }
  return ""
}

/** What a YouTube / YT Music link plays: a video, a playlist or an album. */
export function parseLink(text: string): { videoId: string } | { playlistId: string } | null {
  const s = text.trim()
  let url: URL
  try {
    url = new URL(s)
  } catch {
    return null
  }
  if (!/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(url.hostname)) return null
  const v = url.searchParams.get("v")
  if (v && /^[\w-]{11}$/.test(v)) return { videoId: v }
  if (url.hostname.endsWith("youtu.be")) {
    const id = url.pathname.slice(1)
    if (/^[\w-]{11}$/.test(id)) return { videoId: id }
  }
  const list = url.searchParams.get("list")
  if (list) return { playlistId: list }
  const browse = url.pathname.match(/^\/browse\/(MPRE[\w-]+)/)
  if (browse) return { playlistId: browse[1]! }
  return null
}
