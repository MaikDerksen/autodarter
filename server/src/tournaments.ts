/**
 * Tournaments: knock-out over a longer period (e.g. half a year). The organiser picks friends with an
 * account, the bracket is drawn (randomly or by the leaderboard), every round has a deadline. Players
 * start their tournament match whenever they like - a finished tournament match moves the winner on.
 * The organiser (and admins) can correct results by hand.
 */
import { randomInt } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { validateSettings, type MatchSettings, type MatchState, type PlayerInfo } from '@shared/match';
import {
  TOURNAMENT_MAX_PLAYERS,
  buildBracket,
  champion,
  findMatch,
  setResult,
  type BracketMatch,
  type TournamentDecision,
  type TournamentDetail,
  type TournamentStatus,
  type TournamentSummary,
} from '@shared/tournament';
import { isAdmin } from './admin';
import { pool, query } from './db';
import { areFriends } from './friends';
import { HttpError, authenticate, parse, userId } from './http';
import { buildLeaderboardResponse } from './leaderboard';

interface TRow {
  id: string;
  owner_id: string;
  owner_name: string;
  name: string;
  settings: MatchSettings;
  starts_at: Date;
  ends_at: Date;
  status: TournamentStatus;
  winner_id: string | null;
}

interface MRow {
  round: number;
  slot: number;
  player_a: string | null;
  player_b: string | null;
  winner: string | null;
  match_id: string | null;
  deadline: Date;
  decided: TournamentDecision | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const T_SELECT = `SELECT t.*, u.display_name AS owner_name FROM tournaments t JOIN users u ON u.id = t.owner_id`;

async function getTournament(id: string): Promise<TRow | null> {
  if (!UUID.test(id)) return null;
  const [t] = await query<TRow>(`${T_SELECT} WHERE t.id = $1`, [id]);
  return t ?? null;
}

async function loadBracket(id: string, db: { query: PoolClient['query'] } = pool): Promise<BracketMatch[]> {
  const res = await db.query<MRow>('SELECT * FROM tournament_matches WHERE tournament_id = $1 ORDER BY round, slot', [id]);
  return res.rows.map((r) => ({
    round: r.round,
    slot: r.slot,
    a: r.player_a,
    b: r.player_b,
    winner: r.winner,
    decided: r.decided,
    deadline: r.deadline.toISOString(),
    matchId: r.match_id,
  }));
}

async function saveBracket(client: PoolClient, id: string, matches: BracketMatch[]): Promise<void> {
  for (const m of matches) {
    await client.query(
      `UPDATE tournament_matches SET player_a = $4, player_b = $5, winner = $6, decided = $7, match_id = $8, deadline = $9
        WHERE tournament_id = $1 AND round = $2 AND slot = $3`,
      [id, m.round, m.slot, m.a, m.b, m.winner, m.decided, m.matchId, m.deadline],
    );
  }
  const winner = champion(matches);
  await client.query(
    `UPDATE tournaments SET winner_id = $2, status = CASE WHEN status = 'cancelled' THEN status WHEN $2::uuid IS NULL THEN 'running' ELSE 'finished' END
      WHERE id = $1`,
    [id, winner],
  );
}

/** Change the bracket in one transaction (the tournament row is locked meanwhile). */
async function withBracket<T>(id: string, fn: (matches: BracketMatch[]) => T): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT 1 FROM tournaments WHERE id = $1 FOR UPDATE', [id]);
    const matches = await loadBracket(id, client);
    const result = fn(matches);
    await saveBracket(client, id, matches);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function canManage(t: TRow, user: string): Promise<boolean> {
  return t.owner_id === user || (await isAdmin(user));
}

async function isPlayer(id: string, user: string): Promise<boolean> {
  return (await query('SELECT 1 FROM tournament_players WHERE tournament_id = $1 AND user_id = $2', [id, user])).length > 0;
}

async function players(id: string): Promise<TournamentDetail['playerList']> {
  const rows = await query<{ user_id: string; display_name: string; seed: number }>(
    `SELECT p.user_id, u.display_name, p.seed FROM tournament_players p JOIN users u ON u.id = p.user_id
      WHERE p.tournament_id = $1 ORDER BY p.seed`,
    [id],
  );
  return rows.map((r) => ({ userId: r.user_id, name: r.display_name, seed: r.seed }));
}

function myNext(matches: BracketMatch[], me: string, names: Map<string, string>): TournamentSummary['myNext'] {
  const open = matches.filter((m) => !m.winner && (m.a === me || m.b === me)).sort((x, y) => x.round - y.round)[0];
  if (!open) return null;
  const opp = open.a === me ? open.b : open.a;
  return { round: open.round, slot: open.slot, opponent: opp ? (names.get(opp) ?? '?') : null, deadline: open.deadline };
}

async function summary(t: TRow, me: string): Promise<TournamentSummary> {
  const list = await players(t.id);
  const matches = await loadBracket(t.id);
  const names = new Map(list.map((p) => [p.userId, p.name]));
  return {
    id: t.id,
    name: t.name,
    ownerId: t.owner_id,
    ownerName: t.owner_name,
    settings: t.settings,
    startsAt: t.starts_at.toISOString(),
    endsAt: t.ends_at.toISOString(),
    status: t.status,
    winnerId: t.winner_id,
    players: list.length,
    myNext: t.status === 'running' ? myNext(matches, me, names) : null,
  };
}

async function detail(t: TRow, me: string): Promise<TournamentDetail> {
  return {
    ...(await summary(t, me)),
    playerList: await players(t.id),
    matches: await loadBracket(t.id),
    canManage: await canManage(t, me),
  };
}

/** Viewable for the organiser, the players and admins. */
async function viewable(id: string, user: string): Promise<TRow> {
  const t = await getTournament(id);
  if (!t || !(t.owner_id === user || (await isPlayer(id, user)) || (await isAdmin(user)))) throw new HttpError(404, 'Turnier nicht gefunden');
  return t;
}

// ------------------------------------------------------------------ hooks for the matches module

/**
 * A tournament match is being started: check the bracket and return the settings to use. Players:
 * exactly the two of that bracket match; the requester is one of them or the organiser.
 */
export async function checkTournamentStart(
  ref: { id: string; round: number; slot: number },
  user: string,
  accountIds: (string | null)[],
): Promise<MatchSettings> {
  const t = await getTournament(ref.id);
  if (!t || t.status !== 'running') throw new HttpError(404, 'Turnier nicht gefunden oder beendet');
  const m = findMatch(await loadBracket(t.id), ref.round, ref.slot);
  if (!m || !m.a || !m.b) throw new HttpError(409, 'Die Gegner dieses Turnierspiels stehen noch nicht fest');
  if (m.winner) throw new HttpError(409, 'Dieses Turnierspiel ist schon entschieden');
  const ids = accountIds.filter((x): x is string => !!x);
  if (ids.length !== 2 || accountIds.length !== 2 || !ids.includes(m.a) || !ids.includes(m.b)) {
    throw new HttpError(400, 'Im Turnierspiel spielen genau die beiden Gegner aus dem Turnierbaum');
  }
  if (user !== m.a && user !== m.b && !(await canManage(t, user))) throw new HttpError(403, 'Nur die beiden Gegner starten ihr Turnierspiel');
  return t.settings;
}

/** A tournament match finished (or was taken back to running by undo): update the bracket. */
export async function onTournamentMatch(
  row: { id: string; tournament_id: string | null; tournament_round: number | null; tournament_slot: number | null; players: PlayerInfo[] },
  state: MatchState,
): Promise<void> {
  if (!row.tournament_id || row.tournament_round === null || row.tournament_slot === null) return;
  const round = row.tournament_round;
  const slot = row.tournament_slot;
  await withBracket(row.tournament_id, (matches) => {
    const m = findMatch(matches, round, slot);
    if (!m) return;
    if (state.finished && state.winner !== null) {
      const winner = row.players[state.winner]?.userId ?? null;
      // decided meanwhile (by hand or by another match): leave it
      if (!winner || (m.winner && m.matchId !== row.id)) return;
      setResult(matches, round, slot, winner, 'played', row.id);
    } else if (m.matchId === row.id && m.winner) {
      try {
        setResult(matches, round, slot, null, null, null); // undo of the winning dart
      } catch {
        // the next match is decided already - keep the result
      }
    }
  });
}

// ------------------------------------------------------------------ routes

const settingsSchema = z.object({ mode: z.enum(['x01', 'cricket', 'atc']) }).passthrough();

const createSchema = z.object({
  name: z.string().trim().min(1).max(60),
  settings: settingsSchema,
  /** friends with an account (the organiser plays along with includeMe) */
  players: z.array(z.string().regex(UUID)).max(TOURNAMENT_MAX_PLAYERS),
  includeMe: z.boolean(),
  /** length of the tournament */
  months: z.number().int().min(1).max(24),
  seeding: z.enum(['random', 'rating']),
});

function shuffled<T>(list: T[]): T[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export async function tournamentRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', authenticate);

  app.get('/api/tournaments', async (req) => {
    const me = userId(req);
    const rows = await query<TRow>(
      `${T_SELECT}
        WHERE t.owner_id = $1 OR EXISTS (SELECT 1 FROM tournament_players p WHERE p.tournament_id = t.id AND p.user_id = $1)
        ORDER BY (t.status = 'running') DESC, t.created_at DESC LIMIT 50`,
      [me],
    );
    return Promise.all(rows.map((t) => summary(t, me)));
  });

  app.post('/api/tournaments', async (req) => {
    const me = userId(req);
    const body = parse(createSchema, req.body);
    const settings = body.settings as unknown as MatchSettings;
    const err = validateSettings(settings, 2);
    if (err) throw new HttpError(400, err);
    const ids = [...new Set([...(body.includeMe ? [me] : []), ...body.players])];
    if (ids.length < 2) throw new HttpError(400, 'Ein Turnier braucht mindestens zwei Spieler');
    if (ids.length > TOURNAMENT_MAX_PLAYERS) throw new HttpError(400, `Höchstens ${TOURNAMENT_MAX_PLAYERS} Spieler`);
    for (const id of ids) {
      if (id !== me && !(await areFriends(me, id))) throw new HttpError(403, 'Mitspieler müssen mit dir befreundet sein');
    }
    let seeded = shuffled(ids);
    if (body.seeding === 'rating') {
      const board = (await buildLeaderboardResponse()).pools.all;
      const rating = new Map(board.map((e) => [e.userId, e.rating ?? -1]));
      seeded = seeded.sort((a, b) => (rating.get(b) ?? -1) - (rating.get(a) ?? -1)); // unrated: random order at the end
    }
    const startsAt = new Date();
    const endsAt = new Date(startsAt);
    endsAt.setMonth(endsAt.getMonth() + body.months);
    const bracket = buildBracket(seeded, startsAt, endsAt);
    const client = await pool.connect();
    let id: string;
    try {
      await client.query('BEGIN');
      const res = await client.query<{ id: string }>(
        'INSERT INTO tournaments(owner_id, name, settings, starts_at, ends_at) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [me, body.name, JSON.stringify(settings), startsAt, endsAt],
      );
      id = res.rows[0].id;
      for (const [i, uid] of seeded.entries()) {
        await client.query('INSERT INTO tournament_players(tournament_id, user_id, seed) VALUES ($1, $2, $3)', [id, uid, i + 1]);
      }
      for (const m of bracket) {
        await client.query(
          `INSERT INTO tournament_matches(tournament_id, round, slot, player_a, player_b, winner, decided, deadline)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [id, m.round, m.slot, m.a, m.b, m.winner, m.decided, m.deadline],
        );
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
    req.log.info({ tournament: id, players: ids.length }, 'tournament created');
    return detail((await getTournament(id))!, me);
  });

  app.get<{ Params: { id: string } }>('/api/tournaments/:id', async (req) => {
    const me = userId(req);
    return detail(await viewable(req.params.id, me), me);
  });

  /** Organiser / admin: set or clear a result by hand, move a deadline. */
  app.put<{ Params: { id: string; round: string; slot: string } }>('/api/tournaments/:id/matches/:round/:slot', async (req) => {
    const me = userId(req);
    const t = await viewable(req.params.id, me);
    if (!(await canManage(t, me))) throw new HttpError(403, 'Nur der Veranstalter kann Ergebnisse ändern');
    const body = parse(z.object({ winner: z.string().regex(UUID).nullable().optional(), deadline: z.string().datetime().optional() }), req.body);
    const round = Number(req.params.round);
    const slot = Number(req.params.slot);
    await withBracket(t.id, (matches) => {
      const m = findMatch(matches, round, slot);
      if (!m) throw new HttpError(404, 'Turnierspiel nicht gefunden');
      if (body.deadline) m.deadline = new Date(body.deadline).toISOString();
      if (body.winner !== undefined) {
        try {
          setResult(matches, round, slot, body.winner, body.winner ? 'manual' : null, null);
        } catch (e) {
          throw new HttpError(409, (e as Error).message);
        }
      }
    });
    req.log.info({ tournament: t.id, round, slot, winner: body.winner, user: me }, 'tournament result set by hand');
    return detail((await getTournament(t.id))!, me);
  });

  /** Organiser / admin: end the tournament without a winner. */
  app.post<{ Params: { id: string } }>('/api/tournaments/:id/cancel', async (req) => {
    const me = userId(req);
    const t = await viewable(req.params.id, me);
    if (!(await canManage(t, me))) throw new HttpError(403, 'Nur der Veranstalter kann das Turnier beenden');
    await query(`UPDATE tournaments SET status = 'cancelled' WHERE id = $1`, [t.id]);
    return detail((await getTournament(t.id))!, me);
  });
}
