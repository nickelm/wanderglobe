#!/bin/bash
cd /home/user/wanderglobe/.claude/worktrees/settlements
PATCHES=/tmp/claude-0/s/277912194949/scratchpad/patches npx vitest run --config vitest.tools.config.ts tools/${TOOL:-grownPlans}.preview.ts --disable-console-intercept 2>&1 | grep -v "^$\|RUN\|Duration\|Start at\|Test Files" | head -${LINES_MAX:-60}
