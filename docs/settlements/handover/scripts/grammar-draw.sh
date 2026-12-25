#!/bin/bash
# usage: VAR=.. draw.sh name ; uses scratch kit when the repo has none
cd /home/user/wanderglobe/.claude/worktrees/settlements
K=/tmp/claude-0/s/277912194949/scratchpad/kit/out
R=packages/wanderglobe
if [ -z "$KIT" ] && [ ! -f $R/assets/kits/medieval-north.glb ]; then export KIT=$K/assets/kits/medieval-north.glb MANIFEST=$K/src/data/settlements/medieval-north.kit.json; fi
[ "$KIT" = none ] || true
NAME=$1 timeout 110 npx vitest run --config vitest.tools.config.ts tools/grownHouses.preview.ts --reporter=verbose 2>&1 | grep -v "^$" | tail -${TAIL:-25}
