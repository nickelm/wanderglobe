# The history on by default

Package WP-3.6, 2026-12-28, history version 9. Whoever opens the site now gets a world whose towns, roads and names come from its own history. The land is the same as before; the settlements on it are not.

## What a player meets

- **A new world** is settled by its history. Simulating it takes about 25 s on one core of the cloud machine, on top of the build, and the build screen counts the years. After that the world opens from the browser's cache.
- **The engine's own towns** are one step away: untick the box on the start screen, or add `?history=0` to the address. An address with `?history=1` still works.
- **A save** opens the world it was made in, with a history or without.
- **If the history fails**, the page says so and suggests the world without it. It never swaps one for the other by itself.

## What had to be laid out again

| What              | Change                                                                                                                                                                                                                                                                  |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Review places     | Each may say which towns it needs (`settled`). 53 of the 137 show only the land and hold in both worlds. The other 84 are of the engine's towns; the Places list counts them and links to the world that has them.                                                      |
| Benchmark paths   | _walk_, _ground_, _ramble_ and _tunnel_ have new routes on seed 1983 with its history; _summit_, _gorge_ and _glide_ keep theirs, since they depend on the land alone. A benchmark opens the world its path was laid on. Times of the four are not comparable with older ones. |
| The engine's tools | They take a world its history settled with `GIVEN=` (`CLAUDE.md`, Commands).                                                                                                                                                                                           |
