#!/usr/bin/env bash

# PONDER_GLOBAL=/home/ubuntu/.nvm/versions/node/v24.19.0/lib/node_modules/ponder
# grep -R "timeout.*10000\\|timeoutMs" "$PONDER_GLOBAL/src/rpc" "$PONDER_GLOBAL/dist/esm/rpc" 2>/dev/null
# PONDER_GLOBAL=/home/ubuntu/.nvm/versions/node/v24.19.0/lib/node_modules/ponder

# perl -0pi -e 's/timeout: 10_000/timeout: 50_000/g; s/timeout: 30_000/timeout: 50_000/g; s/timeout: 10000/timeout: 50000/g; s/timeout: 30000/timeout: 50000/g; s/options\?\.timeout \?\? 10_000/options?.timeout ?? 50_000/g; s/options\?\.timeout \?\? 30_000/options?.timeout ?? 50_000/g; s/options\?\.timeout \?\? 10000/options?.timeout ?? 50000/g; s/options\?\.timeout \?\? 30000/options?.timeout ?? 50000/g' \
#   "$PONDER_GLOBAL/src/rpc/index.ts" \
#   "$PONDER_GLOBAL/src/rpc/http.ts" \
#   "$PONDER_GLOBAL/dist/esm/rpc/index.js" \
#   "$PONDER_GLOBAL/dist/esm/rpc/http.js"

# grep -R "timeout.*50000\\|timeout.*50_000\\|timeoutMs" \
#   "$PONDER_GLOBAL/src/rpc" \
#   "$PONDER_GLOBAL/dist/esm/rpc"

# nohup ./run-ensindexer-supervisor.sh supervise > unigraph.2026.08.14.02.nohup.log 2>&1 &
# nohup ./run-ensindexer-supervisor.sh supervise > unigraph.2026.10.27.23.nohup.log 2>&1 &
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

if [[ -d "$SCRIPT_DIR/ponder" ]]; then
  APP_ROOT="$SCRIPT_DIR"
else
  APP_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
fi

cd "$APP_ROOT"

LOG_ROOT="${LOG_ROOT:-$APP_ROOT/logs}"
LOG_PREFIX="${LOG_PREFIX:-}"
PID_FILE="${PID_FILE:-$LOG_ROOT/ensindexer.pid}"
SUPERVISOR_LOG="${SUPERVISOR_LOG:-$LOG_ROOT/ensindexer-supervisor.log}"
INTERVAL="${INTERVAL:-300}"
STOP_TIMEOUT="${STOP_TIMEOUT:-30}"

if [[ -z "${ENSINDEXER_SCHEMA_NAME:-}" && -f "$APP_ROOT/.env.local" ]]; then
  ENSINDEXER_SCHEMA_NAME="$(
    set -a
    # shellcheck disable=SC1091
    source "$APP_ROOT/.env.local"
    printf '%s' "${ENSINDEXER_SCHEMA_NAME:-}"
  )"
  export ENSINDEXER_SCHEMA_NAME
fi

if [[ -n "${ENSINDEXER_SCHEMA_NAME:-}" ]]; then
  DEFAULT_CMD=(pnpm -F ensindexer start)
else
  DEFAULT_CMD=(pnpm -F ensindexer exec ponder --root ./ponder start)
fi

mkdir -p "$LOG_ROOT"

timestamp() {
  date '+%Y-%m-%d %H:%M:%S %z'
}

supervisor_log() {
  printf '[%s] %s\n' "$(timestamp)" "$*" | tee -a "$SUPERVISOR_LOG"
}

hourly_log_path() {
  local log_dir="$1"
  local hour
  hour="$(date '+%Y.%m.%d.%H')"

  if [[ -n "$LOG_PREFIX" ]]; then
    printf '%s/%s.%s.log' "$log_dir" "$LOG_PREFIX" "$hour"
  else
    printf '%s/%s.log' "$log_dir" "$hour"
  fi
}

hourly_logger() {
  local log_dir="$1"
  mkdir -p "$log_dir"

  local line
  local path
  while IFS= read -r line; do
    path="$(hourly_log_path "$log_dir")"
    printf '%s\n' "$line" >> "$path"
  done
}

is_pid_running() {
  local pid="${1:-}"
  [[ -n "$pid" ]] && ps -p "$pid" > /dev/null 2>&1
}

read_saved_pid() {
  if [[ -f "$PID_FILE" ]]; then
    tr -d '[:space:]' < "$PID_FILE"
  fi
}

is_saved_process_running() {
  local pid
  pid="$(read_saved_pid)"
  is_pid_running "$pid"
}

