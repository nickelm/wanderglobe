#!/bin/bash
# usage: r.sh tag  (env passes through)
cd /home/user/wanderglobe/.claude/worktrees/settlements
S=/tmp/claude-0/s/277912194949/scratchpad/understand
export VK_ICD_FILENAMES=${VK_ICD_FILENAMES:-/usr/share/vulkan/icd.d/lvp_icd.json}
export OUT=${OUT:-$S/out} W=${W:-960} H=${H:-540}
T=${TOOL:-tools/render.preview.ts}
{ time npx vitest run --config vitest.tools.config.ts $T --testTimeout=7200000 --disable-console-intercept ; } > $S/logs/$1.log 2>&1
echo exit $? $(date +%T) >> $S/logs/$1.log
