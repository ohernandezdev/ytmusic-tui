# Skill install download size

Coordinator task `task_f85ace83ca55`, branch `ohernandezdev/ytm-dogfood`.

## Goal

`npx skills add ohernandezdev/ytmusic-tui` downloads as little as possible, without rewriting
history (no force-push, ff-only to main).

## Scope

- Measure how skills 1.10.1 fetches a GitHub repo and the bytes it downloads today.
- Internal QA images off main into an orphan branch `qa-assets`, same paths: `docs/fidelity/**`,
  the image folders under `docs/qa-round/`. Links in docs and the generator point at
  `raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/...`.
- Kept on main: everything the README shows (`docs/media`), `test/fixtures`.
- Out of scope (reported, not moved): `docs/screens/` (README links it, `npm run shots` writes it).

## Tasks

- [x] measure the fetch method and today's bytes
- [x] orphan branch `qa-assets`, push
- [x] remove from main, links to raw URLs, generator, .gitignore
- [x] npm test, audit:public 0 hits, push ff-only
- [x] dogfood A before/after, shallow clone before/after

## Evidence

- skills 1.10.1 (`dist/_chunks/list-state.mjs`, `cloneIntoTempDir`): `git clone --depth 1 --`
  of the default branch; the blob install (`tryBlobInstall`) only runs for vercel, vercel-labs,
  heygen-com, remotion-dev. History doesn't count; the tree does.
- Shallow clone pack: 88,535,445 B at abd8ae7e → 48,133,819 B at 52cefc54.
- Dogfood A, published (`~/.cache/ytm-dogfood/r10-size-before`, `r11-size-after`), skills-add
  phase rx: 92,196,216 B (8.0 s) → 50,904,570 B (5.5 s). Both PASS, 2 prompts.
- Tree on main: 88.95 MB → 50.15 MB. qa-assets: 116 files, 38.8 MB. 65 raw/tree links → 200.
- `npm test` 542/542; `audit:public` 27 patterns, 0 hits.

## Next step

Owner: `docs/screens/` (20.3 MB) is the next lever (→ about 30 MB) but the README links it and
`npm run shots` writes it; or a skill-only repo (→ about 1.5 MB, the skills package itself).
