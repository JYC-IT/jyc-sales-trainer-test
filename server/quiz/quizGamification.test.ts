import { describe, expect, it } from 'vitest';
import {
  calculateQuizXP,
  calculateStreak,
  leagueForWeeklyXP,
  sumWeeklyXP,
  QUIZ_PERFECT_BONUS,
  QUIZ_XP_PER_CORRECT,
} from './quizGamification';

// Helper: mediodía de Bogotá (17:00 UTC) para una fecha dada
const at = (date: string) => Date.parse(`${date}T17:00:00Z`);

describe('calculateQuizXP', () => {
  it('otorga 10 XP por respuesta correcta', () => {
    expect(calculateQuizXP(3, 6, false)).toEqual({ xp: 3 * QUIZ_XP_PER_CORRECT, reason: 'ok' });
  });

  it('suma el bono por lección perfecta', () => {
    expect(calculateQuizXP(5, 5, false).xp).toBe(5 * QUIZ_XP_PER_CORRECT + QUIZ_PERFECT_BONUS);
  });

  it('no da XP por repetir la misma lección el mismo día', () => {
    expect(calculateQuizXP(5, 5, true)).toEqual({ xp: 0, reason: 'repeat' });
  });

  it.each([
    [-1, 5], [6, 5], [1.5, 5], [2, 0], [2, -3], [Number.NaN, 5],
  ])('rechaza datos inválidos (%s de %s)', (score, total) => {
    expect(calculateQuizXP(score, total, false)).toEqual({ xp: 0, reason: 'invalid' });
  });

  it('cero aciertos válidos otorgan 0 XP con razón ok', () => {
    expect(calculateQuizXP(0, 5, false)).toEqual({ xp: 0, reason: 'ok' });
  });
});

describe('calculateStreak', () => {
  it('es 0 sin actividad', () => {
    expect(calculateStreak([], at('2026-12-11'))).toEqual({ streak: 0, activeToday: false });
  });

  it('cuenta días hábiles consecutivos incluyendo hoy', () => {
    const activity = [at('2026-12-09'), at('2026-12-10'), at('2026-12-11')];
    expect(calculateStreak(activity, at('2026-12-11'))).toEqual({ streak: 3, activeToday: true });
  });

  it('mantiene la racha viva si hoy aún no hay actividad', () => {
    const activity = [at('2026-12-09'), at('2026-12-10')];
    expect(calculateStreak(activity, at('2026-12-11'))).toEqual({ streak: 2, activeToday: false });
  });

  it('se rompe si falta un día hábil', () => {
    const activity = [at('2026-12-09'), at('2026-12-11')];
    expect(calculateStreak(activity, at('2026-12-11')).streak).toBe(1);
  });

  it('el fin de semana no rompe la racha (viernes -> lunes)', () => {
    const activity = [at('2026-12-10'), at('2026-12-11'), at('2026-12-14')];
    expect(calculateStreak(activity, at('2026-12-14')).streak).toBe(3);
  });

  it('un festivo no rompe la racha (lunes 7 -> miércoles 9, martes 8 festivo)', () => {
    const activity = [at('2026-12-04'), at('2026-12-07'), at('2026-12-09')];
    expect(calculateStreak(activity, at('2026-12-09')).streak).toBe(3);
  });

  it('en fin de semana conserva la racha del viernes', () => {
    const activity = [at('2026-12-10'), at('2026-12-11')];
    expect(calculateStreak(activity, at('2026-12-13')).streak).toBe(2);
  });

  it('actividad en fin de semana no suma a la racha', () => {
    const activity = [at('2026-12-11'), at('2026-12-12')];
    expect(calculateStreak(activity, at('2026-12-14')).streak).toBe(1);
  });

  it('usa la fecha de Bogotá, no la UTC', () => {
    // 2026-12-12 02:00 UTC sigue siendo viernes 11 en Bogotá
    const lateFridayNight = Date.UTC(2026, 11, 12, 2, 0, 0);
    expect(calculateStreak([lateFridayNight], at('2026-12-11')).activeToday).toBe(true);
  });
});

describe('sumWeeklyXP', () => {
  it('suma solo el XP de la semana en curso (desde el lunes)', () => {
    const entries = [
      { xp: 50, at: at('2026-12-04') }, // semana anterior
      { xp: 30, at: at('2026-12-07') }, // lunes
      { xp: 20, at: at('2026-12-11') },
    ];
    expect(sumWeeklyXP(entries, at('2026-12-11'))).toBe(50);
  });

  it('devuelve 0 sin entradas', () => {
    expect(sumWeeklyXP([], at('2026-12-11'))).toBe(0);
  });
});

describe('leagueForWeeklyXP', () => {
  it('usa los umbrales existentes: <250 bronce, 250-499 plata, 500+ oro', () => {
    expect(leagueForWeeklyXP(0)).toBe('bronce');
    expect(leagueForWeeklyXP(249)).toBe('bronce');
    expect(leagueForWeeklyXP(250)).toBe('plata');
    expect(leagueForWeeklyXP(499)).toBe('plata');
    expect(leagueForWeeklyXP(500)).toBe('oro');
  });
});