start_process() {
  if is_saved_process_running; then
    supervisor_log "Ponder is already running with PID $(read_saved_pid)."
    return 0
  fi

  local cmd=("$@")
  if [[ "${#cmd[@]}" -eq 0 ]]; then
    cmd=("${DEFAULT_CMD[@]}")
  fi

  supervisor_log "Starting Ponder: ${cmd[*]}"

  nohup bash -c '
    set -Eeuo pipefail

    script_path="$1"
    pid_file="$2"
    log_root="$3"
    log_prefix="$4"
    shift 4

    pid="$$"
    log_dir="$log_root/$pid"
    mkdir -p "$log_dir"
    printf "%s\n" "$pid" > "$pid_file"
    printf "%s\n" "$pid" > "$log_dir/ensindexer.pid"

    export LOG_PREFIX="$log_prefix"
    exec "$@" > >("$script_path" __hourly_logger "$log_dir") 2>&1
  ' bash "$SCRIPT_DIR/$(basename -- "${BASH_SOURCE[0]}")" "$PID_FILE" "$LOG_ROOT" "$LOG_PREFIX" "${cmd[@]}" > /dev/null 2>&1 &

  local pid="$!"
  local log_dir="$LOG_ROOT/$pid"
  local first_log_path
  mkdir -p "$log_dir"
  printf '%s\n' "$pid" > "$PID_FILE"
  printf '%s\n' "$pid" > "$log_dir/ensindexer.pid"
  first_log_path="$(hourly_log_path "$log_dir")"

  supervisor_log "Started Ponder with PID $pid. PID file: $PID_FILE. Logs: $first_log_path"
}

stop_process() {
  local pid
  pid="$(read_saved_pid)"

  if ! is_pid_running "$pid"; then
    supervisor_log "No running Ponder process found."
    rm -f "$PID_FILE"
    return 0
  fi

  supervisor_log "Stopping Ponder PID $pid."
  # Stop both the saved process (e.g. pnpm) and any child processes it spawned (e.g. ponder)
  pkill -TERM -P "$pid" 2>/dev/null || true
  kill "$pid" 2>/dev/null || true

  local waited=0
  while is_pid_running "$pid" && [[ "$waited" -lt "$STOP_TIMEOUT" ]]; do
    sleep 1
    waited=$((waited + 1))
  done

  if is_pid_running "$pid"; then
    supervisor_log "Ponder PID $pid did not exit after ${STOP_TIMEOUT}s; sending SIGKILL."
    pkill -KILL -P "$pid" 2>/dev/null || true
    kill -9 "$pid" 2>/dev/null || true
  fi

  rm -f "$PID_FILE"
  supervisor_log "Stopped Ponder PID $pid."
}

status_process() {
  local pid
  pid="$(read_saved_pid)"

  if is_pid_running "$pid"; then
    supervisor_log "Ponder is running with PID $pid."
  else
    supervisor_log "Ponder is not running."
    return 1
  fi
}

supervise() {
  local cmd=("$@")

  supervisor_log "Supervisor started. PID file: $PID_FILE. Check interval: ${INTERVAL}s."

  while true; do
    if is_saved_process_running; then
      supervisor_log "Ponder is running with PID $(read_saved_pid)."
    else
      supervisor_log "Ponder is not running; restarting."
      start_process "${cmd[@]}"
    fi

    sleep "$INTERVAL"
  done
}

usage() {
  cat <<USAGE
Usage:
  $(basename "$0") [supervise] [-- command args...]
  $(basename "$0") start [-- command args...]
  $(basename "$0") stop
  $(basename "$0") status

Environment:
  LOG_ROOT        Default: $APP_ROOT/logs
  LOG_PREFIX      Default: empty; set to "unigraph" for unigraph.YYYY.MM.DD.HH.log
  PID_FILE        Default: \$LOG_ROOT/ensindexer.pid
  SUPERVISOR_LOG  Default: \$LOG_ROOT/ensindexer-supervisor.log
  INTERVAL        Default: 300
  STOP_TIMEOUT    Default: 30
USAGE
}

main() {
  local command="${1:-supervise}"
  if [[ "$command" != "__hourly_logger" ]]; then
    shift || true
  fi

  if [[ "${1:-}" == "--" ]]; then
    shift
  fi

  case "$command" in
    __hourly_logger)
      hourly_logger "$2"
      ;;
    supervise)
      supervise "$@"
      ;;
    start)
      start_process "$@"
      ;;
    stop)
      stop_process
      ;;
    status)
      status_process
      ;;
    help | --help | -h)
      usage
      ;;
    *)
      printf 'Unknown command: %s\n\n' "$command" >&2
      usage >&2
      return 2
      ;;
  esac
}

main "$@"
