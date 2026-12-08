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

export type GlyphSet = "mac" | "wt" | "warp" | "conhost" | "any"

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
  /**
   * "kitty": the kitty graphics protocol; "probe": sixel when DA1 says so; "iterm": iTerm2's inline
   * images (OSC 1337) from 3.5 on (doNotMoveCursor); "none".
   */
  images: "kitty" | "probe" | "iterm" | "none"
  /** The color depth when the environment doesn't say (COLORTERM, TERM). */
  colors?: ColorDepth
  /** Captured on a real terminal (shots); the others follow their documentation. */
  tested: boolean
  /**
   * "mac": only what SF Mono and Menlo have (src/ui/glyphs.ts): no macOS font has the
   * legacy-computing blocks or octants, which show as "?" boxes there. "wt": Windows Terminal (no
   * octants; the legacy-computing block from 1.22 on, when `sextants`). "conhost": the Windows
   * console, Consolas only. "any": the profile's flags.
   */
  glyphs: GlyphSet
}

const P = (id: ProfileId, name: string, heavyFrames: boolean, octants: boolean, images: Profile["images"], tested: boolean, colors?: ColorDepth): Profile => ({ id, name, heavyFrames, octants, wedges: WEDGES.has(id), sextants: !NO_SEXTANTS.has(id), images, tested, glyphs: MAC.has(id) ? "mac" : id === "windows-terminal" ? "wt" : id === "conhost" ? "conhost" : "any", ...(colors ? { colors } : {}) })

/** Terminals that draw the wedge blocks themselves (VTE checked in Ptyxis; xterm draws them from fonts). */
const WEDGES = new Set<ProfileId>(["ghostty", "kitty", "wezterm", "foot", "vte"])
/** Menlo and SF Mono lack sextants and octants (docs/PLATFORMS.md X2): Terminal.app, iTerm2. */
const NO_SEXTANTS = new Set<ProfileId>(["apple", "iterm", "windows-terminal", "conhost"])
/** macOS terminals on their default fonts (owner captures 2026-12-07: "?" boxes for U+1FBxx). */
const MAC = new Set<ProfileId>(["apple", "iterm"])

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
  // iTerm2 advertises sixel, but places it unlike xterm (PLATFORMS.md X3): its own inline images.
  iterm: P("iterm", "iTerm2", false, false, "iterm", false, "truecolor"),
  warp: P("warp", "Warp", false, false, "none", false, "truecolor"),
  // Windows Terminal before 1.22 (no sextants, no sixel); withDa1 upgrades it when DA1 says sixel.
  "windows-terminal": P("windows-terminal", "Windows Terminal", false, false, "probe", true, "truecolor"),
  // cmd and PowerShell outside Windows Terminal: 24-bit color (Windows 10 1703+), Consolas only.
  conhost: P("conhost", "Windows console", false, false, "none", true, "truecolor"),
  unknown: P("unknown", "unknown terminal", false, false, "probe", false),
}

/**
 * Warp on Windows, measured (census in src/ui/glyphs.ts): no legacy-computing glyphs (it draws a
 * missing glyph as nothing), some symbols as color emoji, no images. Its macOS and Linux builds
 * aren't measured: they keep the plain profile.
 */
const WARP_WINDOWS: Profile = { ...PROFILES.warp, sextants: false, glyphs: "warp", tested: true }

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
  if (program === "WarpTerminal") return platform === "win32" ? WARP_WINDOWS : PROFILES.warp
  if (env.WT_SESSION) return PROFILES["windows-terminal"]
  if (env.KONSOLE_VERSION || v.includes("konsole")) return PROFILES.konsole
  if (env.VTE_VERSION || v.includes("vte")) return PROFILES.vte
  if (term === "alacritty" || env.ALACRITTY_SOCKET || env.ALACRITTY_WINDOW_ID) return PROFILES.alacritty
  if (env.XTERM_VERSION || v.startsWith("xterm(")) return PROFILES.xterm
  if (platform === "win32") return PROFILES.conhost
  return PROFILES.unknown
}

/**
 * The profile once DA1 answered: Windows Terminal 1.22 and later say sixel (attribute 4), and from
 * then on draw the legacy-computing block themselves (sextants, wedges, eighths: census in
 * src/ui/glyphs.ts). Nothing else in DA1 tells the versions apart, and they don't answer XTVERSION.
 */
export function withDa1(profile: Profile, sixel: boolean): Profile {
  if (profile.id === "windows-terminal" && sixel && !profile.sextants) return { ...profile, sextants: true, wedges: true, name: "Windows Terminal 1.22+" }
  return profile
}

