#!/usr/bin/env bash
set -eu
python3 -B -c "import ast,pathlib; ast.parse(pathlib.Path('delivery.py').read_text())"
node --check account.mjs
node --check runtime/manager.mjs
node --test runtime/tests/spaces.test.mjs

python3 -B test_delivery.py
