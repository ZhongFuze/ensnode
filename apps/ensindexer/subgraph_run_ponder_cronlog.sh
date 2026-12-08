#!/bin/bash

APP_DIR="/home/ubuntu/ensnode/apps/ensindexer"
LOG_BASE="$APP_DIR/logs"
PID_FILE="$APP_DIR/ponder.pid"
RUN_DIR_FILE="$APP_DIR/ponder.run_dir"
INTERVAL=300
CRONOLOG_BIN="/usr/bin/cronolog"
CMD="ponder --root ./ponder start"

if [ ! -x "$CRONOLOG_BIN" ]; then
    echo "[$(date)] ERROR: cronolog not found at $CRONOLOG_BIN"
    exit 1
fi

mkdir -p "$LOG_BASE"

start_process() {
    cd "$APP_DIR" || exit 1
    rm -f "$PID_FILE" "$RUN_DIR_FILE"

    echo "[$(date)] Starting ponder..."

    nohup bash -c "
        cd '$APP_DIR' || exit 1

        PID=\$\$
        RUN_DATE=\$(date +%Y.%m.%d)
        RUN_DIR='$LOG_BASE'/pid\$PID-\$RUN_DATE

        mkdir -p \"\$RUN_DIR\"
        echo \"\$PID\" > '$PID_FILE'
        echo \"\$RUN_DIR\" > '$RUN_DIR_FILE'

        exec > >('$CRONOLOG_BIN' \"\$RUN_DIR/subgraph.%Y.%m.%d.%H.log\") 2>&1
        exec $CMD
    " >/dev/null 2>&1 &

    for _ in $(seq 1 20); do
        if [ -f "$PID_FILE" ] && [ -f "$RUN_DIR_FILE" ]; then
            PID=$(cat "$PID_FILE")
            RUN_DIR=$(cat "$RUN_DIR_FILE")
            echo "[$(date)] Started with PID $PID, logs in $RUN_DIR"
            return 0
        fi
        sleep 0.2
    done

    echo "[$(date)] ERROR: failed to capture PID/RUN_DIR"
    return 1
}

is_process_running() {
    if [ -f "$PID_FILE" ]; then
        PID=$(cat "$PID_FILE")
        if ps -p "$PID" > /dev/null 2>&1; then
            return 0
        fi
    fi
    return 1
}

while true; do
    if is_process_running; then
        echo "[$(date)] Process is running (PID $(cat "$PID_FILE"))"
    else
        echo "[$(date)] Process not running. Restarting..."
        start_process
    fi
    sleep "$INTERVAL"
done
