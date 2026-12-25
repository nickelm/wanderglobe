#!/bin/bash
# world.sh <shots.json> <ids,comma> <outdir> : renders in the real world
S=/tmp/claude-0/s/277912194949/scratchpad
cd /home/user/wanderglobe/.claude/worktrees/settlements/packages/wanderglobe
mkdir -p "$3"
VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json VIEWS=biomeshots BIOME_SHOTS="$1" BIOME_SHOTS_ONLY="$2" W=${W:-960} H=${H:-540} PERF=${PERF:-2} OUT="$3" ALIGNMENTS=$S/understand/alignments-1983.v8 npx vitest run --config vitest.tools.config.ts tools/render.preview.ts --testTimeout=7200000 --disable-console-intercept > "$3/log-${2%%,*}.txt" 2>&1
echo "exit $?"; tail -5 "$3/log-${2%%,*}.txt"
