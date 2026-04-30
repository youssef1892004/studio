#!/bin/bash

# start.sh - Entrypoint script for Kimi API container

echo "Starting Redis server..."
# Start Redis in the background as a daemon
redis-server --daemonize yes --bind 127.0.0.1

echo "Waiting for Redis to be ready..."
# Loop until redis-cli ping returns PONG
while ! redis-cli ping > /dev/null 2>&1; do
    echo "Redis not ready yet..."
    sleep 1
done

echo "Redis is up and running!"

# Start the Go application with auto-restart logic
echo "Starting Kimi API..."
while true; do
    ./kimi-api
    EXIT_CODE=$?
    
    if [ $EXIT_CODE -eq 0 ]; then
        echo "Kimi API process exited successfully (0). Shutting down container."
        break
    fi

    echo "Kimi API process exited with code $EXIT_CODE. Restarting in 1s..."
    sleep 1
done
