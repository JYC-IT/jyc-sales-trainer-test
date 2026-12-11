import { randomUUID } from 'node:crypto';
import { toBogotaDate } from './colombianCalendar';
import { toCsv } from './csv';
import { makeTranslator, parseLang, type Lang } from './kbTranslator';
import type { KnowledgeBase } from './knowledgeBase';
import { buildModalityPool, LESSON_SIZE, selectLessonQuestions, shortHash, type QuizQuestion } from './questionBank';
import { gradeAnswer, toPublicQuestion, validateAnswerShape, type GradedAnswer, type PublicQuestion, type SubmittedAnswer } from './quizGrading';
import { calculateQuizXP, calculateStreak, leagueForWeeklyXP, sumWeeklyXP, type LeagueId, type XpEntry } from './quizGamification';
import type { QuizAnswerRow, QuizAttempt, QuizRepository } from './quizRepository';

const MAX_DURATION_SECONDS = 2 * 60 * 60;
const RANKING_SIZE = 10;
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_OPEN_SESSIONS = 10;

export class QuizError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

export interface QuizUser {
  id: string;
  name: string;
  username?: string;
  role: 'trainee' | 'admin';
}

export interface CallActivity {
  userId: string;
  xp: number;
  at: number;
}

export interface QuizDeps {
  repo: QuizRepository;
  loadKb: () => KnowledgeBase;
  callActivity: () => Promise<CallActivity[]>;
  listUsers: () => Promise<QuizUser[]>;
  now?: () => number;
  newId?: () => string;
}

export interface LessonSummary {
  id: string;
  name: string;
  fullName: string;
  tagline: string;
  accent: string;
  questionCount: number;
}

export interface LessonQuestion extends PublicQuestion {
  buyerType: string;
}

export interface UserStats {
  streak: number;
  activeToday: boolean;
  weeklyXP: number;
  league: LeagueId;
}

export interface MyProgress extends UserStats {
  lessonsCompleted: number;
  attempts: number;
  accuracy: number;
  lastAttemptAt: number | null;
  quizXP: number;
  perLesson: { lessonId: string; attempts: number; bestScore: number; total: number }[];
}

export interface TeamFilters {
  modality?: string;
  from?: string; // YYYY-MM-DD (Bogotá)
  to?: string;
}

export interface TeamRow extends UserStats {
  userId: string;
  name: string;
  username: string;
  lessonsCompleted: number;
  attempts: number;
  accuracy: number;
  lastAttemptAt: number | null;
  quizXP: number;
}

export interface RankingEntry {
  rank: number;
  name: string;
  weeklyXP: number;
  league: LeagueId;
  isMe: boolean;
}

export interface AttemptResult extends UserStats {
  attemptId: string;
  score: number;
  total: number;
  accuracy: number;
  xpEarned: number;
  xpReason: 'ok' | 'invalid' | 'repeat';
  results: GradedAnswer[];
  ranking: RankingEntry[];
}

const percent = (score: number, total: number) => (total > 0 ? Math.round((score / total) * 100) : 0);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SEED_RE = /^[A-Za-z0-9_-]{1,40}$/;

function dayStartMs(date: string): number {
  return Date.parse(`${date}T00:00:00-05:00`);
}

function parseDateFilter(value: string | undefined, label: string): string | undefined {
  if (value === undefined || value === '') return undefined;
  if (!DATE_RE.test(value) || Number.isNaN(dayStartMs(value))) throw new QuizError(400, `Fecha inválida en "${label}" (usa AAAA-MM-DD).`);
  return value;
}

