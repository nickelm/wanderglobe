"""build.py with group C's modules registered."""
import sys
K="/home/user/wanderglobe/.claude/worktrees/settlements/packages/wanderglobe/tools/settlementKit"
sys.path.insert(0,K); sys.dont_write_bytecode=True
import kit.parts as P
P.GROUPS["C"]=["fences","props_fences","props_masonry","props_market","props_yard","defense_walls","defense_palisade"]
if __name__=="__main__":
    import build
    build.main()
