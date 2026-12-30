"""The banner of a guild hall (WP-2.235). Its cloth is the slot `leaf`, which the renderer gives the color of the settlement's realm."""

from ..banner import long_banner
from ..lib import part


@part("guild-banner", "prop", (1.1, 3.9, 0.3), (330, 120, 14))
def guild_banner(b):
    """The long banner hung flat on a wall from a hewn yard, its head at 3.8 m."""
    if b.lod < 2:
        b.box((0, 3.82, 0.1), (1.3, 0.09, 0.09), "post")
    with b.at((0, 0, 0.16)):
        long_banner(b, 0.95, 3.78, 3.5, 2)
