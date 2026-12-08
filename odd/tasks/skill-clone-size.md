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
- Kept on main: `test/fixtures`.
- Follow-up (task_bfbedf92c638, owner's decision, no skill-only repo): `docs/media` and
  `docs/screens` to `qa-assets` too; the README's images as absolute raw URLs (npmjs.com too).

## Tasks

- [x] measure the fetch method and today's bytes
- [x] orphan branch `qa-assets`, push
- [x] remove from main, links to raw URLs, generator, .gitignore
- [x] npm test, audit:public 0 hits, push ff-only
- [x] dogfood A before/after, shallow clone before/after
- [x] docs/media + docs/screens to qa-assets, README absolute URLs, checked on GitHub and packed

## Evidence

- skills 1.10.1 (`dist/_chunks/list-state.mjs`, `cloneIntoTempDir`): `git clone --depth 1 --`
  of the default branch; the blob install (`tryBlobInstall`) only runs for vercel, vercel-labs,
  heygen-com, remotion-dev. History doesn't count; the tree does.
- Shallow clone pack: 88,535,445 B at abd8ae7e → 48,133,819 B at 52cefc54.
- Dogfood A, published (`~/.cache/ytm-dogfood/r10-size-before`, `r11-size-after`), skills-add
  phase rx: 92,196,216 B (8.0 s) → 50,904,570 B (5.5 s). Both PASS, 2 prompts.
- Tree on main: 88.95 MB → 50.15 MB. qa-assets: 116 files, 38.8 MB. 65 raw/tree links → 200.
- `npm test` 542/542; `audit:public` 27 patterns, 0 hits.
- Follow-up at 5bede893: main tree 16.07 MB; qa-assets 320 files, 72.9 MB; shallow pack
  15,145,299 B; dogfood A (`r12-size-media`) skills-add 17,232,937 B (4.5 s), PASS, 2 prompts.
  README images: 9/9 → 200 image/* from the packed README (npm pack) and from GitHub's rendered
  README (`gh api repos/…/readme`, html). npm test 542/542, audit:public 0 hits.

## Next step

None. What is left on main is `test/fixtures/` (13.8 MB), which the tests read.
