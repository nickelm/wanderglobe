# P-070: The group

Status: in build order
Date: 2026-12-28
Origin: Niklas, 2026-12-28 (below); builds on P-027 (D-163, D-166, D-194, D-198), P-066 (part D, guard, protect and intercept) and D-1347
Phase: 2 for the fight on the proving ground; 5 for recruiting, with the population (P-027, package 15)

## Question

> Overall, I think of the group mechanic as being able to recruit any other chars to your group (up to 3, 5 or 8? Maybe smaller is good). When you log in, you have a list of adventurers you have played with before you can summon (and they will come as soon as possible). You can also choose to follow/bookmark someone; that means you can control them. Only recruit people at same or lower level. They live their own lives and can level on their own. You control them with an advanced group window (control tank and taunts, dps, heal for different party members; also formation and guard/protect/intercept as well as main assist). Could have simple AI programs for different types of groups: tank, PBAE, AE DoT, etc.

How does the player gather such a group, order it about, and leave the rest to it?

## What we have today

- **In the design.** Groups of the faction's heroes in three roles, with a switch of control in the middle of a fight (D-198); following with a star, which makes a hero persist (D-166); a search round the rally flags, up to the highest level reached (D-194, D-217).
- **In the code.** One friend, a huskarl or a bärsärk, who fights what the player fights. Anger by damage, taunts and heals; guard, protect and intercept, from the player to the friend only. No frames of a group, and a friend cannot be ordered.

## Recommendation

### 1. Who comes along

| State    | How one gets there                             | What the player may do                               |
| -------- | ---------------------------------------------- | ---------------------------------------------------- |
| Met      | Spoke, traded, fought or grouped with the hero | Ask them along when face to face                     |
| Known    | Has been in a group with the player            | Summon them from the list                            |
| Followed | The player's star                              | All of that, and take them over; they are never lost |

- **Size.** Five with the player (D-1350). With seven classes, three gives only one kind of group; eight frames do not fit a phone, and eight figures leave the player little to do.
- **Level.** At or below the hero one plays (D-1351). A known hero who has grown past the player stays on the list, gray, until the player catches up: a friend who went on ahead.
- **Their own lives.** On the list each has a place, a level and what they are doing. They level, move and may die while the player is away from them, though not while the game is closed (D-164). A hero may decline: too far into something else, or no liking for whoever is in the group already (their traits, P-027).
- **Coming.** They finish what they are at and arrive within 5 min, walking up a road (D-1352).

An example: Ysolde, level 24, logs in at an inn. Her list shows Tovan, huskarl 23, hunting two valleys off, 3 min; Sef, runristare 24, asleep in the same village; and Aren, helare 27, gray. She summons the first two, and looks for a healer at the fire.

### 2. The group's window

A frame for each member: name, class, level, health, mana, signs, whom it fights, and its order in a word. A click makes a member the target of a heal or a guard, which settles D-1347. A second click opens its orders (D-1353):

| Role   | Orders                                                                                             |
| ------ | -------------------------------------------------------------------------------------------------- |
| Tank   | Hold one foe or all of them; taunt or not; whom to guard, to protect and to step in for            |
| Damage | Strike the main assist's target, its own, or none; how close to the tank's anger it may go         |
| Healer | Whom to heal first; from what share of health; strengthen whom; resurrect in the fight or after it |

For the whole group:

- **Main assist.** The member whose target all others strike; the tank unless the player says otherwise.
- **Formation.** Line, wedge, ring round the weak, or loose; and to follow or to hold a place.
- **Stance.** Attack on sight, defend, or keep still, as a pet has in the original.
- **Plan.** One of section 3, which fills in all of the orders at once. Any of them may then be changed.

On a phone the frames stand in a column at the edge, and a long press opens the orders.

### 3. Plans

| Plan               | Needs                    | How it goes                                                                                  |
| ------------------ | ------------------------ | -------------------------------------------------------------------------------------------- |
| Tank and assist    | Tank, healer, damage     | The tank takes the foe, all strike its target, the healer keeps the tank up                  |
| Bursts round one   | Tank, healer, besvärjare | The tank gathers the foes and holds them; the casters step in and burst until the last falls |
| Burn and run       | Two with lasting harm    | Lasting harm on every foe, then away from them in a circle; nobody stands still to be hit    |
| Sleep and pick off | One who can put to sleep | All foes but one sleep; the main assist breaks no sleep                                      |
| Pull and shoot     | Bågskytt, tank           | One foe is drawn from the camp to where the group waits                                      |
| Travel             | None                     | Keeps together at the speed of the slowest, and avoids camps                                 |

_Bursts round one_, _Burn and run_ and _Sleep and pick off_ wait for the areas (P-066, part H), lasting harm and sleep (part G). _Tank and assist_ and _Pull and shoot_ can be built on what is there.

### 4. How a member decides

Each member runs a short list of rules in order and does the first that fits: _the one I guard is under half its health and the foe is on them: taunt_. A plan is such a list for each role; an order from the window changes a number or a name in it (D-1354).

The general idea: **a group's behavior is data that does not know who runs it.** The same lists drive the player's friends, a band of rövare with a healer among them, and two simulated groups that meet at a border. What the player learns by giving orders is then also how to read a foe: kill the healer first, since its list keeps the others up. And the hero one plays has the same list, so that a switch of control in a fight is only a change of who reads it.

### 5. Packages, once accepted

1. **Three in a group.** The group as a record, the frames, the click to heal and guard, main assist, and the lists for the seven classes as far as they are built. On the proving ground, with _Tank and assist_. This would take the place of the one friend, and come after WP-2.219.
2. **Orders and formation.** The rest of the window; five in the group; taking over another member.
3. **The other plans**, each after the part of P-066 that it needs.
4. **Recruiting.** The list, the summons and the lives in between: phase 5, with the population of P-027.

## Questions for Niklas

1. Five with the player? (D-1350)
2. "Same or lower level": than the hero one plays, or than the highest one has reached, as the search has it? I recommend the hero one plays. (D-1351)
3. May the player take over only those they follow, where D-198 allows any member? I recommend it: the star then means something. (D-1351)
4. Do members come within minutes, out of sight, whatever the distance? (D-1352)

## Decision

Accepted as recommended (Niklas, 2026-12-28): five with the player, the level of the hero one plays, only the followed may be taken over, and members come within 5 min out of sight (D-1350 to D-1354). Package 1 is WP-2.220 (built 2026-12-28). The paragraph _Groups_ of `design.md` still has D-198's wording; its change waits for his word.
