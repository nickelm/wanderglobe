"""Grow the trees: GLB out. See README.md.

    python tools/treeKit/build.py --jobs 4           # every tree into the repository, four at a time
    ... build.py --only oak-grown --out /tmp/t.glb   # one tree (or a kind: `oak`) elsewhere
    blender -b -P tools/treeKit/build.py             # with a Blender, one after another
"""

import argparse
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True


def one(job):
    """A tree by its kind and shape, and what is to be said about it."""
    kind, shape = job
    from grow import check, export, kinds

    t0 = time.time()
    t = export.build(kinds.KINDS[kind], shape)
    tid, lines = f"{kind}-{shape}", []
    for k, ((cols, index), c) in enumerate(zip(t["forms"], t["counts"])):
        lines.append(f"{tid}_lod{k}: {len(index) // 3} triangles ({c['wood']} wood, {c['cards']} cards), {len(cols['POSITION'])} vertices")
    lines.append(f"  {t['about']['height']} m tall, {t['about']['spread'] * 2:.1f} m across, {len(t['tree'].masses)} masses, {time.time() - t0:.0f} s")
    lines += [f"  ! {line}" for line in check.notes(t)]
    return tid, {"forms": t["forms"], "about": t["about"]}, lines


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else (sys.argv[1:] if "bpy" not in sys.modules else [])
    ap = argparse.ArgumentParser(description="Grow the trees.")
    ap.add_argument("--only", default="", help="kinds or <kind>-<shape>, comma separated; needs --out")
    ap.add_argument("--out", default="", help="write this GLB instead of the repository's")
    ap.add_argument("--jobs", type=int, default=1, help="how many trees are grown at a time, each in a Python of its own")
    a = ap.parse_args(argv)
    from grow import export, ferns, kinds, under

    only = [s for s in a.only.split(",") if s]
    if only and not a.out:
        sys.exit("--only would leave trees out of the repository's file: give --out too")
    jobs = [(k, s) for k, kind in kinds.KINDS.items() for s in kind.forms if not only or k in only or f"{k}-{s}" in only]
    trees, bad = {}, 0

    def take(done):
        nonlocal bad
        tid, trees[tid], lines = done
        bad += sum(line.startswith("  !") for line in lines)
        print("\n".join(lines), flush=True)

    if a.jobs > 1:
        import multiprocessing

        with multiprocessing.get_context("spawn").Pool(a.jobs, maxtasksperchild=1) as pool:
            for done in pool.imap(one, jobs, 1):
                take(done)
    else:
        for job in jobs:
            take(one(job))
    plants = {}
    for kind, shapes in {**under.PLANTS, **ferns.FERNS}.items():
        for shape in shapes:
            tid = f"{kind}-{shape}"
            if only and kind not in only and tid not in only:
                continue
            p = plants[tid] = (ferns if kind in ferns.FERNS else under).build(kind, shape)
            forms = " + ".join(f"{len(i) // 3} ({c['wood']} wood, {c['cards']} sprays)" for (_, i), c in zip(p["forms"], p["counts"]))
            print(f"{tid}: {forms} triangles, {p['about']['height']} m tall, {2 * p['about']['spread']:.1f} m across")
    for line in under.notes(plants):
        bad += 1
        print(f"  ! {line}")
    trees.update(plants)
    path = a.out or os.path.join(ENGINE, "assets", "kits", "trees.glb")
    sha = export.write(path, trees)
    print(f"{path}: {os.path.getsize(path)} bytes, sha256 {sha}")
    if bad:
        print(f"{bad} notes")


if __name__ == "__main__":
    main()
