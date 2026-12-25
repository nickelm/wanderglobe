"""build.py with group B's own modules added to the loader's list."""
import glob, os, sys
K="/home/user/wanderglobe/.claude/worktrees/settlements/packages/wanderglobe/tools/settlementKit"
sys.path.insert(0,K); sys.dont_write_bytecode=True
from kit import parts
mine=sorted(os.path.basename(f)[:-3] for p in ("openings_","attach_") for f in glob.glob(f"{K}/kit/parts/{p}*.py"))
have=[m for g in parts.GROUPS.values() for m in g]
parts.GROUPS["B"]+= [m for m in mine if m not in have]
if __name__=="__main__":
    import build
    build.main()
