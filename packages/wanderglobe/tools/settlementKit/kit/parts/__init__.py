"""The part families: one module each, imported by name so that authors do not trip each other."""

import importlib
import importlib.util
import sys
import traceback

from ..lib import FAMILIES

# Family modules by author group (README.md lists their parts).
GROUPS = {
    "A": ["bases", "walls", "walls_bases", "walls_bays", "walls_drum", "thatch",
          "roofs_shingle", "roofs_turf", "roofs_cone", "roofs_dormers"],
    "B": ["doors", "windows", "openings_doors", "openings_windows", "chimneys",
          "attach_chimneys", "attach_porches", "attach_trade", "attach_signs", "attach_mill", "attach_banners", "attach_norse"],
    "C": ["fences", "props_fences", "props_masonry", "low_walls", "props_market", "props_yard", "props_training", "gardens",
          "defense_palisade", "defense_walls", "greens", "fires", "guardians", "temples", "temple_grove", "temple_signs"],
}

# The families of each kit. A build loads one kit's alone, so that two kits may use one part id.
KITS = {
    "medieval-north": [m for g in GROUPS.values() for m in g],
    "earthen-courts": ["earthen.walls", "earthen.openings", "earthen.roofs", "earthen.court", "earthen.trade",
                       "earthen.yard", "earthen.defense", "earthen.market", "earthen.colors", "temple_court", "temple_signs"],
    "raised-timber": ["raised.walls", "raised.frame", "raised.roofs", "raised.openings", "raised.trade", "raised.goods", "raised.village", "temple_open", "temple_signs"],
}

# The parts that only one people uses, by the file they go to beside the kit's own, so that a
# village of another people does not fetch them. Every other part is in the kit's own file.
FILES = {
    "medieval-north": {
        "english": ["guardian-hound", "temple-crown", "temple-crown-room"],
        "norse": ["barge-board", "barge-horn", "entry-carved", "entry-gabled", "fire-basket", "fire-ring",
                  "gable-wave-board", "guardian-mason", "log-seat", "post-raking", "smoke-hood",
                  "temple-long", "temple-long-room"],
        "celtic": ["bank-bay", "bank-end", "bank-gate", "bank-tower", "end-stone", "end-wattle",
                   "guardian-tree", "ivy-wall", "lamp-bough", "lamp-bracket", "lamp-hung", "lamp-ridge",
                   "pavilion-long", "pavilion-round", "post-carved", "spire-tower", "stone-broad",
                   "stone-low", "stone-tall", "temple-grove", "temple-grove-room", "wall-wattle-bay"],
    },
}


def load(only=None, strict=True):
    """Import the families. Not strict, a module that fails is reported and left out, so that one
    author's half-written file does not stop another's build."""
    names = only or [m for g in GROUPS.values() for m in g]
    FAMILIES.update(names)
    for name in names:
        full = f"{__name__}.{name}"
        if importlib.util.find_spec(full) is None:
            continue
        try:
            importlib.import_module(full)
        except Exception:
            if strict:
                raise
            print(f"left out {name}:", file=sys.stderr)
            traceback.print_exc()
