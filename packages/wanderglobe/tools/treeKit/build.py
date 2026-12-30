"""Grow the trees: GLB out, and on request a check of the bytes. See README.md.

    python tools/treeKit/build.py                    # every tree into the repository
    ... build.py --only oak-grown --out /tmp/t.glb   # one tree elsewhere
    blender -b -P tools/treeKit/build.py             # with a Blender
"""

import argparse
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else (sys.argv[1:] if "bpy" not in sys.modules else [])
    ap = argparse.ArgumentParser(description="Grow the trees.")
    ap.add_argument("--only", default="", help="<kind>-<form>, comma separated; needs --out")
    ap.add_argument("--out", default="", help="write this GLB instead of the repository's")
    a = ap.parse_args(argv)
    from grow import check, export, habits

    only = [s for s in a.only.split(",") if s]
    if only and not a.out:
        sys.exit("--only would leave trees out of the repository's file: give --out too")
    trees, bad = {}, 0
    for kind in habits.KINDS.values():
        for name in kind.forms:
            tid = f"{kind.id}-{name}"
            if only and tid not in only:
                continue
            t0 = time.time()
            trees[tid] = export.build(kind, name)
            t = trees[tid]
            for k, ((cols, index), c) in enumerate(zip(t["forms"], t["counts"])):
                print(f"{tid}_lod{k}: {len(index) // 3} triangles ({c['wood']} wood, {c['cards']} cards), {len(cols['POSITION'])} vertices")
            print(f"  {t['about']['height']} m tall, {t['about']['spread'] * 2:.1f} m across, {len(t['tree'].masses)} masses, {time.time() - t0:.0f} s")
            for line in check.notes(t):
                bad += 1
                print(f"  ! {line}")
    path = a.out or os.path.join(ENGINE, "assets", "kits", "trees.glb")
    sha = export.write(path, trees)
    print(f"{path}: {os.path.getsize(path)} bytes, sha256 {sha}")
    if bad:
        print(f"{bad} notes")


if __name__ == "__main__":
    main()
