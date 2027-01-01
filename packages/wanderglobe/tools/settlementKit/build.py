"""Build the kit: its packed files, its manifest and, on request, contact sheets. See README.md.

    /opt/blender-venv/bin/python tools/settlementKit/build.py                 # the whole kit
    ... build.py --only door-basket,window-small --sheet /tmp/sheet           # look at two parts
    blender -b -P tools/settlementKit/build.py -- --sheet /tmp/sheet          # with a Blender
    ... build.py --kit earthen-courts                                         # another kit
"""

import argparse
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True



def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser(description="Build the settlement kit.")
    ap.add_argument("--kit", default="medieval-north", help="which kit: a key of KITS in kit/parts/__init__.py")
    ap.add_argument("--only", default="", help="part ids or family modules, comma separated; writes no kit")
    ap.add_argument("--sheet", default="", help="folder for the contact sheets")
    ap.add_argument("--lods", action="store_true", help="show all three LODs of each part in the sheet")
    ap.add_argument("--silhouette", action="store_true", help="also draw the silhouette sheet")
    ap.add_argument("--tones", default="", help="folder of tones.mjs: draw the engine's material textures")
    ap.add_argument("--out", default="", help="write the kit under this folder instead of the repository")
    ap.add_argument("--glb", default="", help="also write the whole kit as this GLB, to look at in a viewer")
    ap.add_argument("--width", type=int, default=1200)
    ap.add_argument("--samples", type=int, default=14)
    a = ap.parse_args(argv)

    from kit import export, lib, parts

    only = [s for s in a.only.split(",") if s]
    if a.kit not in parts.KITS:
        sys.exit(f"no kit named {a.kit}")
    parts.load(parts.KITS[a.kit], strict=not only)
    ids = sorted(lib.PARTS)
    if only:
        known = {p.family for p in lib.PARTS.values()}
        for s in only:
            if s not in lib.PARTS and s not in known:
                sys.exit(f"no part or family named {s}")
        ids = [i for i in ids if i in only or lib.PARTS[i].family in only]

    meshes, bad = {}, 0
    for pid in ids:
        p = lib.PARTS[pid]
        meshes[pid] = export.build_part(pid)
        notes = export.check(p, meshes[pid])
        bad += len(notes)
        n = [len(m["slot"]) for m in meshes[pid]]
        print(f"{pid:22} {p.family:10} {n[0]:5}/{n[1]}/{n[2]}  budget {'/'.join(map(str, p.budget))}")
        for line in notes:
            print(f"    ! {line}")

    if not only or a.out:
        import bpy

        base = a.out or ENGINE
        rest = {i: m for i, m in meshes.items()}
        files = {}
        for name, own in [*sorted(parts.FILES.get(a.kit, {}).items()), (None, None)]:
            some = rest if name is None else {i: rest.pop(i) for i in own if i in rest}
            full = a.kit if name is None else f"{a.kit}.{name}"
            out = os.path.join(base, "assets", "kits", f"{full}.kit")
            files[full] = (export.write_packed(out, a.kit, some), sorted(some))
            print(f"{out}\n  {os.path.getsize(out)} bytes, {len(some)} parts")
        man = os.path.join(base, "src", "data", "settlements", f"{a.kit}.kit.json")
        export.write_manifest(man, a.kit, bpy.app.version_string, files, {i: export.info(lib.PARTS[i], meshes[i]) for i in ids})
        if a.glb:
            export.write_glb(a.glb, a.kit, meshes)
    if a.sheet:
        from kit import sheet

        sheet.contact(a.sheet, meshes, a.width, a.samples, a.lods, a.tones, a.silhouette)
    if bad:
        print(f"{bad} notes")


if __name__ == "__main__":
    main()
