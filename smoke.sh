#!/bin/bash
set -eu
umask 077
cd "$(dirname "$0")"
shasum -a 256 -c SHA256SUMS >/dev/null
root=$(mktemp -d)
export npm_config_cache="$root/cache"
delivery_cli(){
  python3 -B delivery.py --home "$root/profile" --host "$1" "${@:2}"
}
host=${1:-independent}
delivery_cli "$host" install todo
delivery_cli "$host" install research-workspace
delivery_cli "$host" account create alice >/dev/null
delivery_cli "$host" account allow alice destination
delivery_cli "$host" account deny alice refresh
delivery_cli "$host" remove research-workspace
delivery_cli "$host" verify
delivery_cli "$host" rollback
delivery_cli "$host" remove research-workspace
delivery_cli "$host" remove
delivery_cli "$host" install --latest
delivery_cli "$host" verify
echo "PASS $host smoke"
