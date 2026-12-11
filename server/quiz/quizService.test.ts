import { describe, expect, it } from 'vitest';
import { loadKnowledgeBase } from './knowledgeBase';
import { buildModalityPool, type QuizQuestion } from './questionBank';
import { InMemoryQuizRepository } from './quizRepository';
import { createQuizService, type CallActivity, type QuizUser } from './quizService';

const kb = loadKnowledgeBase();
const NOON = Date.parse('2026-12-11T17:00:00Z'); // viernes, mediodía en Bogotá
const HOUR = 3600 * 1000;

const ana: QuizUser = { id: 'u1', name: 'Ana', username: 'ana', role: 'trainee' };
const luis: QuizUser = { id: 'u2', name: 'Luis', username: 'luis', role: 'trainee' };
const boss: QuizUser = { id: 'a1', name: 'Paula', username: 'paula', role: 'admin' };

function setup(calls: CallActivity[] = []) {
  const clock = { t: NOON };
  let tick = 0;
  const repo = new InMemoryQuizRepository();
  const service = createQuizService({
    repo,
    loadKb: () => kb,
    callActivity: async () => calls,
    listUsers: async () => [ana, luis, boss],
    now: () => clock.t,
    newId: () => `id-${++tick}`,
  });
  return { repo, service, clock };
}
type Ctx = ReturnType<typeof setup>;

const correct = (q: QuizQuestion) =>
  q.type === 'order' ? { questionId: q.id, order: q.correctOrder } : { questionId: q.id, selectedOptionId: q.correctOptionId };

const wrong = (q: QuizQuestion) =>
  q.type === 'order'
    ? { questionId: q.id, order: [...q.correctOrder].reverse() }
    : { questionId: q.id, selectedOptionId: q.options.find((o) => o.id !== q.correctOptionId)!.id };

const poolOf = (lessonId: string) => new Map(buildModalityPool(kb, lessonId).map((q) => [q.id, q]));

/** Inicia una lección y responde todas las preguntas con la estrategia dada; no la cierra. */
function answerAll(ctx: Ctx, user: QuizUser, lessonId: string, pick: (q: QuizQuestion) => object) {
  const started = ctx.service.startLesson(lessonId, user, 'es', 'seed1');
  const pool = poolOf(lessonId);
  started.questions.forEach((pq) => ctx.service.answerQuestion(user, started.sessionId, pick(pool.get(pq.id)!), 'es'));
  return started;
}

async function play(ctx: Ctx, user: QuizUser, lessonId: string, pick: (q: QuizQuestion) => object) {
  const started = answerAll(ctx, user, lessonId, pick);
  return { started, result: await ctx.service.finishSession(user, started.sessionId) };
}

describe('listLessons', () => {
  it('lista una lección por modalidad con 5 a 8 preguntas', () => {
    const lessons = setup().service.listLessons('es');
    expect(lessons).toHaveLength(11);
    lessons.forEach((l) => {
      expect(l.questionCount).toBeGreaterThanOrEqual(5);
      expect(l.questionCount).toBeLessThanOrEqual(8);
    });
  });

  it('traduce los textos al español y deja el inglés original', () => {
    const { service } = setup();
    expect(service.listLessons('en')[0].fullName).toBe('Computed Tomography (CT Scanner)');
    expect(service.listLessons('es')[0].fullName).not.toBe('Computed Tomography (CT Scanner)');
  });
});

describe('startLesson', () => {
  it('entrega preguntas sin respuestas correctas ni explicaciones', () => {
    const { questions, sessionId } = setup().service.startLesson('ct', ana, 'en');
    const json = JSON.stringify(questions);
    expect(sessionId).toBeTruthy();
    expect(questions.length).toBeGreaterThanOrEqual(5);
    expect(json).not.toMatch(/correct|explanation/);
    expect(questions.every((q) => typeof q.buyerType === 'string')).toBe(true);
  });

  it('rechaza una lección inexistente con 404', () => {
    expect(() => setup().service.startLesson('xxx', ana)).toThrow(expect.objectContaining({ status: 404 }));
  });

  it('con una semilla válida entrega siempre las mismas preguntas', () => {
    const { service } = setup();
    const ids = (seed: string) => service.startLesson('ct', ana, 'en', seed).questions.map((q) => q.id);
    expect(ids('abc')).toEqual(ids('abc'));
    expect(ids('abc')).not.toEqual(ids('xyz'));
  });

  it('limita las sesiones abiertas por usuario (descarta las más antiguas)', async () => {
    const { service, clock } = setup();
    const first = service.startLesson('ct', ana, 'es', 's0');
    for (let i = 1; i <= 10; i++) {
      clock.t += 1000;
      service.startLesson('ct', ana, 'es', `s${i}`);
    }
    expect(() => service.answerQuestion(ana, first.sessionId, {}, 'es')).toThrow(expect.objectContaining({ status: 404 }));
  });
});

