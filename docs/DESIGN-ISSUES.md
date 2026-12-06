# DESIGN.md issues

Gaps and conflicts found while building ytm to `docs/DESIGN.md`. DESIGN.md wins; each issue says
what the code does meanwhile and proposes a fix for the art bible. Nothing here changes the look
on its own.

| # | Where | Issue | What the code does | Proposed fix |
|---|---|---|---|---|
| 1 | Sources | The validated mockup `ytm-home.html` (and its DESIGN-ISSUES notes) didn't exist in the local mockups folder when this work started (2026-12-06). | Built from DESIGN.md alone. | None needed; compare once the mockup lands. |
| 2 | §8, §11 | Artist and album pages aren't designed, but the owner asks for them (click on, or Enter over, an artist/album name). | One frame in the right (or only) content area, titled `◉ {album}` / `{artist}`, built from existing components: an H1 title row, a Meta row (`{year} · {n} canciones` / artist subscribers), `▐ Reproducir ▌` `▐ Aleatorio ▌` `▐ Radio ▌` pills (§6.3), then §6.6 track rows; an artist page adds compact tabs Canciones · Álbumes. Esc / `←` goes back. | Add §8.10 "Artist and album pages" with the above. |
| 3 | §3.2 "The Theme panel" | The Theme panel is named but not drawn. | A §6.12 menu titled `Tema` / `Theme`: background presets, accent presets, language, icons, images; the measured contrast ratios as a Caption row per token. | Add §6.16 Theme panel. |
| 4 | §8.1 status bar | `v2.6.0` is the mock's version; ytm's is `package.json`'s. | Shows the real version. | Write "the app's version" instead of a literal. |
| 5 | §8.3 Tablet nav `Más` | Its target isn't defined. | Opens the Windows menu (§8.8) plus Theme. | State it in §8.3. |
| 6 | §12 `search.placeholder` vs A32 | The placeholder promises albums and artists; search returned songs only. | Search shows Artists and Albums groups above the songs (A32, first option). | None: the code now matches the text. |
