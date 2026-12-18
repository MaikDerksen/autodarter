import { ALL_SEGMENTS, segmentLabel, segmentScore, type Segment } from './board';
import { checkoutLabels, isValidFinish, suggestCheckout, type InOutMode } from './checkout';

export type { InOutMode };

export interface X01Settings {
  mode: 'x01';
  startScore: number;
  inMode: InOutMode;
  outMode: InOutMode;
  /** First to N legs. */
  legs: number;
}

export type CricketVariant = 'standard' | 'cutthroat';

export interface CricketSettings {
  mode: 'cricket';
  variant: CricketVariant;
  legs: number;
  /** 0 = unlimited */
  maxRounds: number;
  /** numbers that count (1–20, 25 = bull); missing = 20 to 15 and the bull */
  targets?: number[];
}

/** Which fields of the target number count in Around the Clock. */
export type AtcHits = 'any' | 'double' | 'triple';

export interface AroundTheClockSettings {
  mode: 'atc';
  /** any = single/double/triple of the number, double / triple = only that ring */
  hits: AtcHits;
  /** a double / triple jumps 2 / 3 numbers ahead (only with hits 'any') */
  skip: boolean;
  /** after the 20 the bull has to be hit */
  bull: boolean;
  legs: number;
}

export type MatchSettings = X01Settings | CricketSettings | AroundTheClockSettings;
export type GameMode = MatchSettings['mode'];

export interface PlayerInfo {
  id: string;
  name: string;
  userId?: string | null;
  /** Remote play: this player throws at their own board (default: the board of the match). */
  boardId?: string | null;
  boardName?: string | null;
  /**
   * Voice for this player's calls, chosen when the match was created: a pack id, null = standard
   * voice, missing = automatic (see the match's voice mode).
   */
  voicePackId?: string | null;
}

export type DartSource = 'board' | 'manual';

/**
 * Official rule: a dart that bounces out (hits the board and drops) or falls out before the player
 * retrieves it does not score, but counts as thrown. bounce: reported by the board as a MISS without
 * position; fall: detected normally, fell out later (its segment is replaced by MISS).
 */
export type DartOut = 'bounce' | 'fall';

export interface DartEvent {
  t: 'dart';
  seg: Segment;
  x?: number;
  y?: number;
  src: DartSource;
  at: number;
  /** id of the board detection (to find the dart again when it falls out) */
  bid?: string;
  /** bounced out / fell out of the board: counts as thrown, scores nothing (seg is MISS) */
  out?: DartOut;
  /** corrected by hand: what the board had detected (kept for bug reports) */
  det?: { seg: Segment; x?: number; y?: number; out?: DartOut };
}

export interface NextEvent {
  t: 'next';
  at: number;
}

/** A player takes a break (coffee): skipped until the break ends, the match goes on without them. */
export interface PauseEvent {
  t: 'pause';
  player: number;
  on: boolean;
  at: number;
}

/** A player leaves the running match for good (counts as lost; the last one left wins). */
export interface KickEvent {
  t: 'kick';
  player: number;
  at: number;
}

export type MatchEvent = DartEvent | NextEvent | PauseEvent | KickEvent;

export interface DartView {
  seg: Segment;
  label: string;
  points: number;
  x?: number;
  y?: number;
  src: DartSource;
  eventIndex: number;
  /** Around the Clock: the dart hit the target number. Cricket: the dart counted (marks or points). */
  hit?: boolean;
  /** bounced out / fell out of the board (MISS by rule) */
  out?: DartOut;
}

export interface TurnView {
  player: number;
  darts: DartView[];
  /** x01: points scored (0 on bust). cricket: points gained by this player. atc: numbers advanced. */
  points: number;
  /** cricket: marks that counted. atc: hits. */
  marks: number;
  bust: boolean;
  checkout: boolean;
  /** x01: remaining score after the turn. */
  remaining: number | null;
  complete: boolean;
  /** Darts that count for statistics (missing darts of an ended turn count as thrown). */
  dartsCounted: number;
}

export interface LegView {
  starter: number;
  turns: TurnView[];
  winner: number | null;
}

export interface PlayerStats {
  legsWon: number;
  dartsThrown: number;
  points: number;
  average: number;
  first9Points: number;
  first9Darts: number;
  first9Average: number;
  highestTurn: number;
  t180: number;
  t140: number;
  t100: number;
  checkouts: number;
  highestCheckout: number;
  dartsAtDouble: number;
  checkoutRate: number;
  bestLegDarts: number | null;
  marks: number;
  mpr: number;
  /** Around the Clock: darts that hit the target number. */
  hits: number;
  hitRate: number;
}