/** The color depth: what the environment says, else the profile's, else 256. */
export function colorDepth(env: Record<string, string | undefined>, profile: Profile): ColorDepth {
  if (env.YTM_COLORS === "truecolor" || env.YTM_COLORS === "256" || env.YTM_COLORS === "16") return env.YTM_COLORS
  // Terminal.app: 256 unless COLORTERM says truecolor (macOS 26 builds differ, PLATFORMS.md X1).
  const colorterm = env.COLORTERM ?? ""
  if (colorterm === "truecolor" || colorterm === "24bit") return "truecolor"
  // macOS 26's Terminal.app draws 24-bit color from build 470 on (466 doesn't), without setting
  // COLORTERM (zsh-workers 2026/202 and /252; treemd's terminal_compat).
  if (profile.id === "apple" && Number(env.TERM_PROGRAM_VERSION) >= 470) return "truecolor"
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

/**
 * The cell size images are drawn for. xterm.js (Orca, VS Code) answers CSI 16t with its cell
 * rounded to whole css px (SF Mono 14: 8.66 said 9) while it places a sixel pixel per css px over
 * the real cell: an image sized from 9 overruns its cells. XTSMGRAPHICS (CSI ? 2 ; 1 S) there
 * answers the canvas, cols × the real cell: trusted when it agrees with CSI 16t to the px
 * (xterm's own answer is a limit, not the window).
 */
export function exactCell(profile: Profile, reported: { w: number; h: number }, geometry: { w: number; h: number; cols: number; rows: number } | null): { w: number; h: number } | null {
  if (!geometry || profile.id !== "xtermjs" || !geometry.cols || !geometry.rows) return null
  const w = geometry.w / geometry.cols
  const h = geometry.h / geometry.rows
  if (reported.w && Math.abs(w - reported.w) >= 1) return null
  if (reported.h && Math.abs(h - reported.h) >= 1) return null
  return { w, h }
}

/** The terminal's answers in a chunk of input: CSI 16t, CSI 14t, XTSMGRAPHICS, XTVERSION, DA1. */
export function parseReplies(text: string): { cell?: { w: number; h: number }; window?: { w: number; h: number }; geometry?: { w: number; h: number }; xtversion?: string; da1?: string[] } {
  const out: ReturnType<typeof parseReplies> = {}
  const cell = /\x1b\[6;(\d+);(\d+)t/.exec(text)
  if (cell) out.cell = { w: Number(cell[2]), h: Number(cell[1]) }
  const win = /\x1b\[4;(\d+);(\d+)t/.exec(text)
  if (win) out.window = { w: Number(win[2]), h: Number(win[1]) }
  const geo = /\x1b\[\?2;0;(\d+);(\d+)S/.exec(text)
  if (geo) out.geometry = { w: Number(geo[1]), h: Number(geo[2]) }
  const v = parseXtversion(text)
  if (v) out.xtversion = v.name
  const da = /\x1b\[\?([\d;]+)c/.exec(text)
  if (da) out.da1 = da[1]!.split(";")
  return out
}

export interface TerminalReport {
  profile: Profile
  /** The cell size images are drawn for. */
  cellPx: { w: number; h: number }
  /** CSI 16t's answer (0 × 0: none). */
  reported: { w: number; h: number }
  /** XTSMGRAPHICS' answer and the grid it was for. */
  geometry: { w: number; h: number; cols: number; rows: number } | null
  sixel: boolean
  kitty: boolean
  xtversion: string
  images: "kitty" | "sixel" | "iterm" | "cells"
}

const GLYPH_NAMES: Record<GlyphSet, string> = { mac: "SF Mono or Menlo only", wt: "Windows Terminal's (no octants)", warp: "Warp's (no legacy-computing blocks)", conhost: "Consolas only", any: "the profile's" }

/** What ytm detected about its terminal, as lines (`ytm doctor --terminal`, `ytm dev keycaps`). */
export function terminalLines(r: TerminalReport, env: Record<string, string | undefined> = process.env): string[] {
  const px = (c: { w: number; h: number }) => `${Number(c.w.toFixed(3))}×${Number(c.h.toFixed(3))} px`
  return [
    `terminal: ${r.profile.name} (profile ${r.profile.id}${r.xtversion ? `, XTVERSION "${r.xtversion}"` : ""}); TERM=${env.TERM ?? ""} TERM_PROGRAM=${env.TERM_PROGRAM ?? ""} ${env.TERM_PROGRAM_VERSION ?? ""}`.trimEnd(),
    `cell: ${px(r.cellPx)} for images; CSI 16t said ${r.reported.w ? px(r.reported) : "nothing"}; XTSMGRAPHICS ${r.geometry ? `${r.geometry.w}×${r.geometry.h} px over ${r.geometry.cols}×${r.geometry.rows} cells` : "nothing"}`,
    `images: ${r.images} (kitty ${r.kitty ? "yes" : "no"}, sixel in DA1 ${r.sixel ? "yes" : "no"}); glyphs: ${GLYPH_NAMES[r.profile.glyphs]}; octants ${r.profile.octants ? "yes" : "no"}, sextants ${r.profile.sextants ? "yes" : "no"}`,
    "DPR: terminals don't report it; on a Retina Mac it is 2 (cell px above are the terminal's own, points or css px)",
  ]
}

/**
 * Whether iTerm2 is 3.5 or later (inline images with doNotMoveCursor: an image on the last rows
 * would scroll the screen without it): LC_TERMINAL_VERSION, TERM_PROGRAM_VERSION or XTVERSION.
 */
export function itermImagesOk(env: Record<string, string | undefined>, xtversion = ""): boolean {
  const v = /iterm2\s+(\d+)\.(\d+)/i.exec(xtversion) ?? /^(\d+)\.(\d+)/.exec(env.LC_TERMINAL_VERSION ?? "") ?? (env.TERM_PROGRAM === "iTerm.app" ? /^(\d+)\.(\d+)/.exec(env.TERM_PROGRAM_VERSION ?? "") : null)
  if (!v) return false
  const major = Number(v[1])
  return major > 3 || (major === 3 && Number(v[2]) >= 5)
}
