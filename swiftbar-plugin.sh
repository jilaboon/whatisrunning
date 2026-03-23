#!/bin/bash

# <swiftbar.hideAbout>true</swiftbar.hideAbout>
# <swiftbar.hideRunInTerminal>true</swiftbar.hideRunInTerminal>
# <swiftbar.hideSwiftBar>true</swiftbar.hideSwiftBar>
# <swiftbar.hideDisablePlugin>true</swiftbar.hideDisablePlugin>

SYSTEM_PROCS="rapportd|ControlCe|loginwindow|SystemUIServer|AirPlayXPCHelper|WiFiAgent|UserEventAgent|sharingd|bluetoothd|mDNSResponder|Spotify"
HOME_DIR="$HOME"
TMPFILE=$(mktemp /tmp/wir.XXXXXX)
trap "rm -f $TMPFILE" EXIT

# ─── Collect servers into temp file: PID|PORT|PNAME ───
/usr/sbin/lsof -iTCP -sTCP:LISTEN -P -n 2>/dev/null | tail -n +2 | while IFS= read -r line; do
  PNAME=$(echo "$line" | awk '{print $1}')
  PID=$(echo "$line" | awk '{print $2}')
  NAME_FIELD=$(echo "$line" | awk '{print $9}')
  PORT=$(echo "$NAME_FIELD" | grep -oE '[0-9]+$')
  [ -z "$PORT" ] && continue

  # Skip system
  echo "$PNAME" | grep -qE "^($SYSTEM_PROCS)$" && continue
  # Skip our dashboard
  [ "$PORT" = "19191" ] && continue

  echo "$PID|$PORT|$PNAME"
done | sort -t'|' -k1,1n -k2,2n | uniq > "$TMPFILE"

# ─── Deduplicate: group ports per PID ───
ENTRIES=""
PREV_PID=""
PORTS=""
ALL_PIDS=""

while IFS='|' read -r PID PORT PNAME; do
  if [ "$PID" != "$PREV_PID" ] && [ -n "$PREV_PID" ]; then
    ENTRIES="$ENTRIES
$PREV_PID|$PORTS|$PREV_PNAME"
    ALL_PIDS="$ALL_PIDS $PREV_PID"
  fi

  if [ "$PID" != "$PREV_PID" ]; then
    PORTS="$PORT"
  else
    # Only add port if not already there
    if ! echo ",$PORTS," | grep -q ",$PORT,"; then
      PORTS="$PORTS,$PORT"
    fi
  fi
  PREV_PID="$PID"
  PREV_PNAME="$PNAME"
done < "$TMPFILE"

# Don't forget last entry
if [ -n "$PREV_PID" ]; then
  ENTRIES="$ENTRIES
$PREV_PID|$PORTS|$PREV_PNAME"
  ALL_PIDS="$ALL_PIDS $PREV_PID"
fi

# Trim leading newline
ENTRIES=$(echo "$ENTRIES" | sed '/^$/d')
DEV_COUNT=$(echo "$ENTRIES" | grep -c '|')
[ -z "$ENTRIES" ] && DEV_COUNT=0

# ─── Infer source ───
infer_source() {
  local lcmd=$(echo "$1" | tr '[:upper:]' '[:lower:]')
  if echo "$lcmd" | grep -qE "claude|clawdbot"; then echo "Claude"; return; fi
  if echo "$lcmd" | grep -q "codex"; then echo "Codex"; return; fi
  if echo "$lcmd" | grep -q "cursor"; then echo "Cursor"; return; fi
  if echo "$lcmd" | grep -q "expo"; then echo "Expo"; return; fi
  if echo "$lcmd" | grep -qE "next.*(dev|start)|next-server"; then echo "Next.js"; return; fi
  if echo "$lcmd" | grep -q "vite"; then echo "Vite"; return; fi
  if echo "$lcmd" | grep -q "uvicorn"; then echo "Uvicorn"; return; fi
  if echo "$lcmd" | grep -q "flask"; then echo "Flask"; return; fi
  if echo "$lcmd" | grep -q "django"; then echo "Django"; return; fi
  if echo "$lcmd" | grep -q "python"; then echo "Python"; return; fi
  if echo "$lcmd" | grep -q "node"; then echo "Node"; return; fi
  if echo "$lcmd" | grep -q "ruby"; then echo "Ruby"; return; fi
  if echo "$lcmd" | grep -q "postgres"; then echo "Postgres"; return; fi
  echo "Other"
}

