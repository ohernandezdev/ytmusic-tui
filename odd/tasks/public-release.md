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

- [ ] package.json, LICENSE, build to `dist/`, `npm pack` contents
- [ ] doctor: node ≥ 24, mpv, ffmpeg, yt-dlp (+ejs), per-OS hints; signed-out is not a failure
- [ ] demo mode + tier
- [ ] screens from demo mode, QA each PNG
- [ ] scrub report/tasks/README; gitleaks over history
- [ ] skill + install reference; clean-HOME `npx skills add` + tarball install + doctor
- [ ] README
- [ ] filter-repo dry run on a mirror; ask
- [ ] publish (owner's npm login)

## Evidence

(filled in as tasks finish)

## Next step

package.json + build.
