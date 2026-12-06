/** Terminal profiles (odd/tasks/terminal-profiles.md): detection, frames, color depth, XTVERSION. */
import assert from "node:assert/strict"
import { test } from "node:test"
import { colorDepth, detectTerminal, frameStyle, parseXtversion, PROFILES } from "../src/ui/terminal.ts"

test("each terminal's environment maps to its profile", () => {
  const cases: [Record<string, string>, string, string?][] = [
    [{ TERM: "xterm-ghostty", TERM_PROGRAM: "ghostty" }, "ghostty"],
    [{ TERM: "xterm-kitty" }, "kitty"],
    [{ TERM: "xterm-256color", TERM_PROGRAM: "WezTerm" }, "wezterm"],
    [{ TERM: "foot" }, "foot"],
    [{ TERM: "xterm-256color", TERM_PROGRAM: "Orca", COLORTERM: "truecolor" }, "xtermjs"],
    [{ TERM: "xterm-256color", TERM_PROGRAM: "vscode" }, "xtermjs"],
    [{ TERM: "xterm-256color", VTE_VERSION: "8400" }, "vte"],
    [{ TERM: "xterm-256color", KONSOLE_VERSION: "240802" }, "konsole"],
    [{ TERM: "xterm", XTERM_VERSION: "XTerm(398)" }, "xterm"],
    [{ TERM: "alacritty" }, "alacritty"],
    [{ TERM: "tmux-256color", TMUX: "/tmp/tmux-1000/default,1,0" }, "tmux"],
    [{ TERM: "xterm-256color", TERM_PROGRAM: "Apple_Terminal" }, "apple"],
    [{ TERM: "xterm-256color", TERM_PROGRAM: "WarpTerminal" }, "warp"],
    [{ WT_SESSION: "x" }, "windows-terminal"],
    [{ TERM: "xterm-256color" }, "unknown"],
    // XTVERSION wins over a generic environment (ssh, sudo).
    [{ TERM: "xterm-256color" }, "kitty", "kitty(0.39.1)"],
    [{ TERM: "xterm-256color" }, "xterm", "XTerm(398)"],
  ]
  for (const [env, id, xt] of cases) assert.equal(detectTerminal(env, xt ?? "", "linux").id, id, JSON.stringify(env))
  assert.equal(detectTerminal({}, "", "win32").id, "conhost")
  assert.equal(detectTerminal({ YTM_TERMINAL: "apple", XTERM_VERSION: "XTerm(407)" }, "XTerm(407)", "linux").id, "apple", "YTM_TERMINAL forces a profile")
})

test("frames: heavy only where the terminal draws matching heavy/arc glyphs; pixel needs octants", () => {
  assert.equal(frameStyle("auto", PROFILES.ghostty), "heavy")
  assert.equal(frameStyle("auto", PROFILES.xtermjs), "light", "xterm.js doubles a heavy outline")
  assert.equal(frameStyle("auto", PROFILES.vte), "light")
  assert.equal(frameStyle("pixel", PROFILES.ghostty), "pixel")
  assert.equal(frameStyle("pixel", PROFILES.apple), "light")
  assert.equal(frameStyle("heavy", PROFILES.xtermjs), "heavy", "the user's choice")
  for (const p of Object.values(PROFILES)) assert.equal(frameStyle("light", p), "light")
})

test("color depth: COLORTERM, TERM, then the profile; Terminal.app 256", () => {
  assert.equal(colorDepth({ COLORTERM: "truecolor" }, PROFILES.unknown), "truecolor")
  assert.equal(colorDepth({ TERM: "xterm-256color" }, PROFILES.apple), "256")
  assert.equal(colorDepth({ TERM: "xterm-256color" }, PROFILES.unknown), "256")
  assert.equal(colorDepth({ TERM: "xterm" }, PROFILES.xterm), "16")
  assert.equal(colorDepth({ TERM: "xterm-256color" }, PROFILES.xterm), "256")
  assert.equal(colorDepth({ YTM_COLORS: "16", COLORTERM: "truecolor" }, PROFILES.ghostty), "16")
})

test("XTVERSION replies are found and cut out of the input", () => {
  assert.deepEqual(parseXtversion("a\x1bP>|XTerm(398)\x1b\\b"), { name: "XTerm(398)", match: "\x1bP>|XTerm(398)\x1b\\" })
  assert.equal(parseXtversion("plain"), null)
})
