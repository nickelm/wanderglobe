"""The part families: one module each, imported by name so that authors do not trip each other."""

import importlib
import importlib.util
import sys
import traceback

# Family modules by author group (README.md lists their parts).
GROUPS = {
    "A": ["walls", "bases", "thatch", "shingle", "turf", "dormers"],
    "B": ["doors", "windows", "porches", "chimneys", "trade"],
    "C": ["fences", "masonry", "defenses", "market", "yard"],
}


def load(only=None, strict=True):
    """Import the families. Not strict, a module that fails is reported and left out, so that one
    author's half-written file does not stop another's build."""
    for name in only or [m for g in GROUPS.values() for m in g]:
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
