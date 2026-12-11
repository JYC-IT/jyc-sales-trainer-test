import { getHistory } from '../db';
import { calculateCallXP } from '../../src/utils/gamification';
import type { CallActivity } from './quizService';

/**
 * Actividad de llamadas simuladas (XP y fecha) para sumarla al XP semanal y a la racha del quiz.
 * Reutiliza calculateCallXP del panel actual para los registros antiguos que no guardaron xpEarned.
 */
export async function getCallActivity(): Promise<CallActivity[]> {
  const history = await getHistory();
  return history
    .filter((item) => item.userId && item.timestamp)
    .map((item) => ({
      userId: item.userId,
      at: item.timestamp,
      xp: typeof item.xpEarned === 'number' ? item.xpEarned : calculateCallXP(item.score || 0, item.durationSeconds || 60).xp,
    }));
}
