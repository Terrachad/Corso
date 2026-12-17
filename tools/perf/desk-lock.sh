#!/usr/bin/env bash
# The desktop's one-browser-at-a-time lock, shared with the other project on this PC (its captures and GPU Blender
# jobs take the same file). Corso takes it before loading the app in any browser and gives it back at the end of a
# sitting. A lock whose file has not been touched for 30 minutes counts as abandoned (the other project's rule), so
# while it is held a keeper touches it every 5 minutes.
#
# Corso's own sittings queue first come, first served: each waiter holds a ticket in .desk-queue (oldest goes
# first) and touches it while it waits; a ticket untouched for 2 minutes belongs to a waiter that is gone.
#
#   bash tools/perf/desk-lock.sh acquire <who>   waits its turn (never gives up), then holds the lock
#   bash tools/perf/desk-lock.sh release <who>   gives it back (only if <who> holds it)
#   bash tools/perf/desk-lock.sh status          who holds it and who waits
# (the lock file lies outside the project when another project shares it: its path comes from DESK_LOCK, or from
# .desk-lock-path in the main checkout, kept out of git; without either the lock is the checkout's own. Worktrees
# share the main checkout's lock and queue.)
# Other projects may keep a browser lock of their own as well (paths in DESK_LOCK_ALSO, or one per line in
# .desk-lock-also in the main checkout, kept out of git): while any of them is held and touched within 30 minutes,
# Corso waits. Those files are only ever read here, never written or removed.
HERE="$(cd "$(dirname "$0")" && pwd)"
MAIN_ROOT="$(cd "$(git -C "$HERE" rev-parse --path-format=absolute --git-common-dir)/.." && pwd)"
LOCK="${DESK_LOCK:-$(cat "$MAIN_ROOT/.desk-lock-path" 2>/dev/null)}"
LOCK="${LOCK:-$MAIN_ROOT/.desk-lock}"
QDIR="$MAIN_ROOT/.desk-queue"
ALSO="${DESK_LOCK_ALSO:-$(cat "$MAIN_ROOT/.desk-lock-also" 2>/dev/null)}"
cmd="$1"; who="corso-$2"
mkdir -p "$QDIR"
stale() { [ -e "$LOCK" ] && [ $(( $(date +%s) - $(stat -c %Y "$LOCK") )) -ge 1800 ]; }
sweep() { local now; now=$(date +%s); for t in "$QDIR"/*; do [ -e "$t" ] || continue; [ $(( now - $(stat -c %Y "$t") )) -ge 120 ] && rm -f "$t"; done; }
first() { ls -1 "$QDIR" 2>/dev/null | sort | head -1; }
others() { local f; while IFS= read -r f; do [ -n "$f" ] && [ -e "$f" ] && [ $(( $(date +%s) - $(stat -c %Y "$f") )) -lt 1800 ] && { echo "$f: $(cat "$f" 2>/dev/null)"; return 0; }; done <<< "$ALSO"; return 1; }
case "$cmd" in
  acquire)
    [ -n "$2" ] || { echo "usage: acquire <who>"; exit 2; }
    if grep -q "^$who " "$LOCK" 2>/dev/null; then echo "already held by $who"; exit 0; fi
    ticket=$(ls -1 "$QDIR" 2>/dev/null | grep -- "-$who\$" | head -1)
    [ -n "$ticket" ] || { ticket="$(date +%s%N)-$who"; : > "$QDIR/$ticket"; }
    waited=0
    while :; do
      touch "$QDIR/$ticket"; sweep; touch "$QDIR/$ticket"
      if [ "$(first)" = "$ticket" ] && { [ ! -e "$LOCK" ] || stale; } && ! others >/dev/null; then
        rm -f "$LOCK" 2>/dev/null
        ( set -C; echo "$who $(date -u +%FT%TZ)" > "$LOCK" ) 2>/dev/null && grep -q "^$who " "$LOCK" && break
      fi
      [ $((waited % 300)) -eq 0 ] && echo "waiting: lock $(cat "$LOCK" 2>/dev/null || echo free); other: $(others || echo free); queue: $(ls -1 "$QDIR" | sort | sed 's/^[0-9]*-//' | tr '\n' ' ')"
      sleep 15; waited=$((waited + 15))
    done
    rm -f "$QDIR/$ticket"
    # the keeper: touch every 5 minutes while the lock is still ours. With a third argument (the Windows pid of the
    # program that holds the lock, as the live bench passes it) it also gives the lock back once that program is gone,
    # so a run that dies without releasing does not hold the desktop for good.
    owner="$3"
    alive() { [ -z "$owner" ] || tasklist //FI "PID eq $owner" //NH 2>/dev/null | grep -q " $owner "; }
    ( while grep -q "^$who " "$LOCK" 2>/dev/null; do
        if ! alive; then grep -q "^$who " "$LOCK" 2>/dev/null && rm -f "$LOCK"; break; fi
        touch "$LOCK"; sleep 60
      done ) >/dev/null 2>&1 &
    disown 2>/dev/null
    echo "lock held by $who"
    ;;
  release)
    if grep -q "^$who " "$LOCK" 2>/dev/null; then rm -f "$LOCK"; echo "released by $who"; else echo "not held by $who: $(cat "$LOCK" 2>/dev/null || echo free)"; fi
    ;;
  status)
    sweep
    if [ -e "$LOCK" ]; then echo "held: $(cat "$LOCK"), touched $(( $(date +%s) - $(stat -c %Y "$LOCK") )) s ago"; else echo free; fi
    echo "other: $(others || echo free)"
    echo "queue: $(ls -1 "$QDIR" | sort | sed 's/^[0-9]*-//' | tr '\n' ' ')"
    ;;
  *) echo "usage: desk-lock.sh acquire|release <who> | status"; exit 2 ;;
esac
