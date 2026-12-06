# ytm skin "Classic 2026": the 2000s desktop player, made with care

Goal (owner's words): it must feel like Winamp, but in 2026, top polish, "you can tell there was love behind it, attention to every detail". This is our own skin inspired by that era: no Winamp logo, name or skin bitmaps.

Grid: 160×48 terminal cells; a cell is 1 wide by 2 tall. Wherever a picture is drawn (clock, album art, visualizer), pixels are half blocks: `▀` with fg as the top pixel and bg as the bottom pixel. Every glyph is single-width.

## 1. Tokens

| Token | Hex | Use |
|---|---|---|
| desk | `#0C0C12` | behind windows |
| metal | `#2A2B36` | window body |
| metal-grain | `#2E2F3B` | `░` texture over metal (see Chrome) |
| metal-hi | `#6E7088` | top/left bevels, window corners |
| metal-face | `#3A3B4A` | button face, list header |
| metal-shadow | `#14141B` | bottom/right bevels, button right cap |
| title-bg | `#1B1C2A` | title bar |
| groove-1 / groove-2 | `#3A3D5C` / `#262842` | title-bar grooves (alternate `═` and `─` by column parity) |
| title-text | `#E8E9F5` | active window title |
| title-text-dim | `#8D90A6` | inactive window title |
| ink | `#C9CBDA` | text on metal |
| ink-2 | `#8D90A6` | secondary text on metal |
| ink-3 | `#6C6F86` | hint descriptions |
| lcd-bg | `#050806` | LCD wells |
| lit | `#5BFF8A` | LCD primary |
| lit-2 | `#2FB35A` | LCD secondary text |
| lit-white | `#EAFFF0` | the playing row and current title |
| ghost | `#0E2416` | unlit LCD segments and pixels |
| bloom | `#12301C` | unlit pixels touching a lit one (4-neighbour) |
| amber | `#FFB547` | agent / DJ indicators |
| amber-2 | `#B07A2C` | agent secondary |
| select | `#2D4BFF` | selected row / tree node, text `#FFFFFF` |
| zebra | `#070B08` | odd rows in LCD lists |
| knob | `#C9CBDA` | slider knobs |
| spectrum | `#1F9D4A` `#2FBF4F` `#59D14A` `#9BDB3C` `#D8DE33` `#F2B92E` `#F2822B` `#EF4B3A` | bars, bottom → top, by height fraction (8 equal steps) |
| peak | `#C9CBD8` | spectrum peak caps |

## 2. Chrome

- **Window**: title bar 1 row, then the body, then a bottom edge row. The frame is drawn with box-drawing glyphs that join: corners `╭ ╮ ╰ ╯`, rails `│`, bottom edge `─`. The bevel lives in the colors, not in the glyph position: the left rail, `╭`, `╰` and the title bar's left end in metal-hi; the right rail, the bottom edge, `╮` and `╯` in metal-shadow.
  - Title bar on title-bg:
    - col 0 is `╭` in metal-hi; the last col is `╮` in metal-shadow.
    - At col 2: `◆` in lit (amber if the window shows agent content).
    - Then the title, uppercase, letter-spaced with one space between letters ("N O W   P L A Y I N G"), with 1 space of padding on each side, in title-text (title-text-dim when inactive).
    - The rest of the row, up to the col before `╮`, holds grooves: `═` in groove-1 on even cols, `─` in groove-2 on odd cols. No minimize / close controls: the terminal has its own.
    - A right click on a title bar opens the Windows menu; a double click maximizes the window (or collapses it to windowshade for Main, EQ and Playlist).
  - Body: col 0 is `│` in metal-hi; the last col is `│` in metal-shadow.
  - Bottom row: `╰` in metal-hi, then `─` in metal-shadow, then `╯` in metal-shadow.
  - Popup (the context menu): the same frame with a title bar holding only grooves; items in ink, shortcut keycaps right-aligned in ink-3, separators `─` in metal-shadow, the selected item on select with white text, disabled items in ink-3.
- **Grain**: on metal cells holding no content, draw `░` in metal-grain where `(x·7 + y·13) mod 5 == 0`. It should read as brushed metal from a distance and be invisible up close.
- **Docking**: windows sit flush against each other, edge to edge, like a docked stack. The desk shows only in a 1-col gutter between the left stack and the right window.
- **LCD well**: a rectangle of lcd-bg. The cell row above it is `▁` in metal-shadow and the row below is `▔` in metal-hi (inset bevel). The cols on either side are `▕` metal-shadow on the left and `▏` metal-hi on the right. Inside a window the well's border is the inner background, so it needs no corners.
- **Scanlines**: in pixel-drawn LCD regions, the bottom pixel of each cell is multiplied by 0.9.
- **Bloom**: in pixel-drawn LCD regions (the clock), an unlit pixel next to a lit one is bloom instead of ghost.
- **Buttons** (1 row): left cap `▐` in metal-hi, the label centered on metal-face in ink, bold, then a right cap `▌` in metal-shadow.
  - Pressed (for 120 ms after activation, or held while a toggle is on): face `#1C1D27`, label in lit, caps colors swapped.
  - Toggle buttons start with an LED: `●` in lit when on, `#1F3A28` when off.
- **Keycaps** (hints): the key on metal-face in ink with 1 space of padding (` Enter `), then the description in ink-3, with 2 spaces between pairs.
- **Focus**: Tab cycles window focus. The focused window's title is title-text and its LED `◆` is lit; the others are dimmed.

## 3. Components

- **7-segment clock** (main window: scale 1; Now Playing: scale 2).
  - Digit box: 6×11 px at scale 1, which is 6 cols × 6 rows. Segments:

    | Segment | Pixels |
    |---|---|
    | a | row 0, cols 1–4 |
    | b | col 5, rows 1–4 |
    | c | col 5, rows 6–9 |
    | d | row 10, cols 1–4 |
    | e | col 0, rows 6–9 |
    | f | col 0, rows 1–4 |
    | g | row 5, cols 1–4 |

  - Lit segments in lit; unlit segments in ghost, so the "8" always shows faintly. Bloom applies.
  - Layout: gap 2 cols between digits. The colon is 2 cols wide with two 2×2 px dots at rows 3–4 and 7–8, plus 1 col of space on each side.
  - The minus sign for remaining time is segment g alone, in a 4-col box.
  - Clicking the clock, or pressing `t`, toggles elapsed ↔ remaining.
  - While paused, the whole clock blinks at 1 Hz (on 500 ms / off 500 ms).
  - Power-on: on the first frame, all segments are lit (88:88) for 150 ms, then the real time shows. This never delays input.
- **Marquee**: `Artist - Title (m:ss)` scrolls at 7 chars/s, joined by the separator `  ✦  `. When the text fits, it sits centered and still. It pauses 1.2 s each time the start of the text reaches the left edge. Toasts take over the marquee for 1.5 s, for example `✓ ADDED TO QUEUE` in lit and `AGENT ▸ debugging` in amber.
- **Stream info**: `NNN kbps` comes live from mpv `audio-bitrate` (VBR, refreshed every 500 ms), `NN kHz` from `audio-params/samplerate`. LEDs `mono` and `stereo` show lit or ghost from the channel count.
- **Seek bar**: a 1-row groove of `━` in `#1A1B24`; the played part is `━` in lit-2. The knob is `▐█▌` in knob. While seeking, the marquee shows `SEEK TO m:ss / m:ss`.
- **Volume**: a 1-row bar whose fill color follows the level: < 60% lit, 60–85% `#D8DE33`, > 85% `#EF4B3A`. Knob `▐▌` in knob.
- **Balance**: the same groove with a center notch `┊` in ink-2.
- **Mini spectrum** (main window): 24 bars × 4 rows, built from eighth blocks, colored by the spectrum gradient. Peaks are `▪` in peak and fall with gravity: their speed grows by 2.5 rows/s², reset on a new peak.
- **EQ**:
  - Preamp plus 10 band sliders. Each slider is a 7-row track: `│` in `#1A1B24`, with the fill below the knob in the spectrum gradient. The knob is `▬` in knob, 1 cell. Labels below: `PRE 60 170 310 600 1K 3K 6K 12K 14K 16K` in ink-2.
  - Above the sliders, a 2-row LCD well draws the EQ curve as a smooth Catmull-Rom spline through the band values, as braille dots in lit.
  - Buttons `● ON`, `● AUTO` and `PRESETS ▾`. The EQ is real: mpv `af=lavfi=[superequalizer=…]`.
- **Visualizer window**: Bars, Scope and Plasma, as in the visualizer spec. Album palette by default.
- **Lists** (Media Library, Playlist):
  - LCD well with rows in lit-2 and the current/playing row in lit-white bold. Odd rows have the zebra bg.
  - Selected row: select bg and white text.
  - The playing row's `#` cell shows the animated `▁▃▅` indicator in lit; it freezes as `▃▃▃` when paused.
  - Header row on metal-face in ink, bold, with `│` dividers in metal-shadow. The sorted column shows `▾` or `▴`.
  - Scrollbar in the last col: track `│` `#1A1B24`, thumb `┃` lit-2.
- **Tree**: expanders `▾`/`▸` in ink-2, section names in lit bold, children in lit-2, counts in ghost-bright `#2F6B45`. The selected node is select. The DJ section's mood shows in amber.
- **Search field**: an LCD well holding the prompt `›` in lit, the text in lit, and a block cursor `█` blinking at 1 Hz. Placeholder `Search songs, albums, artists` in `#2F6B45`.
- **Status bar** (bottom of Media Library): counts in ink-2 on the left, keycaps right-aligned. No row-action buttons (play, queue, radio): rows act by double click, Enter, keys and the context menu. Each screen shows exactly one transport: the Main window's, the windowshade bar's or the Now Playing window's.

## 4. Skins (`s` cycles; 400 ms crossfade)

| Skin | Overrides |
|---|---|
| Classic | the tokens above |
| Amber | lit `#FFB000`, lit-2 `#B37A00`, lit-white `#FFF1D6`, ghost `#2A1C00`, bloom `#3A2700` |
| Ice | lit `#6CE8FF`, lit-2 `#2FA4BF`, lit-white `#E6FBFF`, ghost `#0B2229`, bloom `#0F3039` |
| Album | lit = the most saturated color among the cover's lightest 30%, with lightness clamped to 0.62–0.72; lit-2 is lit at 60% lightness; ghost/bloom are lit mixed 10% / 16% into lcd-bg; metal is tinted 6% toward the cover's darkest color |

## 5. Layouts

**Library views (Search, Home, Library, Queue)**, 160×48:
- Left stack, x 0–55: Main (y 0–15), EQ (y 16–28), Visualization (y 29–47).
- Gutter at x 56.
- Media Library at x 57–159, y 0–47.

**Now Playing**, 160×48:
- Album Art at x 0–49, y 0–27, docked to Now Playing at x 50–159, y 0–27.
- Below them: Visualization at x 0–103, y 28–47, and Playlist at x 104–159, y 28–47.
- The clock is scale 2 here. The progress bar is LCD segmented (`▌` per cell, lit / ghost).

**Windowshade** (`w`, Ctrl+W): the main window collapses to one row: `◆ ▶ 01:23  Artist - Title ✦  ▕━━━━●──▏ ◀◀ ▶ ❚❚ ■ ▶▶`. `◆` sits at col 1, no rails; the bar ends with the transport and 1 col of margin. The EQ and the Playlist collapse the same way (`◆ EQ ON Flat ▁▂▄▆…`, `◆ PLAYLIST 12 tracks · 48:10`). Which windows show at each size is the window manager's (odd/tasks/responsive.md).

## 6. Motion budget

60 fps only while something animates; otherwise nothing redraws. Every animation listed here has its duration and easing written down. Nothing else moves.
