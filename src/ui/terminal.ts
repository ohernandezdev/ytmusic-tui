/**
 * Terminal profiles (odd/tasks/terminal-profiles.md): which terminal ytm runs in, from the
 * environment and the XTVERSION reply, and what it draws well there: the frame weight, octants
 * (the half-row progress band, eighth-line keycaps), the image engine and the color depth.
 */
export type ProfileId =
  | "ghostty"
  | "kitty"
  | "wezterm"
  | "foot"
  | "xtermjs"
  | "vte"
  | "konsole"
  | "xterm"
  | "alacritty"
  | "tmux"
  | "apple"
  | "iterm"
  | "warp"
  | "windows-terminal"
  | "conhost"
  | "unknown"

export type ColorDepth = "truecolor" | "256" | "16"

export interface Profile {
  id: ProfileId
  /** The terminal's name as shown in Settings › About. */
  name: string
  /** Box glyphs drawn by the terminal itself with matching heavy and arc weights. */
  heavyFrames: boolean
  /** Octants and the legacy-computing eighth corners drawn by the terminal itself. */
  octants: boolean
  /** Legacy-computing wedge blocks drawn by the terminal itself (multi-cell glyph icons). */
  wedges: boolean
  /** The terminal's fonts have sextants (U+1FB00): else covers in half blocks, bars in eighths. */
  sextants: boolean
  /** "kitty": the kitty graphics protocol; "probe": sixel when DA1 says so; "none". */
  images: "kitty" | "probe" | "none"
  /** The color depth when the environment doesn't say (COLORTERM, TERM). */
  colors?: ColorDepth
  /** Captured on a real terminal (shots); the others follow their documentation. */
  tested: boolean
}

const P = (id: ProfileId, name: string, heavyFrames: boolean, octants: boolean, images: Profile["images"], tested: boolean, colors?: ColorDepth): Profile => ({ id, name, heavyFrames, octants, wedges: WEDGES.has(id), sextants: !NO_SEXTANTS.has(id), images, tested, ...(colors ? { colors } : {}) })

/** Terminals that draw the wedge blocks themselves (VTE checked in Ptyxis; xterm draws them from fonts). */
const WEDGES = new Set<ProfileId>(["ghostty", "kitty", "wezterm", "foot", "vte"])
/** Menlo and SF Mono lack sextants and octants (docs/PLATFORMS.md X2): Terminal.app. */
const NO_SEXTANTS = new Set<ProfileId>(["apple"])

export const PROFILES: Record<ProfileId, Profile> = {
  ghostty: P("ghostty", "Ghostty", true, true, "kitty", true, "truecolor"),
  kitty: P("kitty", "kitty", true, true, "kitty", false, "truecolor"),
  wezterm: P("wezterm", "WezTerm", true, true, "probe", false, "truecolor"),
  foot: P("foot", "foot", true, true, "probe", false, "truecolor"),
  xtermjs: P("xtermjs", "xterm.js (Orca, VS Code)", false, false, "probe", true, "truecolor"),
  vte: P("vte", "VTE (Ptyxis, GNOME Terminal)", false, false, "probe", true, "truecolor"),
  konsole: P("konsole", "Konsole", false, false, "probe", false, "truecolor"),
  xterm: P("xterm", "xterm", false, false, "probe", true),
  alacritty: P("alacritty", "Alacritty", false, false, "none", false, "truecolor"),
  tmux: P("tmux", "tmux / screen", false, false, "none", false),
  apple: P("apple", "Terminal.app", false, false, "none", false, "256"),
  // iTerm2 advertises sixel, but places it unlike xterm (PLATFORMS.md X3): cells until a Mac shows it.
  iterm: P("iterm", "iTerm2", false, false, "none", false, "truecolor"),
  warp: P("warp", "Warp", false, false, "none", false, "truecolor"),
  "windows-terminal": P("windows-terminal", "Windows Terminal", false, false, "probe", false, "truecolor"),
  conhost: P("conhost", "Windows console", false, false, "none", false, "truecolor"),
  unknown: P("unknown", "unknown terminal", false, false, "probe", false),
}