# ─── Extract project name ───
get_project() {
  local cwd="$1"
  local github_base="$HOME_DIR/GitHub/"
  if [ "${cwd#$github_base}" != "$cwd" ]; then
    local rest="${cwd#$github_base}"
    echo "${rest%%/*}"
    return
  fi
  for dir in Projects Developer Code repos; do
    local base="$HOME_DIR/$dir/"
    if [ "${cwd#$base}" != "$cwd" ]; then
      local rest="${cwd#$base}"
      echo "${rest%%/*}"
      return
    fi
  done
  [ "$cwd" = "/" ] && echo "—" || echo "${cwd/$HOME_DIR/\~}"
}

# ─── Source color ───
source_color() {
  case "$1" in
    Claude)   echo "#f97316" ;;
    Codex)    echo "#34d399" ;;
    Cursor)   echo "#60a5fa" ;;
    "Next.js") echo "#ffffff" ;;
    Expo)     echo "#a78bfa" ;;
    Vite)     echo "#facc15" ;;
    Node)     echo "#4ade80" ;;
    Python)   echo "#38bdf8" ;;
    Uvicorn)  echo "#2dd4bf" ;;
    Flask)    echo "#94a3b8" ;;
    Django)   echo "#86efac" ;;
    Postgres) echo "#93c5fd" ;;
    *)        echo "#6b7084" ;;
  esac
}

# ═══════════════════════════════
# OUTPUT
# ═══════════════════════════════

# Menu bar title
if [ "$DEV_COUNT" -eq 0 ]; then
  echo "⚡ 0 | color=#6b7084"
else
  echo "⚡ $DEV_COUNT | color=#39ff85"
fi

echo "---"
echo "$DEV_COUNT dev server$([ "$DEV_COUNT" -ne 1 ] && echo 's') running | size=13 color=#e2e5ed"
echo "---"

if [ "$DEV_COUNT" -eq 0 ]; then
  echo "All clear ✓ | color=#39ff85 size=12"
  echo "---"
else
  # Build sorted entries with full info
  DISPLAY_ENTRIES=""
  while IFS='|' read -r PID PORTS PNAME; do
    CMD=$(ps -p "$PID" -o command= 2>/dev/null)
    [ -z "$CMD" ] && continue
    ETIME=$(ps -p "$PID" -o etime= 2>/dev/null | xargs)
    CWD=$(/usr/sbin/lsof -p "$PID" -a -d cwd -Fn 2>/dev/null | grep "^n" | head -1 | cut -c2-)

    SOURCE=$(infer_source "$CMD")
    PROJECT=$(get_project "${CWD:-/}")
    COLOR=$(source_color "$SOURCE")
    FIRST_PORT=$(echo "$PORTS" | cut -d',' -f1)

    SHORT_CMD="${CMD:0:50}"
    [ ${#CMD} -gt 50 ] && SHORT_CMD="${SHORT_CMD}…"

    DISPLAY_ENTRIES="$DISPLAY_ENTRIES
$FIRST_PORT|$PORTS|$SOURCE|$PROJECT|$PID|$ETIME|$COLOR|$SHORT_CMD"
  done <<< "$ENTRIES"

  # Sort by first port and display
  echo "$DISPLAY_ENTRIES" | sed '/^$/d' | sort -t'|' -k1 -n | while IFS='|' read -r FIRST_PORT PORTS SOURCE PROJECT PID ETIME COLOR SHORT_CMD; do
    echo ":$PORTS  $SOURCE — $PROJECT | color=$COLOR size=12 font=JetBrainsMono-Regular"
    echo "-- ⏱ $ETIME  •  PID $PID | color=#6b7084 size=11"
    echo "-- $SHORT_CMD | color=#3d4155 size=10 font=JetBrainsMono-Regular"
    echo "-- Kill Process | color=#ff4757 bash=/bin/kill param1=-TERM param2=$PID terminal=false refresh=true size=11"
    echo "---"
  done

  # Kill All
  echo "Kill All Dev Servers | color=#ff4757 size=12 bash=/bin/bash param1=-c param2=kill\\ -TERM$ALL_PIDS terminal=false refresh=true"
  echo "---"
fi

echo "Open Dashboard ↗ | color=#39ff85 size=12 href=http://localhost:19191"
echo "---"
echo "Refresh | refresh=true size=11 color=#6b7084"
