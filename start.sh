#!/bin/bash
# Start What Is Running in the background
cd "$(dirname "$0")"
npm run dev &
echo "What Is Running started at http://localhost:19191"
echo "PID: $!"
