# ytm: responsive engine, window manager, joined chrome, mouse, queue feedback, context menu, i18n

Owner requests (2026-12-06), shipped together. Skin: Classic 2026 (`odd/tasks/skin-classic-2026.md`), same tokens.
Scope change (coordinator, same day): the per-size visuals will come from a new design (Desktop, Laptop, Tablet, Mobile); this task ships the **generic** parts and renders the size classes with the current skin, unpolished. The layout code is a table per size class (`src/ui/layout.ts`), so the new design drops in as new rows.

## 1. Size classes and the layout table (`src/ui/layout.ts`)

First row that fits wins; every size from 1×1 up has one; no "Terminal too small" from 12×1 up.

| Row | Fits | Size class (state.json) | What draws |
|---|---|---|---|
| large | ≥ 150×44 | large | window manager; default: all six windows |
| medium | ≥ 80×24 | medium | window manager; default: Main + Browser (+ Visualization from 30 rows) |
| small | ≥ 50×12 | small | window manager; default: Browser + Main as windowshade |
| mini | ≥ 36×5 | small | one card: title bar, 3×3 clock + state glyph, marquee / artist / kbps·kHz, segmented progress, transport + volume + `● AGENT`; UP NEXT window in ≥ 3 extra rows |
| micro | ≥ 20 cols | small | windowshade lines: row 0 by priority (glyph, elapsed, title marquee, progress ≥ 6, artist, duration); `next ▸`; keycaps; 8-band spectrum |
| nano | ≥ 12 cols | small | `▶ 1:23 ♪`, centered |
| tooSmall | else | small | `Terminal too small` → `too small` → blank |

`F` / `f` (maximize) override every row: a window shows on the whole terminal from its minimum; the Visualization at any size (no chrome under 12×5).

## 2. Window manager (`src/ui/wm.ts`, pure)

Windows, min / preferred: Main 36×6 (mini card) / 56×16 · EQ 56×9 / 56×13 · Visualization 20×5 / the rest · Browser 40×8 / the rest · Playlist 30×6 / 48 wide · Album Art 12×6 / square.
(EQ's minimum width is 56, not 44: its sliders and labels need 54 cols; narrower, it's a windowshade bar.)

- Dock column Main / EQ / Visualization / Album Art: left (56 cols + 1 gutter) from 120 cols, else on top, full width. Browser and Playlist share the rest: side by side when both fit (the Playlist up to 48 cols while the Browser keeps 70), else stacked.
- Rows: minimums first; then preferred sizes newest-toggled first (Album Art takes at most half of what's left while a Visualization grows); then the area to 14 rows; then the growers share the rest.
- Degrade when the minimums don't fit: (1) EQ → windowshade bar, (2) Main → windowshade bar, (3) tabs: a 1-row strip `[Vis] [EQ] [Main]…` (newest first), the selected one gets the rest; `Tab` cycles.
- Toggles: Alt+W Main, Alt+G EQ, Alt+V Visualization, Alt+L Browser, Alt+E Playlist, Alt+A Album Art; the Windows menu (`W`, right click on a title bar) with ● / ○. Saved per size class in state.json (`windows.large|medium|small`).
- `F`: maximize the focused window / restore. `f`: the Visualization. `Ctrl+W`: windowshade the focused window (Main, EQ, Playlist); `w`: Main. Title bar: double click maximizes (windowshade for Main, EQ, Playlist).
- The Browser: Media Library window from 70×14 (tree from 90 cols, `b` flips it), else a tab strip `Home Search Library Queue Now` + search row + LCD list (Title, Artist from 60 cols, Time). On `5` it holds Now Playing (big from 110×28, compact from 78×22, else the mini card), without a transport when Main shows (one transport per screen).

## 3. Chrome

Joined box glyphs: rails `│`, bottom `─`, corners `╭ ╮ ╰ ╯`; bevel in colors (left / `╭` / `╰` metal-hi; right / bottom / `╮` / `╯` metal-shadow). No `– ×`. Windowshade bar: `◆` at col 1, no rails, transport + 1 col margin; under a 32-col marquee it scrolls the title alone. No PLAY / QUEUE / RADIO buttons.

## 4. Mouse

Rows: click selects, double click (same row, ≤ 400 ms) = Enter, right click = menu; wheel 3 rows; header click sorts (again reverses, `#` restores; the queue keeps its play order). Tree: click shows the view, `▾`/`▸` collapses / expands. Buttons with the 120 ms pressed look; seek / volume / balance jump on click and follow a drag (the seek happens on release); clock toggles remaining; search field focuses; tab strips switch.

## 5. Queue feedback

Toast 2.5 s `✓ QUEUED #N · Title · Artist` / `✓ QUEUED 12 SONGS · Name · #3–#14` (`✓ #N` in micro / nano). `Q1`, `Q2`… before titles of upcoming songs (Q1 lit bold). The queued row and its new Queue / Playlist row flash 600 ms (lit-2 → normal, ease-out); the Queue list scrolls to it. Queue `#`: `+` for user rows, amber numbers for agent rows. `u` within 5 s undoes: `↶ REMOVED Title`. RPC `queue.add` → `{ queued, length, index, position, last, track }`, `queue.move`; CLI `queued #N: Title — Artist`.

## 6. Context menu

Popup window (title strip without text), items ink, keycaps ink-3, separators, select-bg hover, disabled ink-3; at the pointer, clamped; Esc / click outside / choosing closes; ↑/↓, Enter, item keys. Song · Queue row · Playlist / album / tree playlist · Empty area (Paste link, from wl-paste / xclip) · micro / nano: a 1-row strip. `m` opens it on the selected row (tui has no key name for the Menu key, so that key does nothing).

## 7. i18n and theme

Every UI string through `t(id)` (`src/ui/i18n.ts`, en + es; Spanish default, `L` or `YTM_LANG`). Every color through the tokens (`src/ui/skin.ts`). `test/lint-views.ts` fails on a 6-digit hex or a UI literal outside `t()` in the views.

## Evidence

`test/responsive.test.ts`, `test/interact.test.ts`, `test/static.test.ts`, `test/daemon.test.ts`, `test/tui.test.ts`; PNGs in `docs/screens/responsive/` (xterm.js, customGlyphs off; real xterm under Xvfb with corner crops). Report: `odd/reports/ytmusic-tui-v1.md` § Responsive.

## Status

- [x] layout table · [x] WM · [x] chrome · [x] mouse · [x] queue · [x] menu · [x] i18n/tokens · [x] tests · [x] screens checked · [x] docs · [x] push

Next step: the neon design drops in as new rows of `LAYOUTS` and new window renderers; the WM, mouse, queue and menu code stay.
