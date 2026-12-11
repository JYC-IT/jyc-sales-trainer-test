import { describe, expect, it } from 'vitest';
import { loadKnowledgeBase } from './knowledgeBase';
import { buildModalityPool, type QuizQuestion } from './questionBank';
import { InMemoryQuizRepository } from './quizRepository';
import { createQuizService, QuizError, type CallActivity, type QuizUser } from './quizService';

const kb = loadKnowledgeBase();
const NOW = Date.parse('2026-12-11T17:00:00Z'); // viernes, mediodía en Bogotá

const ana: QuizUser = { id: 'u1', name: 'Ana', username: 'ana', role: 'trainee' };
const luis: QuizUser = { id: 'u2', name: 'Luis', username: 'luis', role: 'trainee' };
const boss: QuizUser = { id: 'a1', name: 'Paula', username: 'paula', role: 'admin' };

function setup(calls: CallActivity[] = [], now = NOW) {
  let tick = 0;
  const repo = new InMemoryQuizRepository();
  const service = createQuizService({
    repo,
    loadKb: () => kb,
    callActivity: async () => calls,
    listUsers: async () => [ana, luis, boss],
    now: () => now,
    newId: () => `attempt-${++tick}`,
  });
  return { repo, service };
}

const correctAnswer = (q: QuizQuestion) =>
  q.type === 'order' ? { questionId: q.id, order: q.correctOrder } : { questionId: q.id, selectedOptionId: q.correctOptionId };

const wrongAnswer = (q: QuizQuestion) =>
  q.type === 'order'
    ? { questionId: q.id, order: [...q.correctOrder].reverse() }
    : { questionId: q.id, selectedOptionId: q.options.find((o) => o.id !== q.correctOptionId)!.id };

/** Respuestas para las preguntas que el servidor entregaría en la lección. */
function answersFor(service: ReturnType<typeof setup>['service'], lessonId: string, user: QuizUser, pick: (q: QuizQuestion) => object) {
  const pool = new Map(buildModalityPool(kb, lessonId).map((q) => [q.id, q]));
  return service.getLesson(lessonId, user).questions.map((q) => pick(pool.get(q.id)!));
}

describe('listLessons / getLesson', () => {
  it('lista una lección por modalidad con 5 a 8 preguntas', () => {
    const lessons = setup().service.listLessons('es');
    expect(lessons).toHaveLength(11);
    lessons.forEach((l) => {
      expect(l.questionCount).toBeGreaterThanOrEqual(5);
      expect(l.questionCount).toBeLessThanOrEqual(8);
    });
  });

  it('entrega preguntas sin respuestas correctas', () => {
    const { questions } = setup().service.getLesson('ct', ana, 'en');
    const json = JSON.stringify(questions);
    expect(questions.length).toBeGreaterThanOrEqual(5);
    expect(json).not.toMatch(/correct|explanation/);
    expect(questions.every((q) => typeof q.buyerType === 'string')).toBe(true);
  });

  it('rechaza una lección inexistente', () => {
    expect(() => setup().service.getLesson('xxx', ana)).toThrow(QuizError);
  });

  it('usa la semilla solo si es válida', () => {
    const { service } = setup();
    const a = service.getLesson('ct', ana, 'en', 'seed-1').questions.map((q) => q.id);
    const b = service.getLesson('ct', ana, 'en', 'seed-1').questions.map((q) => q.id);
    const bad = service.getLesson('ct', ana, 'en', '../etc').questions.map((q) => q.id);
    const dflt = service.getLesson('ct', ana, 'en').questions.map((q) => q.id);
    expect(a).toEqual(b);
    expect(bad).toEqual(dflt);
  });
});