/** The profile for an environment, refined by the XTVERSION reply when there is one. */
export function detectTerminal(env: Record<string, string | undefined> = process.env, xtversion = "", platform: string = process.platform): Profile {
  // A forced profile (YTM_TERMINAL=apple, …): when detection can't see the terminal.
  const forced = env.YTM_TERMINAL as ProfileId | undefined
  if (forced && forced in PROFILES) return PROFILES[forced]
  const term = env.TERM ?? ""
  const program = env.TERM_PROGRAM ?? ""
  const v = xtversion.toLowerCase()
  // Inside a multiplexer the outer terminal can't be trusted to see what we send.
  if (env.TMUX || env.STY || /^(screen|tmux)/.test(term)) return PROFILES.tmux
  if (term === "xterm-ghostty" || /ghostty/i.test(program) || v.includes("ghostty")) return PROFILES.ghostty
  if (term === "xterm-kitty" || v.includes("kitty")) return PROFILES.kitty
  if (program === "WezTerm" || v.includes("wezterm")) return PROFILES.wezterm
  if (term.startsWith("foot") || v.startsWith("foot")) return PROFILES.foot
  if (/^(orca|vscode)$/i.test(program) || v.includes("xterm.js")) return PROFILES.xtermjs
  if (program === "Apple_Terminal") return PROFILES.apple
  if (program === "iTerm.app" || env.LC_TERMINAL === "iTerm2" || v.startsWith("iterm2")) return PROFILES.iterm
  if (program === "WarpTerminal") return PROFILES.warp
  if (env.WT_SESSION) return PROFILES["windows-terminal"]
  if (env.KONSOLE_VERSION || v.includes("konsole")) return PROFILES.konsole
  if (env.VTE_VERSION || v.includes("vte")) return PROFILES.vte
  if (term === "alacritty" || env.ALACRITTY_SOCKET || env.ALACRITTY_WINDOW_ID) return PROFILES.alacritty
  if (env.XTERM_VERSION || v.startsWith("xterm(")) return PROFILES.xterm
  if (platform === "win32") return PROFILES.conhost
  return PROFILES.unknown
}

/** The color depth: what the environment says, else the profile's, else 256. */
export function colorDepth(env: Record<string, string | undefined>, profile: Profile): ColorDepth {
  if (env.YTM_COLORS === "truecolor" || env.YTM_COLORS === "256" || env.YTM_COLORS === "16") return env.YTM_COLORS
  // Terminal.app: 256 unless COLORTERM says truecolor (macOS 26 builds differ, PLATFORMS.md X1).
  const colorterm = env.COLORTERM ?? ""
  if (colorterm === "truecolor" || colorterm === "24bit") return "truecolor"
  const term = env.TERM ?? ""
  if (term.includes("256color")) return profile.colors === "truecolor" ? "truecolor" : "256"
  if (profile.colors) return profile.colors
  if (term === "xterm" || term === "linux" || term === "vt100" || term === "vt220" || term === "ansi") return "16"
  return "256"
}

export type FrameSetting = "auto" | "light" | "heavy" | "pixel"
export const FRAME_SETTINGS: FrameSetting[] = ["auto", "light", "heavy", "pixel"]

/** The frame style drawn: the setting, within what the profile can draw. */
export function frameStyle(setting: FrameSetting, profile: Profile): "light" | "heavy" | "pixel" {
  if (setting === "pixel") return profile.octants ? "pixel" : "light"
  if (setting === "heavy" || setting === "light") return setting
  return profile.heavyFrames ? "heavy" : "light"
}

/** The XTVERSION reply (DCS > | text ST) in a chunk of input, or null. */
export function parseXtversion(text: string): { name: string; match: string } | null {
  const m = /\x1bP>\|([^\x1b]*)\x1b\\/.exec(text)
  return m ? { name: m[1]!, match: m[0] } : null
}

/** Which "make the font bigger" tip fits the terminal (Settings › Appearance, `ytm doctor`). */
export function fontTipOf(id: ProfileId): "ghostty" | "vte" | "apple" | "xtermjs" | "kitty" | "generic" {
  if (id === "ghostty") return "ghostty"
  if (id === "vte") return "vte"
  if (id === "apple" || id === "iterm") return "apple"
  if (id === "xtermjs" || id === "windows-terminal") return "xtermjs"
  if (id === "kitty") return "kitty"
  return "generic"
}
