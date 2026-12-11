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

    getLesson(lessonId: string, user: QuizUser, langInput?: unknown, seedInput?: unknown) {
      const kb = deps.loadKb();
      const modality = modalityOf(kb, lessonId);
      if (!modality) throw new QuizError(404, 'Lección no encontrada.');

      const seed = typeof seedInput === 'string' && SEED_RE.test(seedInput) ? seedInput : `${user.id}:${toBogotaDate(now())}`;
      const tr = makeTranslator(parseLang(langInput));
      const buyers = modality.typical_buyers;
      const questions: LessonQuestion[] = selectLessonQuestions(buildModalityPool(kb, lessonId), `${lessonId}:${seed}`).map((q) => ({
        ...toPublicQuestion(q, tr),
        buyerType: buyers.length ? tr(buyers[parseInt(shortHash(q.id), 16) % buyers.length]) : '',
      }));

      return {
        lesson: { id: modality.id, name: modality.name, fullName: tr(modality.full_name), tagline: tr(modality.tagline), accent: modality.accent },
        questions,
      };
    },

    async submitAttempt(user: QuizUser, body: unknown, langInput?: unknown): Promise<AttemptResult> {
      const input = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
      const kb = deps.loadKb();

      const lessonId = typeof input.lessonId === 'string' ? input.lessonId : '';
      const modality = modalityOf(kb, lessonId);
      if (!modality) throw new QuizError(400, 'Lección inválida.');

      const duration = input.durationSeconds;
      if (typeof duration !== 'number' || !Number.isInteger(duration) || duration < 0 || duration > MAX_DURATION_SECONDS) {
        throw new QuizError(400, 'Duración inválida.');
      }

      const submitted = input.answers;
      if (!Array.isArray(submitted) || submitted.length < 1 || submitted.length > LESSON_SIZE) {
        throw new QuizError(400, `Debes enviar entre 1 y ${LESSON_SIZE} respuestas.`);
      }

      const pool = new Map<string, QuizQuestion>(buildModalityPool(kb, lessonId).map((q) => [q.id, q]));
      const seen = new Set<string>();
      const tr = makeTranslator(parseLang(langInput));
      const graded: GradedAnswer[] = [];

      for (const raw of submitted) {
        const answer = (typeof raw === 'object' && raw !== null ? raw : {}) as SubmittedAnswer;
        const question = typeof answer.questionId === 'string' ? pool.get(answer.questionId) : undefined;
        if (!question) throw new QuizError(400, 'Hay una pregunta que no pertenece a la lección.');
        if (seen.has(question.id)) throw new QuizError(400, 'Hay preguntas repetidas.');
        seen.add(question.id);

        const check = validateAnswerShape(question, answer);
        if ('error' in check) throw new QuizError(400, check.error);

        const result = gradeAnswer(question, answer);
        result.explanation = question.type === 'order'
          ? question.steps.map((s, i) => `${i + 1}. ${tr(s.text)}: ${tr(s.detail)}`).join(' ')
          : tr(question.explanation);
        graded.push(result);
      }

      const score = graded.filter((g) => g.correct).length;
      const total = graded.length;
      const createdAt = now();
      const today = toBogotaDate(createdAt);

      const previous = await deps.repo.listAttempts({ userId: user.id });
      const alreadyAwardedToday = previous.some((a) => a.lessonId === lessonId && a.xpEarned > 0 && toBogotaDate(a.createdAt) === today);
      const { xp, reason } = calculateQuizXP(score, total, alreadyAwardedToday);

      const attempt: QuizAttempt = { id: newId(), userId: user.id, lessonId, modality: modality.id, score, total, durationSeconds: duration, xpEarned: xp, createdAt };
      const rows: QuizAnswerRow[] = graded.map((g) => ({ attemptId: attempt.id, questionId: g.questionId, selected: g.selected, correct: g.correct }));
      await deps.repo.saveAttempt(attempt, rows);

      const calls = (await deps.callActivity()).filter((c) => c.userId === user.id);
      const stats = userStats([...previous, attempt], calls);

      return { attemptId: attempt.id, score, total, accuracy: percent(score, total), xpEarned: xp, xpReason: reason, ...stats, results: graded, ranking: await buildRanking(user.id) };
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
