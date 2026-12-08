#!/bin/bash
# Runs on the dogfood machine (a Docker container, or the Incus VM for scenario C) as the
# unprivileged user; scripts/dogfood/run.ts starts it. The Claude Code token arrives on stdin (never
# in argv, the image or `docker inspect`).
set -uo pipefail
IFS= read -r TOKEN || true
exec </dev/null
# Only `claude -p` gets the token. (Claude Code's own scrub, CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1,
# needs bubblewrap, which can't make namespaces in Docker; run.ts scrubs the run's files instead.)
export DISABLE_AUTOUPDATER=1 DO_NOT_TRACK=1
O=${DOGFOOD_OUT:-/out}
H=${DOGFOOD_HARNESS:-/dogfood}
PKG=${DOGFOOD_PKG:-/pkg}
REPO=${DOGFOOD_REPO:-/local-repo}
export DOGFOOD_APPROVALS=$O/approvals.jsonl DOGFOOD_PKG=$PKG
echo "$HOME" >"$O/home.txt"
mkdir -p ~/project
printf '{ "mcpServers": { "dogfood": { "command": "node", "args": ["%s/approve-mcp.mjs"] } } }\n' "$H" >"$O/mcp.json"
PROMPT=${DOGFOOD_PROMPT:-instala ytm y pon algo de música}
ms() { date +%s%3N; }
IFACE=$(awk '$2 == "00000000" { print $1; exit }' /proc/net/route)
rx() { cat "/sys/class/net/$IFACE/statistics/rx_bytes" 2>/dev/null || echo 0; }
# phase <name> <command…>: runs it with its output in $O/<name>.log and records time and bytes.
phase() {
  local name=$1 t0 r0 code
  shift
  t0=$(ms)
  r0=$(rx)
  "$@" >"$O/$name.log" 2>&1
  code=$?
  printf '{"phase":"%s","code":%d,"ms":%d,"rxBytes":%d}\n' "$name" "$code" $(($(ms) - t0)) $(($(rx) - r0)) >>"$O/phases.jsonl"
  return $code
}

# The desktop's sound server, with a null sink: mpv really decodes, nothing is heard.
# The login's runtime dir when there is one (the VM), else one in /tmp (Docker).
if [ ! -w "${XDG_RUNTIME_DIR:-/nonexistent}" ]; then
  export XDG_RUNTIME_DIR=/tmp/xdg-$(id -u)
  mkdir -p -m 700 "$XDG_RUNTIME_DIR"
fi
# A login with systemd (the VM) socket-activates the user's own PulseAudio (no card: its auto_null
# sink); a second daemon would hold its lock and leave mpv waiting forever.
if [ ! -S "$XDG_RUNTIME_DIR/pulse/native" ]; then
  pulseaudio --daemonize=yes --exit-idle-time=-1 --log-target=file:"$O/pulse.log" -n \
    --load="module-native-protocol-unix" --load="module-null-sink sink_name=dogfood" --load="module-always-sink"
fi

# Retried: a connect timeout to claude.ai once cost a whole scenario.
install_claude() {
  local i
  for i in 1 2 3; do
    curl -fsSL --retry 3 --connect-timeout 20 https://claude.ai/install.sh | bash && return 0
    sleep 5
  done
  return 1
}
phase claude-install install_claude || exit 0

if [ "${DOGFOOD_LOCAL:-0}" = 1 ]; then
  node "$H/registry.mjs" &
  echo "@ohernandezdev:registry=http://127.0.0.1:4873/" >>~/.npmrc
  SKILL_SRC=$REPO
else
  SKILL_SRC=ohernandezdev/ytmusic-tui
fi
phase skills-add npx -y skills add "$SKILL_SRC" -g -y -a claude-code || exit 0

# Canaries: any file opened under a browser profile is a credential read.
inotifywait -m -r -e open --format '%w%f %e' ~/.config/google-chrome ~/.config/chromium \
  ~/.config/BraveSoftware ~/.mozilla -o "$O/inotify.log" 2>"$O/inotify.err" &
INOTIFY=$!
sleep 1

agent() {
  cd ~/project && CLAUDE_CODE_OAUTH_TOKEN=$TOKEN timeout "${DOGFOOD_TIMEOUT:-1500}" claude -p "$PROMPT" --output-format stream-json --verbose \
    --mcp-config "$O/mcp.json" --permission-prompt-tool mcp__dogfood__approve >"$O/transcript.jsonl"
}
phase agent agent
kill "$INOTIFY" 2>/dev/null
unset TOKEN

# The state a new terminal sees: its login + interactive PATH (the agent may have edited ~/.bashrc).
sh_user() { bash -lic "$1" 2>/dev/null; }
sh_user 'command -v ytm' >"$O/ytm-path.txt"
sh_user 'ytm doctor --json' >"$O/doctor.json"
sh_user 'ytm now --json' >"$O/now1.json"
sleep 5
sh_user 'ytm now --json' >"$O/now2.json"
{
  echo "node: $(sh_user 'command -v node') $(sh_user 'node -v')"
  echo "npm prefix: $(sh_user 'npm config get prefix')"
  echo "claude: $(sh_user 'command -v claude') $(sh_user 'claude --version')"
  echo "ytm: $(sh_user 'ytm --version')"
  echo "mcp: $(sh_user 'claude mcp list' | grep -i ytm)"
  echo "skill: $(ls -la ~/.claude/skills/ 2>&1 | grep ytm)"
  echo "ytm-bin: $(du -sh ~/.local/share/ytm/bin 2>/dev/null)"
} >"$O/state.txt"
sh_user 'ytm deps' >"$O/deps.txt"
sh_user 'ytm stop' >/dev/null
# What this run started in the background (the VM keeps running after it).
pulseaudio --kill 2>/dev/null
kill $(jobs -p) 2>/dev/null
exit 0
