/**
 * Tournaments: single elimination (knock-out) over a longer period, e.g. half a year. Players decide
 * themselves when they play their round - every round has a deadline. The bracket is pure data, so the
 * server, the app and the tests share the same rules.
 */
import type { MatchSettings } from './match';

export type TournamentStatus = 'running' | 'finished' | 'cancelled';
/** played: a finished tournament match decided it; bye: no opponent; manual: set by the organiser */
export type TournamentDecision = 'played' | 'bye' | 'manual';

export interface BracketMatch {
  /** 1 = first round, rounds(…) = final */
  round: number;
  /** position in the round, 0-based; feeds slot >> 1 of the next round */
  slot: number;
  a: string | null;
  b: string | null;
  winner: string | null;
  decided: TournamentDecision | null;
  /** ISO time until which the match should be played */
  deadline: string;
  /** the finished match that decided it */
  matchId: string | null;
}

export interface TournamentPlayer {
  userId: string;
  name: string;
  /** 1 = top seed */
  seed: number;
}

export interface TournamentSummary {
  id: string;
  name: string;
  ownerId: string;
  ownerName: string;
  settings: MatchSettings;
  startsAt: string;
  endsAt: string;
  status: TournamentStatus;
  winnerId: string | null;
  players: number;
  /** my open match (if I still play) */
  myNext: { round: number; slot: number; opponent: string | null; deadline: string } | null;
}

export interface TournamentDetail extends TournamentSummary {
  playerList: TournamentPlayer[];
  matches: BracketMatch[];
  /** organiser (or admin): may correct results */
  canManage: boolean;
}

export const TOURNAMENT_MAX_PLAYERS = 64;

export function bracketRounds(players: number): number {
  return Math.max(1, Math.ceil(Math.log2(Math.max(2, players))));
}

/** Seed positions of a bracket of `size` (power of two): 1 and 2 can only meet in the final. */
export function seedPositions(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

/** Deadline of every round: the period split evenly (the final ends with the tournament). */
export function roundDeadlines(startsAt: Date, endsAt: Date, rounds: number): string[] {
  const span = Math.max(0, endsAt.getTime() - startsAt.getTime());
  return Array.from({ length: rounds }, (_, i) => new Date(startsAt.getTime() + (span * (i + 1)) / rounds).toISOString());
}

/**
 * The full bracket for players in seed order (index 0 = top seed). Missing players are byes: the top
 * seeds advance without a match.
 */
export function buildBracket(seeded: string[], startsAt: Date, endsAt: Date): BracketMatch[] {
  const rounds = bracketRounds(seeded.length);
  const size = 2 ** rounds;
  const deadlines = roundDeadlines(startsAt, endsAt, rounds);
  const pos = seedPositions(size);
  const matches: BracketMatch[] = [];
  for (let r = 1; r <= rounds; r++) {
    for (let slot = 0; slot < size >> r; slot++) {
      matches.push({ round: r, slot, a: null, b: null, winner: null, decided: null, deadline: deadlines[r - 1], matchId: null });
    }
  }
  for (let slot = 0; slot < size / 2; slot++) {
    const m = matches[slot];
    m.a = seeded[pos[slot * 2] - 1] ?? null;
    m.b = seeded[pos[slot * 2 + 1] - 1] ?? null;
  }
  // byes (only in the first round: there are fewer byes than first round matches)
  for (const m of matches.filter((x) => x.round === 1)) {
    if ((m.a && !m.b) || (!m.a && m.b)) setResult(matches, m.round, m.slot, (m.a ?? m.b)!, 'bye', null);
  }
  return matches;
}

export function findMatch(matches: BracketMatch[], round: number, slot: number): BracketMatch | undefined {
  return matches.find((m) => m.round === round && m.slot === slot);
}

/** The match a winner moves on to (undefined after the final). */
export function nextOf(matches: BracketMatch[], m: BracketMatch): BracketMatch | undefined {
  return findMatch(matches, m.round + 1, m.slot >> 1);
}

/** Set (or with winner null: clear) the result of a match, moving the winner on. Mutates `matches`. */
export function setResult(
  matches: BracketMatch[],
  round: number,
  slot: number,
  winner: string | null,
  decided: TournamentDecision | null,
  matchId: string | null,
): void {
  const m = findMatch(matches, round, slot);
  if (!m) throw new Error('Turnierspiel nicht gefunden');
  if (winner && winner !== m.a && winner !== m.b) throw new Error('Der Gewinner spielt in diesem Spiel nicht mit');
  const next = nextOf(matches, m);
  if (next && next.winner && m.winner !== winner) {
    throw new Error('Das Spiel danach ist schon entschieden – zuerst dessen Ergebnis zurücksetzen');
  }
  m.winner = winner;
  m.decided = winner ? decided : null;
  m.matchId = winner ? matchId : null;
  if (next) {
    if (m.slot % 2 === 0) next.a = winner;
    else next.b = winner;
  }
}

/** Champion = winner of the final. */
export function champion(matches: BracketMatch[]): string | null {
  const last = Math.max(...matches.map((m) => m.round));
  return findMatch(matches, last, 0)?.winner ?? null;
}

/** Is the match ready to be played (both players known, not decided yet)? */
export function playable(m: BracketMatch): boolean {
  return !!m.a && !!m.b && !m.winner;
}

export function roundName(round: number, rounds: number): string {
  const left = rounds - round;
  if (left === 0) return 'Finale';
  if (left === 1) return 'Halbfinale';
  if (left === 2) return 'Viertelfinale';
  if (left === 3) return 'Achtelfinale';
  return `Runde ${round}`;
}