describe('answerQuestion', () => {
  it('califica en el servidor y devuelve la respuesta correcta con su explicación', () => {
    const { service } = setup();
    const started = service.startLesson('ct', ana, 'es', 's');
    const q = poolOf('ct').get(started.questions[0].id)!;
    const good = service.answerQuestion(ana, started.sessionId, correct(q), 'es');
    expect(good.correct).toBe(true);
    expect(good.explanation.length).toBeGreaterThan(0);

    const q2 = poolOf('ct').get(started.questions[1].id)!;
    const bad = service.answerQuestion(ana, started.sessionId, wrong(q2), 'es');
    expect(bad.correct).toBe(false);
    expect(bad.correctOptionId ?? bad.correctOrder).toBeTruthy();
  });

  it('bloquea la pregunta tras responder (no se puede sondear otra opción)', () => {
    const { service } = setup();
    const started = service.startLesson('ct', ana, 'es', 's');
    const q = poolOf('ct').get(started.questions[0].id)!;
    service.answerQuestion(ana, started.sessionId, wrong(q), 'es');
    expect(() => service.answerQuestion(ana, started.sessionId, correct(q), 'es')).toThrow(expect.objectContaining({ status: 409 }));
  });

  it.each([
    ['cuerpo vacío', () => null],
    ['pregunta de otra lección', () => ({ questionId: 'mri.mcq-why.deadbeef', selectedOptionId: 'x' })],
    ['sin questionId', () => ({ selectedOptionId: 'x' })],
    ['opción que no existe', (id: string) => ({ questionId: id, selectedOptionId: 'nope' })],
    ['orden sin ids válidos', (id: string) => ({ questionId: id, order: ['a', 'b'] })],
  ])('rechaza con 400: %s', (_label, build) => {
    const { service } = setup();
    const started = service.startLesson('ct', ana, 'es', 's');
    expect(() => service.answerQuestion(ana, started.sessionId, build(started.questions[0].id), 'es')).toThrow(expect.objectContaining({ status: 400 }));
  });

  it('otro usuario o una sesión inexistente reciben 404 (no se revela si existe)', () => {
    const { service } = setup();
    const started = service.startLesson('ct', ana, 'es', 's');
    const body = { questionId: started.questions[0].id, selectedOptionId: 'x' };
    expect(() => service.answerQuestion(luis, started.sessionId, body, 'es')).toThrow(expect.objectContaining({ status: 404 }));
    expect(() => service.answerQuestion(ana, 'no-existe', body, 'es')).toThrow(expect.objectContaining({ status: 404 }));
  });

  it('una sesión vencida (más de 2 horas) expira', () => {
    const { service, clock } = setup();
    const started = service.startLesson('ct', ana, 'es', 's');
    clock.t += 3 * HOUR;
    expect(() => service.answerQuestion(ana, started.sessionId, {}, 'es')).toThrow(expect.objectContaining({ status: 404 }));
  });
});

describe('finishSession', () => {
  it('exige responder todas las preguntas', async () => {
    const { service } = setup();
    const started = service.startLesson('ct', ana, 'es', 's');
    const q = poolOf('ct').get(started.questions[0].id)!;
    service.answerQuestion(ana, started.sessionId, correct(q), 'es');
    await expect(service.finishSession(ana, started.sessionId)).rejects.toMatchObject({ status: 400 });
  });

  it('otorga 10 XP por acierto más 20 de bono por lección perfecta, y suma racha de 1 día', async () => {
    const ctx = setup();
    const { started, result } = await play(ctx, ana, 'ct', correct);
    const n = started.questions.length;
    expect(result.score).toBe(n);
    expect(result.accuracy).toBe(100);
    expect(result.xpEarned).toBe(n * 10 + 20);
    expect(result.streak).toBe(1);
    expect(result.weeklyXP).toBe(n * 10 + 20);
    expect(ctx.repo.attempts).toHaveLength(1);
    expect(ctx.repo.answers).toHaveLength(n);
  });

  it('mide la duración en el servidor (no la envía el cliente)', async () => {
    const ctx = setup();
    const started = answerAll(ctx, ana, 'ct', correct);
    ctx.clock.t += 95_000;
    await ctx.service.finishSession(ana, started.sessionId);
    expect(ctx.repo.attempts[0].durationSeconds).toBe(95);
  });

  it('un intento incorrecto no da XP', async () => {
    const { result } = await play(setup(), ana, 'mri', wrong);
    expect(result.score).toBe(0);
    expect(result.xpEarned).toBe(0);
  });

  it('solo el primer intento de la lección en el día da XP, aunque haya salido mal (evita sondear)', async () => {
    const ctx = setup();
    await play(ctx, ana, 'ct', wrong);
    const second = await play(ctx, ana, 'ct', correct);
    expect(second.result.xpEarned).toBe(0);
    expect(second.result.xpReason).toBe('repeat');
  });

  it('al día siguiente (hábil) vuelve a dar XP', async () => {
    const ctx = setup();
    await play(ctx, ana, 'ct', correct);
    ctx.clock.t += 24 * HOUR; // sábado
    ctx.clock.t += 48 * HOUR; // lunes
    const next = await play(ctx, ana, 'ct', correct);
    expect(next.result.xpEarned).toBeGreaterThan(0);
  });

  it('un intento se cierra una sola vez', async () => {
    const ctx = setup();
    const started = answerAll(ctx, ana, 'ct', correct);
    await ctx.service.finishSession(ana, started.sessionId);
    await expect(ctx.service.finishSession(ana, started.sessionId)).rejects.toMatchObject({ status: 404 });
  });

  it('otro usuario no puede cerrar el intento ajeno', async () => {
    const ctx = setup();
    const started = answerAll(ctx, ana, 'ct', correct);
    await expect(ctx.service.finishSession(luis, started.sessionId)).rejects.toMatchObject({ status: 404 });
  });

  it('incluye el ranking semanal sin supervisores y marca al usuario actual', async () => {
    const ctx = setup([{ userId: luis.id, xp: 80, at: NOON }]);
    const { result } = await play(ctx, ana, 'ct', correct);
    const names = result.ranking.map((r) => r.name);
    expect(names).toEqual(expect.arrayContaining(['Ana', 'Luis']));
    expect(names).not.toContain('Paula');
    expect(result.ranking.find((r) => r.isMe)?.name).toBe('Ana');
    expect(result.ranking[0].rank).toBe(1);
  });
});

