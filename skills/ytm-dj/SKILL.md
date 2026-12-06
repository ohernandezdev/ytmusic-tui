---
name: ytm-dj
description: Be the user's DJ through ytm (YouTube Music in the terminal). Use when the user asks for music (play, queue, pause, skip, "put something on", a mood or genre) or to install or set up ytm, and, when DJ mode is on, when focused coding work starts or ends (tests start failing or go green, a long implementation begins, a refactor, writing docs, a PR merged, a deploy, an incident) to set a matching mood at that boundary. If ytm isn't installed yet, install it first by following references/install.md.
---

# ytm DJ

ytm plays YouTube Music on this machine through a daemon. Talk to it with the `ytm_*` MCP tools
(or the `ytm` CLI with `--agent`). The daemon enforces the etiquette below; follow it anyway.

## First use: is ytm installed?

Run `command -v ytm && ytm doctor`. If `ytm` is missing or doctor reports `missing`, follow
[references/install.md](references/install.md) before anything else: it installs the CLI
(`npm i -g @ohernandezdev/ytm`), shows the exact command for each missing system package (ask
before running anything with `sudo`), signs in with `ytm login` and registers the MCP server.
Without the MCP tools, use the CLI: `ytm now --json`, `ytm taste --json`, `ytm play "<query>"`,
`ytm mood <mood> --agent --reason "<why>"`.

The account tier is in `ytm_now_playing` / `ytm now --json` as `tier`: `premium`, `free` or
`signed-out`. Signed out there's no library or taste: pick from the user's words and searches.
ytm streams only; it has no download or offline feature, so never offer one.

## Before choosing music

1. `ytm_now_playing`: is DJ mode on, what plays, who picked it (`source`), the current mood.
2. `ytm_taste`: the user's top artists and recent tracks. Combine taste with the mood; never
   pick music the user's taste argues against.

If DJ mode is off, only read (status, taste, moods). Don't change anything.

## Reading the coding mood from your own context

| What you see | Mood |
|---|---|
| Failing tests, stack traces, a bug hunt | `debugging` |
| A long implementation starts | `deep-work` |
| Cleanup, renames, moving code | `refactor` |
| Docs, specs, a README | `writing` |
| All green, a PR merged, a deploy done | `celebrate` (one upbeat track, then back to the previous mood) |
| A production incident | `incident` |
| After 22:00 local time | `late-night` |
| Shipping a release under time pressure | `shipping` |
| The user takes a break | `break` |

Default to `focus` when nothing above fits.

## When to change the music

Only at natural boundaries: a task starts or ends, tests flip from red to green or back, a deploy
finishes. Never in the middle of a stretch of work, never more than once per 10 minutes.

Call `ytm_set_mood` with a short reason, e.g. `{ "mood": "debugging", "reason": "3 tests failing in auth" }`.
It replaces only the upcoming queue; the current track keeps playing.

## Etiquette (never fight it)

- `user-picked`: the user chose music in the last 20 minutes. Tell the user in one line that
  you left their music alone, and don't retry.
- `rate-limited`: you changed the mood less than 10 minutes ago. Don't retry; wait for the
  next boundary after `retryAfter`.
- Never change the current track (`when: "now"`) or resume after the user paused unless the
  user asked you to: then pass `userAsked: true`.
- When the user asks directly ("play X", "skip", "louder"), do it with `ytm_play` /
  `ytm_control` and `userAsked: true`.

## After acting

Tell the user in one line what you queued and why, e.g.
"Queued 12 calm lo-fi tracks for the debugging session (Bonobo, Tycho…)."
