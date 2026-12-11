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

describe('permisos por rol', () => {
  it.each([
    '/api/quiz/lessons',
    '/api/quiz/lessons/ct',
    '/api/quiz/progress/me',
    '/api/quiz/ranking',
    '/api/quiz/progress/team',
    '/api/quiz/progress/team.csv',
  ])('sin sesión devuelve 401 en %s', async (path) => {
    expect((await call(path)).status).toBe(401);
  });

  it('sin sesión no se puede enviar un intento', async () => {
    expect((await call('/api/quiz/attempts', undefined, { method: 'POST', body: '{}' })).status).toBe(401);
  });

  it.each(['/api/quiz/progress/team', '/api/quiz/progress/team.csv'])('un asesor recibe 403 en %s', async (path) => {
    expect((await call(path, 'ana')).status).toBe(403);
  });

  it('el supervisor accede al progreso del equipo y al CSV', async () => {
    const team = await call('/api/quiz/progress/team', 'paula');
    expect(team.status).toBe(200);
    const csv = await call('/api/quiz/progress/team.csv', 'paula');
    expect(csv.status).toBe(200);
    expect(csv.headers.get('content-type')).toContain('text/csv');
    expect(csv.headers.get('content-disposition')).toContain('attachment');
  });
});

describe('flujo del asesor', () => {
  it('lista lecciones, obtiene preguntas sin respuestas, envía un intento y ve solo su progreso', async () => {
    const lessons = await (await call('/api/quiz/lessons?lang=en', 'ana')).json();
    expect(lessons.lessons).toHaveLength(11);

    const lessonRes = await call('/api/quiz/lessons/ct?lang=en', 'ana');
    const lesson = await lessonRes.json();
    expect(JSON.stringify(lesson)).not.toMatch(/correct|explanation/);

    const pool = new Map(buildModalityPool(kb, 'ct').map((q) => [q.id, q]));
    const answers = lesson.questions.map((q: { id: string }) => {
      const full = pool.get(q.id)!;
      return full.type === 'order' ? { questionId: q.id, order: full.correctOrder } : { questionId: q.id, selectedOptionId: full.correctOptionId };
    });

    const submit = await call('/api/quiz/attempts?lang=en', 'ana', { method: 'POST', body: JSON.stringify({ lessonId: 'ct', durationSeconds: 90, answers }) });
    expect(submit.status).toBe(201);
    expect((await submit.json()).xpEarned).toBeGreaterThan(0);

    expect((await (await call('/api/quiz/progress/me', 'ana')).json()).attempts).toBe(1);
    expect((await (await call('/api/quiz/progress/me', 'luis')).json()).attempts).toBe(0);
  });

  it('devuelve 404 para una lección inexistente y 400 para un intento inválido', async () => {
    expect((await call('/api/quiz/lessons/nope', 'ana')).status).toBe(404);
    const bad = await call('/api/quiz/attempts', 'ana', { method: 'POST', body: JSON.stringify({ lessonId: 'ct', durationSeconds: 5, answers: 'x' }) });
    expect(bad.status).toBe(400);
  });

  it('el supervisor recibe 400 con filtros inválidos', async () => {
    expect((await call('/api/quiz/progress/team?modality=zzz', 'paula')).status).toBe(400);
  });
});
