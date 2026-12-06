/**
 * Keyboard media keys (play/pause, stop, next, previous), on every platform:
 * - Linux: the session bus routes them to MPRIS players: src/mpris.ts.
 * - macOS and Windows: mpv takes them itself (`--input-media-keys`, on by default: macOS's
 *   MPRemoteCommandCenter, Windows' SMTC) and turns them into its PLAYPAUSE, NEXT… keys. The daemon
 *   binds those keys to `script-message ytm-key <action>` over mpv's IPC and acts on the message,
 *   so a key does what the player's own button does (the queue, not mpv's playlist).
 * Either way the key acts as the user (docs/PLATFORMS.md §6).
 */

/** mpv's media key names → ytm's action. */
export const MEDIA_KEYS: Record<string, string> = {
  PLAYPAUSE: "playpause",
  PLAY: "play",
  PLAYONLY: "play",
  PAUSE: "pause",
  PAUSEONLY: "pause",
  STOP: "stop",
  NEXT: "next",
  PREV: "prev",
  FORWARD: "forward",
  REWIND: "rewind",
}

export const KEY_MESSAGE = "ytm-key"

/** The mpv IPC commands that bind (or, off, swallow) the media keys. */
export function keyBindings(on: boolean): string[][] {
  return Object.entries(MEDIA_KEYS).map(([key, action]) => ["keybind", key, on ? `script-message ${KEY_MESSAGE} ${action}` : "ignore"])
}

/** The daemon call for a media key action: [method, params]. Stop is handled by the caller. */
export function callOf(action: string): [string, Record<string, unknown>] | null {
  switch (action) {
    case "playpause":
      return ["toggle", {}]
    case "play":
      return ["resume", {}]
    case "pause":
      return ["pause", {}]
    case "next":
      return ["next", {}]
    case "prev":
      return ["prev", {}]
    case "forward":
      return ["seek", { seconds: 10, relative: true }]
    case "rewind":
      return ["seek", { seconds: -10, relative: true }]
    default:
      return null
  }
}

/**
 * Whether media keys are on: `YTM_MEDIA_KEYS=0|1` decides; tests (YTM_TEST_CLOCK=1) default to
 * off, so a test daemon never takes the owner's keys or shows up in his desktop's media controls;
 * otherwise the saved setting (on by default).
 */
export function mediaKeysEnabled(saved: boolean | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.YTM_MEDIA_KEYS === "0" || env.YTM_MEDIA_KEYS === "1") return env.YTM_MEDIA_KEYS === "1"
  if (env.YTM_TEST_CLOCK === "1") return false
  return saved !== false
}
