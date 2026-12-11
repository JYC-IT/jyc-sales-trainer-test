import { AlertCircle, Download, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { getWeeklyDivision } from '../utils/gamification';
import { quizApi, type LessonSummary, type TeamFilters, type TeamRow } from './quizApi';
import { useQuizText } from './useQuizText';

/** Vista de supervisores: avance del Study Quiz por asesor, con filtros y exportación a CSV. */
export default function QuizTeamProgress() {
  const { text, days, language } = useQuizText();
  const [lessons, setLessons] = useState<LessonSummary[]>([]);
  const [rows, setRows] = useState<TeamRow[] | null>(null);
  const [modality, setModality] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const filters: TeamFilters = { modality: modality || undefined, from: from || undefined, to: to || undefined };

  const load = useCallback(async () => {
    setError(null);
    try {
      setRows(await quizApi.teamProgress({ modality: modality || undefined, from: from || undefined, to: to || undefined }));
    } catch (err) {
      setRows(null);
      setError((err as Error).message);
    }
  }, [modality, from, to]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { quizApi.listLessons(language).then(setLessons).catch(() => setLessons([])); }, [language]);

  const exportCsv = async () => {
    setExporting(true);
    setError(null);
    try {
      await quizApi.downloadTeamCsv(filters);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const formatDate = (timestamp: number | null) =>
    timestamp === null
      ? text('quiz_admin_never')
      : new Date(timestamp).toLocaleString(language === 'en' ? 'en-US' : 'es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' });

  const field = 'min-h-10 px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-sm';

  return (
    <section aria-labelledby="quiz-team-title" className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
      <header className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div>
          <h2 id="quiz-team-title" className="text-xl font-display font-bold text-slate-900">{text('quiz_admin_title')}</h2>
          <p className="text-sm text-slate-600">{text('quiz_admin_sub')}</p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            {text('quiz_admin_modality')}
            <select value={modality} onChange={(e) => setModality(e.target.value)} className={field}>
              <option value="">{text('quiz_admin_all')}</option>
              {lessons.map((lesson) => <option key={lesson.id} value={lesson.id}>{lesson.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            {text('quiz_admin_from')}
            <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={field} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            {text('quiz_admin_to')}
            <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={field} />
          </label>
          <button
            type="button"
            onClick={exportCsv}
            disabled={exporting}
            className="min-h-10 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-70 text-slate-950 font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
          >
            {exporting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />}
            {text('quiz_admin_export')}
          </button>
        </div>
      </header>

      {error && (
        <p role="alert" className="flex items-center gap-2 text-sm font-semibold text-rose-900 bg-rose-50 border border-rose-300 rounded-xl px-3.5 py-2.5">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}

      {!rows && !error && <p role="status" className="flex items-center gap-2 text-slate-600"><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />{text('quiz_loading')}</p>}
      {rows && rows.length === 0 && <p className="text-slate-600">{text('quiz_admin_empty')}</p>}

      {rows && rows.length > 0 && (
        <div className="overflow-x-auto -mx-1">
          <table className="w-full min-w-[720px] text-sm text-left">
            <caption className="sr-only">{text('quiz_admin_title')}</caption>
            <thead>
              <tr className="border-b border-slate-200 text-slate-600">
                <th scope="col" className="py-2 px-2 font-semibold">{text('quiz_admin_col_rep')}</th>
                <th scope="col" className="py-2 px-2 font-semibold text-right">{text('quiz_admin_col_lessons')}</th>
                <th scope="col" className="py-2 px-2 font-semibold text-right">{text('quiz_admin_col_accuracy')}</th>
                <th scope="col" className="py-2 px-2 font-semibold">{text('quiz_admin_col_last')}</th>
                <th scope="col" className="py-2 px-2 font-semibold">{text('quiz_admin_col_streak')}</th>
                <th scope="col" className="py-2 px-2 font-semibold text-right">{text('quiz_admin_col_xp')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => {
                const division = getWeeklyDivision(row.weeklyXP, language);
                return (
                  <tr key={row.userId}>
                    <th scope="row" className="py-2.5 px-2 font-semibold text-slate-900">
                      {row.name}
                      <span className="block text-xs font-normal text-slate-500">@{row.username}</span>
                    </th>
                    <td className="py-2.5 px-2 text-right font-mono">{row.lessonsCompleted}</td>
                    <td className="py-2.5 px-2 text-right font-mono">{row.attempts > 0 ? `${row.accuracy}%` : '—'}</td>
                    <td className="py-2.5 px-2 text-slate-700">{formatDate(row.lastAttemptAt)}</td>
                    <td className="py-2.5 px-2 text-slate-800">{days(row.streak)}</td>
                    <td className="py-2.5 px-2 text-right font-mono">
                      {row.weeklyXP} XP <span aria-hidden="true">{division.badge}</span>
                      <span className="sr-only"> {division.name}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
