# kit group C (props, defenses)
- Files: kit/parts/props_common.py (helpers), props_fences, props_masonry, props_market, props_yard, defense_walls, defense_palisade.
- parts/__init__.py GROUPS (not mine) must list them: coordinator adds. My runner scratch kit/C/work/run.py patches GROUPS in memory and calls build.main; view.py draws a part front/back/lod1/lod2, back faces RED.
- Frames: town wall centered on z (layout's ring is its center line), +z outward; retaining-wall face at z=0; coping centered.
- 18:15 fences, masonry, market, yard drafted; first renders judged; fixes in (red=backface check). Next: yard looks, write defense_walls (bay, tower, gate), defense_palisade.