export function createQuizService(deps: QuizDeps) {
  const now = deps.now ?? Date.now;
  const newId = deps.newId ?? randomUUID;

  const modalityOf = (kb: KnowledgeBase, lessonId: string) => kb.modalities.find((m) => m.id === lessonId);

  function userStats(attempts: QuizAttempt[], calls: CallActivity[]): UserStats {
    const xpEntries: XpEntry[] = [
      ...attempts.map((a) => ({ xp: a.xpEarned, at: a.createdAt })),
      ...calls.map((c) => ({ xp: c.xp, at: c.at })),
    ];
    const { streak, activeToday } = calculateStreak([...attempts.map((a) => a.createdAt), ...calls.map((c) => c.at)], now());
    const weeklyXP = sumWeeklyXP(xpEntries, now());
    return { streak, activeToday, weeklyXP, league: leagueForWeeklyXP(weeklyXP) };
  }

  function summarize(attempts: QuizAttempt[]) {
    const score = attempts.reduce((s, a) => s + a.score, 0);
    const total = attempts.reduce((s, a) => s + a.total, 0);
    return {
      lessonsCompleted: new Set(attempts.map((a) => a.lessonId)).size,
      attempts: attempts.length,
      accuracy: percent(score, total),
      lastAttemptAt: attempts.length ? Math.max(...attempts.map((a) => a.createdAt)) : null,
      quizXP: attempts.reduce((s, a) => s + a.xpEarned, 0),
    };
  }

  interface Session {
    id: string;
    userId: string;
    lessonId: string;
    startedAt: number;
    questions: QuizQuestion[];
    graded: Map<string, GradedAnswer>;
  }
  const sessions = new Map<string, Session>();

  /** Descarta sesiones vencidas y limita las abiertas por usuario (las más antiguas primero). */
  function pruneSessions(userId: string) {
    const cutoff = now() - SESSION_TTL_MS;
    for (const [id, s] of sessions) if (s.startedAt < cutoff) sessions.delete(id);
    const own = [...sessions.values()].filter((s) => s.userId === userId).sort((a, b) => a.startedAt - b.startedAt);
    own.slice(0, Math.max(0, own.length - (MAX_OPEN_SESSIONS - 1))).forEach((s) => sessions.delete(s.id));
  }

  /** Devuelve la sesión solo si es del usuario; si no, 404 (no revela si existe). */
  function ownedSession(user: QuizUser, sessionId: string): Session {
    const session = sessions.get(sessionId);
    if (!session || session.userId !== user.id || session.startedAt < now() - SESSION_TTL_MS) {
      throw new QuizError(404, 'El intento no existe o expiró. Empieza la lección de nuevo.');
    }
    return session;
  }

  async function recordAttempt(user: QuizUser, lessonId: string, graded: GradedAnswer[], durationSeconds: number): Promise<AttemptResult> {
    const score = graded.filter((g) => g.correct).length;
    const total = graded.length;
    const createdAt = now();
    const today = toBogotaDate(createdAt);

    const previous = await deps.repo.listAttempts({ userId: user.id });
    // Solo el primer intento de cada lección por día otorga XP (evita sondear respuestas y repetir)
    const alreadyAttemptedToday = previous.some((a) => a.lessonId === lessonId && toBogotaDate(a.createdAt) === today);
    const { xp, reason } = calculateQuizXP(score, total, alreadyAttemptedToday);

    const attempt: QuizAttempt = { id: newId(), userId: user.id, lessonId, modality: lessonId, score, total, durationSeconds, xpEarned: xp, createdAt };
    const rows: QuizAnswerRow[] = graded.map((g) => ({ attemptId: attempt.id, questionId: g.questionId, selected: g.selected, correct: g.correct }));
    await deps.repo.saveAttempt(attempt, rows);

    const calls = (await deps.callActivity()).filter((c) => c.userId === user.id);
    const stats = userStats([...previous, attempt], calls);
    return { attemptId: attempt.id, score, total, accuracy: percent(score, total), xpEarned: xp, xpReason: reason, ...stats, results: graded, ranking: await buildRanking(user.id) };
  }

  async function buildRanking(currentUserId: string): Promise<RankingEntry[]> {
    const [users, attempts, calls] = await Promise.all([deps.listUsers(), deps.repo.listAttempts(), deps.callActivity()]);
    const rows = users
      .filter((u) => u.role === 'trainee')
      .map((u) => {
        const stats = userStats(attempts.filter((a) => a.userId === u.id), calls.filter((c) => c.userId === u.id));
        return { id: u.id, name: u.name, weeklyXP: stats.weeklyXP, league: stats.league };
      })
      .sort((a, b) => b.weeklyXP - a.weeklyXP || a.name.localeCompare(b.name));

    return rows
      .map((r, index) => ({ rank: index + 1, name: r.name, weeklyXP: r.weeklyXP, league: r.league, isMe: r.id === currentUserId }))
      .filter((r, index) => index < RANKING_SIZE || r.isMe);
  }

  return {
    listLessons(langInput?: unknown): LessonSummary[] {
      const kb = deps.loadKb();
      const tr = makeTranslator(parseLang(langInput));
      return kb.modalities.map((m) => ({
        id: m.id,
        name: m.name,
        fullName: tr(m.full_name),
        tagline: tr(m.tagline),
        accent: m.accent,
        questionCount: Math.min(LESSON_SIZE, buildModalityPool(kb, m.id).length),
      }));
    },

    /**
     * Inicia un intento: el servidor elige las preguntas, guarda la sesión y entrega las preguntas
     * SIN respuestas. Cada pregunta se responde una sola vez y el servidor mide la duración.
     */
    startLesson(lessonId: string, user: QuizUser, langInput?: unknown, seedInput?: unknown) {
      const kb = deps.loadKb();
      const modality = modalityOf(kb, lessonId);
      if (!modality) throw new QuizError(404, 'Lección no encontrada.');

      const seed = typeof seedInput === 'string' && SEED_RE.test(seedInput) ? seedInput : `${user.id}:${toBogotaDate(now())}:${newId()}`;
      const tr = makeTranslator(parseLang(langInput));
      const buyers = modality.typical_buyers;
      const selected = selectLessonQuestions(buildModalityPool(kb, lessonId), `${lessonId}:${seed}`);
      const questions: LessonQuestion[] = selected.map((q) => ({
        ...toPublicQuestion(q, tr),
        buyerType: buyers.length ? tr(buyers[parseInt(shortHash(q.id), 16) % buyers.length]) : '',
      }));

      pruneSessions(user.id);
      const sessionId = newId();
      sessions.set(sessionId, { id: sessionId, userId: user.id, lessonId, startedAt: now(), questions: selected, graded: new Map() });

      return {
        sessionId,
        lesson: { id: modality.id, name: modality.name, fullName: tr(modality.full_name), tagline: tr(modality.tagline), accent: modality.accent },
        questions,
      };
    },

    /** Responde y califica UNA pregunta de la sesión (queda bloqueada: no se puede volver a intentar). */
    answerQuestion(user: QuizUser, sessionId: string, body: unknown, langInput?: unknown): GradedAnswer {
      const session = ownedSession(user, sessionId);
      const answer = (typeof body === 'object' && body !== null ? body : {}) as SubmittedAnswer;
      const question = typeof answer.questionId === 'string' ? session.questions.find((q) => q.id === answer.questionId) : undefined;
      if (!question) throw new QuizError(400, 'La pregunta no pertenece a este intento.');
      if (session.graded.has(question.id)) throw new QuizError(409, 'Esta pregunta ya fue respondida.');

      const check = validateAnswerShape(question, answer);
      if ('error' in check) throw new QuizError(400, check.error);

      const tr = makeTranslator(parseLang(langInput));
      const result = gradeAnswer(question, answer);
      result.explanation = question.type === 'order'
        ? question.steps.map((s, i) => `${i + 1}. ${tr(s.text)}: ${tr(s.detail)}`).join(' ')
        : tr(question.explanation);
      session.graded.set(question.id, result);
      return result;
    },

    /** Cierra el intento: exige todas las preguntas respondidas, calcula XP/racha/liga y guarda. */
    async finishSession(user: QuizUser, sessionId: string): Promise<AttemptResult> {
      const session = ownedSession(user, sessionId);
      const pending = session.questions.filter((q) => !session.graded.has(q.id)).length;
      if (pending > 0) throw new QuizError(400, `Faltan ${pending} preguntas por responder.`);

      const kb = deps.loadKb();
      const modality = modalityOf(kb, session.lessonId);
      if (!modality) throw new QuizError(400, 'Lección inválida.');

      sessions.delete(sessionId); // un intento se cierra una sola vez
      const graded = session.questions.map((q) => session.graded.get(q.id) as GradedAnswer);
      const durationSeconds = Math.min(MAX_DURATION_SECONDS, Math.max(0, Math.round((now() - session.startedAt) / 1000)));
      return recordAttempt(user, modality.id, graded, durationSeconds);
    },

    async getMyProgress(user: QuizUser): Promise<MyProgress> {
      const attempts = await deps.repo.listAttempts({ userId: user.id });
      const calls = (await deps.callActivity()).filter((c) => c.userId === user.id);

      const perLesson = [...new Set(attempts.map((a) => a.lessonId))].map((lessonId) => {
        const own = attempts.filter((a) => a.lessonId === lessonId);
        const best = own.reduce((b, a) => (a.score / a.total > b.score / b.total ? a : b));
        return { lessonId, attempts: own.length, bestScore: best.score, total: best.total };
      });

      return { ...summarize(attempts), ...userStats(attempts, calls), perLesson };
    },

    async getRanking(user: QuizUser): Promise<RankingEntry[]> {
      return buildRanking(user.id);
    },

    /** Solo supervisores (el control de rol vive en la ruta). Filtros validados aquí. */
    async getTeamProgress(filters: TeamFilters = {}): Promise<TeamRow[]> {
      const kb = deps.loadKb();
      const modality = filters.modality?.trim() || undefined;
      if (modality && !modalityOf(kb, modality)) throw new QuizError(400, 'Modalidad inválida.');
      const from = parseDateFilter(filters.from, 'from');
      const to = parseDateFilter(filters.to, 'to');
      const fromMs = from ? dayStartMs(from) : undefined;
      const toMs = to ? dayStartMs(to) + 24 * 60 * 60 * 1000 - 1 : undefined;
      if (fromMs !== undefined && toMs !== undefined && fromMs > toMs) throw new QuizError(400, 'El rango de fechas es inválido.');

      const [users, allAttempts, calls] = await Promise.all([deps.listUsers(), deps.repo.listAttempts(), deps.callActivity()]);

      return users
        .filter((u) => u.role === 'trainee')
        .map((u) => {
          const own = allAttempts.filter((a) => a.userId === u.id);
          const filtered = own.filter((a) => (!modality || a.modality === modality) && (fromMs === undefined || a.createdAt >= fromMs) && (toMs === undefined || a.createdAt <= toMs));
          return {
            userId: u.id,
            name: u.name,
            username: u.username ?? '',
            ...summarize(filtered),
            ...userStats(own, calls.filter((c) => c.userId === u.id)),
          };
        })
        .sort((a, b) => b.weeklyXP - a.weeklyXP || a.name.localeCompare(b.name));
    },

    async getTeamCsv(filters: TeamFilters = {}): Promise<string> {
      const rows = await this.getTeamProgress(filters);
      return toCsv(
        ['Asesor', 'Usuario', 'Lecciones completadas', 'Intentos', 'Precisión %', 'Último intento', 'Racha (días hábiles)', 'XP quiz', 'XP semanal', 'Liga'],
        rows.map((r) => [r.name, r.username, r.lessonsCompleted, r.attempts, r.accuracy, r.lastAttemptAt ? new Date(r.lastAttemptAt).toISOString() : '', r.streak, r.quizXP, r.weeklyXP, r.league])
      );
    },
  };
}

export type QuizService = ReturnType<typeof createQuizService>;
export type { Lang };
