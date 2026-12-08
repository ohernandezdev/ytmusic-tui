#!/usr/bin/env bash
# platform-only: linux
# scripts/windows/login-vm.sh <ytm.tgz> <out-dir>: `ytm login` on a real Windows 11 (the win11-lab
# VM, vm-lab skill), with a real Firefox and Edge and no account (docs/qa-round/login-picker.md).
#
#   1. fresh `node` snapshot; ytm from the tarball (npm i -g) as the standard user `ytm`;
#   2. Firefox (Mozilla's signed installer, as labadmin); a Firefox profile seeded with a made-up
#      youtube.com sign-in cookie; Edge run once so it has a profile;
#   3. `ytm login --json`: Firefox signed in and pickable, Edge locked (app-bound encryption);
#   4. the read through yt-dlp from that Firefox profile (the cookie lands in cookies.txt, mode
#      private, only youtube.com/google.com), then `ytm login --json --browser … --yes` (YouTube
#      says the made-up cookie signs nobody in: signedIn false, nothing kept);
#   5. the picker in the player through the VM's screen (Windows Terminal): Ctrl+L, Enter, Enter;
#      then New sign-in window… (Firefox on an empty profile), closed without a sign-in.
# Also (scripts/windows/rename-hold.mjs): a tool dir renamed while a file in it is held the way
# Defender holds one: Node's renameSync fails with EPERM, ytm's renameRobust waits it out.
# Screenshots and outputs go to <out-dir>. The VM is stopped at the end.
set -euo pipefail
tgz=$1; out=$2; mkdir -p "$out"
B="$HOME/VMs/win11/bin"
SSHC="$HOME/VMs/win11/ssh_config"
S() { ssh -F "$SSHC" -o LogLevel=ERROR win11-lab "$@"; }
A() { ssh -F "$SSHC" -o LogLevel=ERROR win11-lab-admin "$@"; }
PS() { "$B/winps" win11-lab "$1"; }
PSA() { "$B/winps" win11-lab-admin "$1"; }
Q="sudo -n python3 $B/qmp.py"
trap 'incus stop -f win11-lab >/dev/null 2>&1 || true' EXIT

echo "== restore node, install ytm"
"$B/fresh" node
scp -q -F "$SSHC" "$tgz" "$(dirname "$0")/login-seed.cjs" "$(dirname "$0")/login-read.mjs" "$(dirname "$0")/rename-hold.mjs" win11-lab:
S "npm i -g --no-fund --no-audit %USERPROFILE%\\$(basename "$tgz") >nul 2>&1 & ytm --version"
# ytm's own mpv, yt-dlp and ffmpeg (the first doctor can trip on a fresh file: a second one settles it).
S "ytm doctor >nul 2>&1 & ytm doctor" > "$out/doctor.txt" || true

echo "== a tool dir renamed while Windows holds a file in it (the first doctor's EPERM)"
S "node %USERPROFILE%\\rename-hold.mjs" | tee "$out/rename-hold.txt" || true

echo "== Firefox (signed by Mozilla) and Edge's profile"
PSA '$ErrorActionPreference="Stop"; Invoke-WebRequest -UseBasicParsing "https://download.mozilla.org/?product=firefox-latest-ssl&os=win64&lang=en-US" -OutFile C:\ff.exe; $sig = Get-AuthenticodeSignature C:\ff.exe; if ($sig.Status -ne "Valid" -or $sig.SignerCertificate.Subject -notmatch "Mozilla Corporation") { throw "firefox signature: $($sig.Status) $($sig.SignerCertificate.Subject)" }; Start-Process C:\ff.exe -ArgumentList "/S" -Wait; "firefox installed"'
PS '$ff = "C:\Program Files\Mozilla Firefox\firefox.exe"
& $ff -CreateProfile "default-release" | Out-Null; Start-Sleep 3
$p = Start-Process $ff -ArgumentList "-headless","-P","default-release","about:blank" -PassThru; Start-Sleep 20; Stop-Process -Id $p.Id -Force; Get-Process firefox -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 3
$db = (Get-ChildItem "$env:APPDATA\Mozilla\Firefox\Profiles\*.default-release\cookies.sqlite").FullName
node $env:USERPROFILE\login-seed.cjs $db
' | tee "$out/seed.txt"

echo "== ytm login --json (reads nothing)"
S "ytm login --json" | tee "$out/login-json.txt" || true

echo "== the read through yt-dlp (ytm's own exportCookies), then the CLI with --yes"
PS '$d = (Get-ChildItem "$env:APPDATA\Mozilla\Firefox\Profiles\*.default-release").FullName; node $env:USERPROFILE\login-read.mjs $d' | tee "$out/read.txt"
S "ytm login --json --browser firefox:default-release --yes" | tee "$out/login-yes.txt" || true
S "if exist %APPDATA%\\ytm\\cookies.txt (echo cookies kept) else (echo nothing kept)" | tee -a "$out/login-yes.txt"

echo "== Firefox running (its exclusive lock): detection can't tell, the read after the yes gets the sign-in (N1)"
PS '$ff = "C:\Program Files\Mozilla Firefox\firefox.exe"
$p = Start-Process $ff -ArgumentList "-headless","-P","default-release","about:blank" -PassThru; Start-Sleep 15
ytm.cmd login --json
$d = (Get-ChildItem "$env:APPDATA\Mozilla\Firefox\Profiles\*.default-release").FullName; node $env:USERPROFILE\login-read.mjs $d
Get-Process firefox -ErrorAction SilentlyContinue | Stop-Process -Force' | tee "$out/firefox-open.txt" || true

echo "== the picker in the player (Windows Terminal, the VM's screen)"
$Q keys spc; sleep 3; $Q click 100 742; sleep 2; $Q click 620 460
tr -d '\n' < "$HOME/VMs/win11-ytm.pass" | $Q type -
$Q keys ret; sleep 45; $Q keys esc
# Edge, once, on the desktop (its profile and cookie database), then nothing of the browsers'
# first runs left on the desktop: the terminal gets the keys.
"$B/winrun" none "start \"\" \"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe\" --no-first-run https://www.bing.com/" >/dev/null
sleep 30
PS '"edge cookies: " + (Test-Path "$env:LOCALAPPDATA\Microsoft\Edge\User Data\Default\Network\Cookies")' | tee -a "$out/seed.txt"
S "ytm login --json" | tee "$out/login-json-edge.txt" || true
A "taskkill /f /im firefox.exe >nul 2>&1 & taskkill /f /im msedge.exe >nul 2>&1 & echo ok" >/dev/null
"$B/winrun" wt "set YTM_LANG=${YTM_LANG:-en}
ytm" >/dev/null
sleep 25; $Q click 640 420; sleep 0.5; $Q keys esc; sleep 1
$Q keys ctrl+l; sleep 4; $Q shot "$out/wt-1-list.png" >/dev/null
$Q keys ret; sleep 2; $Q shot "$out/wt-2-confirm.png" >/dev/null
$Q keys ret; sleep 25; $Q shot "$out/wt-3-result.png" >/dev/null
$Q keys ret; sleep 1; $Q keys down; sleep 1; $Q keys ret; sleep 2; $Q shot "$out/wt-4-window.png" >/dev/null
$Q keys ret; sleep 20; $Q shot "$out/wt-5-window-open.png" >/dev/null
A "taskkill /f /im firefox.exe >nul 2>&1"
sleep 8; $Q shot "$out/wt-6-window-closed.png" >/dev/null
echo "== done: $out"
