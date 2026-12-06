# Public release: npm package, skill bootstrap, privacy audit

Branch `release/public` (rebased on main before each push). Coordinator task `task_4f0f0a31d73f`.

## Goal

`npx skills add ohernandezdev/ytmusic-tui` installs the `ytm-dj` skill; the skill installs
`@ohernandezdev/ytm` and its system deps, runs `ytm doctor`, guides `ytm login`; the repo and its
whole history are safe to make public.

## Scope

1. npm package `@ohernandezdev/ytm` 0.3.0: bin `ytm`, files whitelist, engines node ≥ 24, MIT,
   runs from a global install (Node can't strip types under `node_modules`: ship compiled JS).
2. LICENSE: MIT, © 2026 Omar Hernández.
3. Skill bootstrap: `skills/ytm-dj/SKILL.md` + `references/install.md` (command -v, npm i -g,
   deps per OS without sudo unasked, doctor, login, agent install).
4. Audit (whole history): gitleaks; the employer mention; full account name; library contents; local paths.
   HEAD: `YTM_DEMO=1` demo library; screens regenerated in demo mode; reports scrubbed.
   History: `git filter-repo` plan, dry run on a mirror, ask before force-push.
5. Public README (install, deps, login/privacy, keys, DJ, tiers, disclaimer).
6. Account tier (coordinator add-on): signed out / Free / Premium in the daemon (account info +
   itag 141 fallback), cached 24 h; `status.tier` in RPC, `ytm now --json`, doctor, MCP; stream
   quality by tier; UI badge with `t()` strings; README table; no download feature anywhere.
7. Publish: ask the coordinator for the owner's `npm login`, then `npm publish --access public`.

## Tasks

- [x] package.json, LICENSE, build to `dist/`, `npm pack` contents
- [x] doctor: node ≥ 24, mpv, ffmpeg, yt-dlp (+ejs), per-OS hints; signed-out is not a failure
- [x] demo mode + tier (+ signed-out playback fix)
- [x] screens from demo mode, QA each PNG
- [x] scrub report/tasks/README; gitleaks + trufflehog over history
- [x] skill + install reference; clean-HOME `npx skills add` + tarball install + doctor
- [x] README
- [x] filter-repo dry run on a mirror; ask
- [x] merged into main as a fast-forward (no rewrite), commits as the noreply identity
- [x] `npm run audit:public` (private pattern list outside the repo, `YTM_AUDIT_PATTERNS`)
- [ ] at go-public: rerun the filter on a fresh mirror, verify, hand the mirror over (the
      coordinator deletes and recreates the repo instead of force-pushing)
- [ ] publish (owner's npm login)

## Evidence

- `npm pack`: 36 files, 89 kB: LICENSE, README.md, package.json, bin/ytm, dist/**/*.js (28),
  skills/ytm-dj/{SKILL.md,references/install.md}. No tests, docs, odd or sources.
  `npm publish --dry-run --access public`: only the login is missing; `@ohernandezdev/ytm` is free (404).
- Node refuses to strip types under node_modules (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`,
  reproduced), hence `dist/` built by `tsc -p tsconfig.build.json` on `prepack`.
- Clean HOME (`HOME=$(mktemp -d)`, PATH without the owner's ytm): `npx skills add <checkout> -g -y`
  → `~/.agents/skills/ytm-dj/{SKILL.md,references/install.md}` + `~/.claude/skills/ytm-dj` symlink;
  `command -v ytm` → not found; `npm i -g <tarball>` (prefix ~/.local) → `~/.local/bin/ytm`;
  `ytm doctor` → all `ok`, `-- account signed out`, exit 0; `ytm agent install` → skill kept,
  `claude mcp get ytm` → ✔ Connected; `YTM_DEMO=1 ytm play …` → playing, Free.
- `npm test`: 30 tests; 29 pass on the first full run, the EQ test failed the same way on
  origin/main (the owner's `state.json` has the EQ off) → the test now turns it on first; then
  `test/tui.test.ts` 13/13 twice (test 18 failed once in between: flaky, not reproduced).
- Tier: the owner's account → `premium` (itag 774/141 offered); signed out → `signed-out`;
  demo → `free`. Signed-out playback was broken before this branch (mpv got 403 on direct
  URLs); now yt-dlp's HLS audio (itag 234, ~130 kbps).
- Secrets: gitleaks (git, all refs: no leaks; dir: no leaks), trufflehog (0 verified, 0 unverified),
  before and after the rewrite. No cookie, .env or credential file ever committed.
- History rewrite (dry run on a mirror, main = release/public): 45 screenshot blobs and 4 old
  versions of the v1 report stripped, a handful of text replacements (personal strings and local
  paths; the list lives outside the repo so it doesn't republish them), author mailmap to
  `Omar Hernández <271644829+ohernandezdev@users.noreply.github.com>`. 18 → 15 commits (the three
  report-only commits became empty), surviving messages identical, final tree identical except one
  local path in `docs/DESIGN-ISSUES.md`, pack 6.34 → 2.08 MiB, 0 hits for every personal string.

## Next step

On hold by the coordinator: publishing waits for the redesign's blind QA rounds and a final
dogfood pass (a separate task). Then: the owner's `npm login` → `npm publish --access public`
(0.3.0, `npm pack` contents rechecked); at go-public, the private kit's `run-filter.sh` +
`verify-filter.sh` on a fresh mirror, and the filtered `after.git` to the coordinator, who
deletes and recreates the repo.
