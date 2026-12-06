# DESIGN.md issues

Gaps and conflicts found while building ytm to `docs/DESIGN.md`. DESIGN.md wins; each issue says
what the code does meanwhile and proposes a fix for the art bible. Nothing here changes the look
on its own.

| # | Where | Issue | What the code does | Proposed fix |
|---|---|---|---|---|
| 1 | Sources | The validated v3 mockup `ytm-home.html` landed after phase 1, together with DESIGN.md §15 (synced into docs/DESIGN.md). | Components follow DESIGN.md + §15; the mockup is the visual reference. | None. |
| 2 | §8, §11 | Artist and album pages aren't designed, but the owner asks for them (click on, or Enter over, an artist/album name). | One frame in the right (or only) content area, titled `◉ {album}` / `{artist}`, built from existing components: an H1 title row, a Meta row (`{year} · {n} canciones` / artist subscribers), `▐ Reproducir ▌` `▐ Aleatorio ▌` `▐ Radio ▌` pills (§6.3), then §6.6 track rows; an artist page adds compact tabs Canciones · Álbumes. Esc / `←` goes back. | Add §8.10 "Artist and album pages" with the above. |
| 3 | §3.2 "The Theme panel" | The Theme panel is named but not drawn. | A §6.12 menu titled `Tema` / `Theme`: background presets, accent presets, language, icons, images; the measured contrast ratios as a Caption row per token. | Add §6.16 Theme panel. |
| 4 | §8.1 status bar | `v2.6.0` is the mock's version; ytm's is `package.json`'s. | Shows the real version. | Write "the app's version" instead of a literal. |
| 5 | §8.3 Tablet nav `Más` | Its target isn't defined. | Opens the Windows menu (§8.8) plus Theme. | State it in §8.3. |
| 6 | §12 `search.placeholder` vs A32 | The placeholder promises albums and artists; search returned songs only. | Search shows Artists and Albums groups above the songs (A32, first option). | None: the code now matches the text. |
| 7 | §3.2 `on-accent` | "darkest of bg / `#04110A`" gives `bg` for Midnight (bg is darker), but the table's default says `#04110A`. The v3 mockup shows `#070B09` (= bg). | Picks the darker by luminance (`#070B09` by default), like the mockup. | Change the default column to `#070B09`. |
| 8 | §3.2 C13 | With the Ámbar accent, `warn` becomes `#FF7A3D`, whose hue is 18° from the accent (1.4:1). The `◆` keeps the tag readable, but the two still sit close. | As decided (`#FF7A3D`). | Consider `#FF5A8C` (pink) for warn under Ámbar. |
| 9 | §6.4 vs mockup | The v3 mockup outlines inactive tall tabs in `accent-dim`; §6.4 says "Inactive: no fill, text-2". | Follows §6.4 (no outline). | Decide one; if outlined, add it to §6.4. |
| 10 | §6.6 row 2 vs §15.4 | C5 put an agent row's reason on content row 2; §15.4 puts the album there. | Row 2 = `{album} · {reason}` for agent rows, `{album}` otherwise, `text-3`. | State it in §15.4. |
| 11 | §6.10 badge states | §15.7 defines the badge's look but not Hover/Active/Disabled. | Hover: `raise` fill; Active: its color as fill with on-accent text; Disabled: `disabled`. | Add the states. |
| 12 | §9.1 engines | tui (the renderer) draws kitty-protocol images but has no sixel or iTerm2 inline-image path, and its diffing cell renderer can't host raw image escapes. | `auto` picks kitty when the terminal is kitty, Ghostty or WezTerm (not inside tmux/screen), else sextants; `sixel` and `iterm` settings fall back to sextants. | Keep sixel/iTerm2 in §9.1 as "when the renderer supports it", or drop them. |
