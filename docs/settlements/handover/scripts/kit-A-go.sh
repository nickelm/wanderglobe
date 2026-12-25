#!/bin/bash
# go.sh <name> <only> [extra]
S=/tmp/claude-0/s/277912194949/scratchpad/kit; n=$1; o=$2; shift 2
/opt/blender-venv/bin/python $S/A/run.py --only $o --sheet $S/A/$n --tones $S/tones "$@" 2>&1 | grep -v "^Fra:\|^Saved\|Time:\|^$\|^[0-9:.]* *render\|Blender" | tail -40
