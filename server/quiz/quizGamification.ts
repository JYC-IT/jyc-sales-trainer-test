import { getWeeklyDivision } from '../../src/utils/gamification';
import { isBusinessDay, previousBusinessDay, startOfWeekDate, toBogotaDate } from './colombianCalendar';

/** Puntos por respuesta correcta en el Study Quiz. */
export const QUIZ_XP_PER_CORRECT = 10;
/** Bono por lección perfecta (todas correctas). */
export const QUIZ_PERFECT_BONUS = 20;

export interface QuizXpResult {
  xp: number;
  reason: 'ok' | 'invalid' | 'repeat';
}

/**
 * XP de un intento de quiz. Se calcula SIEMPRE en el servidor.
 * Anti-abuso: solo el primer intento de cada lección por día (hora de Bogotá) otorga XP.
 */
export function calculateQuizXP(score: number, total: number, alreadyAwardedToday: boolean): QuizXpResult {
  const valid = Number.isInteger(score) && Number.isInteger(total) && total > 0 && score >= 0 && score <= total;
  if (!valid) return { xp: 0, reason: 'invalid' };
  if (alreadyAwardedToday) return { xp: 0, reason: 'repeat' };
  const bonus = score === total ? QUIZ_PERFECT_BONUS : 0;
  return { xp: score * QUIZ_XP_PER_CORRECT + bonus, reason: 'ok' };
}

export interface StreakResult {
  streak: number;
  activeToday: boolean;
}

/**
 * Racha en días hábiles colombianos (se saltan fines de semana y festivos: ni suman ni rompen).
 * La racha sigue viva si hoy aún no hay actividad pero el día hábil anterior sí la tuvo.
 */
export function calculateStreak(activityTimestampsMs: number[], nowMs: number): StreakResult {
  const activeDays = new Set(activityTimestampsMs.map(toBogotaDate));
  const today = toBogotaDate(nowMs);
  const activeToday = activeDays.has(today);

  let cursor: string;
  if (isBusinessDay(today)) {
    cursor = activeToday ? today : previousBusinessDay(today);
  } else {
    cursor = previousBusinessDay(today);
  }

  let streak = 0;
  while (activeDays.has(cursor)) {
    streak += 1;
    cursor = previousBusinessDay(cursor);
  }
  return { streak, activeToday };
}

export interface XpEntry {
  xp: number;
  at: number; // timestamp en ms
}

/** XP acumulado en la semana en curso (lunes 00:00 a domingo, hora de Bogotá). */
export function sumWeeklyXP(entries: XpEntry[], nowMs: number): number {
  const weekStart = startOfWeekDate(toBogotaDate(nowMs));
  return entries
    .filter((entry) => toBogotaDate(entry.at) >= weekStart)
    .reduce((sum, entry) => sum + entry.xp, 0);
}

export type LeagueId = 'bronce' | 'plata' | 'oro';

/** Liga según XP semanal: reutiliza los umbrales ya definidos en el panel (getWeeklyDivision). */
export function leagueForWeeklyXP(weeklyXP: number): LeagueId {
  return getWeeklyDivision(weeklyXP, 'es').id;
}
