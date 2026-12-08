# Provisioning: `npm i -g @ohernandezdev/ytm` brings what it needs

Goal (owner, 2026-12-07): after `npm i -g @ohernandezdev/ytm` (or `npx`), ytm works with nothing
else installed by hand. Before this, the user installed mpv, ffmpeg and yt-dlp (with yt-dlp-ejs and
Python) themselves.

This is the spec. It was written before the code; §8 holds the measurements it rests on.

## 1. The three tools

| Tool | What ytm does with it | Missing means |
|---|---|---|
| mpv | plays every stream (IPC, seek, volume, EQ `af` chain, HLS, media keys on macOS/Windows), the Arcade calibration click | no sound: the player's `mpv` fault |
| yt-dlp | stream URLs (HLS, signed out and in), `ytm login` (browser cookies), mpv's ytdl hook | nothing plays signed out; no login |
| ffmpeg | cover art and icons to RGBA (src/art.ts, src/ui/icons/raster.ts), audio analysis for the visualizer, Arcade and the DJ (src/analysis.ts, src/features.ts) | no covers, no real-audio visualizer, no DJ measurements |

## 2. Resolution, per tool, every time ytm needs one

1. **The system's copy**, when it is recent enough: PATH, then the extra dirs ytm already searched
   (`~/.local/bin`; Homebrew and MacPorts on macOS). "Recent enough":

   | Tool | Minimum | Why |
   |---|---|---|
   | mpv | 0.34 | `--load-stats-overlay`, `--ytdl-raw-options` lists, lavfi `superequalizer` (Ubuntu 22.04 ships 0.34.1) |
   | yt-dlp | 2025.11.12, **and** `yt_dlp_ejs` among its optional libraries | `--js-runtimes` exists from 2025.11.12; without yt-dlp-ejs YouTube gives no audio formats |
   | ffmpeg | 5.0 | HLS over HTTPS, `-f s16le`, `-pix_fmt rgba` |

   The probe (`mpv --version`, `ffmpeg -version`, `yt-dlp -v --ignore-config --simulate ""`) runs
   once per binary: its result is cached in `${XDG_CACHE_HOME:-~/.cache}/ytm/probes.json` (read
   and written only while that dir is private), keyed by path, size, mtime and inode. A copy that is too old is not used; `ytm doctor` says so in its line.
