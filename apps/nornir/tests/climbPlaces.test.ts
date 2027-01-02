/** What a hero finds round Freksolm, who leads a place, and where one that fell wakes (WP-3.38). */
import { describe, expect, it } from 'vitest';
import { cardText } from '../src/app/challenge/words';
import { ChallengePlay, PLAYER } from '../src/app/challenge/play';
import type { Waking } from '../src/app/challenge/play';
import { FREKSOLM, SHEET, SheetHaunts } from '../src/game/director';

const R = 500_000;
const haunts = new SheetHaunts(FREKSOLM, R);

describe('the places of the sheet', () => {
  it('are found at their edge, each ground once, and none in the village', () => {
    expect(haunts.foundAt(haunts.at([0, 0]))).toBeNull();
    const found = new Set(
      FREKSOLM.places.map((p) => haunts.foundAt(haunts.at(p.at))?.id).filter(Boolean),
    );
    const stay = FREKSOLM.places.filter((p) => !p.round).map((p) => p.id);
    // The stag and the leader stand on another's ground.
    expect([...found].sort()).toEqual(stay.filter((id) => !/^(hjort|hovding)$/.test(id)).sort());
    const wood = FREKSOLM.places.find((p) => p.id === 'varg')!;
    const edge = (off: number) =>
      haunts.at([wood.at[0] - wood.over - SHEET.found - off, wood.at[1]]);
    expect(haunts.foundAt(edge(-5))?.id).toBe('varg');
    expect(haunts.foundAt(edge(5))).toBeNull();
  });

  it('know whose each haunt is, and who leads the camp', () => {
    for (const h of haunts.all) expect(haunts.placeOf(h.id), h.id).not.toBeNull();
    expect(haunts.placeOf('s.hovding.0')?.leads).toBe('lager');
    expect(haunts.placeOf('s.roams-rav.0')?.id).toBe('roams-rav');
    expect(haunts.placeOf('asked-0')).toBeNull();
    for (const p of FREKSOLM.places)
      if (p.leads) expect(FREKSOLM.places.map((q) => q.id)).toContain(p.leads);
  });
});

describe('one that fell in a walk', () => {
  const fall = (wakes: Waking | null) => {
    const put: unknown[] = [];
    const began = haunts.at([0, 0]);
    const play = new ChallengePlay(
      {
        put: (spot, heading) => void put.push([spot, heading]),
        save: () => {},
        wakes: () => wakes,
      },
      R,
    );
    play.walk(began, 1);
    play.combat.hurt(PLAYER, 1e6, null);
    for (let t = 0; t < 3; t += 0.1) play.step(0.1, t, { spot: began, feet: 0 } as never);
    expect(play.card).toBe('fallen');
    play.proceed();
    expect(play.player.dead).toBe(false);
    expect(play.player.health).toBe(play.player.full);
    return { put, began };
  };

  it('wakes where the page says, and where the walk began if it says nothing', () => {
    const well = { spot: haunts.at([20, 10]), heading: 2, where: 'by the well of Freksolm' };
    expect(fall(well).put).toEqual([[well.spot, 2]]);
    const { put, began } = fall(null);
    expect(put).toEqual([[began, 1]]);
  });

  it('is told so on the card', () => {
    const card = cardText('fallen', null, null, 'Varg', 'by the well of Freksolm');
    expect(card.go).toBe('Wake by the well of Freksolm');
    expect(card.lines).toHaveLength(2);
    expect(cardText('fallen', null, null).go).toBe('Rise where the walk began');
  });
});