export interface CricketView {
  targets: number[];
  /** marks[player][targetIndex] (can exceed 3 only visually capped by client) */
  marks: number[][];
  points: number[];
}

export interface AtcView {
  /** 1..20 (and 25 for the bull) */
  targets: number[];
  /** progress[player] = index of the next target in targets (targets.length = finished) */
  progress: number[];
}

export interface MatchState {
  settings: MatchSettings;
  players: PlayerInfo[];
  legs: LegView[];
  legsWon: number[];
  currentPlayer: number;
  round: number;
  turn: TurnView;
  dartsLeft: number;
  awaitingNext: boolean;
  legFinished: boolean;
  remaining: number[];
  cricket: CricketView | null;
  atc: AtcView | null;
  checkout: string[] | null;
  finished: boolean;
  winner: number | null;
  stats: PlayerStats[];
  eventCount: number;
  /** players on a break (skipped until they come back) */
  paused: boolean[];
  /** players who left the match (removed by a fellow player) */
  left: boolean[];
}

export const CRICKET_TARGETS = [20, 19, 18, 17, 16, 15, 25];

/** The numbers of a cricket match: as chosen (sorted high to low, bull last) or the standard ones. */
export function cricketTargets(settings: MatchSettings): number[] {
  if (settings.mode !== 'cricket' || !settings.targets?.length) return CRICKET_TARGETS;
  const uniq = [...new Set(settings.targets)];
  return [...uniq.filter((t) => t !== 25).sort((a, b) => b - a), ...(uniq.includes(25) ? [25] : [])];
}

export function emptyStats(): PlayerStats {
  return {
    legsWon: 0,
    dartsThrown: 0,
    points: 0,
    average: 0,
    first9Points: 0,
    first9Darts: 0,
    first9Average: 0,
    highestTurn: 0,
    t180: 0,
    t140: 0,
    t100: 0,
    checkouts: 0,
    highestCheckout: 0,
    dartsAtDouble: 0,
    checkoutRate: 0,
    bestLegDarts: null,
    marks: 0,
    mpr: 0,
    hits: 0,
    hitRate: 0,
  };
}

/** Recompute derived ratios of a stats object (in place) and return it. */
export function finalizeStats(s: PlayerStats): PlayerStats {
  const r2 = (v: number) => Math.round(v * 100) / 100;
  s.average = s.dartsThrown ? r2((s.points / s.dartsThrown) * 3) : 0;
  s.first9Average = s.first9Darts ? r2((s.first9Points / s.first9Darts) * 3) : 0;
  s.checkoutRate = s.dartsAtDouble ? r2((s.checkouts / s.dartsAtDouble) * 100) : 0;
  s.mpr = s.dartsThrown ? r2((s.marks / s.dartsThrown) * 3) : 0;
  s.hitRate = s.dartsThrown ? r2((s.hits / s.dartsThrown) * 100) : 0;
  return s;
}

/** Sum up raw statistics (e.g. across matches). */
export function mergeStats(list: PlayerStats[]): PlayerStats {
  const out = emptyStats();
  for (const s of list) {
    out.legsWon += s.legsWon;
    out.dartsThrown += s.dartsThrown;
    out.points += s.points;
    out.first9Points += s.first9Points;
    out.first9Darts += s.first9Darts;
    out.highestTurn = Math.max(out.highestTurn, s.highestTurn);
    out.t180 += s.t180;
    out.t140 += s.t140;
    out.t100 += s.t100;
    out.checkouts += s.checkouts;
    out.highestCheckout = Math.max(out.highestCheckout, s.highestCheckout);
    out.dartsAtDouble += s.dartsAtDouble;
    if (s.bestLegDarts !== null) {
      out.bestLegDarts = out.bestLegDarts === null ? s.bestLegDarts : Math.min(out.bestLegDarts, s.bestLegDarts);
    }
    out.marks += s.marks;
    out.hits += s.hits ?? 0;
  }
  return finalizeStats(out);
}

function isValidIn(seg: Segment, mode: InOutMode): boolean {
  if (seg.multiplier === 0) return false;
  if (mode === 'double') return seg.multiplier === 2;
  if (mode === 'master') return seg.multiplier === 2 || seg.multiplier === 3;
  return true;
}

