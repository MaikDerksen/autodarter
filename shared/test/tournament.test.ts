import { describe, expect, it } from 'vitest';
import { bracketRounds, buildBracket, champion, findMatch, playable, roundName, seedPositions, setResult } from '../src';

const start = new Date('2027-01-01T00:00:00Z');
const end = new Date('2027-07-01T00:00:00Z');
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

describe('tournament bracket', () => {
  it('seeds so that the best two can only meet in the final', () => {
    expect(seedPositions(4)).toEqual([1, 4, 2, 3]);
    expect(seedPositions(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });

  it('four players: two semi finals and a final, deadlines split the period', () => {
    const b = buildBracket(ids(4), start, end);
    expect(bracketRounds(4)).toBe(2);
    expect(b.length).toBe(3);
    expect(findMatch(b, 1, 0)).toMatchObject({ a: 'p1', b: 'p4' });
    expect(findMatch(b, 1, 1)).toMatchObject({ a: 'p2', b: 'p3' });
    expect(findMatch(b, 2, 0)!.deadline).toBe(end.toISOString());
    expect(new Date(findMatch(b, 1, 0)!.deadline).getTime()).toBeCloseTo((start.getTime() + end.getTime()) / 2, -5);
    expect(roundName(1, 2)).toBe('Halbfinale');
    expect(roundName(2, 2)).toBe('Finale');
  });

  it('byes: with 5 players the top 3 seeds go straight to round 2', () => {
    const b = buildBracket(ids(5), start, end);
    expect(b.filter((m) => m.round === 1 && m.decided === 'bye').map((m) => m.winner).sort()).toEqual(['p1', 'p2', 'p3']);
    expect(b.filter((m) => m.round === 1 && playable(m)).map((m) => [m.a, m.b])).toEqual([['p4', 'p5']]);
    expect(findMatch(b, 2, 0)).toMatchObject({ a: 'p1', b: null }); // p1 waits for the winner of p4 – p5
  });

  it('results move the winner on, the final makes the champion', () => {
    const b = buildBracket(ids(4), start, end);
    setResult(b, 1, 0, 'p4', 'played', 'm1');
    setResult(b, 1, 1, 'p2', 'played', 'm2');
    expect(findMatch(b, 2, 0)).toMatchObject({ a: 'p4', b: 'p2' });
    expect(playable(findMatch(b, 2, 0)!)).toBe(true);
    setResult(b, 2, 0, 'p2', 'manual', null);
    expect(champion(b)).toBe('p2');
  });

  it('a result can be corrected until the next match is decided', () => {
    const b = buildBracket(ids(4), start, end);
    setResult(b, 1, 0, 'p1', 'played', 'm1');
    setResult(b, 1, 0, 'p4', 'manual', null); // organiser corrects
    expect(findMatch(b, 2, 0)!.a).toBe('p4');
    setResult(b, 1, 1, 'p3', 'played', 'm2');
    setResult(b, 2, 0, 'p3', 'played', 'm3');
    expect(() => setResult(b, 1, 0, 'p1', 'manual', null)).toThrow(/zuerst/);
    expect(() => setResult(b, 1, 1, 'p1', 'manual', null)).toThrow(/spielt/);
    setResult(b, 2, 0, null, null, null);
    setResult(b, 1, 0, null, null, null);
    expect(findMatch(b, 2, 0)!.a).toBeNull();
    expect(champion(b)).toBeNull();
  });
});
