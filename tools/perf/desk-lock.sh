#!/usr/bin/env bash
# The desktop's one-browser-at-a-time lock, shared with the other project on this PC (its captures and GPU Blender
# jobs take the same file). Corso takes it before loading the app in any browser and gives it back at the end of a
# sitting. A lock whose file has not been touched for 30 minutes counts as abandoned (the other project's rule), so
# while it is held a keeper touches it every 5 minutes.
#
#   bash tools/perf/desk-lock.sh acquire <who>   waits in line (never gives up), then holds the lock
#   bash tools/perf/desk-lock.sh release <who>   gives it back (only if <who> holds it)
#   bash tools/perf/desk-lock.sh status
LOCK=/d/v.o-wt/next-level-20261114/candidates/fv/vo1/proto/rigs/DESKTOP-BROWSER.lock
cmd="$1"; who="corso-$2"
stale() { [ -e "$LOCK" ] && [ $(( $(date +%s) - $(stat -c %Y "$LOCK") )) -ge 1800 ]; }
case "$cmd" in
  acquire)
    [ -n "$2" ] || { echo "usage: acquire <who>"; exit 2; }
    if grep -q "^$who " "$LOCK" 2>/dev/null; then echo "already held by $who"; exit 0; fi
    waited=0
    while :; do
      if [ ! -e "$LOCK" ] || stale; then
        rm -f "$LOCK" 2>/dev/null
        ( set -C; echo "$who $(date -u +%FT%TZ)" > "$LOCK" ) 2>/dev/null && grep -q "^$who " "$LOCK" && break
      fi
      [ $((waited % 300)) -eq 0 ] && echo "waiting for the desktop browser lock: $(cat "$LOCK" 2>/dev/null)"
      sleep 15; waited=$((waited + 15))
    done
    # the keeper: touch every 5 minutes while the lock is still ours
    ( while grep -q "^$who " "$LOCK" 2>/dev/null; do touch "$LOCK"; sleep 300; done ) >/dev/null 2>&1 &
    disown 2>/dev/null
    echo "lock held by $who"
    ;;
  release)
    if grep -q "^$who " "$LOCK" 2>/dev/null; then rm -f "$LOCK"; echo "released by $who"; else echo "not held by $who: $(cat "$LOCK" 2>/dev/null || echo free)"; fi
    ;;
  status)
    if [ -e "$LOCK" ]; then echo "held: $(cat "$LOCK"), touched $(( $(date +%s) - $(stat -c %Y "$LOCK") )) s ago"; else echo free; fi
    ;;
  *) echo "usage: desk-lock.sh acquire|release <who> | status"; exit 2 ;;
esac
