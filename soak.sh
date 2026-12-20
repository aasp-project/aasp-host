#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
AASP_HOME=$(mktemp -d)
export AASP_HOME PORT=34941 AASP_RESEARCH_MANAGED=1 BOOT="$AASP_HOME/host.log" REOPEN=0 SUSTAINED=1 BENCH_LIVE=0
unset AASP_TODO_LIVE_ENV AASP_RESEARCH_LIVE_ENV
if [[ -n "${PRIOR:-}" ]]; then export REOPEN=1; fi
echo "Private profile $AASP_HOME"
runner=(node --expose-gc)
if [[ "${NATURAL_GC:-0}" == 1 ]];then runner=(node);fi
(unset NODE_PATH DSH_HOME; exec "${runner[@]}" --require "$PWD/memory.cjs" "$GEN/start.mjs") >"$BOOT" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" || true' EXIT
for ((i=0;i<150;i++));do
 kill -0 "$pid"
 if grep -q 'Private launch:' "$BOOT";then break;fi
 sleep .1
done
node bench.mjs
