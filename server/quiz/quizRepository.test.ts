import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Pool } from 'pg';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { InMemoryQuizRepository, JsonQuizRepository, matchesFilter, PgQuizRepository, type QuizAnswerRow, type QuizAttempt } from './quizRepository';

const attempt = (over: Partial<QuizAttempt> = {}): QuizAttempt => ({
  id: 'a1', userId: 'u1', lessonId: 'ct', modality: 'ct', score: 5, total: 8, durationSeconds: 60, xpEarned: 50, createdAt: 1000, ...over,
});
const answers = (attemptId = 'a1'): QuizAnswerRow[] => [{ attemptId, questionId: 'q1', selected: 'o_1', correct: true }];

describe('matchesFilter', () => {
  it('filtra por usuario, modalidad y rango de fechas', () => {
    const a = attempt({ createdAt: 500 });
    expect(matchesFilter(a)).toBe(true);
    expect(matchesFilter(a, { userId: 'u1' })).toBe(true);
    expect(matchesFilter(a, { userId: 'u2' })).toBe(false);
    expect(matchesFilter(a, { modality: 'mri' })).toBe(false);
    expect(matchesFilter(a, { fromMs: 501 })).toBe(false);
    expect(matchesFilter(a, { toMs: 499 })).toBe(false);
    expect(matchesFilter(a, { fromMs: 500, toMs: 500 })).toBe(true);
  });
});

describe('InMemoryQuizRepository', () => {
  it('guarda y lista con filtros', async () => {
    const repo = new InMemoryQuizRepository();
    await repo.saveAttempt(attempt(), answers());
    await repo.saveAttempt(attempt({ id: 'a2', userId: 'u2' }), answers('a2'));
    expect(await repo.listAttempts()).toHaveLength(2);
    expect(await repo.listAttempts({ userId: 'u2' })).toHaveLength(1);
  });
});

describe('JsonQuizRepository', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'quiz-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('devuelve lista vacía si el archivo aún no existe', async () => {
    expect(await new JsonQuizRepository(path.join(dir, 'none', 'quiz.json')).listAttempts()).toEqual([]);
  });

  it('persiste intentos en disco y los filtra', async () => {
    const file = path.join(dir, 'nested', 'quiz.json');
    const repo = new JsonQuizRepository(file);
    await repo.saveAttempt(attempt(), answers());
    await repo.saveAttempt(attempt({ id: 'a2', userId: 'u2', modality: 'mri' }), answers('a2'));

    const reopened = new JsonQuizRepository(file);
    expect(await reopened.listAttempts()).toHaveLength(2);
    expect(await reopened.listAttempts({ modality: 'mri' })).toHaveLength(1);
  });
});

describe('PgQuizRepository', () => {
  function fakePool() {
    const calls: { sql: string; params?: unknown[] }[] = [];
    let failOn: string | null = null;
    const client = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        calls.push({ sql, params });
        if (failOn && sql.includes(failOn)) throw new Error('boom');
        return { rows: [] };
      }),
      release: vi.fn(),
    };
    const pool = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        calls.push({ sql, params });
        if (sql.includes('SELECT')) {
          return { rows: [{ id: 'a1', user_id: 'u1', lesson_id: 'ct', modality: 'ct', score: '5', total: '8', duration: '60', xp_earned: '50', created_at: '1000' }] };
        }
        return { rows: [] };
      }),
      connect: vi.fn(async () => client),
    };
    return { pool: pool as unknown as Pool, calls, client, failOn: (s: string) => { failOn = s; } };
  }

  it('crea el esquema una sola vez y guarda el intento en una transacción', async () => {
    const { pool, calls, client } = fakePool();
    const repo = new PgQuizRepository(pool);
    await repo.saveAttempt(attempt(), answers());
    await repo.saveAttempt(attempt({ id: 'a2' }), answers('a2'));

    expect(calls.filter((c) => c.sql.includes('CREATE TABLE IF NOT EXISTS quiz_attempts'))).toHaveLength(1);
    const sqls = calls.map((c) => c.sql.trim().split(/\s+/)[0]);
    expect(sqls).toContain('BEGIN');
    expect(sqls).toContain('COMMIT');
    expect(client.release).toHaveBeenCalledTimes(2);
  });

  it('hace ROLLBACK y libera la conexión si falla', async () => {
    const { pool, calls, client, failOn } = fakePool();
    failOn('INSERT INTO quiz_answers');
    await expect(new PgQuizRepository(pool).saveAttempt(attempt(), answers())).rejects.toThrow('boom');
    expect(calls.some((c) => c.sql === 'ROLLBACK')).toBe(true);
    expect(client.release).toHaveBeenCalled();
  });

  it('lista con parámetros (sin concatenar valores) y convierte los tipos numéricos', async () => {
    const { pool, calls } = fakePool();
    const rows = await new PgQuizRepository(pool).listAttempts({ userId: 'u1', modality: 'ct', fromMs: 1, toMs: 2 });
    expect(rows[0]).toMatchObject({ userId: 'u1', score: 5, total: 8, durationSeconds: 60, xpEarned: 50, createdAt: 1000 });
    const select = calls.find((c) => c.sql.includes('SELECT'))!;
    expect(select.sql).toContain('$1');
    expect(select.sql).not.toContain("'u1'");
    expect(select.params).toEqual(['u1', 'ct', 1, 2]);
  });

  it('lista sin filtros y reintenta crear el esquema si la primera vez falló', async () => {
    const queryFn = vi.fn()
      .mockRejectedValueOnce(new Error('sin conexión'))
      .mockResolvedValue({ rows: [] });
    const repo = new PgQuizRepository({ query: queryFn } as unknown as Pool);
    await expect(repo.listAttempts()).rejects.toThrow('sin conexión');
    await expect(repo.listAttempts()).resolves.toEqual([]);
  });
});
