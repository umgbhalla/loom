#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
state="${LOCAL_STATE_DIR:-$root/.e2e/local}"
label=dev.loom.local
domain="gui/$(id -u)"
plist="$HOME/Library/LaunchAgents/$label.plist"

install() (
  mkdir -p "$(dirname "$plist")" "$state"
  state="$(cd "$state" && pwd)"
  local staged name
  staged="$(mktemp "$(dirname "$plist")/.loom.XXXXXX")"
  trap 'rm -f "$staged"' EXIT
  cp "$root/scripts/local/$label.plist" "$staged"
  plutil -replace ProgramArguments.1 -string "$root/scripts/local/local.sh" "$staged"
  plutil -replace WorkingDirectory -string "$root" "$staged"
  plutil -replace StandardOutPath -string "$state/service.log" "$staged"
  plutil -replace StandardErrorPath -string "$state/service.log" "$staged"
  plutil -replace EnvironmentVariables.PATH -string "$PATH" "$staged"
  plutil -replace EnvironmentVariables.LOCAL_STATE_DIR -string "$state" "$staged"
  for name in LOCAL_WEB_PORT LOCAL_SERVER_PORT LOCAL_PG_PORT LOCAL_SQS_PORT LOCAL_S3_PORT LOCAL_S3_CONSOLE_PORT STREAM_THROTTLE_LIMIT; do
    if [ -n "${!name:-}" ]; then
      plutil -insert "EnvironmentVariables.$name" -string "${!name}" "$staged"
    fi
  done
  plutil -lint "$staged"
  launchctl bootout "$domain/$label" 2>/dev/null || true
  mv "$staged" "$plist"
  launchctl bootstrap "$domain" "$plist"
  echo "Installed $label. Logs are in $state."
)

uninstall() {
  if launchctl print "$domain/$label" >/dev/null 2>&1; then
    launchctl bootout "$domain/$label"
  fi
  rm -f "$plist"
  echo "Removed $label. Workspace data was kept."
}

case "${1:-}" in
  install) install ;;
  uninstall) uninstall ;;
  *) echo "usage: service.sh install|uninstall" >&2; exit 1 ;;
esac
