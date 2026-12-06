# Keyboard media keys (MPRIS on Linux, mpv on macOS/Windows)

Branch `feat/media-keys` from main. Coordinator item 41 (msg_accc84d1d96e).

## Goal

The keyboard's play/pause, stop, next and previous keys control ytm, TUI open or closed, as user actions.

## Tasks

- [x] src/dbus.ts: minimal D-Bus client (no deps; dbus-next pulls a native optional module)
- [x] src/mpris.ts: MPRIS2 root + Player, PropertiesChanged, Seeked, artUrl from the cover cache
- [x] daemon: lazy start on Linux only, user-source calls, setting `mediaKeys`, off in tests
- [x] macOS/Windows: mpv's own media keys bound over IPC to `script-message ytm-key`; force-media-title
- [x] setting: Settings › DJ › Teclas multimedia, `ytm mediakeys on|off`, MCP `ytm_mediakeys`
- [x] test/mediakeys.test.ts: real daemon + session bus via busctl/gdbus; mpv keypress path
- [x] docs/PLATFORMS.md §6, README, SKILL.md

## Evidence

- test/mediakeys.test.ts green 3/3 runs (~2.7 s each); full suite: only the 9 account-only tests fail (as on main).
- check:macos clean (dbus.ts and mpris.ts are `platform-only: linux`, imported behind process.platform).

## Next step

Owner: PLATFORMS.md §5 step 11 on the Mac (does mpv take the keys with --no-video and no window?).
