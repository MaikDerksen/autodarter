import { describe, expect, it } from 'vitest';
import {
  computeMatch,
  cricketTargets,
  defaultSettings,
  describeSettings,
  parseSegment,
  undoEvents,
  validateSettings,
  type MatchEvent,
  type MatchSettings,
  type PlayerInfo,
} from '../src';

const three: PlayerInfo[] = [
  { id: 'a', name: 'Anna' },
  { id: 'b', name: 'Ben' },
  { id: 'c', name: 'Chris' },
];
const two = three.slice(0, 2);

let clock = 0;
const d = (name: string): MatchEvent => ({ t: 'dart', seg: parseSegment(name), src: 'manual', at: clock++ });
const next = (): MatchEvent => ({ t: 'next', at: clock++ });
const pause = (player: number, on = true): MatchEvent => ({ t: 'pause', player, on, at: clock++ });
const kick = (player: number): MatchEvent => ({ t: 'kick', player, at: clock++ });
const turn = (...darts: string[]): MatchEvent[] => [...darts.map(d), next()];

const X01: MatchSettings = { mode: 'x01', startScore: 301, inMode: 'straight', outMode: 'double', legs: 1 };

describe('coffee break (pause)', () => {
  it('skips a player on a break and takes them back afterwards', () => {
    const ev: MatchEvent[] = [...turn('20', '20', '20'), pause(1)];
    // Ben was up when he went for a coffee: the break starts at once, Chris is up
    let s = computeMatch(X01, three, ev);
    expect(s.paused).toEqual([false, true, false]);
    expect(s.currentPlayer).toBe(2);
    ev.push(...turn('5', '5', '5'), ...turn('1', '1', '1'));
    s = computeMatch(X01, three, ev);
    expect(s.currentPlayer).toBe(2); // Anna, Chris, Anna … Ben is skipped
    ev.push(...turn('5', '5', '5'), pause(1, false), ...turn('1', '1', '1'));
    s = computeMatch(X01, three, ev);
    expect(s.paused).toEqual([false, false, false]);
    expect(s.currentPlayer).toBe(1); // after Anna it is Ben again
    expect(s.remaining).toEqual([301 - 60 - 3 - 3, 301, 301 - 15 - 15]);
  });

  it('a break in the middle of a turn ends that turn, the darts count', () => {
    const ev: MatchEvent[] = [d('T20'), d('T20'), pause(0)];
    const s = computeMatch(X01, three, ev);
    expect(s.currentPlayer).toBe(1);
    expect(s.remaining[0]).toBe(181);
    expect(s.legs[0].turns[0]).toMatchObject({ player: 0, points: 120, dartsCounted: 3, complete: true });
  });

  it('the last player who plays cannot go on a break', () => {
    const s = computeMatch(X01, two, [pause(1), pause(0)]);
    expect(s.paused).toEqual([false, true]);
    expect(s.currentPlayer).toBe(0);
  });

  it('undo takes back only the break', () => {
    const ev = [...turn('20', '20', '20'), pause(1)];
    expect(undoEvents(ev)).toEqual(ev.slice(0, -1));
    expect(computeMatch(X01, three, undoEvents(ev)).currentPlayer).toBe(1);
  });

  it('the starter of the next leg is skipped while on a break', () => {
    const s0: MatchSettings = { ...X01, startScore: 101, legs: 2 };
    // Anna checks out 101 in her first turn, Ben is on a break: Chris starts leg 2
    const ev = [pause(1), d('T20'), d('S1'), d('D20'), next()];
    const s = computeMatch(s0, three, ev);
    expect(s.legs.length).toBe(2);
    expect(s.legs[1].starter).toBe(2);
    expect(s.currentPlayer).toBe(2);
  });

  it('cricket round limit counts only the players who play', () => {
    const c: MatchSettings = { mode: 'cricket', variant: 'standard', legs: 1, maxRounds: 2 };
    const ev = [pause(2), ...turn('MISS', 'MISS', 'MISS'), ...turn('T20', 'MISS', 'MISS'), ...turn('MISS', 'MISS', 'MISS'), ...turn('T19', 'MISS', 'MISS')];
    const s = computeMatch(c, three, ev);
    expect(s.finished).toBe(true);
    expect(s.winner).toBe(1);
  });
});

