cd /home/user/wanderglobe/.claude/worktrees/settlements
S=/tmp/claude-0/s/277912194949/scratchpad/layout
node -e "
const m=require('module').createRequire(process.cwd()+'/package.json');
(async()=>{const r=await import(m.resolve('rolldown'));const b=await r.rolldown({input:'$S/prof.ts',platform:'node',resolve:{conditionNames:['wanderglobe:source','import']}});await b.write({file:'$S/prof.mjs',format:'esm',sourcemap:true,minify:false});})()" || exit 1
cd $S; node ${PROF:+--cpu-prof --cpu-prof-dir=$S/cpu} prof.mjs "$@"
