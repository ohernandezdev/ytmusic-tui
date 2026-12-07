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
- [x] red-team pass; fixes (docs/PROVISIONING.md §10)

## Evidence

See docs/PROVISIONING.md §8–9. npm test after the red-team fixes: 448/452; the 4 failures are pre-existing on main (images-perf p95 ×2 and the mediakeys agent lock fail the same on a clean main copy; tui-offline M6 is flaky there too, 2 of 5 runs). release:check green, no download.

## Next step

Owner: the macOS run (docs/PLATFORMS.md §5 step 2).
