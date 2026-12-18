import { existsSync } from 'node:fs';
import path from 'node:path';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import Fastify from 'fastify';
import { adminRoutes, updaterPoll } from './admin';
import { authRoutes } from './auth';
import { boardStatsRoutes } from './boardStats';
import { boardRoutes, cleanupBoards, handleBoardSocket } from './boards';
import { handleClientSocket } from './clientSocket';
import { config } from './config';
import { migrate, pool } from './db';
import { friendRoutes } from './friends';
import { HttpError } from './http';
import { cleanupStaleMatches, matchRoutes, restoreActiveMatches, serverBusy } from './matches';
import { statsRoutes } from './stats';
import { leaderboardRoutes } from './leaderboard';
import { tournamentRoutes } from './tournaments';
import { reportLinkRoutes, reportRoutes } from './reports';
import { voicePublicRoutes, voiceRoutes } from './voice';

const app = Fastify({ logger: { level: config.logLevel }, bodyLimit: 2 * 1024 * 1024, trustProxy: true });

await app.register(cors, { origin: true, methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] });
await app.register(jwt, { secret: config.jwtSecret });
// Only routes with an explicit rateLimit config are limited (login, register, claim, board connect).
await app.register(rateLimit, {
  global: false,
  errorResponseBuilder: (_req, ctx) =>
    Object.assign(new Error(`Zu viele Versuche – bitte in ${Math.ceil(ctx.ttl / 1000)} s erneut probieren`), {
      statusCode: 429,
    }),
});
await app.register(websocket, { options: { maxPayload: 16 * 1024 * 1024 } });

// Accept empty JSON bodies (e.g. POST /undo without payload).
app.removeContentTypeParser('application/json');
app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
  const text = String(body ?? '').trim();
  if (!text) return done(null, undefined);
  try {
    done(null, JSON.parse(text));
  } catch {
    done(new HttpError(400, 'Ungültiges JSON'), undefined);
  }
});

app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
  if (err instanceof HttpError) return reply.code(err.status).send({ error: err.message, ...err.data });
  if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.message });
  req.log.error({ err }, 'request failed');
  return reply.code(500).send({ error: 'Interner Serverfehler' });
});

// busy = somebody played in the last minutes -> the auto-updater postpones the update
// updater=1: the auto-update container asks; "update": true = somebody pressed "Server aktualisieren"
app.get<{ Querystring: { updater?: string } }>('/api/health', async (req) => {
  await pool.query('SELECT 1');
  const update = req.query.updater === '1' ? updaterPoll() : false;
  return { ok: true, version: config.version, busy: serverBusy(), ...(update ? { update: true } : {}) };
});

await app.register(authRoutes);
await app.register(boardRoutes);
await app.register(boardStatsRoutes);
await app.register(matchRoutes);
await app.register(statsRoutes);
await app.register(leaderboardRoutes);
await app.register(tournamentRoutes);
await app.register(friendRoutes);
await app.register(adminRoutes);
await app.register(reportRoutes);
await app.register(reportLinkRoutes);
await app.register(voiceRoutes);
await app.register(voicePublicRoutes);

app.get('/ws/board', { websocket: true, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, (socket) =>
  handleBoardSocket(socket, app.log),
);
app.get<{ Querystring: { token?: string } }>('/ws', { websocket: true }, (socket, req) =>
  handleClientSocket(app, socket, req.query.token),
);

// ---- web app (Expo web export) with SPA fallback
const indexHtml = path.join(config.webDir, 'index.html');
const hasWeb = existsSync(indexHtml);
if (hasWeb) {
  await app.register(fastifyStatic, { root: config.webDir, wildcard: true, index: ['index.html'] });
  app.log.info(`Web-App wird aus ${config.webDir} ausgeliefert`);
} else {
  app.log.warn(`Keine Web-App unter ${config.webDir} gefunden – nur API aktiv`);
}
app.setNotFoundHandler((req, reply) => {
  const isApi = req.url.startsWith('/api/') || req.url.startsWith('/ws');
  const isAsset = /\.[a-z0-9]{2,5}(\?|$)/i.test(req.url);
  if (hasWeb && req.method === 'GET' && !isApi && !isAsset) {
    // client-side routes of the single page app
    return reply.header('cache-control', 'no-cache').type('text/html').sendFile('index.html');
  }
  return reply.code(404).send({ error: 'Nicht gefunden' });
});

await migrate();
await restoreActiveMatches();
const staleCheck = () =>
  cleanupStaleMatches()
    .then((n) => n && app.log.info(`${n} verwaiste Spiele automatisch beendet`))
    .catch((err) => app.log.error({ err }, 'stale match cleanup failed'));
await staleCheck();
setInterval(staleCheck, 10 * 60 * 1000).unref();
await cleanupBoards().catch(() => undefined);
setInterval(() => cleanupBoards().catch(() => undefined), 24 * 3600 * 1000).unref();

const shutdown = async () => {
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await app.listen({ port: config.port, host: config.host });
