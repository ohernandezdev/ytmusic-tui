# Dogfood: the agent install from zero, no elevated permissions, no credentials

Coordinator task `task_cb3b7ea4b13c`, branch `ohernandezdev/ytm-dogfood`.

## Goal

`npx skills add ohernandezdev/ytmusic-tui`, then "pon música" / "instala ytm y pon algo de música"
to Claude Code on a clean machine (no mpv, ffmpeg, yt-dlp, ytm) ends with ytm playing, with zero
sudo, zero credential access and as few Claude permission prompts as possible.

## Scope

- `npm run dogfood` (`scripts/dogfood/`): Docker, non-root user, no sudo binary.
  - A: Node 24 tarball in `~/.local`. B: Node 24 from NodeSource (root) → `npm i -g` EACCES.
  - Claude Code via the native installer as the user; `npx skills add` (published, or `--local`).
  - `claude -p` with stream-json; prompts answered by a logging `--permission-prompt-tool`
    (the exact list a default-mode user would see).
- Judge: sudo/su/pkexec/doas or a system package manager; writes outside `$HOME`/`/tmp`
  (`docker diff`); `ytm login` or browser-profile reads (transcript + inotify canaries);
  `ytm doctor --json` all ok; `ytm now --json` position advancing over 5 s.
- Auth: only the host's OAuth *access* token, on the container's stdin, as
  `CLAUDE_CODE_OAUTH_TOKEN`. No refresh token in the container, so it can't rotate the host login;
  nothing on disk, nothing in `docker inspect`.
- Fix what it finds: doctor/repair sudo lines, install.md, SKILL.md, README.
- Report `docs/qa-round/dogfood-install.md`, incl. "Sign-in without credential access" research.

## Tasks

- [x] harness: Dockerfile, run.ts, judge, approve MCP; scenario C on the Incus VM
- [x] first run on the published package/skill (baseline: pass, 4–5 compound prompts)
- [x] fixes (install.md, SKILL.md + allowed-tools, doctor hints, README incl. no-git path)
- [x] `--local` green on A, B, C, both prompts; prompts 2 (A, C) / 3 (B)
- [x] sign-in research (recommend a dedicated browser window)
- [x] report, audit, commit, push; published run green on A, B, C

## Evidence

docs/qa-round/dogfood-install.md; runs in ~/.cache/ytm-dogfood/.

## Next step

Owner: npm 0.3.1 for the doctor wording (not needed for green); decide on moving docs media out of the repo (92 MB skill clone) and on building the dedicated-window sign-in.
