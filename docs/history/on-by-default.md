# The history on by default

Package WP-3.6, 2026-12-28, history version 9. Whoever opens the site now gets a world whose towns, roads and names come from its own history. The land is the same as before; the settlements on it are not.

## What a player meets

- **A new world** is settled by its history. Simulating it takes about 25 s on one core of the cloud machine, on top of the build, and the build screen counts the years. After that the world opens from the browser's cache.
- **The engine's own towns** are one step away: untick the box on the start screen, or add `?history=0` to the address. An address with `?history=1` still works.
- **A save** opens the world it was made in, with a history or without.
- **If the history fails**, the page says so and suggests the world without it. It never swaps one for the other by itself.

## What had to be laid out again

| What               | Change                                                                                                                                                                                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Review places      | Each may say which towns it needs (`settled`). 53 of the 137 show only the land and hold in both worlds. The other 84 are of the engine's towns; the Places list counts them and links to the world that has them.                                                             |
| Benchmark paths    | _walk_, _ground_, _ramble_ and _tunnel_ have new routes on seed 1983 with its history; _summit_, _gorge_ and _glide_ keep theirs, since they depend on the land alone. A benchmark opens the world its path was laid on. Times of the four are not comparable with older ones. |
| The engine's tools | They take a world its history settled with `GIVEN=` (`CLAUDE.md`, Commands).                                                                                                                                                                                                   |

## The walk

`roadWalk.preview.ts` takes villages of the history, finds the shortest way by road to the nearest town, and moves a body with the game's own limits along it over the drawn ground. Bridges are left out.

| From (people)       | To (people)               | Length  | Result                                         |
| ------------------- | ------------------------- | ------- | ---------------------------------------------- |
| Auvoem (706)        | Kesveg (6,145)            | 10.6 km | Walked; once 4 m beside the line round a step  |
| Gyvornan Crad (442) | Tholchirad Pothal (1,177) | 20.7 km | Walked without a halt                          |
| Kespre (531)        | Shrumunk (6,822)          | 18.6 km | Stopped once, by a bank 2.6 m high on the road |

The bank is a fault of the roads and not of the history: a small stream crosses the road in a cut, and the stream's protected strip keeps the height the hill had. Protection of channels is the engine's, so the fix belongs to the world track (`TODO.md`).

In Chromium the app opened the world of seed 1983 as its history settled it, put the character on the ground, walked and drew, without a page error, a WebGPU error or a lost device. That walk was a few meters on open sand; nobody has yet walked a whole road in the browser.

![The road into Auvoem](images/wp36-auvoem.webp)

![The road into Kesveg](images/wp36-kesveg.webp)

## Frame time

This machine has no GPU, so its times say nothing about a real one. The counts do. All runs are at 640 × 352:

| Route         | World     | Draw calls, mean (most) | Triangles, mean (most) |
| ------------- | --------- | ----------------------- | ---------------------- |
| _walk_, new   | history's | 59 (113)                | 1.84 M (2.12 M)        |
| _walk_, new   | engine's  | 34 (54)                 | 1.78 M (2.10 M)        |
| _walk_, old   | engine's  | 47 (100)                | 1.58 M (1.89 M)        |
| _ramble_, new | history's | 41 (80)                 | 1.45 M (1.70 M)        |
| _ramble_, old | engine's  | 31 (90)                 | 1.41 M (1.66 M)        |

On the same ground the history's world draws 3% more triangles, and more calls because its route starts at a village that the other world lacks. Nothing here suggests a slower frame, but only a run on the G14 can show it.

## Cost of the history itself

On seed 1983 the snapshot takes 3 s and the simulation 22 s, in a worker. The heap peaks at about 200 MB, against 50 MB before it starts, and what goes back to the engine is 0.2 MB. A phone pays this once per world, at the end of the coarse pass; it has not been tried on one.

## Not verified

- Frame time on a real GPU, and the memory on a phone.
- The city of Predizhon (10,213 people): the software renderer did not finish a picture of it. It is a review place, so that it gets looked at.
- The challenge in a browser. In Node it picks a village and a peak in the history's world within 7 s (the hamlet of Pirthar and Mount Ginage). In the software browser it never finishes looking, in the engine's world just the same.
- One GPU test compares the ground that workers read with the drawn ground along the _walk_ path. On the new route they differ by up to 15 cm at 4 of 4,005 points, on one steep slope. The test keeps the old route, and the slope is listed for the world track.
