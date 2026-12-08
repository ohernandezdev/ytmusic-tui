# ytm: DESIGN.md (art bible)

Status: v1.1, 2026-12-06. This is the single source of truth for how ytm looks and behaves on screen. It supersedes SKIN.md ("Classic 2026"). Anything not written here is not designed: ask before inventing.

v1.1 adds QA-MERGED section C (C1–C20) and the decisions taken on its open questions (keys, selection, warn vs amber, pause motion, EQ). Where a C item said "replace", the old text is gone; new subsections are marked *(C n)*. Conflicts found later go to `docs/DESIGN-ISSUES.md`, never silently into this file.

Reference: the owner's two neon reference sheets. The responsive sheet is canonical: Desktop, Laptop, Tablet, Mobile, plus the Design System strip. The desktop detail sheet clarifies the Desktop layout. The traffic-light dots in those images belong to the terminal window, not to ytm: never draw them.

---

## 1. Principles

1. **Neon on night.** A near-black background, one neon accent, and thin rounded outlines. The covers and the visualizer bring the color; the chrome never does.
2. **Player first.** At every size the playing song (cover, title, time, transport) is visible or one key away.
3. **One accent, three text tones.** No extra colors except album art, visualizers and error/warning.
4. **Outline = interactive, fill = active.** Anything clickable is outlined (or reveals an outline on hover/focus). The selected/active thing is filled with the accent.
5. **Terminal-honest.** One font, single-width glyphs, hierarchy only through weight, tone and space. The terminal draws its own window controls.
6. **Fast and calm.** Instant response; motion only where it carries information (time, audio, state change).

## 2. Grid and metrics

- Unit: one terminal cell. Assume cell aspect 1:2 (width:height).
- Image pixels: half block = 1×2 px per cell; sextant = 2×3; octant = 2×4 (see §9).
- Outer margin: 0 at all sizes; frames touch the terminal edge only at Mobile/Micro.
- Gutter between frames: 1 col / 0 rows (frames stack edge to edge vertically, 1 col apart horizontally).
- Inner padding of a frame: 2 cols left/right, 0 rows top/bottom. The title sits on the top border row.
- Row rhythm: content rows are 1 row. List items are 3 rows: 2 content rows + 1 rule row.
- Minimum size for any layout: 12×1 (Nano). Below that, render nothing.

## 3. Color

### 3.1 Theme inputs (user-customizable)

The user picks `background` and `accent`. Everything else is derived. Changing either crossfades over 300 ms (ease-out cubic, OKLab interpolation *(C19)*: in sRGB, Neon → Ámbar passes through a lime-olive neither theme has).

**Background presets:**

| Name (ES / EN) | Hex |
|---|---|
| Medianoche / Midnight (default) | `#070B09` |
| Negro puro / Pure black | `#000000` |
| Azul profundo / Deep blue | `#070B16` |
| Ciruela / Plum | `#0E0714` |
| Grafito / Graphite | `#121316` |
| Cálido / Warm | `#120D08` |
| Personalizado / Custom | any hex |

**Accent presets:**

