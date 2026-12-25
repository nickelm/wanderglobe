# kit-core (library, pipeline, 14 exemplars)
- 17:30 started. Own GLB writer (deterministic), geometry in numpy, bpy only for BVH AO and Cycles.
- Decisions: no mirroring needed (verge symmetric in x, corner parts rotate), UV v up as is (NOT flipped), neutral 0.8,
  roof reference plane through wall top outer edge; eave strip carries anchor `wall`; extra parts thatch-verge-foot, thatch-ridge-end.
- lib, export, sheet, build.py written; parts drafted; judging looks
- 17:50 first render judged: beams showed painted butt joints -> plank uv helper; plinth stones too jagged; doing fixes, then README (grammar + renderer agents already read my part files: keep anchor `wall`, -foot, -end, inset 0.4, corner frame, y scaling)
- part ids must match grown/grammarParts.ts EXPECTED (door-great, door-barn, door-plain, chimney-twin, shop-counter, bay-drum, thatch-hip-cone ...)
- 18:0x assemble.py cottage+shop look good; fixing: thatch lap slits (tail under next strip), plinth stone facets; then close-ups, README, sheet, repo build
- 18:2x thatch/ridge/chimney/plinth fixed and look good in close-ups; now LOD bounds, README, sheet, repo build
- 18:4x README done, repo build done (sha f2fb1d64), deterministic. Left: full sheets with lods + silhouettes, polish, loader check, final report
- 18:0x silhouette sheet showed gaps (gable boards, door head/jamb, window lintel); fixing, then final build + street renders + report
- 18:3x final repo build done; rendering last sheet to scratch kit/sheet; then report
