# Terminal profiles (owner, 2026-12-06)

## Goal

"Some terminals do things that break this; we need to see how we support them" and "we must
support cmd, PowerShell, the Mac terminal, Warp and any terminal". Detect the terminal, map it to a
profile that picks what it can draw well, and never draw what seams, doubles or shows tofu there.

## Scope

1. `src/ui/terminal.ts`: `detectTerminal(env, probes)` → `Profile`.
2. Per profile: frame style, octants (half-row progress band, eighth-line keycaps), image engine
   (kitty / sixel by DA1 probe / none), color depth.
3. Color depth: truecolor / 256 / 16, tokens quantized per depth keeping the roles apart and the
   §3.2 contrast (256: OKLab nearest in the xterm cube/gray ramp, collisions nudged; 16: a fixed
   role map onto the basic palette).
4. Setting `frames`: `auto | light | heavy | pixel` (Settings › Apariencia › Bordes, `ytm config set
   frames …`, MCP). `pixel` (one-eighth lines) only where the profile has octants, else light.
5. Settings › Acerca de: the detected terminal and its profile.
6. README "Terminals and platforms" table: what each gets, what was really tested.
7. Real captures here: Ghostty, xterm, xterm -ti vt340 (sixel), Ptyxis (VTE), xterm.js + addon-image.
   Forced 256 / 16 colors in xterm and Ptyxis. Untested profiles marked untested.

Out: native Windows (pipes, %APPDATA%, winget) is a later item; no new Unix-only assumptions.

## Profiles

| id | Detected by | Frames | Octants | Images | Colors |
|---|---|---|---|---|---|
| ghostty | `TERM=xterm-ghostty`, `TERM_PROGRAM=ghostty`, XTVERSION `ghostty` | heavy | yes | kitty | truecolor |
| kitty | `TERM=xterm-kitty`, XTVERSION `kitty` | heavy | yes | kitty | truecolor |
| wezterm | `TERM_PROGRAM=WezTerm`, XTVERSION `WezTerm` | heavy | yes | sixel (probe) | truecolor |
| foot | `TERM=foot*`, XTVERSION `foot` | heavy | yes | sixel (probe) | truecolor |
| xtermjs | `TERM_PROGRAM=Orca|vscode`, XTVERSION `xterm.js` | light | no | sixel (probe) | truecolor |
| vte | `VTE_VERSION` | light | no | sixel (probe) | truecolor |
| konsole | `KONSOLE_VERSION` | light | no | sixel (probe) | truecolor |
| xterm | `XTERM_VERSION`, XTVERSION `XTerm` | light | no | sixel (probe, `-ti vt340`) | by env (256 unless COLORTERM) |
| alacritty | `TERM=alacritty`, `ALACRITTY_*` | light | no | none | truecolor |
| tmux | `TMUX` / `TERM=screen*|tmux*` | light | no | none | by env |
| apple | `TERM_PROGRAM=Apple_Terminal` | light | no | none | 256 |
| warp | `TERM_PROGRAM=WarpTerminal` | light | no | none | truecolor |
| windows-terminal | `WT_SESSION` | light | no | sixel (probe, WT ≥ 1.22) | truecolor |
| conhost | `win32` without `WT_SESSION` | light | no | none | truecolor |
| unknown | anything else | light | no | sixel (probe) | by env |

"Light" = single-weight `─ │ ╭ ╮ ╰ ╯`, which every terminal's built-in or font box drawing joins.
Heavy edges with arc corners only where the terminal draws box glyphs itself with matching weights
(Ghostty, kitty, WezTerm, foot); xterm.js draws a doubled outline there (owner screenshot).

## Tasks

- [x] terminal.ts + XTVERSION probe in focusInput; ctx.frames/octants from the profile + setting.
- [x] frames setting (settings.ts, registry config, Settings › Apariencia › Bordes, About line).
- [x] pixel frames in box().
- [x] color depth quantization in tokens + contrast/role tests per depth.
- [x] captures: xterm (16/256), xterm vt340, Ptyxis (truecolor/256/16, 56×28), xterm.js, Terminal.app emulation.
- [x] README table.
- [ ] glyph fallback study for image-less terminals (Ptyxis): heavier glyphs, multi-cell controls; side by side first.

## Evidence

- Ubuntu VTE 0.84 (Ptyxis): DA1 `?61;1;21;22;28c` (no 4: no sixel), DA2 `>61;8400;1c`, XTVERSION
  `VTE(8400)`, no CSI 16t answer. → glyph icons there.
- XTerm(407) `-ti vt340`: DA1 `?63;1;2;4;6;9;15;17;22;28c` (sixel), CSI 16t `6;19;9t`.
- xterm drops TERM_PROGRAM from its child's environment: the Terminal.app emulation uses YTM_TERMINAL.
- xterm.js 6 + addon-image: heavy edges + arc corners drew a doubled outline; thin frames join.
- tests: test/terminal.test.ts (profiles, frames, depth, XTVERSION), test/tokens.test.ts (256/16 roles
  apart + every §3.2 rule, all bg presets × 8 accents).

## Next step

The glyph fallback study (side by side to the coordinator before choosing).
