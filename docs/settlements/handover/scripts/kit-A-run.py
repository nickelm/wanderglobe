"""build.py with group A's modules added to the family list; same options."""
import sys, os
K='/home/user/wanderglobe/.claude/worktrees/settlements/packages/wanderglobe/tools/settlementKit'
sys.path.insert(0,K); sys.dont_write_bytecode=True
from kit import parts
extra=[f[:-3] for f in sorted(os.listdir(K+'/kit/parts')) if f.startswith(('walls_','roofs_','openings_','attach_','bases_'))]
parts.GROUPS['A']+= [e for e in extra if e not in parts.GROUPS['A']]
import build
if __name__=='__main__': build.main()
