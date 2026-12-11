import fs from 'node:fs';
import path from 'node:path';
import type { Pool } from 'pg';
import { getPgPool } from '../db';

export interface QuizAttempt {
  id: string;
  userId: string;
  lessonId: string;
  modality: string;
  score: number;
  total: number;
  durationSeconds: number;
  xpEarned: number;
  createdAt: number; // ms
}

export interface QuizAnswerRow {
  attemptId: string;
  questionId: string;
  selected: string;
  correct: boolean;
}

export interface AttemptFilter {
  userId?: string;
  modality?: string;
  fromMs?: number;
  toMs?: number;
}

export interface QuizRepository {
  saveAttempt(attempt: QuizAttempt, answers: QuizAnswerRow[]): Promise<void>;
  listAttempts(filter?: AttemptFilter): Promise<QuizAttempt[]>;
}

/** Aplica el filtro a una lista en memoria (usado por JSON local y pruebas). */
export function matchesFilter(attempt: QuizAttempt, filter: AttemptFilter = {}): boolean {
  return (
    (!filter.userId || attempt.userId === filter.userId) &&
    (!filter.modality || attempt.modality === filter.modality) &&
    (filter.fromMs === undefined || attempt.createdAt >= filter.fromMs) &&
    (filter.toMs === undefined || attempt.createdAt <= filter.toMs)
  );
}

/** Repositorio en memoria: pruebas. */
export class InMemoryQuizRepository implements QuizRepository {
  attempts: QuizAttempt[] = [];
  answers: QuizAnswerRow[] = [];

  async saveAttempt(attempt: QuizAttempt, answers: QuizAnswerRow[]): Promise<void> {
    this.attempts.push(attempt);
    this.answers.push(...answers);
  }

  async listAttempts(filter?: AttemptFilter): Promise<QuizAttempt[]> {
    return this.attempts.filter((a) => matchesFilter(a, filter));
  }
}

/** Repositorio JSON local (modo sin PostgreSQL). Archivo aparte para no tocar database.json. */
export class JsonQuizRepository implements QuizRepository {
  constructor(private readonly file: string = path.join(process.cwd(), 'data', 'quiz.json')) {}

  private read(): { attempts: QuizAttempt[]; answers: QuizAnswerRow[] } {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return { attempts: parsed.attempts ?? [], answers: parsed.answers ?? [] };
    } catch {
      return { attempts: [], answers: [] };
    }
  }

  async saveAttempt(attempt: QuizAttempt, answers: QuizAnswerRow[]): Promise<void> {
    const data = this.read();
    data.attempts.push(attempt);
    data.answers.push(...answers);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(data), 'utf8');
  }

  async listAttempts(filter?: AttemptFilter): Promise<QuizAttempt[]> {
    return this.read().attempts.filter((a) => matchesFilter(a, filter));
  }
}

/** Repositorio PostgreSQL. Crea sus tablas la primera vez (idempotente). */
export class PgQuizRepository implements QuizRepository {
  private ready: Promise<void> | null = null;

  constructor(private readonly pool: Pool) {}

  private ensureSchema(): Promise<void> {
    if (!this.ready) {
      this.ready = (async () => {
        await this.pool.query(`
          CREATE TABLE IF NOT EXISTS quiz_attempts (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            lesson_id TEXT NOT NULL,
            modality TEXT NOT NULL,
            score INTEGER NOT NULL,
            total INTEGER NOT NULL,
            duration INTEGER NOT NULL,
            xp_earned INTEGER NOT NULL DEFAULT 0,
            created_at BIGINT NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user ON quiz_attempts (user_id, created_at);
          CREATE TABLE IF NOT EXISTS quiz_answers (
            attempt_id TEXT NOT NULL REFERENCES quiz_attempts(id) ON DELETE CASCADE,
            question_id TEXT NOT NULL,
            selected TEXT NOT NULL,
            correct BOOLEAN NOT NULL,
            PRIMARY KEY (attempt_id, question_id)
          );
        `);
      })().catch((err) => {
        this.ready = null; // permite reintentar si falló
        throw err;
      });
    }
    return this.ready;
  }

  async saveAttempt(attempt: QuizAttempt, answers: QuizAnswerRow[]): Promise<void> {
    await this.ensureSchema();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO quiz_attempts (id, user_id, lesson_id, modality, score, total, duration, xp_earned, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [attempt.id, attempt.userId, attempt.lessonId, attempt.modality, attempt.score, attempt.total, attempt.durationSeconds, attempt.xpEarned, attempt.createdAt]
      );
      for (const a of answers) {
        await client.query(
          'INSERT INTO quiz_answers (attempt_id, question_id, selected, correct) VALUES ($1, $2, $3, $4)',
          [a.attemptId, a.questionId, a.selected, a.correct]
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async listAttempts(filter: AttemptFilter = {}): Promise<QuizAttempt[]> {
    await this.ensureSchema();
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (clause: string, value: unknown) => {
      params.push(value);
      where.push(clause.replace('?', `$${params.length}`));
    };
    if (filter.userId) add('user_id = ?', filter.userId);
    if (filter.modality) add('modality = ?', filter.modality);
    if (filter.fromMs !== undefined) add('created_at >= ?', filter.fromMs);
    if (filter.toMs !== undefined) add('created_at <= ?', filter.toMs);

    const res = await this.pool.query(
      `SELECT id, user_id, lesson_id, modality, score, total, duration, xp_earned, created_at
       FROM quiz_attempts ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at ASC`,
      params
    );
    return res.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      lessonId: r.lesson_id,
      modality: r.modality,
      score: Number(r.score),
      total: Number(r.total),
      durationSeconds: Number(r.duration),
      xpEarned: Number(r.xp_earned),
      createdAt: Number(r.created_at),
    }));
  }
}

/** Elige el repositorio según el entorno: PostgreSQL si hay conexión configurada, si no JSON local. */
export function createQuizRepository(): QuizRepository {
  const pool = getPgPool();
  return pool ? new PgQuizRepository(pool) : new JsonQuizRepository();
}
