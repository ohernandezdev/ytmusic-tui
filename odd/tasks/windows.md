# Native Windows support (tested on a Windows 11 VM)

Branch `ohernandezdev/ytm-windows` from main. Coordinator task `task_208b529de7bd`.

## Goal

ytm runs natively on Windows 10/11 x64 in cmd, PowerShell and Windows Terminal (Warp where it
runs), with no admin rights and no UAC on the default path, and that is proven on a real Windows
11 VM (`win11-lab`, vm-lab skill), not only audited.

## Scope

1. VM: Windows 11 Enterprise eval (26H2), unattended, OpenSSH, snapshots `clean` and `node`.
2. Port (docs/PLATFORMS.md §4): named pipes for the daemon and mpv, `%APPDATA%`/`%LOCALAPPDATA%`
   paths, win-x64 deps in the manifest, process lookup without `ps`, signals, login cookies,
   media keys, terminal profiles (Windows Terminal, conhost, Warp), keys and hints, doctor, MCP,
   `ytm agent install`.
3. Tests: `npm run test:windows` (restore `node`, npm pack → install → doctor → play → now → MCP)
   over ssh; screenshots of the TUI in Windows Terminal and conhost from the VM console (QMP).
4. Docs: README platform table, PLATFORMS.md, install.md, SKILL.md (small edits: ytm-dogfood
   edits the same two files).

## Decisions

- Two accounts in the VM: `labadmin` (Administrators, setup only) and `ytm` (standard user). Every
  ytm test runs as `ytm`: an admin's ssh session is elevated (no UAC filter), which would hide a
  step that needs admin.
- QMP (screendump, send-key) through a second `-qmp` socket in `raw.qemu`, reached with
  `sudo -n` (qemu runs as nobody under Incus' AppArmor profile). No SPICE viewer on the owner's desktop.

## Tasks

- [x] VM: ISO + hash (matches KB5130867), repack, unattend, install, OpenSSH, `clean` snapshot
- [x] VM: Node 24.23.0 MSI (per-machine, by labadmin), `node` snapshot; vm-lab table and notes
- [x] pipes: daemon + mpv IPC, existence checks, stray mpv (pipe, not WMI)
- [x] paths: config under %APPDATA%, state/cache/run/bin under %LOCALAPPDATA%
- [x] processes and signals (SIGBREAK, windowsHide everywhere, libuv job kills mpv with the daemon)
- [x] deps win-x64: MinGW mpv (MSVC needs vcruntime140), ffmpeg 6.1.1 under its own version
- [x] doctor (scoop hints, PowerShell policy, console note), login (Firefox default, --cookies,
      app-bound measured on Edge 158), MCP, agent install (node.exe + bin/ytm, claude.cmd, junction)
- [x] glyph census in conhost, WT 1.18, WT 1.25, Warp; glyph sets + DA1 upgrade for WT 1.22+
- [x] media keys: SMTC play/pause; next/previous through sentinel playlist entries
- [x] test:windows (14 checks); unit tests (windows-platform, windows-glyphs)
- [x] docs: README, PLATFORMS §4, install.md, SKILL.md, docs/qa-round/windows.md (images on qa-assets)

## Evidence

- `npm run test:windows`: 14/14 from the clean `node` snapshot (report JSONs in ~/VMs/qa/).
- Screenshots (QMP screendump): ~/VMs/qa/ and qa-assets:docs/qa-round/windows/.
- Census fixture: test/fixtures/windows-census.json; test/windows-glyphs.test.ts green.
- Linux `npm test` and `npm run check:macos` green after the rebase on main.

## Next step

Release: the owner publishes (version bump in the report). Possible follow-ups: Nerd icons via a
per-user font install on Windows; images in Warp if it gains a protocol.

## Round 2: UI glyph and font bugs on Windows (owner, 2026-12-08)

Found in a screen-by-screen pass (home, help, settings, windows menu, fullscreen visualizers,
search) in conhost, Windows Terminal 1.18 and 1.25, and Warp (~/VMs/qa/round2/). A glyph the
terminal's own font lacks comes from a fallback font: tiny in Windows Terminal (Segoe UI Symbol)
and Warp, color emoji for some, a "?" box in conhost. Fonts checked: Consolas 7.0 (conhost),
Cascadia Mono 2111 (WT 1.18), Hack 3.003 (Warp's default).

| # | Where | Bug | Fix (exact glyphs) |
|---|---|---|---|
| R1 | Settings › Icons, all Windows | offers "Nerd Font" and "Instalar Nerd Font", which fail (a per-user Nerd Font isn't seen by WT 1.18, measured; conhost can't fall back) | on win32 the section lists only Auto and Unicode |
| R2 | conhost waveform (Now Playing) | Consolas has no ▁▂▃▅▆▇: the bars collapse to `_ ▄ █`, a flat comb | braille, both columns, 4 steps a row: `⣀ ⣤ ⣶ ⣿` (U+28C0 28E4 28F6 28FF), quiet baseline `⡀` in accent-dim (the left column alone read too faint in the capture) |
| R3 | hearts, conhost/WT/Warp | ♡ isn't in Consolas, Cascadia or Hack (conhost showed ♥ for liked and not; WT/Warp a tiny ♡) | not liked: `♥` in text-3 (gray); liked: `♥` in accent |
| R4 | icons, WT (Cascadia) | tiny fallback glyphs | `⌕→/` `⋯→…` `＋→+` `❚→▐` `⏸→▐` `✕→×` `⚙→☼` `★→*` `✦→◆` `✱→*` `✎→¶` `⇪→▲` `☾→◐` `♨→≈` `✈→»` `↯→!` `⇅→↕` `⇄→↔` `↻→∞` `⏮→◂` `⏭→▸` |
| R5 | icons, Warp (Hack) | tiny or emoji glyphs | `⌕→/` `⌂→~` `＋→+` `❚→▐` `⏸→‖` `✕→×` `✓→√` `⚙→⊛` `★→*` `✦→◆` `✱→*` `✎→¶` `⇪→▲` `☾→◐` `♨→≈` `✈→»` `♫→♪` `⏮→◂` `⏭→▸` |
| R6 | frames, Warp | │ ┃ ║ stop short of the row at Warp's default line height 1.2: every vertical edge is dashed | Measured: block-element frames (▏▕▔▁) read worse (open-sided boxes); at line height 1.0 │ ┃ ║ join. `ytm doctor` in Warp on Windows says: `--  frames Warp draws frame sides dashed at its default line height (1.2) — Warp › Settings › Appearance › Text › Line height 1.0` |
