import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express, { type NextFunction, type Request, type Response } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadKnowledgeBase } from './knowledgeBase';
import { buildModalityPool } from './questionBank';
import { InMemoryQuizRepository } from './quizRepository';
import { registerQuizRoutes } from './quizRoutes';
import { createQuizService, type QuizUser } from './quizService';

const kb = loadKnowledgeBase();
const users: Record<string, QuizUser> = {
  ana: { id: 'u1', name: 'Ana', username: 'ana', role: 'trainee' },
  luis: { id: 'u2', name: 'Luis', username: 'luis', role: 'trainee' },
  paula: { id: 'a1', name: 'Paula', username: 'paula', role: 'admin' },
};

// Autenticación simulada: la cabecera x-user elige el usuario; sin ella, 401.
const requireAuth = (req: Request, res: Response, next: NextFunction) => {
  const user = users[String(req.headers['x-user'] ?? '')];
  if (!user) return void res.status(401).json({ error: 'No autenticado' });
  (req as Request & { user: QuizUser }).user = user;
  next();
};
const requireAdmin = (req: Request, res: Response, next: NextFunction) =>
  requireAuth(req, res, () => ((req as Request & { user: QuizUser }).user.role === 'admin' ? next() : void res.status(403).json({ error: 'Solo supervisores' })));

let server: Server;
let base = '';

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  const service = createQuizService({
    repo: new InMemoryQuizRepository(),
    loadKb: () => kb,
    callActivity: async () => [],
    listUsers: async () => Object.values(users),
  });
  registerQuizRoutes(app, { service, requireAuth, requireAdmin, limiter: (_req, _res, next) => next() });
  await new Promise<void>((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const call = (path: string, user?: string, init: RequestInit = {}) =>
  fetch(`${base}${path}`, { ...init, headers: { 'content-type': 'application/json', ...(user ? { 'x-user': user } : {}) } });

const post = (path: string, user: string | undefined, body: unknown = {}) => call(path, user, { method: 'POST', body: JSON.stringify(body) });

describe('permisos por rol', () => {
  it.each(['/api/quiz/lessons', '/api/quiz/progress/me', '/api/quiz/ranking', '/api/quiz/progress/team', '/api/quiz/progress/team.csv'])(
    'sin sesión devuelve 401 en GET %s',
    async (path) => {
      expect((await call(path)).status).toBe(401);
    }
  );

  it.each(['/api/quiz/lessons/ct/start', '/api/quiz/sessions/x/answer', '/api/quiz/sessions/x/finish'])('sin sesión devuelve 401 en POST %s', async (path) => {
    expect((await post(path, undefined)).status).toBe(401);
  });

  it.each(['/api/quiz/progress/team', '/api/quiz/progress/team.csv'])('un asesor recibe 403 en %s', async (path) => {
    expect((await call(path, 'ana')).status).toBe(403);
  });

  it('el supervisor accede al progreso del equipo y al CSV', async () => {
    expect((await call('/api/quiz/progress/team', 'paula')).status).toBe(200);
    const csv = await call('/api/quiz/progress/team.csv', 'paula');
    expect(csv.status).toBe(200);
    expect(csv.headers.get('content-type')).toContain('text/csv');
    expect(csv.headers.get('content-disposition')).toContain('attachment');
  });

  it('el supervisor recibe 400 con filtros inválidos', async () => {
    expect((await call('/api/quiz/progress/team?modality=zzz', 'paula')).status).toBe(400);
  });
});

describe('flujo del asesor', () => {
  it('inicia, responde pregunta a pregunta, cierra y ve solo su progreso', async () => {
    const lessons = await (await call('/api/quiz/lessons?lang=en', 'ana')).json();
    expect(lessons.lessons).toHaveLength(11);

    const startRes = await post('/api/quiz/lessons/ct/start?lang=en', 'ana');
    expect(startRes.status).toBe(201);
    const started = await startRes.json();
    expect(JSON.stringify(started)).not.toMatch(/correct|explanation/);

    const pool = new Map(buildModalityPool(kb, 'ct').map((q) => [q.id, q]));
    for (const q of started.questions as { id: string }[]) {
      const full = pool.get(q.id)!;
      const body = full.type === 'order' ? { questionId: q.id, order: full.correctOrder } : { questionId: q.id, selectedOptionId: full.correctOptionId };
      const res = await post(`/api/quiz/sessions/${started.sessionId}/answer?lang=en`, 'ana', body);
      expect(res.status).toBe(200);
      expect((await res.json()).correct).toBe(true);
    }

    const finish = await post(`/api/quiz/sessions/${started.sessionId}/finish`, 'ana');
    expect(finish.status).toBe(200);
    expect((await finish.json()).xpEarned).toBeGreaterThan(0);

    expect((await (await call('/api/quiz/progress/me', 'ana')).json()).attempts).toBe(1);
    expect((await (await call('/api/quiz/progress/me', 'luis')).json()).attempts).toBe(0);
  });

  it('devuelve 404 para lección o sesión ajena/inexistente, 409 al repetir y 400 con datos inválidos', async () => {
    expect((await post('/api/quiz/lessons/nope/start', 'ana')).status).toBe(404);

    const started = await (await post('/api/quiz/lessons/mri/start', 'ana')).json();
    const qid = started.questions[0].id;
    const optionId = started.questions[0].options[0].id;
    const body = started.questions[0].type === 'order' ? { questionId: qid, order: started.questions[0].options.map((o: { id: string }) => o.id) } : { questionId: qid, selectedOptionId: optionId };

    expect((await post(`/api/quiz/sessions/${started.sessionId}/answer`, 'luis', body)).status).toBe(404);
    expect((await post(`/api/quiz/sessions/${started.sessionId}/answer`, 'ana', { questionId: qid, selectedOptionId: 'nope', order: 'x' })).status).toBe(400);
    expect((await post(`/api/quiz/sessions/${started.sessionId}/answer`, 'ana', body)).status).toBe(200);
    expect((await post(`/api/quiz/sessions/${started.sessionId}/answer`, 'ana', body)).status).toBe(409);
    expect((await post(`/api/quiz/sessions/${started.sessionId}/finish`, 'ana')).status).toBe(400); // faltan preguntas
  });
});
