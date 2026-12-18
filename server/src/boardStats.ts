/**
 * Board statistics: how many darts were thrown on a board, by whom, and how well the board detected
 * them (corrected by hand, taken back, reported as a detection error).
 */
import type { FastifyInstance } from 'fastify';
import type { Segment } from '@shared/board';
import { computeMatch, type DartEvent, type MatchEvent, type MatchSettings, type PlayerInfo } from '@shared/match';
import type { BoardStats, BoardStatsPlayer, BugReportKind } from '@shared/protocol';
import { canAccessBoard } from './boards';
import { query } from './db';
import { HttpError, authenticate, userId } from './http';

interface Row {
  id: string;
  board_id: string | null;
  settings: MatchSettings;
  players: PlayerInfo[];
  events: MatchEvent[];
  undos: number;
}

const pct = (part: number, total: number) => (total ? Math.round((part / total) * 1000) / 10 : null);

export async function boardStats(boardId: string, days: number): Promise<BoardStats> {
  const rows = await query<Row>(
    `SELECT id, board_id, settings, players, events, undos FROM matches
      WHERE (board_id = $1 OR players @> $2::jsonb)
        AND ($3::int = 0 OR created_at > now() - make_interval(days => $3::int))
      ORDER BY created_at DESC LIMIT 3000`,
    [boardId, JSON.stringify([{ boardId }]), days],
  );
  const out: BoardStats = {
    days,
    matches: 0,
    darts: 0,
    detected: 0,
    manual: 0,
    corrected: 0,
    bounceOuts: 0,
    fallOuts: 0,
    undos: 0,
    accuracy: null,
    interventions: null,
    reports: { total: 0, wrong: 0, phantom: 0, missed: 0, other: 0 },
    players: [],
    recentReports: [],
  };
  const players = new Map<string, BoardStatsPlayer & { x01Points: number; x01Darts: number }>();

  for (const r of rows) {
    let state;
    try {
      state = computeMatch(r.settings, r.players, r.events);
    } catch {
      continue;
    }
    let used = false;
    const turns = [...state.legs.flatMap((l) => l.turns)];
    if (!state.turn.complete || !turns.includes(state.turn)) turns.push(state.turn);
    const seen = new Set<number>();
    for (const t of turns) {
      const info = r.players[t.player];
      if ((info?.boardId ?? r.board_id) !== boardId) continue;
      for (const d of t.darts) {
        if (seen.has(d.eventIndex)) continue;
        seen.add(d.eventIndex);
        const ev = r.events[d.eventIndex] as DartEvent | undefined;
        if (!ev || ev.t !== 'dart') continue;
        used = true;
        const key = info?.userId ?? `guest:${info?.name ?? '?'}`;
        let p = players.get(key);
        if (!p) {
          p = { key, name: info?.name ?? '?', darts: 0, detected: 0, corrected: 0, manual: 0, average: null, x01Points: 0, x01Darts: 0 };
          players.set(key, p);
        }
        const detected = ev.src === 'board' || !!ev.det;
        out.darts++;
        p.darts++;
        if (detected) {
          out.detected++;
          p.detected++;
        }
        if (ev.det) {
          out.corrected++;
          p.corrected++;
        }
        if (!detected) {
          out.manual++;
          p.manual++;
        }
        if ((ev.out ?? ev.det?.out) === 'bounce') out.bounceOuts++;
        if ((ev.out ?? ev.det?.out) === 'fall') out.fallOuts++;
        if (r.settings.mode === 'x01') {
          p.x01Points += t.bust ? 0 : d.points;
          p.x01Darts++;
        }
      }
    }
    if (used) {
      out.matches++;
      if (r.board_id === boardId) out.undos += r.undos ?? 0;
    }
  }
  out.players = [...players.values()]
    .map(({ x01Points, x01Darts, ...p }) => ({ ...p, average: x01Darts >= 9 ? Math.round((x01Points / x01Darts) * 30) / 10 : null }))
    .sort((a, b) => b.darts - a.darts);
  out.accuracy = out.detected ? pct(out.detected - out.corrected, out.detected) : null;
  out.interventions = out.darts ? pct(out.corrected + out.undos, out.darts) : null;

  const reports = await query<{ id: string; created_at: Date; kind: BugReportKind; detected: Segment | null; actual: Segment | null }>(
    `SELECT id, created_at, kind, detected, actual FROM bug_reports
      WHERE board_id = $1 AND ($2::int = 0 OR created_at > now() - make_interval(days => $2::int))
      ORDER BY created_at DESC`,
    [boardId, days],
  );
  out.reports.total = reports.length;
  for (const rep of reports) out.reports[rep.kind] = (out.reports[rep.kind] ?? 0) + 1;
  out.recentReports = reports.slice(0, 8).map((rep) => ({
    id: rep.id,
    createdAt: rep.created_at.toISOString(),
    kind: rep.kind,
    detected: rep.detected,
    actual: rep.actual,
  }));
  return out;
}

export async function boardStatsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', authenticate);
  app.get<{ Params: { id: string }; Querystring: { days?: string } }>('/api/boards/:id/stats', async (req) => {
    if (!(await canAccessBoard(req.params.id, userId(req)))) throw new HttpError(404, 'Board nicht gefunden');
    const days = Math.max(0, Math.min(3650, Math.floor(Number(req.query.days) || 0)));
    return boardStats(req.params.id, days);
  });
}
