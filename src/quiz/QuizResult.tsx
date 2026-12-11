import { Flame, PhoneCall, Target, Trophy, Zap } from 'lucide-react';
import { getWeeklyDivision } from '../utils/gamification';
import { type AttemptResult } from './quizApi';
import { useQuizText } from './useQuizText';

interface QuizResultProps {
  result: AttemptResult;
  lessonName: string;
  onPracticeCall: () => void;
  onRetry: () => void;
  onBack: () => void;
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center gap-3">
      <span aria-hidden="true" className="w-11 h-11 shrink-0 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center">{icon}</span>
      <div className="min-w-0">
        <p className="text-sm text-slate-600">{label}</p>
        <p className="text-xl font-bold text-slate-900 font-mono">{value}</p>
      </div>
    </div>
  );
}

export default function QuizResult({ result, lessonName, onPracticeCall, onRetry, onBack }: QuizResultProps) {
  const { text, days, language } = useQuizText();

  return (
    <div className="flex-1 overflow-y-auto bg-[#ECEAE5]">
      <div className="max-w-2xl mx-auto w-full px-4 sm:px-6 py-6 space-y-6">
        <header className="space-y-1">
          <h2 className="text-3xl font-display font-bold text-slate-900">{text('quiz_result_title')}</h2>
          <p className="text-slate-600">{lessonName} · {result.score}/{result.total}</p>
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Stat icon={<Zap className="w-5 h-5" />} label={text('quiz_result_xp')} value={`+${result.xpEarned}`} />
          <Stat icon={<Target className="w-5 h-5" />} label={text('quiz_result_accuracy')} value={`${result.accuracy}%`} />
          <Stat icon={<Flame className="w-5 h-5" />} label={text('quiz_result_streak')} value={days(result.streak)} />
        </div>

        {result.xpReason === 'repeat' && (
          <p role="status" className="text-sm text-slate-700 bg-white border border-slate-200 rounded-xl px-3.5 py-2.5">{text('quiz_repeat_no_xp')}</p>
        )}

        <section aria-labelledby="quiz-ranking-title" className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <h3 id="quiz-ranking-title" className="flex items-center gap-2 text-lg font-display font-bold text-slate-900">
            <Trophy className="w-5 h-5 text-amber-600" aria-hidden="true" />
            {text('quiz_result_ranking')}
          </h3>
          <ol className="divide-y divide-slate-100">
            {result.ranking.map((entry) => {
              const division = getWeeklyDivision(entry.weeklyXP, language);
              return (
                <li key={`${entry.rank}-${entry.name}`} className={`flex items-center gap-3 py-2.5 ${entry.isMe ? 'font-bold' : ''}`}>
                  <span className="w-7 text-slate-500 font-mono text-sm">#{entry.rank}</span>
                  <span className="flex-1 min-w-0 truncate text-slate-900">
                    {entry.name}
                    {entry.isMe && <span className="ml-2 text-xs font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-900">{text('quiz_you')}</span>}
                  </span>
                  <span className="text-sm" aria-hidden="true">{division.badge}</span>
                  <span className="w-20 text-right font-mono text-sm text-slate-800">{entry.weeklyXP} XP</span>
                </li>
              );
            })}
          </ol>
        </section>

        <div className="space-y-3">
          <button
            type="button"
            onClick={onPracticeCall}
            className="w-full min-h-12 px-6 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <PhoneCall className="w-5 h-5" aria-hidden="true" />
            <span>{text('quiz_practice_call')}</span>
          </button>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button type="button" onClick={onRetry} className="min-h-12 px-4 rounded-2xl bg-white border-2 border-slate-300 text-slate-900 font-semibold hover:bg-slate-50 cursor-pointer">
              {text('quiz_try_again')}
            </button>
            <button type="button" onClick={onBack} className="min-h-12 px-4 rounded-2xl bg-white border-2 border-slate-300 text-slate-900 font-semibold hover:bg-slate-50 cursor-pointer">
              {text('quiz_back_lessons')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