describe('kick a player', () => {
  it('with two players the other one wins', () => {
    const s = computeMatch(X01, two, [...turn('20', '20', '20'), d('5'), kick(1)]);
    expect(s.left).toEqual([false, true]);
    expect(s.finished).toBe(true);
    expect(s.winner).toBe(0);
  });

  it('with three the match goes on without them', () => {
    const ev = [...turn('20', '20', '20'), kick(1)];
    let s = computeMatch(X01, three, ev);
    expect(s.finished).toBe(false);
    expect(s.currentPlayer).toBe(2);
    ev.push(...turn('1', '1', '1'));
    s = computeMatch(X01, three, ev);
    expect(s.currentPlayer).toBe(0);
    // nobody can kick the last one, a player can only leave once
    s = computeMatch(X01, three, [...ev, kick(1), kick(2), kick(0)]);
    expect(s.left).toEqual([false, true, true]);
    expect(s.winner).toBe(0);
  });

  it('cricket: numbers the gone player has open give no points any more', () => {
    const c: MatchSettings = { mode: 'cricket', variant: 'standard', legs: 1, maxRounds: 0 };
    // Anna and Ben close the 20, Chris (20 still open) leaves: extra 20s score nothing
    const ev = [...turn('T20', 'MISS', 'MISS'), ...turn('T20', 'MISS', 'MISS'), kick(2), ...turn('T20', 'MISS', 'MISS')];
    const s = computeMatch(c, three, ev);
    expect(s.cricket!.points[0]).toBe(0);
  });
});

describe('cricket numbers', () => {
  it('only the chosen numbers count', () => {
    const c: MatchSettings = { mode: 'cricket', variant: 'standard', legs: 1, maxRounds: 0, targets: [25, 20, 19] };
    expect(cricketTargets(c)).toEqual([20, 19, 25]);
    let s = computeMatch(c, two, [d('T18'), d('T20')]);
    expect(s.cricket!.targets).toEqual([20, 19, 25]);
    expect(s.cricket!.marks[0]).toEqual([3, 0, 0]);
    s = computeMatch(c, two, [d('T20'), d('T19'), d('D25'), next(), next(), d('S25')]);
    expect(s.finished).toBe(true);
    expect(s.winner).toBe(0);
    expect(describeSettings(c)).toContain('20 19 Bull');
  });

  it('validates the numbers', () => {
    const base = { mode: 'cricket', variant: 'standard', legs: 1, maxRounds: 0 } as const;
    expect(validateSettings({ ...base, targets: [20, 20] }, 2)).toBeTruthy();
    expect(validateSettings({ ...base, targets: [21] }, 2)).toBeTruthy();
    expect(validateSettings({ ...base, targets: [] }, 2)).toBeTruthy();
    expect(validateSettings({ ...base, targets: [1, 2, 25] }, 2)).toBeNull();
  });
});

describe('defaults', () => {
  it('Around the Clock: doubles / triples jump, bull at the end', () => {
    expect(defaultSettings('atc')).toMatchObject({ hits: 'any', skip: true, bull: true });
    expect(defaultSettings('x01')).toMatchObject({ startScore: 301, outMode: 'double' });
  });
});

describe('caller: which cricket darts count', () => {
  it('marks a dart as hit only when it gave marks or points', () => {
    const c: MatchSettings = { mode: 'cricket', variant: 'standard', legs: 1, maxRounds: 0 };
    // Anna closes the 20 and scores 20; Ben has the 20 open
    let s = computeMatch(c, two, [...turn('T20', '20', '3')]);
    expect(s.legs[0].turns[0].darts.map((x) => x.hit)).toEqual([true, true, false]);
    // Ben closes the 20 as well: another 20 counts for nobody, a 19 counts
    s = computeMatch(c, two, [...turn('T20', '20', '3'), ...turn('T20', 'M', 'M'), ...turn('20', '19', 'M')]);
    expect(s.legs[0].turns[2].darts.map((x) => x.hit)).toEqual([false, true, false]);
  });
});