function oneDartFinishPossible(rem: number, outMode: InOutMode): boolean {
  return ALL_SEGMENTS.some((s) => isValidFinish(s, outMode) && segmentScore(s) === rem);
}

export function validateSettings(settings: MatchSettings, playerCount: number): string | null {
  if (playerCount < 1 || playerCount > 8) return 'Es werden 1 bis 8 Spieler unterstützt.';
  if (!Number.isInteger(settings.legs) || settings.legs < 1 || settings.legs > 21) return 'Ungültige Anzahl Legs.';
  if (settings.mode === 'x01') {
    if (![101, 201, 301, 401, 501, 701, 901, 1001].includes(settings.startScore)) return 'Ungültiger Startwert.';
    const modes: InOutMode[] = ['straight', 'double', 'master'];
    if (!modes.includes(settings.inMode) || !modes.includes(settings.outMode)) return 'Ungültiger In/Out-Modus.';
    return null;
  }
  if (settings.mode === 'cricket') {
    if (!['standard', 'cutthroat'].includes(settings.variant)) return 'Ungültige Cricket-Variante.';
    if (!Number.isInteger(settings.maxRounds) || settings.maxRounds < 0 || settings.maxRounds > 100) {
      return 'Ungültige Rundenbegrenzung.';
    }
    if (settings.targets !== undefined) {
      const t = settings.targets;
      if (!Array.isArray(t) || t.length < 1 || t.length > 21 || new Set(t).size !== t.length) return 'Ungültige Cricket-Zahlen.';
      if (!t.every((x) => Number.isInteger(x) && ((x >= 1 && x <= 20) || x === 25))) return 'Ungültige Cricket-Zahlen.';
    }
    return null;
  }
  if (settings.mode === 'atc') {
    if (!['any', 'double', 'triple'].includes(settings.hits)) return 'Ungültige Around-the-Clock-Variante.';
    if (typeof settings.skip !== 'boolean' || typeof settings.bull !== 'boolean') return 'Ungültige Around-the-Clock-Optionen.';
    return null;
  }
  return 'Unbekannter Spielmodus.';
}

interface TurnStart {
  remaining: number;
  opened: boolean;
}

/**
 * Event-sourced match engine: the full state is always derived from the
 * settings, the players and the list of events. Undo = drop events.
 */
