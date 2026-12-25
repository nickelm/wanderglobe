#!/bin/bash
/opt/blender-venv/bin/python /tmp/claude-0/s/277912194949/scratchpad/kit/A/houses.py "$@" 2>&1 | grep -v "^Fra:\|^Saved\|Time:\|^$\|render  *|" | tail -15
