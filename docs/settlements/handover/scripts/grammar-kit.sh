G=/tmp/claude-0/s/277912194949/scratchpad/grammar
timeout 600 /opt/blender-venv/bin/python $G/kit.py --out $G/kitout 2>&1 | grep -v "^Fra:\|^Saved\|Time:\|^$" | tail -30; ls -la $G/kitout/assets/kits