| Name | Hex |
|---|---|
| Neón / Neon | `#39FF6A` |
| Cian / Cyan | `#3DE7FF` |
| Magenta | `#FF4FD8` |
| Ámbar / Amber (default) | `#FFB23D` |
| Rojo / Red | `#FF3B3B` (not YouTube's `#FF0000`) |
| Álbum / Album | from the current cover (§9.4) |

The default accent is Ámbar since 2026-12-07 (owner); a saved accent stays. The §3.2 "Default value" column is still the Neon reference.

### 3.2 Derived tokens (formulas; `mix(a,b,t)` = a·(1−t) + b·t in sRGB)

| Token | Formula | Default value | Use |
|---|---|---|---|
| `bg` | input | `#070B09` | everything behind |
| `panel` | mix(bg, accent, 0.025) | `#08100B` | inside frames |
| `raise` | mix(bg, accent, 0.07) | `#0B1B10` | hover fill, inactive tab fill |
| `accent` | input | `#39FF6A` | active fills, strong outlines, progress, hearts |
| `accent-dim` | mix(accent, bg, 0.45) | `#22914A` | normal outlines, inactive icons |
| `rule` | mix(accent, bg, 0.84) | `#0F3319` | list separators, the status-bar rule |
| `on-accent` | darkest of bg / `#04110A` | `#04110A` | text and icons on accent fills |
| `text` | mix(`#ECF4EE`, accent, 0.04) | `#E5F5E9` | primary text |
| `text-2` | mix(text, bg, 0.30) | `#A3AFA7` | secondary (artist, album, labels) |
| `text-3` | mix(text, bg, 0.52) | `#72807A` | tertiary (column headers, hints' descriptions) |
| `disabled` | mix(text, bg, 0.72) | `#46504B` | disabled icons and text |
| `warn` | fixed | `#FFB23D` | signed out, offline, agent tag |
| `error` | fixed | `#FF5A5A` | errors |

Contrast rules, checked whenever the theme changes. If a token fails, nudge its lightness away from `bg` until it passes:
- text ≥ 7:1, text-2 ≥ 4.5:1 and text-3 ≥ 4.5:1 on panel;
- accent-dim ≥ 3:1 on panel (UI components);
- on-accent ≥ 4.5:1 on accent.

Collision rules *(C13)*, applied after the formulas:
- warn ≠ accent: when the accent's hue is within 25° of warn's (`#FFB23D`, e.g. the Ámbar preset, 1.0:1), `warn` becomes `#FF5A8C` (§16 #8).
- error ≠ accent: when the accent's hue is within 25° of `error`'s (`#FF5A5A`: the Rojo preset, a red cover in Album mode, a red hex), `error` becomes `#FF5ACD`, so a red accent never makes the whole UI read as an error (2026-12-07; before, Album mode only).

The Theme panel shows the measured ratios.

### 3.3 Usage rules

- The accent appears in at most these places at once: the active nav item, the active tab, the playing row frame, the progress fill and knob, the primary transport button, liked hearts, and focused outlines.
- Album colors live only inside covers and in the "Album" accent mode.
- Visualizers use the accent ramp: `bg → accent-dim → accent → mix(accent, #FFFFFF, 0.5)`. No other hues.
- Ramp floor *(C14)*: bars and Terrain index the ramp from 0.43 upward: cell color = ramp(0.43 + 0.57·r/h), where r is the cell's row from the bottom, so the bottom of a bar never sinks into `bg`. Peaks use the top of the ramp.

## 4. Typography

- One monospace font (the user's terminal font). Weights: regular and **bold**. No italics, no underline except the active-tab underline variant (§6.4).
- Hierarchy:

  | Level | Style | Use |
  |---|---|---|
  | H1 | bold, `text` | song title in Now Playing |
  | H2 | bold, `accent` | frame titles ("Reproduciendo ahora") |
  | Body | regular, `text` | list titles |
  | Meta | regular, `text-2` | artist, album, time |
  | Caption | regular, `text-3` | column headers, hint descriptions |

- Case: sentence case everywhere ("Reproduciendo ahora", "Cola (12)"). Never ALL CAPS, never letter-spacing.
- Numbers: times as `m:ss` (`h:mm:ss` from 1 h); counters in parentheses: "Cola (12)".
- Truncation: always `…`, never mid-word when a word boundary is within 3 cells.

## 5. Frames and lines

- Frames are only rounded single lines: `╭ ╮ ╰ ╯ │ ─`, in `accent-dim`. A focused frame uses `accent`.
- Only the focused frame has its title in `accent` (H2). Unfocused frame titles use `text-2` *(C6)*.
- No double lines, heavy lines, bevels or `▏▕▁▔` rails.
- A frame title sits on the top border, 1 cell after `╭─`, as `╭─ ▐▌ Reproduciendo ahora ─…─╮`: an icon, a space, then the H2 text, with spaces on both sides.
- Separators inside frames: `─` in `rule`, inset by the frame's padding.
- Rounded corners on covers: overdraw each corner cell of the image with a quadrant block in `panel`: `▘` at the top-left, `▝` top-right, `▖` bottom-left, `▗` bottom-right, so the image's corner pixel is cut. Covers also get a 1-cell `text-2` rounded outline when they're ≥ 12 cols wide.

## 6. Components (Design System)

Each component lists its states: Normal, Hover (mouse over), Focus (keyboard), Active (on, selected or pressed), Disabled. Hover and Focus look the same.

### 6.1 Icon button: 5×3

```
╭───╮
│ ▶ │
╰───╯
```

| State | Outline | Fill | Icon |
|---|---|---|---|
| Normal | accent-dim | panel | accent |
| Hover/Focus | accent | raise | accent, bold |
| Active | accent | **accent** | on-accent |
| Disabled | disabled | panel | disabled |

- Used for ♡ / + / ⋯ in Now Playing, and the play/pause button.
- The primary (play/pause) is 7×3 with the icon centered, and its Normal outline is `accent` (always emphasized).

### 6.2 Bare icon (1 cell + 1 cell padding)

- Transport secondaries (⏮ ⏭ shuffle repeat) and list hearts: just the glyph. Normal `text`; hover `accent`.
- Toggles: shuffle/repeat on = `accent`; off = `text-2`.
- Heart: ♡ in `accent-dim` = not liked; ♥ in `accent` = liked.

### 6.3 Text button / pill: 1 row

`▐ Nueva playlist ▌` style: caps `▐`/`▌` in the pill color, the label between.

| State | Fill | Text |
|---|---|---|
| Normal (ghost) | none | text, icon accent |
| Hover | raise | text |
| Active | accent | on-accent, bold |

### 6.4 Tabs

- **Tall (3 rows; when the frame has ≥ 20 rows):**
  - Active tab: an `accent`-filled rounded pill drawn with `▗▄…▄▖` / `▐ label ▌` / `▝▀…▀▘`, label in on-accent bold, with an icon.
  - Inactive: no fill, text-2, with its icon; hover → `text`.
  - A `rule` line runs under the tab strip, from the last tab to the frame's end.
- **Compact (1 row):**
  - Active: an accent pill with on-accent text.
  - Inactive: text-2.
  - Alternative style (visualizer tabs): active = bold `text` with a `▔▔▔` underline in `accent` on the next row.

### 6.5 Nav item (sidebar)

- 1 row: icon (2 cells) + 2 spaces + label.
- Active: the whole item inside a rounded `accent` outline (3 rows: border, label row, border), label and icon in `accent`.
- Inactive: icon and label in `text`; hover → icon `accent`.
- Icon-only rail (Laptop): a 5×3 box per item, active outlined in `accent`.

### 6.6 List row (track): 3 rows

```
 ▶ 1  [thumb] Midnight Drive        The Midnight      ♡   5:07  ▂▅▃
```

- Columns: `#` 4 right-aligned · thumbnail 4×2 cells · gap 2 · Title (flex, `text`) · Artist (28%, `text-2`) · heart (2) · Duration (6, right, `text-2`) · indicator (3).
- Row 3 is a `rule` separator.
- **Playing row:**
  - a rounded `accent` frame drawn over its rule rows above and below;
  - `▶` + number in `accent`;
  - title bold;
  - indicator: an animated `▂▅▃ → ▅▃▂ → ▃▂▅` every 300 ms in `accent`, frozen `▃▃▃` in `text-2` when paused.
- Selected, focused list *(C6)*: a `▌` in `accent` in the row's first column, a `raise` fill across the row, title `text` bold. (A `raise` fill alone is 1.08:1 on `panel`: invisible.)
- Selected, unfocused list: the `▌` in `accent-dim`, no fill, title regular.
- Hover: `raise` fill.
- Agent rows *(C5)*: `◆` in `warn` in the indicator column; content row 2 shows `{reason}` in `text-3`.
- Queued rows: `Q2`, `Q3`… in `text-2` (the next one, `Q2`, in `accent`) in the `#` column, for songs already upcoming (§11): the queue's own numbers, where the playing song is 1.
- Without thumbnails (narrow layouts): 1 content row + no rule row.

### 6.7 Progress and sliders

- Progress (thick): 1 row. Fill `━` in `accent`, track `━` in `rule`, knob `●` in `accent`. The time label `3:28 / 5:07` sits above it in `text-2`. The knob moves smoothly (interpolated at 30 fps between position updates).
- Volume slider: the same, 12 cells, with the knob.
- Mouse: a click jumps there; dragging scrubs, with a preview time shown over the knob.

### 6.8 Waveform strip (Now Playing)

1 row (2 when there's room), eighth blocks `▁▂▃▄▅▆▇█` in `accent`, from live audio bands, at full card width. The silent baseline shows `▁` in `rule`. On pause it falls to that baseline with the §10 release (400 ms), then stops *(C9)*.

### 6.9 Keycap (hint bar)

- `╭──────╮` / `│Espacio│` / `╰──────╯`, collapsed to 1 row as `▐Espacio▌` with fill `raise`, text `accent`. Then the description in `text-2`.
- Groups are separated by 3 spaces.
- The hint bar changes with focus (focus-aware hints, §11).

### 6.10 Badges

- 1-row outlined pills `▐Premium▌`:
  - Premium: accent outline + accent text;
  - Free: accent-dim outline + text-2;
  - Not signed in: `warn` outline + `warn` text, with the hint "ytm login".
- Connection dot before "YT Music": ● accent = connected, ● warn = offline, ● error = daemon down.

### 6.11 Toast

- Bottom-right, above the hint bar (or on the status bar in small layouts).
- 1 row: `✓ En cola #3 · Título — Artista`.
- Slides in from the right over 150 ms. Stays 2.5 s, or 6 s for errors in `error`.

### 6.12 Menus (context menu, Windows, Theme)

- A rounded `accent` frame on `panel`.
- Items 1 row: icon, label `text`, shortcut keycap right-aligned in `text-3`.
- Hovered/selected item: an `active-fill` tint, an `accent` `▌` in its first cell and bold `accent` text (owner, 2026-12-06: no solid accent block outside the active tab pill).
- Separators: `rule`.
- Disabled item: label and keycap in `disabled`; it can't be hovered or chosen.
- Context menu contents *(C12)*, in order, shortcut keycap right-aligned (keys from §11.1):
  - On a song: Reproducir (Enter) · Reproducir a continuación (N) · Añadir a la cola (a) · ─ · Iniciar radio (o) · Ir al álbum (g b) · Ir al artista (g a) · ─ · Me gusta (L) · Añadir a playlist (P).
  - On a queue row: the song items, plus Quitar de la cola (d) after Añadir a la cola.
  - On a playlist or album: Abrir (Enter) · Reproducir · Aleatorio (H) · Añadir todo a la cola (a) · Iniciar radio (o).
  - EN: Play · Play next · Add to queue · Remove from queue · Start radio · Go to album · Go to artist · Like · Add to playlist; Open · Play · Shuffle · Add all to queue · Start radio.
- It opens at the pointer (or under the selected row with the Menu key), clamped to the screen; Esc, a click outside or a choice closes it; ↑ ↓ Enter and the item keys work while it's open.

### 6.13 Agent (DJ) *(C5)*

- Hidden until an agent has acted once (the agent log isn't empty).
- Tag: `◆` + text in `warn`. The `◆` is always there, so the tag never relies on color alone.
- States (one source of truth: the current track's `by` and the DJ switch):

  | State | When | DJ row | Now Playing |
  |---|---|---|---|
  | playing | the current track is the agent's and DJ is on | `◆ DJ · {mood}`, warn bold | Under the artist: `◆ Elegida por el agente · {reason}` / `◆ Agent pick · {reason}` (tag in warn bold, reason in text-2) |
  | queued | upcoming rows are the agent's, the current one is yours | `◆ DJ · {mood} · después` / `· next`, ◆ warn, text text-2 | nothing |
  | off | DJ off | `DJ · desactivado` / `DJ · off`, text-3 | nothing |

- The DJ row: the sidebar, after the moods. Tablet: the top of Explorar. Mini/Micro: only the `◆` before the title. When on and idle: `DJ · {n} artistas` / `DJ · {n} artists`, never a single taste artist. Clicking the row or pressing `D` toggles it. Toasts: `DJ desactivado · los agentes solo leen` / `DJ off · agents are read-only`; `DJ activado · los agentes pueden añadir` / `DJ on · agents may queue`.
- Mood reason: one row under the active mood, `text-3`, `“{reason}”`, truncated.
- Agent rows in lists: §6.6.
- Reason format: `{provenance} · {energy} · {vocals}`: `gusto: Daft Punk · tranquila · sin voz` / `taste: Daft Punk · calm · no vocals`.
- Agent mood change: a toast for 5 s (the §11 undo window): `◆ El agente puso {mood} · {n} en cola · u deshace` / `◆ Agent set {mood} · {n} queued · u undoes`. After `u`: `✓ Cola restaurada` / `✓ Queue restored`.
- Agent refused (you picked, or DJ off): a 2.5 s toast in `text-2`: `◆ El agente esperó: elegiste tú` / `◆ Agent waited: you picked`.
- A user mood pick: at once `{mood} · preparando…` / `{mood} · building…` in `warn`, then `{mood} · {n} canciones después de esta` / `{mood} · {n} songs after this one`.

### 6.14 Scrollbar *(C18)*

- None when every row fits.
- Otherwise, 1 col at the frame's inner right edge: a track `│` in `rule`, and a thumb `┃` in `accent-dim` (`accent` when the list is focused), with height max(1, round(visible² / rows)).

### 6.15 Search input *(C6)*

- 1 row inside a rounded frame: `accent` when focused, `accent-dim` otherwise.
- Placeholder in `text-3` when empty (§11).
- Caret `█` in `accent`, solid while typing; it blinks at 1 Hz (500/500 ms) 600 ms after the last key, starting "on".
- On focus with text present, the text is selected (`accent` fill, `on-accent` text); the first printable key replaces it; →, End and Backspace keep it.

## 7. Iconography

Nerd Font icons (Material Design `nf-md-*`) are used when available. Otherwise use the Unicode fallback, all single-width. The setting is `icons: nerd | unicode`, default `unicode`; `nerd` takes effect only while fontconfig lists a Nerd symbols font (checked at start). Without one it resolves to `unicode` (never tofu) and a one-time toast says `Nerd Font no instalada: iconos básicos · ytm fonts install`. Choosing Nerd in Settings installs the font first and switches only once it is confirmed. `ytm doctor` offers `ytm fonts install`, which installs Symbols Nerd Font Mono to `~/.local/share/fonts` (no sudo), then switches the setting to `nerd`.

| Meaning | Nerd Font | Unicode fallback |
|---|---|---|
| Home | nf-md-home | ⌂ |
| Search | nf-md-magnify | ⌕ |
| Library | nf-md-layers | ≡ |
| Playlists | nf-md-playlist_music | ☰ |
| Liked | nf-md-heart_outline / nf-md-heart | ♡ / ♥ |
| New playlist / add | nf-md-plus | + |
| More | nf-md-dots_horizontal | ⋯ |
| Play / Pause | nf-md-play / nf-md-pause | ▶ / ❚❚ (2 cells) |
| Prev / Next | nf-md-skip_previous / nf-md-skip_next | ⏮ / ⏭ |
| Shuffle / Repeat | nf-md-shuffle_variant / nf-md-repeat | ⇄ / ↻ |
| Queue | nf-md-format_list_bulleted | ☰ |
| Recommended | nf-md-creation | ✦ |
| Explore | nf-md-compass_outline | ◎ |
| Radio | nf-md-radio_tower | ((·)) (5 cells, label slot) |
| Now playing | nf-md-equalizer | ▐▌ |
| Album | nf-md-album | ◉ |
| Mood: Focus | nf-md-target | ◎ |
| Mood: Coding | nf-md-code_tags | ‹› |
| Mood: Gaming | nf-md-gamepad_variant | ◈ |
| Mood: Workout | nf-md-dumbbell | ↯ |
| Mood: Travel | nf-md-airplane | ✈ |
| Signal | nf-md-signal | ▂▄▆█ (4 cells) |
| Network | nf-md-wifi | ⇅ |
| Clock | nf-md-clock_outline | ◷ |
| Logo | a rounded box with ▶ | `▐▶▌` in accent |

No downloads icon or feature anywhere.

## 8. Layouts

ytm picks the first layout that fits on every resize (instant, no flicker). Coordinates are for the mock size; at other sizes, flex columns stretch and fixed ones keep their width.

### 8.1 Desktop: ≥ 150 cols and ≥ 40 rows (mock 160×48)

- Row 0, the status bar, no frame:
  - left: `▐▶▌ ytm  v2.6.0  ──→  YouTube Music (Terminal)`, with the logo in accent, "ytm" bold, and the version and title in text-2;
  - right: `▂▄▆█ Hi-Fi · 320 kbps   ⇅   Dom, 06 Dic 12:34`.
    - The signal glyph and "Hi-Fi · N kbps" are in accent, and only for Premium. Free shows `N kbps` in text-2. The kbps value is live.
    - While a track loads, the kbps shows `— kbps` in `text-3` *(C10)*.
    - The date and time are localized and update every minute.
- Row 1: `─` across in `rule`.
- Rows 2–44, three frames:
  - **Sidebar** (cols 0–23):
    - Nav: Inicio (active), Buscar, Biblioteca, Playlists, Me gusta.
    - A rule.
    - `+ Nueva playlist`, then the moods: Focus, Coding, Gaming, Workout, Viaje.
    - At the bottom: the mini spectrum (1 row, accent), then `● YT Music` and the tier badge.
    - The sidebar scrolls if needed; the playlist names live under Biblioteca/Playlists, not here.
  - **Center** (cols 25–86):
    - Frame "Reproduciendo ahora", rows 2–29:
      - the cover at 26×13 cells (rounded) at the top-left;
      - right of it: the title H1, the artist (text), "◉ Album" (text-2), a blank row, then the ♡ + ⋯ icon buttons;
      - the `◉ Album` line hides when the album equals the title (case-insensitive, ignoring `(feat. …)`) *(C17)*;      - under them: the waveform strip (2 rows), `3:28 / 5:07`, the progress bar;
      - the transport row: ⇄ ⏮ [❚❚ primary 7×3] ⏭ ↻, centered.
    - Frame with visualizer tabs, rows 30–44: Visualizador · Espectro · Ondas · Osciloscopio (compact tabs, underline style), then the visualizer area.
  - **Right** (cols 88–159), rows 2–44: tall tabs Cola (12) · Recomendado · Explorar · Radio; the header row `#  Título  Artista  Duración`; then 3-row track items (12 fit).
- Rows 45–47: the hint-bar frame with keycaps: Espacio Pausa/Reproducir · ← → Anterior/Siguiente · ↑ ↓ Navegar · Enter Seleccionar · L Me gusta · P Playlist · / Buscar · ? Ayuda.

### 8.2 Laptop: 110–149 cols and ≥ 30 rows (mock 128×40)

- Status bar shortened: `▐▶▌ ytm v2.6.0 ──→ YT Music`, with the right side `▂▄▆█ Hi-Fi · 320 kbps  ⇅  12:34`.
- Icon rail (cols 0–6): Inicio (active, outlined), Buscar, Biblioteca, Playlists, Me gusta, and `+`.
- Now Playing frame (cols 8–67): as Desktop, cover 24×12.
- Right frame (cols 69–127): tall tabs Cola (12) · Explorar, then the track list with titles truncated.
- No visualizer frame and no hint bar. `?` opens help, and `V` shows the visualizer as an overlay.

### 8.3 Tablet: 80–109 cols and ≥ 20 rows (mock 96×30; the owner's 81×22 lands here)

- Status: `▐▶▌ ytm ──→ YT Music` … `◷ 12:34`.
- Row 2: compact tabs `▶ Ahora` (active pill) · `☆ Cola (12)` · `◎ Explorar`.
- Content, the selected tab:
  - **Ahora:**
    - the cover (left, 20×10);
    - right of it: title, artist, album, ♡ + ⋯, and the waveform;
    - `3:28 / 5:07` and the progress bar;
    - the transport centered.
  - **Cola:** the track list (thumbnails only if ≥ 26 rows).
  - **Explorar:** moods and recommendations.
- Bottom nav, the last 3 rows: Inicio (active: accent icon + label + `▔` underline) · Buscar · Biblioteca · Playlists · Más.
- Degrade when short, in order: drop the waveform → drop the album line → icon buttons become bare icons → the cover shrinks to 12×6.

### 8.4 Mobile: < 80 cols and ≥ 14 rows (mock 56×28)

- Status: `▐▶▌ ytm` … `◷ 12:34`.
- Centered column:
  - the cover (as large as fits, max 24×12) with `‹` and `›` beside it (previous/next track);
  - the title bold, centered;
  - the artist in text-2;
  - `3:28 / 5:07`;
  - the progress bar;
  - the transport row.
- Bottom nav with icons only: ⌂ (active, outlined) ⌕ ≡ ☰ ♡.

### 8.5 Mini: rows 5–13 (any width ≥ 36)

One frame, 6 rows:
- a title line;
- a 6×3 cover, with title, artist and time to its right;
- the progress bar;
- the transport.

Extra rows show up next.

### 8.6 Micro: rows 1–4, or cols 20–35

One line, filled by priority: `▶ 1:23 Título ━━●── Artista 4:09`. More rows add `sig. ▸ título`, then keycaps, then a 1-row spectrum.

### 8.7 Nano: cols 12–19

`▶ 1:23 ♪`, centered.

### 8.8 Windows

The user can toggle panels at any size: Visualizer, Queue, Sidebar, Hint bar (`Alt+V`, `Alt+E`, `Alt+B`, `Alt+H`, or the Windows menu `W`). Visibility is remembered per size class. `F` makes the focused panel fullscreen. Panels the user turned on take space before defaults. The degrade order follows each layout's list.

Fullscreen visualizer overlay *(C15)*: a fullscreen visualizer shows a bottom row inside its frame for 4 s, on entering, on track change and on any toast:
- `▶ {title} — {artist}` (title `text` bold, artist `text-2`), with `1:23 / 4:43` right-aligned in `text-2`;
- an agent pick adds `◆ Agent pick · {reason}` (§6.13) above it;
- toasts show on this row while in fullscreen.

### 8.9 EQ *(C20, decided)*

- An optional panel, `Alt+G` (or the Windows menu), off by default and in no default layout. It's the real mpv `superequalizer`.
- Built only from §6 components: one column per band, each a vertical §6.7 slider (fill `accent`, track `rule`); the focused band shows its value (`+3 dB`) above it in `accent`; presets as §6.3 pills (the active one filled).
- Keys while focused: `←` `→` band, `↑` `↓` 1 dB. A change toasts `60 Hz · +3 dB`.

## 9. Images

### 9.1 Engines (setting `images`)

`auto | kitty | sixel | iterm | octant | sextant | half | off`. Auto picks the first that works:
1. kitty graphics protocol (kitty, Ghostty, WezTerm; detected by query);
2. iTerm2 inline images;
3. sixel (detected via DA1/XTSMGRAPHICS);
4. sextants (Symbols for Legacy Computing; Noto Sans Symbols 2 covers them);
5. half blocks.

Octants are opt-in, since few fonts have them.

### 9.2 Cell rendering (octant, sextant, half)

- For each cell, take its 2×4 / 2×3 / 1×2 pixels and find the 2-color split that minimizes error (k=2 on those pixels). Emit the glyph whose mask matches, with fg = the "on" color and bg = the "off" color.
- Apply Floyd–Steinberg error diffusion across cells at 0.6 strength.
- Cache per (url, cell size, engine) in memory (LRU 300) and on disk under `$XDG_CACHE_HOME/ytm/art/`.

### 9.3 Sizes

| Size | Use |
|---|---|
| Cover L | 26×13 cells (Desktop) |
| Cover M | 24×12 (Laptop) / 20×10 (Tablet) |
| Cover Mobile | as large as fits, max 24×12 |
| Thumbnail | 4×2 |
| Mini | 6×3 |

Square art, centered, with rounded corners (§5). Video thumbnails (16:9) are center-cropped to square, never letterboxed.

Before cropping, trim rows and columns whose mean luminance is < 6 % (YouTube video thumbnails are 4:3 with black bars baked in, so a plain center crop keeps them), then center-crop to square *(C16)*.

### 9.4 Album accent

When accent = Album:
- Take the cover's most saturated color among its 40% brightest pixels.
- Clamp it to HSL saturation ≥ 0.55 and lightness 0.55–0.70.
- Recompute every derived token, crossfading 300 ms per track change.
- If contrast fails, fall back to the default accent (Ámbar).

## 10. Visualizers

Tabs and the `v` key cycle through them. All are driven by real audio analysis (2048 FFT, 60 fps while visible and playing).

**v1.4 (owner, 2026-12-06: "Waves can improve a lot, add more visualizers").** Eight, in this order: Visualizador (Terrain), Espectro, Ondas, Osciloscopio, Espejo (Mirror), Radial, Espectrograma (Spectrogram), Sol (Sun). `V` cycles all eight; `ytm viz <terrain|spectrum|waves|scope|mirror|radial|spectrogram|sun>` and MCP pick one; Settings › Visualizador sets the default. When the tabs don't fit the frame, they scroll to keep the active one in view, with `‹` / `›` for the hidden ones. Every one: real bands, beat and energy; the accent ramp only (bg → accent-dim → accent → mix(accent, white, 0.5)), so it works in every theme; edge to edge; still while paused; draw cost p95 ≤ 1.3 ms at 250×80.
- **Ondas, redone:** three ribbons in braille (bass at the back, 3 dots thick; mid 2; treble 1), each a sum of two sines whose amplitude follows its band (90 ms smoothing) and whose phase runs with it; a fading glow of dim dots under each; the bass ribbon swells and brightens on the beat.
- **Espejo:** the reference's Now Playing waveform, symmetric up and down from the middle row in half-row steps, brighter at the tips, a gap column between bars, `·` where quiet.
- **Radial:** spokes around a circle (bass at the top, mirrored to both sides, treble at the bottom), longer and brighter with their band; a centre ring that grows with the energy and the beat.
- **Espectrograma:** a waterfall, frequency across, the newest at the top, two time steps a cell (upper half blocks, fg newer, bg older), the whole height in about 3 s.
- **Sol:** a striped half sun on the horizon in the top of the accent ramp, its lower stripes widening with the bass; under it a braille perspective grid running toward you with the tempo.
- Not built: VU and the stereo scope (the decoder hands ytm one mixed channel, so a stereo meter would be invented data).
- On pause, bars, peaks, Terrain and Ondas release over 400 ms (levels × exp(−dt/120 ms); peaks keep falling with their gravity), then stop *(C9)*.
- On track start, levels and peaks reset to 0: no peaks carried over from the previous song *(C10)*.
- With no audio data 3 s into a track: `Sin señal` / `No signal`, centered in the visualizer area in `text-3` *(C1)*.
- **Visualizador (Terrain):**
  - a synthwave perspective wireframe drawn in braille, in the accent ramp;
  - 24 depth lines scroll toward the viewer at 0.6 + 2.5·energy lines/s;
  - each line's height profile is the current spectrum, smoothed and mirrored left/right from the center;
  - lines fade with distance toward `accent-dim`;
  - a horizon glow row in `rule`.
- **Espectro:** bars with eighth blocks and falling peaks, in the accent ramp.
- **Ondas:** a smooth waveform, filled under the line with `▁…█` at 50%.
- **Osciloscopio:** a braille scope with a 6-frame trail; points = 2×width, clamped (no clipping).

## 11. Interaction

- Search is focused on launch, with the placeholder "Busca canciones, álbumes y artistas · / para buscar". Typing goes to search until Esc; hotkeys work only when focus is outside the input.
- `?` opens the keys overlay. The hint bar shows the keys for the focused area.
- **Mouse:**
  - Click selects; double click = Enter (play).
  - Right click opens the context menu.
  - The wheel scrolls.
  - Drag scrubs the progress and volume.
  - A click on a tab or nav item switches.
- **Queue feedback:** a toast `✓ En cola #N · …`, `Q1/Q2` markers on queued rows, a 600 ms flash on the added row, `u` undoes for 5 s.
- Errors are human, persistent where state is broken (offline, signed out, mpv missing, daemon down), and offer a key: `R` reintentar / retry, `Ctrl+L` iniciar sesión / log in (§11.1, §11.4).

### 11.1 Keymap *(C2, with the decisions)*

One table drives the keys, the hint bar (§11.3), the `?` overlay (§11.2) and the context menu (§6.12). It resolves DESIGN v1's conflicts: §8.1's hint bar `L Me gusta` stays, so log in moves to `Ctrl+L`; `← →` are previous/next as in the owner's hint bar, so seek moves to `Shift+← →` and `, .`; `R` is retry and shows only in fault states, so radio is `o`.

| Key | es | en | Scope |
|---|---|---|---|
| Espacio / Space | Pausa / Reproducir | Pause / Play | global |
| ← → (also p · n) | Anterior · Siguiente | Previous · Next | global, outside lists and the input; in an open list `←` = back |
| Shift+← → · `,` `.` | −5 s · +5 s | −5 s · +5 s | global |
| + − | Volumen | Volume | global |
| ↑ ↓ · j k | Navegar | Navigate | lists |
| Inicio Fin RePág AvPág / Home End PgUp PgDn | Saltar | Jump | lists, nav |
| Enter | Reproducir / Abrir | Play / Open | lists; on an artist or album name: open its page |
| a | Añadir a la cola | Add to queue | song rows: after your picks, before autoplay |
| N | Reproducir a continuación | Play next | song rows |
| H | Aleatorio | Shuffle play | playlist, album, results |
| d | Quitar | Remove | queue |
| Shift+↑ ↓ | Mover | Move | queue |
| u | Deshacer (5 s) | Undo (5 s) | queue add, remove, agent mood |
| L | Me gusta | Like | global |
| Ctrl+L | Iniciar sesión | Log in | global |
| R | Reintentar | Retry | only in fault states (§11.4) |
| o | Iniciar radio | Start radio | the selected song, else the playing one |
| g a · g b | Ir al artista · Ir al álbum | Go to artist · Go to album | the selected song, else the playing one |
| s · r | Aleatorio sí/no · Repetir | Shuffle on/off · Repeat | global |
| D | DJ sí/no | DJ on/off | global |
| m | Moods | Moods | global |
| P | Añadir a playlist | Add to playlist | song rows |
| v · V | Siguiente visualizador · Visualizador encima | Next visualizer · Visualizer overlay | §10, §8.2 |
| Alt+V Alt+E Alt+B Alt+H Alt+G · W | Paneles · Ventanas | Panels · Windows | §8.8, §8.9 |
| F · Esc | Pantalla completa · Salir | Fullscreen · Exit | focused panel |
| Tab · Shift+Tab | Siguiente panel | Next panel | global |
| / | Buscar | Search | global |
| ? | Ayuda | Help | global |
| q · Ctrl+C | Salir: el menú de salida | Quit: the quit menu | global |
| q q | Minimizar · la música sigue | Minimize · music keeps playing | global |
| Q Q | Detener y salir | Stop and quit | global |

**Quit menu.** `q` (or Ctrl+C) opens a centered §6.12 menu titled `Salir` / `Quit`:

1. `Minimizar · la música sigue` / `Minimize · music keeps playing` (key `m`, the default: Enter). The UI closes, the daemon keeps playing, and the shell prints `ytm sigue sonando · ytm para volver · ytm stop para detener` / `ytm keeps playing · ytm to come back · ytm stop to stop it`.
2. `Detener y salir` / `Stop and quit` (key `d`). Playback and the daemon stop, the UI closes.
3. `Cancelar` / `Cancel` (Esc).

Rows are clickable. `q` again minimizes (q q), `Q` stops and quits, and `q` then another letter goes to the search ("queen"). Narrow windows (Mini) use the short label `Minimizar` / `Minimize`. Micro and Nano have no room for the menu: `q q` minimizes and `Q Q` stops, with the one-line hint `q q minimiza · Q Q detiene`. The same two actions are `ytm quit` / `ytm stop` (and MCP), are listed in `?` and in the Windows menu, and Settings › About mentions them.

### 11.2 Keys overlay *(C3)*

- `?` opens it; `?` or Esc closes it.
- A §6.12 frame (rounded `accent` on `panel`), centered, up to 76×22, titled `╭─ ? Teclas ─╮` / `Keys`. At Mobile and below it fills the screen and scrolls.
- Four groups, side by side (stacked below 76 cols), each with an H2 heading. Rows are a 1-row keycap (§6.9) plus a description in `text-2`. Content comes from §11.1:
  - Reproducción / Playback
  - Navegar / Browse
  - Cola / Queue
  - Vista / View (includes `q` and `Q`)
- The group of the focused area comes first.

### 11.3 Hints per focus *(C4)*

| Focus | es | en |
|---|---|---|
| Player | Espacio Pausa · ← → Anterior/Siguiente · , . ±5 s · L Me gusta | Space Pause · ← → Previous/Next · , . ±5 s · L Like |
| Song list | Enter Reproducir · a Añadir · N A continuación · o Radio | Enter Play · a Add · N Play next · o Radio |
| Playlist / album list | Enter Abrir · H Aleatorio · Esc Atrás | Enter Open · H Shuffle · Esc Back |
| Queue | Enter Saltar aquí · d Quitar · Shift+↑↓ Mover · u Deshacer | Enter Jump here · d Remove · Shift+↑↓ Move · u Undo |
| Mood item | Enter Las próximas canciones siguen este mood | Enter The next songs follow this mood |
| Search input | Enter Buscar · ↑↓ Sugerencias · Esc Salir | Enter Search · ↑↓ Suggestions · Esc Leave |
| Visualizer | v Modo · F Pantalla completa | v Mode · F Fullscreen |
| Any fault | the fix key first (§11.4) | the fix key first |

- The Space label follows the state: Pausa while playing, Reproducir while paused.
- `/ Buscar` (when the input isn't focused) and `? Ayuda` are always the last two caps and are never dropped. Drop from the left.
- Layouts without a hint bar (§8.2–§8.7): the status bar's right end always shows `? Ayuda`.

### 11.4 Fault states *(C1)*

- A fault is a state, not a toast: it stays until its cause clears (a successful play, a reconnect, a sign-in).
- Precedence: daemon down › mpv missing › no sound device › offline › signed out.
- Where it shows:
  - Status bar: the connection dot (§6.10) in the fault's color, then the short text.
  - Now Playing frame: it replaces the title block. `✕` and the title (H1, `text`), the help line (`text-2`), then the keycap of the fix. The cover area is an empty rounded outline in `disabled`.
  - Mini and Micro: the one line becomes `✕ {short} · {key}` in the fault's color.
  - The hint bar's first keycap is the fix.

| id | Color | Short (es / en) | Title (es / en) | Help (es / en) | Key |
|---|---|---|---|---|---|
| fault.daemon | error | Reproductor parado / Player stopped | El reproductor se ha parado / The player stopped | Pulsa R para arrancarlo / Press R to start it again | R |
| fault.mpv | error | Falta mpv / mpv missing | Falta el reproductor (mpv) / The player (mpv) is missing | Instálalo con `sudo apt install mpv` y pulsa R / Install it with `sudo apt install mpv`, then press R | R |
| fault.audio | error | Sin audio / No sound | No hay salida de audio / No sound device found | Comprueba que PipeWire o PulseAudio estén en marcha y pulsa R / Check that PipeWire or PulseAudio is running, then press R | R |
| fault.offline | warn | Sin conexión / Offline | Sin conexión / You're offline | R reintenta / R retries | R |
| fault.signedOut | warn | Sin cuenta / Not signed in | YouTube pide iniciar sesión / YouTube wants you signed in | Pulsa Ctrl+L para usar la sesión de Chrome / Press Ctrl+L to use your Chrome session | Ctrl+L |

### 11.5 First run and empty states *(C7)*

- Launch with nothing playing:
  - search is focused (§11);
  - the right frame lists Inicio's first shelf as track rows under that shelf's name;
  - hint: `↓ Elige una · o escribe para buscar` / `↓ Pick one · or type to search`. ↓ from the input moves into the list; Enter plays.
  - If Home failed: `Escribe una canción, artista o álbum y pulsa Enter` / `Type a song, artist or album, then Enter`.
- Now Playing with nothing playing: the cover area is an empty outline in `disabled`, H1 `Nada sonando` / `Nothing playing`, Meta `/ para buscar · ? para ver las teclas` / `/ to search · ? for keys`.
- Empty lists say what to do and never repeat the placeholder:
  - Cola: `La cola está vacía · pulsa A en una canción para añadirla` / `Queue is empty · press A on a song to add it`.
  - No results: `Sin resultados para "{q}"` / `No results for "{q}"`.

## 12. Language

- Every string comes from one table keyed by id, `es` and `en` both complete. The language is automatic, for the TUI and every CLI command, in this order: the one saved in Settings (the Theme/Settings panel, `ytm lang en|es`, `ytm config set lang en|es`; state.json `ui.lang`); then `YTM_LANG`; then the system locale (`LC_ALL`, then `LC_MESSAGES`, then `LANG`; Intl's locale when none is set, as on Windows); then English. Spanish only when the locale is Spanish (`es`, `es_ES.UTF-8`, `es-419`); `C`, `POSIX` and every other locale are English.
- Dates and times use the locale (`Dom, 06 Dic 12:34` / `Sun, Dec 06 12:34`).

| id | es | en |
|---|---|---|
| nav.home | Inicio | Home |
| nav.search | Buscar | Search |
| nav.library | Biblioteca | Library |
| nav.playlists | Playlists | Playlists |
| nav.liked | Me gusta | Liked |
| nav.more | Más | More |
| nav.newPlaylist | Nueva playlist | New playlist |
| mood.focus / coding / gaming / workout / travel | Focus / Coding / Gaming / Workout / Viaje | Focus / Coding / Gaming / Workout / Travel |
| np.title | Reproduciendo ahora | Now playing |
| tab.now / queue / recommended / explore / radio | Ahora / Cola ({n}) / Recomendado / Explorar / Radio | Now / Queue ({n}) / Recommended / Explore / Radio |
| col.title / artist / duration | Título / Artista / Duración | Title / Artist / Duration |
| viz.terrain / spectrum / waves / scope | Visualizador / Espectro / Ondas / Osciloscopio | Visualizer / Spectrum / Waves / Oscilloscope |
| key.playPause / prevNext / navigate / select / like / playlist / search / help | Pausa/Reproducir / Anterior / Siguiente / Navegar / Seleccionar / Me gusta / Playlist / Buscar / Ayuda | Play/Pause / Previous / Next / Navigate / Select / Like / Playlist / Search / Help |
| key.space | Espacio | Space |
| status.connected | YT Music | YT Music |
| tier.premium / free / none | Premium / Free / Sin cuenta | Premium / Free / Not signed in |
| toast.queued | En cola #{n} · {title} — {artist} | Queued #{n} · {title} — {artist} |
| search.placeholder | Busca canciones, álbumes y artistas | Search songs, albums and artists |

Errors and toasts *(C8; keys per §11.1)*. Errors map to these strings, keep their case and last 6 s (§6.11); never a raw URL, path or exception.

| id | es | en |
|---|---|---|
| err.socket | El reproductor se ha parado · R lo reinicia | Player stopped · press R to restart it |
| err.offline | Sin conexión · R reintenta | You're offline · R retries |
| err.auth | YouTube lo ha rechazado · Ctrl+L para iniciar sesión | YouTube refused that · Ctrl+L to sign in again |
| err.loading | No se pudo reproducir · la salto | Couldn't play this song · skipping it |
| err.audio | Sin salida de audio · ¿está tu audio en marcha? | No sound device · is your audio running? |
| err.unavailable | Canción no disponible | Song unavailable |
| err.like | No se pudo marcar Me gusta | Couldn't like this song |
| err.likeNothing | Pon una canción y luego pulsa L | Play a song first, then L likes it |
| err.signedOut | Inicia sesión para eso · Ctrl+L | Sign in for that · Ctrl+L |
| toast.liked | ♥ En Me gusta · L otra vez lo quita | ♥ In Liked · L again to undo |
| toast.unliked | ♡ Quitada de Me gusta | ♡ Removed from Liked |
| toast.shuffle | ⇄ Aleatorio activado / desactivado | ⇄ Shuffle on / off |
| toast.repeat | ↻ Repetir activado / desactivado | ↻ Repeat on / off |
| toast.playNext | Suena a continuación · {title} | Plays next · {title} |
| toast.signedIn | ✓ Sesión iniciada como {name} | ✓ Signed in as {name} |
| exit.stillPlaying | ytm sigue sonando · ytm para volver · ytm stop para detener | ytm keeps playing · ytm to come back · ytm stop to stop it |

Strings not listed are written in both languages by the implementer, in the same tone: short, sentence case, no jargon.

## 13. Motion

| What | Duration / curve |
|---|---|
| Theme or accent change | 300 ms ease-out cubic |
| Toast in | 150 ms ease-out; out 120 ms |
| Progress knob | interpolated at 30 fps |
| Playing indicator | 300 ms steps |
| Row flash on queue | 600 ms ease-out from accent at 35% to transparent |
| Tab and nav switch | instant |
| Visualizers | 60 fps while visible and playing |
| Terrain | 30 fps (its lines move ≤ 3.1 lines/s) *(C11)* |
| Pause release | 400 ms, then 0 frames *(C9)* |
| Track loading | the primary button's icon blinks at 4 Hz (125/125 ms, step) until audio starts *(C10)* |
| Terminal blurred (focus reporting, `?1004`) | ≤ 20 fps; after 60 s blurred, time only (1 fps); full rate again on focus *(C11)* |
| No visualizer, spectrum or waveform on screen | no audio analysis; the time ticks on the second boundary *(C11)* |
| A frame where no cell changed | writes 0 bytes *(C11)* |

Nothing else animates. Idle (paused, nothing visible animating) redraws 0 frames.

## 14. Don'ts

- No window controls (– □ ×) or traffic lights: the terminal has them.
- No downloads.
- No emoji, no double-width glyphs, no ASCII-art logos.
- No second accent color. Blue selections, metal and bevels are gone.
- No bevel rails (`▏▕▁▔`) next to rounded corners.
- No text below 4.5:1, no ALL CAPS, no letter-spacing.
- Never letterbox a cover.

---

## 15. Resolutions v1.1 (2026-12-06, from rendering the v3 mockup; these override earlier sections)

1. Icons: ☰ (U+2630) is double-width in Unicode 16. Queue uses `≣`, Playlists uses `♫`, Library keeps `≡`. Tablet's "Cola" tab uses `≣`.
2. Tablet degrade order (§8.3): first shrink the cover to 16×8, then to 12×6; then drop the waveform; then drop the album line; then turn icon buttons into bare icons. Keep everything that fits.
3. Mini (§8.5) needs 7 rows (frame top + 5 content + frame bottom), so it covers rows 7–13. Rows 5–6 use Micro.
4. List row (§6.6), second content row: the album in `text-3`, aligned under the title.
5. Corner cutting (§5) applies only to images ≥ 6 cols wide. Thumbnails keep square corners.
6. Active icon button keeps outline + fill, as rendered.
7. Badges (§6.10): no `▐…▌` caps. Use a leading glyph instead: `✦ Premium` in accent bold, `◇ Free` in text-2, `! Sin cuenta · ytm login` in warn.
8. Launch focus (§11): on first run (no play history) ytm opens on Buscar with the field focused. Later runs open on Inicio with no field focused. Any letter key then acts as a hotkey, except that typing while Buscar is focused stays in the field.
9. Quit: `q` shows the toast "Pulsa q otra vez para salir · la música sigue" / "Press q again to quit · music keeps playing", and a second `q` within 1.5 s closes the UI. `Q` (Shift) stops music and quits. Ctrl+C = q twice.
10. text-3 below 4.5:1 is auto-nudged per §3.2 (default lands at 4.6:1). Expected.

## 16. Resolutions v1.2 (2026-12-06, answers to docs/DESIGN-ISSUES.md #1–#12)

- #2 Artist and album pages: adopt the implemented design. One frame titled `◉ {album}` / `{artist}`, then an H1 row, a Meta row, the pills `Reproducir · Aleatorio · Radio`, then §6.6 track rows (an artist page adds an Albums shelf).
- #3 Theme panel: adopt it as §6.16, a §6.12 menu with background, accent, language, icons and images, plus a Caption row per token showing its measured contrast.
- #4 The status bar shows the app's real version, not a literal.
- #5 Tablet `Más` opens the Windows menu plus Theme.
- #7 `on-accent` = the darker of `bg` and `#04110A` by luminance; the default is `#070B09`.
- #8 With the Ámbar accent, `warn` = `#FF5A8C`, not `#FF7A3D`.
- #9 Inactive tall tabs: no outline, `text-2`, as §6.4 says. The mockup's outline is dropped.
- #10 List row 2 = `{album} · {reason}` for agent-picked rows, `{album}` otherwise, in `text-3`.
- #11 Badge states: Hover = `raise` fill; Active = its color as fill with on-accent text; Disabled = `disabled`.
- #12 §9.1: sixel and iTerm2 apply "when the renderer supports them"; until then `auto` = kitty (kitty, Ghostty and WezTerm, outside tmux/screen), else sextants.

## 17. Large pixel icons (v1.3, 2026-12-06, owner: "the icons are too small, none is big")

**Icon safe area (owner, 2026-12-06: "all icons must always be respected and have a safe area").** Every icon owns a fixed slot: its drawn size plus at least 1 blank cell left and right. Nothing else (text, frames, hover fills' glyphs, other icons, toasts) draws in the slot or its safe cells, and the icon is never clipped, shrunk or overlapped. Labels start after the safe cell; when space is short the label is truncated, never the icon. Images (kitty, sixel) are sized from the terminal's real cell px to fit the slot; glyph fallbacks are centered in the same slot. Every redraw (hover, focus, toast, resize) draws the icon intact. Checked on the canvas by `test/icon-safe-area.test.ts` (every size class, ES/EN, the main views, after hovering every interactive element) and in real terminals by `npm run check:xtermjs`. Explore's mood rows use each mood's own icon, as the sidebar does.

Single-cell glyphs stay for dense places only: list rows, keycaps, Micro/Nano, inline text. Everywhere an icon is the main affordance, draw it as a pixel icon: an image (kitty, sixel, iTerm2 inline images) of the line icon at the sizes below, in the component's icon color on its fill.

**Without images (decided 2026-12-07, QA r3 H2): centered single-cell glyphs.** The owner rejected icons drawn as sextant bitmaps as unreadable during the pixel-icons work (an auto-rasterized 8×6 px heart or plus is a blob). In terminals without images (VTE/Ptyxis, Terminal.app, iTerm2 before 3.5, xterm without sixel, Alacritty, tmux), every icon below is its §7 single-cell glyph, centered in the same slot with its safe area (the layout doesn't move); the transport keeps its multi-cell glyph forms (wedge triangles where the terminal draws them, box-drawn shuffle and repeat). Buttons around them are rounded single-line boxes (`╭───╮`, QA r3 M9). Every glyph is one the profile's fonts have: macOS terminals only use what SF Mono or Menlo has (src/ui/glyphs.ts, test/macos-glyphs.test.ts), never a "?" box.

| Where | Icon size (cells) | Bitmap (px, sextant) | Container |
|---|---|---|---|
| Primary play/pause (Now Playing, Mobile, Tablet) | 5×3 | 10×9 | Icon button 9×5 (rounded frame, §6.1 states) |
| Transport secondaries: ⏮ ⏭ shuffle repeat | 3×2 | 6×6 | bare, 1 col gap; hover/active colors as §6.2 |
| Now Playing actions: ♡ + ⋯ | 3×2 | 6×6 | Icon button 7×4 |
| Sidebar nav (Desktop) and icon rail (Laptop) | 3×2 | 6×6 | nav item 2 rows tall; the rail box 7×4 |
| Bottom nav (Tablet/Mobile) | 3×2 | 6×6 | icon above the label (Tablet) / icon only (Mobile) |
| Status-bar logo | 3×2 | 6×6 | the play triangle in a rounded square, accent |
| Tab icons (tall tabs) | 2×1 | 4×3 | inline before the label |

- The images are the Lucide line icons (src/ui/icons/lucide.ts), rasterized at 2× the cell's px by ffmpeg's librsvg, or by ytm's own rasterizer where ffmpeg has none (Homebrew's, ytm's provisioned one: src/ui/icons/svg-raster.ts).
- ~~Hand-drawn 6×6 / 10×9 bitmaps through the cell engine~~: dropped (see "Without images" above).
- Layout impact: Desktop and Laptop transport rows grow to 5 rows; the Now Playing card's waveform drops to 1 row if needed. Tablet keeps 3×2 transport icons and a 7×3 primary when fewer than 26 rows. Mobile uses the 9×5 primary.
- `ytm dev components` shows the full icon set at both sizes in all four states.

## 18. Settings, and bigger icons everywhere (v1.4, 2026-12-06, owner feedback on a wide terminal)

- **Icons:** extend §17 to every icon that has the room. List-row hearts and the playing indicator become 2×2-cell pixel icons (4×6 px), vertically centered on the row's 2 content rows. Tab icons are 2×1, status-bar icons 2×1, and mood icons in the sidebar 3×2 like nav. Only keycaps, inline text, and Micro/Nano keep single-cell glyphs.
- **Settings is always one click or key away:**
  - Desktop: the sidebar's last item, pinned to its bottom above the mini spectrum: `⚙ Ajustes / Settings`.
  - Laptop: the last rail icon.
  - Tablet: under `Más`.
  - Mobile: a ⚙ at the right of the status bar.
  - Key `,` everywhere. The palette command `ytm settings` opens it in the running UI.
- **Settings panel (replaces §16 #3's Theme panel):** a centered §6.12 frame titled `⚙ Ajustes`, 64×24 on Desktop, full-screen on small layouts. Its sections are vertical tabs on the left:
  1. Apariencia / Appearance: background presets + custom hex, accent presets + Álbum, each previewed live with a swatch; measured contrast captions.
  2. Idioma / Language: Español, English.
  3. Iconos / Icons: Unicode or Nerd Font, plus "Install Nerd Font" (runs `ytm fonts install`).
  4. Imágenes / Images: auto, kitty, sextants, half blocks, off, each with a 6×3 preview of the current cover.
  5. Visualizador / Visualizer: default mode, show or hide the panel.
  6. DJ: on/off, and "undo the agent's last change".
  7. Cuenta / Account: tier badge, signed-in name, log in / log out.
  8. Acerca de / About: version and links.
- **Behavior:** every change applies live (with the 300 ms theme crossfade) and persists. Esc closes. Arrows and Enter navigate. The mouse works. Every setting is also an action in the registry (CLI `ytm config …`, MCP `ytm_config_set`).
- **Wide terminals (≥ 200 cols):** Desktop gives the extra width to the Now Playing column first (cover up to 40×20), then to the queue. The visualizer frame stretches its bars and terrain to the full frame width; it never draws centered in a wide empty frame.