describe('submitAttempt', () => {
  it('califica en el servidor y otorga XP con bono por lección perfecta', async () => {
    const { service, repo } = setup();
    const answers = answersFor(service, 'ct', ana, correctAnswer);
    const result = await service.submitAttempt(ana, { lessonId: 'ct', durationSeconds: 120, answers }, 'es');

    expect(result.score).toBe(answers.length);
    expect(result.accuracy).toBe(100);
    expect(result.xpEarned).toBe(answers.length * 10 + 20);
    expect(result.results.every((r) => r.correct && r.explanation.length > 0)).toBe(true);
    expect(result.streak).toBe(1);
    expect(repo.attempts).toHaveLength(1);
    expect(repo.answers).toHaveLength(answers.length);
  });

  it('no da XP al repetir la misma lección el mismo día', async () => {
    const { service } = setup();
    const answers = answersFor(service, 'ct', ana, correctAnswer);
    await service.submitAttempt(ana, { lessonId: 'ct', durationSeconds: 60, answers });
    const second = await service.submitAttempt(ana, { lessonId: 'ct', durationSeconds: 60, answers });
    expect(second.xpEarned).toBe(0);
    expect(second.xpReason).toBe('repeat');
  });

  it('cuenta respuestas incorrectas sin XP de bono', async () => {
    const { service } = setup();
    const answers = answersFor(service, 'mri', ana, wrongAnswer);
    const result = await service.submitAttempt(ana, { lessonId: 'mri', durationSeconds: 60, answers });
    expect(result.score).toBe(0);
    expect(result.xpEarned).toBe(0);
    expect(result.results.every((r) => !r.correct)).toBe(true);
  });

  it('ignora cualquier "correct" o XP enviados por el cliente', async () => {
    const { service } = setup();
    const answers = answersFor(service, 'ct', ana, wrongAnswer).map((a) => ({ ...a, correct: true }));
    const result = await service.submitAttempt(ana, { lessonId: 'ct', durationSeconds: 60, xp: 9999, score: 99, answers });
    expect(result.score).toBe(0);
    expect(result.xpEarned).toBe(0);
  });

  const valid = (service: ReturnType<typeof setup>['service']) => answersFor(service, 'ct', ana, correctAnswer);

  it.each([
    ['cuerpo vacío', () => null],
    ['lección inexistente', (a: object[]) => ({ lessonId: 'zzz', durationSeconds: 5, answers: a })],
    ['duración negativa', (a: object[]) => ({ lessonId: 'ct', durationSeconds: -1, answers: a })],
    ['duración no entera', (a: object[]) => ({ lessonId: 'ct', durationSeconds: 1.5, answers: a })],
    ['duración excesiva', (a: object[]) => ({ lessonId: 'ct', durationSeconds: 99999, answers: a })],
    ['sin respuestas', () => ({ lessonId: 'ct', durationSeconds: 5, answers: [] })],
    ['demasiadas respuestas', (a: object[]) => ({ lessonId: 'ct', durationSeconds: 5, answers: [...a, ...a, ...a] })],
    ['pregunta de otra lección', () => ({ lessonId: 'ct', durationSeconds: 5, answers: [{ questionId: 'mri.mcq-why.deadbeef', selectedOptionId: 'x' }] })],
    ['pregunta repetida', (a: object[]) => ({ lessonId: 'ct', durationSeconds: 5, answers: [a[0], a[0]] })],
    ['opción que no existe', (a: any[]) => ({ lessonId: 'ct', durationSeconds: 5, answers: [{ ...a[0], selectedOptionId: 'nope', order: undefined }] })],
    ['elemento no objeto', () => ({ lessonId: 'ct', durationSeconds: 5, answers: ['hola'] })],
  ])('rechaza con 400: %s', async (_label, build) => {
    const { service } = setup();
    const body = build(valid(service) as object[]);
    await expect(service.submitAttempt(ana, body)).rejects.toMatchObject({ status: 400 });
  });

  it('incluye el ranking semanal y marca al usuario actual', async () => {
    const calls: CallActivity[] = [{ userId: luis.id, xp: 80, at: NOW }];
    const { service } = setup(calls);
    const result = await service.submitAttempt(ana, { lessonId: 'ct', durationSeconds: 60, answers: answersFor(service, 'ct', ana, correctAnswer) });
    const names = result.ranking.map((r) => r.name);
    expect(names).toEqual(expect.arrayContaining(['Ana', 'Luis']));
    expect(names).not.toContain('Paula'); // el supervisor no compite
    expect(result.ranking.find((r) => r.isMe)?.name).toBe('Ana');
    expect(result.ranking[0].rank).toBe(1);
  });
});

describe('progreso', () => {
  it('getMyProgress solo considera los intentos del propio usuario', async () => {
    const { service } = setup();
    await service.submitAttempt(ana, { lessonId: 'ct', durationSeconds: 60, answers: answersFor(service, 'ct', ana, correctAnswer) });
    await service.submitAttempt(luis, { lessonId: 'mri', durationSeconds: 60, answers: answersFor(service, 'mri', luis, wrongAnswer) });

    const mine = await service.getMyProgress(ana);
    expect(mine.lessonsCompleted).toBe(1);
    expect(mine.attempts).toBe(1);
    expect(mine.accuracy).toBe(100);
    expect(mine.perLesson[0]).toMatchObject({ lessonId: 'ct', attempts: 1 });

    const other = await service.getMyProgress(luis);
    expect(other.accuracy).toBe(0);
  });

  it('suma al XP semanal y racha las llamadas simuladas', async () => {
    const { service } = setup([{ userId: ana.id, xp: 80, at: NOW - 24 * 3600 * 1000 }]);
    const progress = await service.getMyProgress(ana);
    expect(progress.weeklyXP).toBe(80);
    expect(progress.streak).toBe(1); // llamada de ayer (jueves) mantiene la racha
    expect(progress.league).toBe('bronce');
  });

  it('la liga sube con el XP semanal combinado', async () => {
    const { service } = setup([{ userId: ana.id, xp: 300, at: NOW }]);
    expect((await service.getMyProgress(ana)).league).toBe('plata');
  });
});

describe('getTeamProgress / CSV', () => {
  async function seeded() {
    const ctx = setup();
    await ctx.service.submitAttempt(ana, { lessonId: 'ct', durationSeconds: 60, answers: answersFor(ctx.service, 'ct', ana, correctAnswer) });
    await ctx.service.submitAttempt(luis, { lessonId: 'mri', durationSeconds: 60, answers: answersFor(ctx.service, 'mri', luis, wrongAnswer) });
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
