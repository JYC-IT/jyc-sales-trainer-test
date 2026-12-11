import { Flame, Zap } from 'lucide-react';
import { getWeeklyDivision } from '../utils/gamification';
import { useQuizText } from './useQuizText';
import type { UserStats } from './quizApi';

/** Chips de racha, XP semanal y liga (misma lógica de ligas del panel actual). */
export default function QuizChips({ stats }: { stats: UserStats | null }) {
  const { days, language } = useQuizText();
  if (!stats) return null;
  const division = getWeeklyDivision(stats.weeklyXP, language);

  return (
    <ul className="flex flex-wrap items-center gap-2" aria-label={language === 'en' ? 'Your progress' : 'Tu progreso'}>
      <li className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm font-bold">
        <Flame className="w-4 h-4 text-amber-600" aria-hidden="true" />
        <span>{days(stats.streak)}</span>
      </li>
      <li className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-800 text-sm font-bold">
        <Zap className="w-4 h-4 text-amber-600" aria-hidden="true" />
        <span className="font-mono">{stats.weeklyXP} XP</span>
      </li>
      <li className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-sm font-bold ${division.color}`}>
        <span aria-hidden="true">{division.badge}</span>
        <span>{division.name}</span>
      </li>
    </ul>
  );
}
