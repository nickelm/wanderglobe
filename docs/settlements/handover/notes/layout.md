# layout track notes
- types.ts: added optional House.gableFront (ridge along v, front still -v; halfLength = frontage half). Pack rule ridge 'across' => gableFront true.
- Design: site.ts (working ground), past.ts, paths.ts (A*), net.ts (streets+occupancy raster+net distance), lanes.ts (steering agents from reserved junction slots, scored by frontage gained), plots.ts (strips), square.ts (ring street round market/green), wall.ts, levels.ts (benches, runs, finishedHeight), houses.ts, traces.ts, naming.ts, base.ts, index.ts. Eras: threshold T on net distance rises until housed; plots first, houses made at the end from plots.

COORDINATOR: read notes/CONTRACT.md (gableFront replaces across; layout fills frontZ and lowSide).
- 17:50 written first drafts: lines, site, net, paths, town, lots, streets, lanes, growth .ts + layout.json (both packs). Next: past.ts, minimal index + draw tool on real patches (patches/ READY exists, <i>.json+.bin), then square dressing, walls, levels, houses, traces, naming.
- 18:40 growth works on real patches & looks good (tools/zz.preview.ts = my debug tool, delete at the end; run: scratchpad/layout/run.sh with SITES=..., sheet.py makes contact sheets). Files: + eras, growth, lanes, links, ramparts, index(growTown). NEXT: min number of roads for towns; extend lots back into voids; services.ts (claims), houses.ts, levels.ts (profiles, steps, benches, runs, finishedHeight), traces (fire etc), naming, base fields, final tool grownPlans.preview.ts, tests, speed.
- 19:10(18:05 UTC) written: beds, services, houses, levels, traces, tidy, surfaces, naming, quarters, base, index.growSettlement; tools grownPlans.preview.ts + grownChecks.ts + grownDraw.drawPlan. All run. NEXT: look & iterate, speed, tests, fixtures, lint; delete tools/zz.preview.ts
- 18:30 UTC: villages/towns judged good (23,41,33,47,69,386,480,881,88). NEXT: hamlets, cities 1,2,5, modern pack, synthetic; CPU profile; tests+fixtures; lint
- 18:45 UTC: speed fine (prof.sh in scratchpad/layout). NEXT: modern pack, names, synthetic tests + fixtures, lint/prettier
- tests grownSites.ts (helper), grownPlan.test.ts, grownPast.test.ts, fixtures/grown/{840,386,69} written; 2 failures left (port founding, valley onStreet 1). then lint/prettier, handback
- tests green 49; fixed onStreet; NOW: final looks 1,2,5,23,41,33,8 + gates, prettier/eslint/tsc, handback
