#!/bin/bash

LOG_FILE="subgraph.$(date +%Y.%m.%d.%H).log"
CMD="ponder --root ./ponder start"
PID_FILE="ponder.pid"
INTERVAL=300  # seconds (5 minutes)


start_process() {
    echo "[$(date)] Starting ponder..."
    nohup $CMD > "$LOG_FILE" 2>&1 &
    echo $! > "$PID_FILE"
    echo "[$(date)] Started with PID $(cat $PID_FILE)"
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
        echo "[$(date)] Process is running (PID $(cat $PID_FILE))"
    else
        echo "[$(date)] Process not running. Restarting..."
        start_process
    fi
    sleep $INTERVAL
done
