# grammar track notes
- Build frame: x=+u (ridge), y=up over floorZ, z=-v (front is +z). Part frame of front wall = build frame unrotated. plan: px = x+cos a*X+sin a*Z ; py = y+sin a*X-cos a*Z; z=floorZ+Y.
- Optional House fields I add: frontZ?, lowSide? (default back).
- Rotation as quaternion; shell parts may carry clip half-spaces (wing roof vs main roof), roofs interpenetrate.
- Files planned (grown/): grammarParts, grammarMasses, composeWalls, composeRoof, composeFeatures, compose, composeColors, composeMesh (meshHouse, fallback box, LOD2 shell, LOD3), warp, interior, solids, validate.
- 17:3x added optional fields: House.frontZ?, lowSide?, across?; HouseRule.upperWalls?, hip?, roundBay?, windows?, lit?, lowerDoor?, interior?; RoofRule.slot?, tints?, thickness?.
- FOR LAYOUT: halfLength is ALWAYS along u = the street frontage; set across:true when rule.ridge='across' (gable to street). Everything but eaves (~0.8 m), porch (small 1.4 m, wide 2.2 m in front) and steps stays inside halfLength x halfWidth (lean-tos, round bay are carved out of it). Front ground = floorZ - rule.plinth unless frontZ given.

COORDINATOR: read notes/CONTRACT.md (gableFront replaces across; layout fills frontZ and lowSide).
- houses.json written (generator script /grammar/mk.py; edit JSON by hand from now or rerun script)
- 17:5x written: warp, grammarParts, grammarMasses, composeTypes, composeColors, composeDraft, composeWalls, composeRoof (kit recipe read from tools/settlementKit/kit/parts/*.py: ref plane through wall head outer edge, eave anchor `wall`, corner parts origin at corner walls to -x -z, thatch-verge-foot, thatch-ridge-end). Next: composeFeatures, compose, composeMesh, tool, interior, solids, validate, tests.
- 18:0x written composeFeatures, compose, composeFar (LOD2), composeMesh (meshHouse, houseBoxes, fallbackPart), interior stub. Next: tool grownHouses.preview.ts, LOOK, interior, solids, validate, tests
- interior.ts, solids.ts written; draw with /grammar/draw.sh <name> (env TYPES SEEDS..). Next: view interior (INTERIOR=1 cutaway), validate, tests, visual iteration as kit parts arrive
- test file passes (54). validate.ts done. Now looks (kit parts arriving) + mesh perf
- eslint/test pass; ruins, soot, signs, interior done 18:04. Waiting for kit parts to check origins; then report
- 18:12 scratch kit builder: grammar/kit.sh (SKIP=modules) + draw2.sh; checked walls, shingle, turf, doors, windows against real parts OK; waiting for dormers, cone, drum, porch, lantern, signs, forge, lean-to, counter