export function computeMatch(settings: MatchSettings, players: PlayerInfo[], events: MatchEvent[]): MatchState {
  const n = players.length;
  const stats = players.map(() => emptyStats());
  const legsWon = players.map(() => 0);
  const legs: LegView[] = [];
  let leg!: LegView;
  let remaining: number[] = [];
  let opened: boolean[] = [];
  let cricket: CricketView | null = null;
  let atc: AtcView | null = null;
  let currentPlayer = 0;
  let turn!: TurnView;
  let turnStart: TurnStart = { remaining: 0, opened: false };
  let turnFinalized = false;
  let turnWonLeg = false;
  let finished = false;
  let winner: number | null = null;
  const paused = players.map(() => false);
  const left = players.map(() => false);
  const playing = (q: number) => !paused[q] && !left[q];
  /** the next player who plays (not on a break, not gone); the player themself if nobody else does */
  const nextPlaying = (from: number): number => {
    for (let k = 1; k <= n; k++) {
      const q = (from + k) % n;
      if (playing(q)) return q;
    }
    return from;
  };
  const cTargets = cricketTargets(settings);

  const newTurn = (p: number): TurnView => {
    turnStart = { remaining: remaining[p] ?? 0, opened: opened[p] ?? false };
    turnFinalized = false;
    turnWonLeg = false;
    return {
      player: p,
      darts: [],
      points: 0,
      marks: 0,
      bust: false,
      checkout: false,
      remaining: settings.mode === 'x01' ? remaining[p] : null,
      complete: false,
      dartsCounted: 0,
    };
  };

  const startLeg = (first: number) => {
    const starter = playing(first) ? first : nextPlaying(first);
    leg = { starter, turns: [], winner: null };
    legs.push(leg);
    if (settings.mode === 'x01') {
      remaining = players.map(() => settings.startScore);
      opened = players.map(() => settings.inMode === 'straight');
      cricket = null;
      atc = null;
    } else if (settings.mode === 'atc') {
      remaining = players.map(() => 0);
      opened = players.map(() => true);
      cricket = null;
      const targets = Array.from({ length: 20 }, (_, i) => i + 1);
      if (settings.bull) targets.push(25);
      atc = { targets, progress: players.map(() => 0) };
    } else {
      remaining = players.map(() => 0);
      opened = players.map(() => true);
      atc = null;
      cricket = {
        targets: cTargets,
        marks: players.map(() => cTargets.map(() => 0)),
        points: players.map(() => 0),
      };
    }
    currentPlayer = starter;
    turn = newTurn(starter);
  };

  const playerTurnIndexInLeg = (p: number) => leg.turns.filter((t) => t.player === p).length;

  const finalizeTurn = () => {
    if (turnFinalized) return;
    turnFinalized = true;
    const p = turn.player;
    const s = stats[p];
    const counted = turnWonLeg ? turn.darts.length : 3;
    turn.dartsCounted = counted;
    turn.complete = true;
    if (settings.mode === 'x01') {
      turn.remaining = remaining[p];
      if (playerTurnIndexInLeg(p) < 3) {
        s.first9Points += turn.points;
        s.first9Darts += counted;
      }
      s.points += turn.points;
      s.highestTurn = Math.max(s.highestTurn, turn.points);
      if (turn.points === 180) s.t180++;
      else if (turn.points >= 140) s.t140++;
      else if (turn.points >= 100) s.t100++;
      if (turn.checkout) {
        s.checkouts++;
        s.highestCheckout = Math.max(s.highestCheckout, turn.points);
      }
    } else if (settings.mode === 'atc') {
      s.hits += turn.marks;
    } else {
      s.marks += turn.marks;
    }
    s.dartsThrown += counted;
    leg.turns.push(turn);
  };

  const winLeg = (p: number) => {
    leg.winner = p;
    legsWon[p]++;
    stats[p].legsWon++;
    turnWonLeg = turn.player === p && !turnFinalized;
    const legDarts =
      leg.turns.filter((t) => t.player === p).reduce((sum, t) => sum + t.dartsCounted, 0) +
      (turnWonLeg ? turn.darts.length : 0);
    const best = stats[p].bestLegDarts;
    stats[p].bestLegDarts = best === null ? legDarts : Math.min(best, legDarts);
    turn.complete = true;
    if (legsWon[p] >= settings.legs) {
      finished = true;
      winner = p;
      finalizeTurn();
    }
  };

  const applyX01Dart = (seg: Segment): number => {
    if (settings.mode !== 'x01') return 0;
    const p = currentPlayer;
    const rem = remaining[p];
    let pts = segmentScore(seg);
    if (!opened[p]) {
      if (isValidIn(seg, settings.inMode)) opened[p] = true;
      else pts = 0;
    }
    if (opened[p] && oneDartFinishPossible(rem, settings.outMode)) stats[p].dartsAtDouble++;
    const newRem = rem - pts;
    const strictOut = settings.outMode !== 'straight';
    const bust =
      newRem < 0 || (strictOut && newRem === 1) || (newRem === 0 && !isValidFinish(seg, settings.outMode));
    if (bust) {
      remaining[p] = turnStart.remaining;
      opened[p] = turnStart.opened;
      turn.bust = true;
      turn.complete = true;
      turn.points = 0;
    } else {
      remaining[p] = newRem;
      turn.points = turnStart.remaining - newRem;
      if (newRem === 0) {
        turn.checkout = true;
        winLeg(p);
      }
    }
    turn.remaining = remaining[p];
    return pts;
  };

  const applyCricketDart = (seg: Segment): number => {
    if (settings.mode !== 'cricket' || !cricket) return 0;
    const p = currentPlayer;
    const ti = cTargets.indexOf(seg.number);
    if (ti < 0 || seg.multiplier === 0) return 0;
    const value = seg.number;
    let counted = 0;
    let extra = 0;
    for (let h = 0; h < seg.multiplier; h++) {
      if (cricket.marks[p][ti] < 3) {
        cricket.marks[p][ti]++;
        counted++;
      } else extra++;
    }
    let gained = 0;
    if (extra > 0) {
      const openOpponents = players.map((_, q) => q).filter((q) => q !== p && !left[q] && cricket!.marks[q][ti] < 3);
      if (openOpponents.length > 0) {
        counted += extra;
        if (settings.variant === 'standard') {
          gained = extra * value;
          cricket.points[p] += gained;
        } else {
          for (const q of openOpponents) cricket.points[q] += extra * value;
        }
      }
    }
    turn.marks += counted;
    turn.points += gained;
    // win check
    const allClosed = cricket.marks[p].every((m) => m >= 3);
    if (allClosed) {
      const others = cricket.points.filter((_, q) => q !== p && !left[q]);
      const ok =
        others.length === 0 ||
        (settings.variant === 'standard'
          ? cricket.points[p] >= Math.max(...others)
          : cricket.points[p] <= Math.min(...others));
      if (ok) winLeg(p);
    }
    return gained;
  };

  /** Returns how many numbers the player advanced (0 = no hit). */
  const applyAtcDart = (seg: Segment): number => {
    if (settings.mode !== 'atc' || !atc) return 0;
    const p = currentPlayer;
    const idx = atc.progress[p];
    const target = atc.targets[idx];
    if (target === undefined || seg.multiplier === 0 || seg.number !== target) return 0;
    if (target === 25) {
      // bull: outer bull counts as single, bullseye as double (there is no triple bull)
      if (settings.hits !== 'any' && seg.multiplier !== 2) return 0;
    } else if (settings.hits === 'double' && seg.multiplier !== 2) return 0;
    else if (settings.hits === 'triple' && seg.multiplier !== 3) return 0;
    const step = settings.skip && settings.hits === 'any' && target !== 25 ? seg.multiplier : 1;
    let next = idx + step;
    const last = atc.targets.length - 1;
    // jumps never skip the bull: past the 20 you land on the bull
    if (settings.bull && idx < last && next > last) next = last;
    next = Math.min(next, atc.targets.length);
    atc.progress[p] = next;
    turn.marks += 1;
    turn.points += next - idx;
    if (next >= atc.targets.length) winLeg(p);
    return next - idx;
  };

  const cricketRoundLimitWinner = (): number => {
    const c = cricket!;
    const totalMarks = c.marks.map((m) => m.reduce((a, b) => a + Math.min(b, 3), 0));
    let best = players.findIndex((_, q) => !left[q]);
    for (let q = best + 1; q < n; q++) {
      if (left[q]) continue;
      const better =
        settings.mode === 'cricket' && settings.variant === 'cutthroat'
          ? c.points[q] < c.points[best] || (c.points[q] === c.points[best] && totalMarks[q] > totalMarks[best])
          : c.points[q] > c.points[best] || (c.points[q] === c.points[best] && totalMarks[q] > totalMarks[best]);
      if (better) best = q;
    }
    return best;
  };

  /** a player stops playing now (break or gone): if it is their turn, the next player is up */
  const stepAside = (p: number) => {
    if (p !== currentPlayer || leg.winner !== null) return;
    if (turn.darts.length > 0) finalizeTurn(); // the darts thrown so far count, like a turn that is over
    currentPlayer = nextPlaying(p);
    turn = newTurn(currentPlayer);
  };

  startLeg(0);

  events.forEach((ev, idx) => {
    if (finished) return;
    if (ev.t === 'pause') {
      const p = ev.player;
      if (p < 0 || p >= n || left[p]) return;
      if (!ev.on) {
        paused[p] = false;
        return;
      }
      if (paused[p] || players.every((_, q) => q === p || !playing(q))) return; // nobody would be left to play
      paused[p] = true;
      stepAside(p);
      return;
    }
    if (ev.t === 'kick') {
      const p = ev.player;
      if (p < 0 || p >= n || left[p]) return;
      const rest = players.map((_, q) => q).filter((q) => q !== p && !left[q]);
      if (rest.length === 0) return;
      left[p] = true;
      paused[p] = false;
      if (rest.length === 1) {
        // the last one standing wins the match
        if (turn.darts.length > 0) finalizeTurn();
        finished = true;
        winner = rest[0];
        return;
      }
      if (rest.every((q) => paused[q])) paused[rest[0]] = false; // somebody has to play
      stepAside(p);
      return;
    }
    if (ev.t === 'dart') {
      if (turn.complete) return;
      // the dart belongs to the turn before it is scored, so a leg-winning dart is counted (darts, average, best leg)
      const view: DartView = { seg: ev.seg, label: segmentLabel(ev.seg), points: 0, x: ev.x, y: ev.y, src: ev.src, eventIndex: idx };
      if (ev.out) view.out = ev.out;
      turn.darts.push(view);
      const marksBefore = turn.marks;
      const pts =
        settings.mode === 'x01' ? applyX01Dart(ev.seg) : settings.mode === 'atc' ? applyAtcDart(ev.seg) : applyCricketDart(ev.seg);
      view.points = settings.mode === 'cricket' ? segmentScore(ev.seg) : pts;
      if (settings.mode === 'atc') view.hit = pts > 0;
      else if (settings.mode === 'cricket') view.hit = turn.marks > marksBefore; // marks or points: the dart counted
      if (turn.darts.length >= 3) turn.complete = true;
      return;
    }
    // next
    if (leg.winner !== null) {
      finalizeTurn();
      startLeg(nextPlaying(leg.starter));
      return;
    }
    finalizeTurn();
    currentPlayer = nextPlaying(currentPlayer);
    const turnsOf = (q: number) => leg.turns.filter((t) => t.player === q).length;
    if (
      settings.mode === 'cricket' &&
      settings.maxRounds > 0 &&
      players.every((_, q) => !playing(q) || turnsOf(q) >= settings.maxRounds)
    ) {
      turn = newTurn(currentPlayer);
      turnFinalized = true; // placeholder turn, never recorded
      winLeg(cricketRoundLimitWinner());
      return;
    }
    turn = newTurn(currentPlayer);
  });

  for (const s of stats) finalizeStats(s);

  const legFinished = leg.winner !== null;
  const dartsLeft = turn.complete ? 0 : 3 - turn.darts.length;
  let checkout: string[] | null = null;
  if (settings.mode === 'x01' && !finished && !turn.complete && opened[currentPlayer]) {
    checkout = checkoutLabels(suggestCheckout(remaining[currentPlayer], dartsLeft, settings.outMode));
  }

  return {
    settings,
    players,
    legs,
    legsWon,
    currentPlayer,
    round: leg.turns.filter((t) => t.player === currentPlayer).length + 1,
    turn,
    dartsLeft,
    awaitingNext: !finished && turn.complete,
    legFinished,
    remaining,
    cricket,
    atc,
    checkout,
    finished,
    winner,
    stats,
    eventCount: events.length,
    paused,
    left,
  };
}

