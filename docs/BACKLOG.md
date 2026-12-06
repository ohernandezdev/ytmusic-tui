# Backlog

Low-severity findings from the QA rounds, and known limits. Nothing here blocks a release.

| # | From | What | Notes |
|---|---|---|---|
| 1 | build | Sixel and iTerm2 inline images | The renderer (tui) has no path for them; covers fall back to sextants (DESIGN-ISSUES #12). |
| 2 | build | "Añadir a playlist (P)" in the song menu is disabled | No playlist-edit RPC yet. |
| 3 | build | No-vocals moods can still be mostly vocal | When the owner's taste has few instrumental versions, the queue fills with the calmest vocal songs (energy cap holds). |