describe('progreso', () => {
  it('getMyProgress solo considera los intentos del propio usuario', async () => {
    const ctx = setup();
    await play(ctx, ana, 'ct', correct);
    await play(ctx, luis, 'mri', wrong);

    const mine = await ctx.service.getMyProgress(ana);
    expect(mine).toMatchObject({ lessonsCompleted: 1, attempts: 1, accuracy: 100 });
    expect(mine.perLesson[0]).toMatchObject({ lessonId: 'ct', attempts: 1 });
    expect((await ctx.service.getMyProgress(luis)).accuracy).toBe(0);
  });

  it('suma al XP semanal y a la racha las llamadas simuladas', async () => {
    const { service } = setup([{ userId: ana.id, xp: 80, at: NOON - 24 * HOUR }]);
    const progress = await service.getMyProgress(ana);
    expect(progress).toMatchObject({ weeklyXP: 80, streak: 1, league: 'bronce' });
  });

  it('la liga sube con el XP semanal combinado', async () => {
    const { service } = setup([{ userId: ana.id, xp: 300, at: NOON }]);
    expect((await service.getMyProgress(ana)).league).toBe('plata');
  });
});

describe('getTeamProgress / CSV', () => {
  async function seeded() {
    const ctx = setup();
    await play(ctx, ana, 'ct', correct);
    await play(ctx, luis, 'mri', wrong);
    return ctx;
  }

  it('lista solo asesores (no supervisores) con sus métricas', async () => {
    const { service } = await seeded();
    const rows = await service.getTeamProgress();
    expect(rows.map((r) => r.name).sort()).toEqual(['Ana', 'Luis']);
    expect(rows.find((r) => r.name === 'Ana')).toMatchObject({ lessonsCompleted: 1, accuracy: 100 });
  });

  it('filtra por modalidad y por rango de fechas', async () => {
    const { service } = await seeded();
    const ct = await service.getTeamProgress({ modality: 'ct' });
    expect(ct.find((r) => r.name === 'Luis')?.attempts).toBe(0);
    expect(ct.find((r) => r.name === 'Ana')?.attempts).toBe(1);

    const past = await service.getTeamProgress({ from: '2026-01-01', to: '2026-01-31' });
    expect(past.every((r) => r.attempts === 0)).toBe(true);

    const today = await service.getTeamProgress({ from: '2026-12-11', to: '2026-12-11' });
    expect(today.find((r) => r.name === 'Ana')?.attempts).toBe(1);
  });

  it.each([
    [{ modality: 'nope' }],
    [{ from: '11/12/2026' }],
    [{ to: '2026-13-45' }],
    [{ from: '2026-12-20', to: '2026-12-01' }],
  ])('rechaza filtros inválidos %j', async (filters) => {
    await expect(setup().service.getTeamProgress(filters)).rejects.toMatchObject({ status: 400 });
  });

  it('exporta CSV con encabezados, BOM y una fila por asesor', async () => {
    const { service } = await seeded();
    const csv = await service.getTeamCsv();
    const lines = csv.replace('﻿', '').trim().split('\r\n');
    expect(csv.startsWith('﻿')).toBe(true);
    expect(lines[0]).toContain('Asesor');
    expect(lines).toHaveLength(3);
  });
});
