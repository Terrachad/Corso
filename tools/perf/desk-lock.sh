#!/usr/bin/env bash
# The desktop's one-browser-at-a-time lock, shared with the other project on this PC (its captures and GPU Blender
# jobs take the same file). Corso takes it before loading the app in any browser and gives it back at the end of a
# sitting. A lock whose file has not been touched for 30 minutes counts as abandoned (the other project's rule), so
# while it is held a keeper touches it every minute.
#
# The lock is held while its file exists, whatever it holds: an empty or unreadable file is held, never free. It is
# taken in one step that cannot be split: the holder's line is written to a file of its own first and then linked to
# the lock's name, which fails if the name is already there (two takers can never both win, and nobody ever reads it
# empty). An abandoned lock is moved aside, never deleted in place, and only if it is still the file that was found
# abandoned.
#
# Corso's own sittings queue first come, first served: each waiter holds a ticket in .desk-queue (oldest goes
# first) and touches it while it waits; a ticket untouched for 2 minutes belongs to a waiter that is gone.
#
#   bash tools/perf/desk-lock.sh acquire <who>   waits its turn (never gives up), then holds the lock
#   bash tools/perf/desk-lock.sh release <who>   gives it back (only if <who> holds it)
#   bash tools/perf/desk-lock.sh holds <who>     exit 0 only while <who> holds it
#   bash tools/perf/desk-lock.sh status          who holds it and who waits
# (the lock file lies outside the project when another project shares it: its path comes from DESK_LOCK, or from
# .desk-lock-path in the main checkout, kept out of git; without either the lock is the checkout's own. Worktrees
# share the main checkout's lock and queue; DESK_QUEUE names another queue folder, for tests.)
# Other projects may keep a browser lock of their own as well (paths in DESK_LOCK_ALSO, or one per line in
# .desk-lock-also in the main checkout, kept out of git): while any of them exists and was touched within 30 minutes,
# Corso waits, whatever it holds. Those files are only ever read here, never written or removed.
HERE="$(cd "$(dirname "$0")" && pwd)"
MAIN_ROOT="$(cd "$(git -C "$HERE" rev-parse --path-format=absolute --git-common-dir)/.." && pwd)"
LOCK="${DESK_LOCK:-$(cat "$MAIN_ROOT/.desk-lock-path" 2>/dev/null)}"
LOCK="${LOCK:-$MAIN_ROOT/.desk-lock}"
QDIR="${DESK_QUEUE:-$MAIN_ROOT/.desk-queue}"
ALSO="${DESK_LOCK_ALSO-$(cat "$MAIN_ROOT/.desk-lock-also" 2>/dev/null)}"
cmd="$1"; who="corso-$2"
mkdir -p "$QDIR"
# (a file's age in seconds; a file gone meanwhile reads as new, never as an error)
age() { local m; m=$(stat -c %Y "$1" 2>/dev/null) || { echo 0; return; }; echo $(( $(date +%s) - m )); }
stale() { [ -e "$LOCK" ] && [ "$(age "$LOCK")" -ge 1800 ]; }
ours() { local l; l=$(head -c 200 "$LOCK" 2>/dev/null) && [ "${l%% *}" = "$who" ]; }
sweep() { local t; for t in "$QDIR"/*; do [ -e "$t" ] || continue; [ "$(age "$t")" -ge 120 ] && rm -f "$t"; done; }
first() { ls -1 "$QDIR" 2>/dev/null | sort | head -1; }
others() { local f; while IFS= read -r f; do [ -n "$f" ] && [ -e "$f" ] && [ "$(age "$f")" -lt 1800 ] && { echo "$f: $(cat "$f" 2>/dev/null)"; return 0; }; done <<< "$ALSO"; return 1; }
# (one try at the lock: the line goes into a file of our own, which is then linked to the lock's name in one step)
# (the line is read back before the link is made, and a link that does not read as ours is undone while it is still
# our own file: a short write, a full disk, never leaves an empty or ownerless lock behind)
take() {
  local tmp="$LOCK.$who.$$.tmp" ok=1 l
  echo "$who $(date -u +%FT%TZ)" > "$tmp" && l=$(head -c 200 "$tmp" 2>/dev/null) && [ "${l%% *}" = "$who" ] || { rm -f "$tmp"; return 1; }
  if ln "$tmp" "$LOCK" 2>/dev/null; then
    if ours; then ok=0; elif [ "$LOCK" -ef "$tmp" ]; then rm -f "$LOCK"; fi
  fi
  rm -f "$tmp"
  return $ok
}
# (an abandoned lock moved aside: only the file found abandoned, checked again once it is out of the way)
unstale() {
  local seen aside="$LOCK.$who.$$.abandoned"
  seen=$(cat "$LOCK" 2>/dev/null)
  stale || return 1
  mv "$LOCK" "$aside" 2>/dev/null || return 1
  if [ "$(age "$aside")" -ge 1800 ] && [ "$(cat "$aside" 2>/dev/null)" = "$seen" ]; then rm -f "$aside"; return 0; fi
  # (someone took the lock between the look and the move: it goes back, if its place is still free)
  ln "$aside" "$LOCK" 2>/dev/null; rm -f "$aside"; return 1
}
case "$cmd" in
  acquire)
    [ -n "$2" ] || { echo "usage: acquire <who>"; exit 2; }
    if ours; then echo "already held by $who"; exit 0; fi
    ticket=$(ls -1 "$QDIR" 2>/dev/null | grep -- "-$who\$" | head -1)
    [ -n "$ticket" ] || { ticket="$(date +%s%N)-$who"; : > "$QDIR/$ticket"; }
    waited=0
    while :; do
      touch "$QDIR/$ticket"; sweep; touch "$QDIR/$ticket"
      if [ "$(first)" = "$ticket" ] && ! others >/dev/null; then
        stale && unstale
        [ ! -e "$LOCK" ] && take && break
      fi
      [ $((waited % 300)) -eq 0 ] && echo "waiting: lock $(cat "$LOCK" 2>/dev/null || echo free); other: $(others || echo free); queue: $(ls -1 "$QDIR" | sort | sed 's/^[0-9]*-//' | tr '\n' ' ')"
      sleep 15; waited=$((waited + 15))
    done
    rm -f "$QDIR/$ticket"
    # the keeper: touch every minute while the lock is still ours. With a third argument (the Windows pid of the
    # program that holds the lock, as the live bench passes it) it also gives the lock back once that program is gone,
    # so a run that dies without releasing does not hold the desktop for good.
    owner="$3"
    alive() { [ -z "$owner" ] || tasklist //FI "PID eq $owner" //NH 2>/dev/null | grep -q " $owner "; }
    ( while ours; do
        if ! alive; then ours && rm -f "$LOCK"; break; fi
        touch -c "$LOCK"; sleep 60
      done ) >/dev/null 2>&1 &
    disown 2>/dev/null
    echo "lock held by $who"
    ;;
  release)
    if ours; then rm -f "$LOCK"; echo "released by $who"; else echo "not held by $who: $(cat "$LOCK" 2>/dev/null || echo free)"; fi
    ;;
  holds)
    ours
    ;;
  status)
    sweep
    if [ -e "$LOCK" ]; then echo "held: $(cat "$LOCK" 2>/dev/null || echo '(unreadable)'), touched $(age "$LOCK") s ago"; else echo free; fi
    echo "other: $(others || echo free)"
    echo "queue: $(ls -1 "$QDIR" | sort | sed 's/^[0-9]*-//' | tr '\n' ' ')"
    ;;
  *) echo "usage: desk-lock.sh acquire|release|holds <who> | status"; exit 2 ;;
esac
