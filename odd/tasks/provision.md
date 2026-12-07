# Provisioning: npm i -g brings mpv, yt-dlp and ffmpeg

Coordinator task `task_e99394510963`, branch `ohernandezdev/ytm-provision`. Spec: docs/PROVISIONING.md.

## Goal

`npm i -g @ohernandezdev/ytm` alone: ytm resolves each tool (system copy if recent, else its own
verified copy, else downloads it on first need).

## Tasks

- [x] research + measurements; spec in docs/PROVISIONING.md
- [x] src/deps-manifest.ts (pinned URL/size/SHA-256 per platform) + src/deps.ts (resolve, download, verify, unpack, lock)
- [x] call sites: findExecutable("mpv"|"yt-dlp"|"ffmpeg") → toolPath(); `--js-runtimes node:<path>`; SSL_CERT_FILE for managed ffmpeg
- [x] entry points: TUI, startDetached, daemon, doctor, login; `ytm deps [update]`; doctor --fix
- [x] tests: manifest + archive reader + tampered download (real HTTPS); deps:check downloads every entry
- [x] release:check with YTM_NO_DOWNLOAD=1; tests isolate with YTM_NO_DOWNLOAD=1
- [x] acceptance: docker ubuntu:24.04 + debian, fresh HOME here, tampered download
- [x] README install section, PLATFORMS.md §5, license notes
- [ ] red-team pass; fixes

## Evidence

See docs/PROVISIONING.md §8–9. npm test: 428/436 on the full run; the 8 failures were load (Docker in parallel) or pre-existing on main (images-perf p95 ×2, mediakeys agent lock: same failures on a clean origin/main copy); tui, memory and public pass in isolation. release:check green.

## Next step

Red-team pass (subagent), then fixes.
