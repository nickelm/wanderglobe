cd /home/user/wanderglobe/.claude/worktrees/settlements
export VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json ALIGNMENTS=/tmp/claude-0/s/277912194949/scratchpad/understand/alignments-1983.v8 GROWN_SITES=/tmp/claude-0/s/277912194949/scratchpad/patches
npx vitest run --config vitest.tools.config.ts tools/grownSites.preview.ts --testTimeout=7200000 --disable-console-intercept