/** Remove the last dart (and any trailing "next" events after it). */
export function undoEvents(events: MatchEvent[]): MatchEvent[] {
  const out = events.slice();
  const last = out[out.length - 1];
  // a break or a kick is taken back on its own
  if (last && (last.t === 'pause' || last.t === 'kick')) return out.slice(0, -1);
  while (out.length > 0) {
    const ev = out.pop()!;
    if (ev.t === 'dart') break;
    if (ev.t !== 'next') continue;
    // a lonely "next" with no dart before it: drop just that one
    if (!out.some((e) => e.t === 'dart')) break;
  }
  return out;
}

export function defaultSettings(mode: GameMode): MatchSettings {
  if (mode === 'x01') return { mode: 'x01', startScore: 301, inMode: 'straight', outMode: 'double', legs: 1 };
  if (mode === 'atc') return { mode: 'atc', hits: 'any', skip: true, bull: true, legs: 1 };
  return { mode: 'cricket', variant: 'standard', legs: 1, maxRounds: 20 };
}

/** The number a player has to hit next in Around the Clock (null = finished / other mode). */
export function atcTarget(state: MatchState, player: number): number | null {
  const a = state.atc;
  if (!a) return null;
  return a.targets[a.progress[player]] ?? null;
}

export function describeSettings(s: MatchSettings): string {
  const legs = s.legs > 1 ? ` · First to ${s.legs}` : '';
  if (s.mode === 'x01') {
    const io = (m: InOutMode) => (m === 'straight' ? 'S' : m === 'double' ? 'D' : 'M');
    return `${s.startScore} ${io(s.inMode)}I/${io(s.outMode)}O${legs}`;
  }
  if (s.mode === 'atc') {
    const hits = s.hits === 'double' ? ' · Doubles' : s.hits === 'triple' ? ' · Triples' : '';
    return `Around the Clock${hits}${s.skip && s.hits === 'any' ? ' · Sprünge' : ''}${s.bull ? ' · mit Bull' : ''}${legs}`;
  }
  const custom = s.targets?.length ? cricketTargets(s) : null;
  const nums = custom ? ` · ${custom.map((t) => (t === 25 ? 'Bull' : t)).join(' ')}` : '';
  return `Cricket ${s.variant === 'cutthroat' ? 'Cut-Throat' : 'Standard'}${nums}${s.maxRounds ? ` · ${s.maxRounds} Runden` : ''}${legs}`;
}
