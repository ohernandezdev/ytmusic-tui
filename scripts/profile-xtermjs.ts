/**
 * `node scripts/profile-xtermjs.ts <out.png> [profile] [cols] [rows]`: ytm in demo mode, forced to a
 * terminal profile (YTM_TERMINAL: apple, iterm, …), drawn by xterm.js with SF Mono when YTM_SFMONO
 * points at its .otf (macOS's default terminal font), at DPR 2. For looking at what a profile emits
 * where no Mac is at hand; xterm.js draws box and block glyphs itself, the Mac's terminals don't.
 */
import { build, demoEnv, MAIN } from "./demo-env.ts"
import { XtermJs } from "./xtermjs.ts"

const [out = "profile.png", profile = "apple", cols = "160", rows = "48", ...cmdArgs] = process.argv.slice(2)
const { env, ytm, cleanup } = await demoEnv()
let term: XtermJs | null = null
try {
  build()
  ytm("daemon", "--detach")
  ytm("play", "daft punk get lucky")
  await new Promise((r) => setTimeout(r, 3000))
  const sf = process.env.YTM_SFMONO
  term = await XtermJs.start({ cmd: [process.execPath, MAIN, ...cmdArgs], cols: Number(cols), rows: Number(rows), env: { ...env, TERM: "xterm-256color", YTM_TERMINAL: profile, YTM_NERD_FONT: "0", YTM_DEMO_TIER: "free", ...(profile === "iterm" ? { LC_TERMINAL: "iTerm2", LC_TERMINAL_VERSION: "3.5.0" } : {}) }, dpr: 2, fontFamily: sf ? "SF Mono" : undefined, fontFile: sf, fontSize: 14, fallbacks: process.env.YTM_MENLO ? [{ family: "Menlo", file: process.env.YTM_MENLO }] : [], customGlyphs: profile !== "apple" && profile !== "iterm" })
  await term.idle(9000)
  await term.shot(out)
  console.log(out)
} finally {
  await term?.close()
  await cleanup()
}