2. **ytm's own copy** in `<bin>/<tool>/<version>-<platform>/`, where `<bin>` is:
   - Linux and macOS: `${XDG_DATA_HOME:-~/.local/share}/ytm/bin`. macOS keeps the XDG layout on
     purpose: ytm's config, state and cache already live there (docs/PLATFORMS.md P4).
   - Windows: `%LOCALAPPDATA%\ytm\bin`.

   It is used only when: `<data>/ytm`, `<bin>` and every dir below it is a real directory (not a
   symlink) owned by the user with no group/other write bit, and every dir above `<data>/ytm` is
   the user's or root's and not writable by others (root's sticky `/tmp` aside); the install's marker `.ytm-install.json` names the
   manifest's version and SHA-256; and the executable is a regular file whose size, mtime and inode
   match the marker, checked again (stat only) every time ytm is about to use it. `ytm doctor`
   re-hashes the whole install (files, modes and symlink targets).
3. **Download it**, only on the paths in §3, and only when `YTM_NO_DOWNLOAD` is not `1`.

A system copy is never modified, moved, updated or deleted. ytm writes only under `<bin>`.

## 3. When the download happens

On first need, never in `postinstall` (`--ignore-scripts` installs would skip it, and npm frowns on
downloads at install time):

| Entry | What it ensures | Progress goes to |
|---|---|---|
| `ytm` (the player), `ytm arcade` | mpv, yt-dlp, ffmpeg, before the screen opens | stdout, one line |
| starting the daemon (any CLI command, the MCP server, the player) | mpv, yt-dlp, ffmpeg | stderr, one line |
| `ytm daemon` (foreground) | the same | the daemon log |
| `ytm doctor` | the same, then the checks | stdout |
| `ytm login` | yt-dlp | stdout |
| `ytm deps update` | re-verifies every managed copy, reinstalls a broken or missing one, deletes managed versions the manifest no longer names (only real dirs with an install record, never through a symlink) | stdout |
| `ytm doctor --fix` | re-verifies every managed copy and reinstalls a broken one | stdout |

The progress line (a TTY rewrites it in place; a pipe gets the first and last line only):

```
ytm: downloading mpv 0.42.0 (31.9 MB)… 45%
ytm: mpv 0.42.0 ready (31.9 MB in 3.2 s)
```

Two ytm processes never download the same tool at once: `<bin>/.lock` (created with `mkdir`, holds
the owner's pid). The other one waits and prints `ytm: waiting for another ytm to finish
downloading…`; a lock whose pid is gone is removed.

`ytm deps` prints, per tool, where it comes from (`system` or `ytm`), its version and path;
`--json` too.

## 4. Integrity

- The manifest (`src/deps-manifest.ts`, shipped in the package) pins, per tool and platform: the
  version, the HTTPS URL, the size in bytes and the SHA-256 of the file downloaded. The trust root is
  the npm package. A new tool version is a new ytm release (`npm run deps:check` re-verifies every
  entry from the network before one).
- HTTPS only, redirects included (a redirect to `http:` is refused). The body streams into a fresh
  `mkdtemp` dir inside `<bin>` (mode 0700, same filesystem as the target), hashed as it arrives;
  more bytes than the manifest's size abort it at once.
- Wrong size or SHA-256: refused. The temporary dir is deleted, nothing is installed, and the
  message says what to do (§6). Nothing downloaded runs before its hash matched.
- After the hash matched: unpack in the temporary dir, `chmod 0755` the executable, run its version
  probe (it must exit 0 and print the manifest's version), write the marker, and `rename()` the dir
  into place (atomic). A failure at any step deletes the temporary dir.
- Archives: zip is read by ytm's own reader (stored and deflate entries, regular files and
  directories only; an absolute path, a `..` component, a drive letter or a symlink entry rejects the
  whole archive). gzip by Node's zlib. The macOS mpv zip holds `mpv.tar.gz` (a signed `.app`):
  macOS's own `/usr/bin/tar` unpacks it, after the zip's SHA-256 matched. The Linux mpv AppImage
  unpacks itself (`--appimage-extract`), again only after its SHA-256 matched.
- yt-dlp's `SHA2-256SUMS.sig`: not used. Pinning the SHA-256 in the package gives the same
  guarantee without shipping an OpenPGP verifier.

## 5. Per platform: the sources (manifest of ytm 0.3.x)

| Platform | mpv | yt-dlp 2026.12.06 | ffmpeg |
|---|---|---|---|
| linux-x64 | pkgforge-dev/mpv-AppImage 0.42.0 `anylinux-x86_64.AppImage` (31.9 MB), unpacked | `yt-dlp_linux` (41.1 MB) | martin-riedl.de 9.1 `linux/amd64` zip (33.6 MB) |
| linux-arm64 | `anylinux-aarch64.AppImage` (31.1 MB), unpacked | `yt-dlp_linux_aarch64` | martin-riedl.de 9.1 `linux/arm64` zip (29.0 MB) |
| linux musl (Alpine) | the same AppImages (they carry their own libc) | `yt-dlp_musllinux` / `_aarch64` | none: `apk add ffmpeg` |
| darwin-arm64 | mpv.io official 0.42.0 `macos-15-arm.zip` (48.8 MB) | `yt-dlp_macos` (universal) | martin-riedl.de 9.1 `macos/arm64` zip (28.6 MB) |
| darwin-x64 | mpv.io official 0.42.0 `macos-15-intel.zip` (53.3 MB) | `yt-dlp_macos` | martin-riedl.de 9.1 `macos/amd64` zip (34.1 MB) |
| win32-x64 | mpv.io official 0.42.0 `x86_64-pc-windows-msvc.zip` (28.7 MB) | `yt-dlp.exe` | eugeneware/ffmpeg-static b6.1.1 `ffmpeg-win32-x64.gz` (29.6 MB) |

First run downloads about 106 MB on Linux x64 (32 + 41 + 34) and takes about 250 MB on disk (the
unpacked AppImage is 91 MB, ffmpeg 92 MB). Windows: ytm itself doesn't run there yet (WSL does);
its entries exist so the port has them.

### mpv: the choice (task candidates A, B, C)

- **Linux: B, the AppImage, unpacked once.** Run as an AppImage it needs FUSE (`/dev/fuse` and
  `fusermount`), which containers and some distributions lack. ytm runs `--appimage-extract` once at
  install (0.13 s, no FUSE) and then starts `AppDir/bin/mpv` directly: 0.04 s to `--version`,
  no mount per start, no FUSE anywhere. Not `AppRun`: its shell hooks offer to download yt-dlp and
  an AppImage self-updater, unverified, and make a symlink in `/tmp`; `bin/mpv` (sharun) runs mpv
  with its bundled libraries and none of the hooks.
- **macOS: A, but official.** mpv.io's 0.42.0 release ships macOS builds (signed `.app` bundles in a
  zip, with `.asc` signatures), so no third-party build is needed. `macos-15-*` runs on macOS 15
  and later; on older macOS `brew install mpv` stays the way (doctor says so).
- **Windows: A, official.** mpv.io's 0.42.0 `x86_64-pc-windows-msvc.zip`.
- **C (replace mpv): rejected.** ffplay has no IPC: seek, volume and the EQ chain would each restart
  it, and media keys would need a native layer per OS. mpv is the only player ytm would ship
  anyway.

### ffmpeg: download it, or drop it?

- **Dropping it for mpv** (mpv's encoding mode decodes too): the AppImage's mpv has no audio
  encoders and only image2/matroska/mov/mp4/webm muxers (`--of=help`): `--of=s16le` and
  `--of=rawvideo` fail with "format not found". Its `--ao=pcm` would cover audio analysis, not
  images. Not now: the roadmap's in-process decoder (cover art in Node, PCM from mpv) is the later
  step and removes this 34 MB.
- **eugeneware/ffmpeg-static (johnvansickle) on Linux: rejected.** Fully static glibc: it crashed
  (SIGSEGV, exit 139) on every `https://` input on this machine (glibc 2.43), the known static-NSS
  problem.
- **BtbN builds: rejected.** `.tar.xz` (Node can't unpack xz) and 62 MB.
- **martin-riedl.de 9.1: chosen.** Dynamically linked to glibc ≥ 2.35 and libstdc++ (GLIBCXX
  3.4.30: Ubuntu 22.04, Debian 12, Fedora 36 and later), so DNS works. Its OpenSSL looks for CA
  certificates in its build's path: ytm gives its own ffmpeg `SSL_CERT_FILE` (and its own mpv
  `--tls-ca-file`): the system's CA bundle when there is one, else Node's root certificates
  (`tls.rootCertificates`) written to `cacert.pem` in the install. A system copy gets nothing. Release URLs carry a timestamp and stay; each has a `.sha256`.

## 6. When it can't

- **Offline or blocked:** one line per tool, never a stack trace:
  `ytm: can't download mpv 0.42.0 (getaddrinfo ENOTFOUND github.com). Connect and run ytm again.`
  The player still opens; the `mpv` fault says to run `ytm doctor`. No root on this path: ytm's own
  copy comes once the network is back (the dogfood, docs/qa-round/dogfood-install.md).
- **Refused (checksum):**
  `ytm: refused the mpv 0.42.0 download: its SHA-256 is <got>, the expected one is <want>. Nothing was installed. Run ytm deps update to try again; if it happens again, something between you and github.com is changing the file.`
- **No build for this system** (e.g. ffmpeg on Alpine, macOS < 15 for mpv, or a managed copy whose
  probe fails: glibc too old): `ytm doctor` says `missing  ffmpeg — no ytm copy for this system:
  install: sudo apt install ffmpeg`. With `--fix` in a terminal it asks once
  (`Install ffmpeg with "sudo apt install ffmpeg"? [y/N]`) and runs that command (sudo asks for the
  password itself). That is the only case where a system package is offered, always opt-in.
- `YTM_NO_DOWNLOAD=1`: ytm never downloads (tests, `release:check`, distribution packages). Missing
  tools are reported as before, with the system's install command.

## 7. The yt-dlp JavaScript runtime

yt-dlp needs a JS runtime for YouTube's challenges and enables only Deno by default. ytm already
runs on Node: every yt-dlp call (src/stream.ts, src/repair.ts, mpv's `--ytdl-raw-options`) passes
`--js-runtimes node:<path>`, the path of the Node running ytm (or `node` on PATH from a native
build). A PATH without `node` still works.

## 8. Measurements (Linux x64, this machine, 2026-12-07)

| What | Result |
|---|---|
| `yt-dlp_linux` 2026.12.06 | 41.1 MB; `--version` 0.45 s (onefile; the zip/onedir build is 0.21 s but needs a second unpack); optional libraries include `yt_dlp_ejs-0.9.0`, `secretstorage-3.5.0`; HLS URL for a song in 2.7 s with `--js-runtimes node:<path>` |
| mpv AppImage 0.42.0 | 31.9 MB; `--appimage-extract` 0.13 s → 91 MB; `bin/mpv --version` 0.04 s; outputs pulse, alsa, null, pcm; with `--ao=null`, the ytdl hook + the managed yt-dlp + `--af=lavfi=[volume,superequalizer,stereotools]`: audio after 6.9 s on a cold first track |
| ffmpeg martin-riedl 9.1 | 33.6 MB zip, 92 MB; with `SSL_CERT_FILE` (Node's roots): a cover to 32×32 RGBA (4096 bytes) and 3 s of HLS to s16le mono 22.05 kHz (132 284 bytes) |
| ffmpeg-static (johnvansickle 7.0.2) | exit 139 on any HTTPS input |

## 9. Acceptance evidence (2026-12-07)

All runs install the packed tarball (`npm pack` of this branch) with `npm i -g`; nothing mocked.

| Run | Before | First `ytm doctor` | Then |
|---|---|---|---|
| `docker run ubuntu:24.04`, Node 24.23.0 only | no mpv, ffmpeg, yt-dlp, python3, curl; no `/dev/fuse`; no CA store | `downloading mpv 0.42.0, yt-dlp 2026.12.06, ffmpeg 9.1 (106.6 MB)` → ready in 4.3–6.4 s; every line `ok … (ytm's copy)`, exit 0 | `ytm mood focus --agent --reason test` → 8 tracks, exit 0; `YTM_DEMO=1 ytm play "daft punk get lucky"` → position 2.6 → 11.8 s, `seek 60` → 63.3 s, `vol 40`, `eq "Full Bass"`, cover art decoded (64×64 RGBA); second `ytm doctor` 1 s, nothing downloaded |
| `docker run debian:12`, Node 24 only | same | ready in 4.2 s, exit 0 | mood exit 0; play 2.2 → 11.3 s, seek → 63.1 s, cover art |
| `docker run fedora:41`, Node 24 only | same (curl present) | ready in 6.3 s, exit 0 | mood exit 0; play 2.4 → 11.5 s, seek → 63.2 s, cover art |
| Docker ubuntu:24.04, installed, then network disconnected | — | `ytm: can't download mpv 0.42.0 (EAI_AGAIN from github.com). Connect and run ytm again, or install your system's copy: sudo apt install mpv` (one line per tool; since the dogfood, `Connect and run ytm again.` and the `missing` line says `run ytm doctor again when online`), exit 1, no stack trace | `<bin>/<tool>/` empty: no temp dir, no lock, nothing half-installed |
| This machine: fresh HOME, PATH = prefix/bin:/usr/bin:/bin + node | /usr/bin has mpv 0.41.0, ffmpeg 8.0.1 and an apt yt-dlp 2026.03.17 without yt-dlp-ejs | `downloading yt-dlp 2026.12.06 (41.1 MB)` only; `ok yt-dlp 2026.12.06 (ytm's copy; not /usr/bin/yt-dlp: 2026.03.17 has no yt-dlp-ejs …)`; mpv and ffmpeg are the system's | mood exit 0; demo play 2.3 → 5.3 s |
| This machine: fresh HOME, PATH = node only | nothing | all three, 106.6 MB in 7.0 s | play, seek, volume, EQ through the AppImage's mpv with sound off |
| Tampered download (test/deps.test.ts, real HTTPS) | — | a manifest entry with a wrong SHA-256 → `ytm: refused the yt-dlp 2026.12.06 download: its SHA-256 is … the expected one is 000… Nothing was installed. …`; too many bytes → refused while streaming; `http://` → refused before any request | `<bin>/yt-dlp/` empty, no `.tmp-*`, no lock |
| Every manifest build (test/deps-manifest.test.ts) | — | 16 builds (Linux x64/arm64/musl, macOS arm64/x64, Windows x64) downloaded by ytm's downloader, size and SHA-256 matched, unpacked to their executable (the macOS zip → tar.gz → `mpv.app`, the Windows zip and gz) | running them on macOS and Windows: the owner's Mac test (docs/PLATFORMS.md §5 step 2) |

Found on the way and fixed: the AppImage's mpv streams with libcurl, which verifies TLS against a
CA file in its build's path. In a container without `ca-certificates` every stream failed
("Problem with the SSL CA cert"), and neither `SSL_CERT_FILE` nor `CURL_CA_BUNDLE` reached it.
ytm now passes `--tls-ca-file` to its own mpv (the system's bundle when there is one, else Node's
roots written at install), and `SSL_CERT_FILE` to its own ffmpeg.

Known limit: ytm's ffmpeg has no librsvg, so the raster line icons (kitty graphics) stay glyphs
when it is the one in use; a system ffmpeg with librsvg still draws them.

## 10. Red-team pass (2026-12-07)

A separate agent tried to make ytm run an unverified or swapped binary (PoCs under
`/tmp/claude-1000/redteam-ytm/`, each in its own HOME). None works for another local user with a
normal `$HOME`; each needs the user's own environment or files, or a misconfigured parent dir.
All found were fixed and re-run against the fix.

| # | Finding | Status | Fix |
|---|---|---|---|
| 1 | `deps update` / `doctor --fix` deleted through a symlinked `<bin>/<tool>` or `<bin>` (a victim dir emptied) | CONFIRMED, fixed | `removeInstall` and `staleInstalls` refuse unless every dir down to the install is a private real dir; stale ones go only when named `<version>-<platform>` with an install record; doctor's reinstall goes through the lock |
| 2 | `TARGET_APPIMAGE` in the environment made the AppImage runtime unpack another file than the verified one, then recorded as verified | CONFIRMED (needs the user's env), fixed | `--appimage-extract` runs with a bare environment (PATH, HOME, LANG); the PoC's fake mpv no longer runs |
| 3 | The tree hash ignored symlink targets: a lib redirected outside the install still verified | CONFIRMED (same user), fixed | link targets are hashed; an unpacked build with an absolute or escaping symlink is refused |
| 4 | Checked once, used for days, and dirs above `<data>/ytm` never checked (a 0777 `XDG_DATA_HOME` let a swap run) | mechanism CONFIRMED, against another user PLAUSIBLE; fixed | ancestors checked up to `/`; ytm's copy re-checked (stat) before each use |
| 5 | The probe cache wrote through a symlink planted at its temp name (overwrote a file with JSON) | CONFIRMED (misconfigured cache dir), fixed | random temp name created with `O_EXCL`, cache read and written only in a private dir |
| 6 | Lock race on a stale lock; partial `writeSync`; `--script-opts` comma; EPIPE on a closed pipe | PLAUSIBLE, fixed | doctor installs through the lock; writes loop until complete; `--script-opts-append`; the progress printer ignores a closed pipe |

Held up: a real MITM (TLS-terminating proxy with `NODE_TLS_REJECT_UNAUTHORIZED=0`) serving a
malicious body, `http:`/`file:` redirects, a redirect loop, 200 MB, a gzip bomb, a truncated or
stalled body: all refused or failed, nothing left, nothing run. The zip reader rejected `..`,
absolute, backslash, drive-letter, symlink, FIFO and NUL entries. Out of scope by design (same
user): a `mpv`/`yt-dlp`/`ffmpeg` earlier on PATH is the system copy ytm prefers; changing the
AppImage's inner libraries is caught by `ytm doctor`'s full hash, not at each start.
