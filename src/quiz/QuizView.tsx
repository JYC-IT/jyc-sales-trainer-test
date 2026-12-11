import { AlertCircle, BookOpenCheck, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import QuizChips from './QuizChips';
import QuizPlayer from './QuizPlayer';
import QuizResult from './QuizResult';
import { quizApi, type AttemptResult, type LessonSummary, type MyProgress, type StartedLesson } from './quizApi';
import { useQuizText } from './useQuizText';

interface QuizViewProps {
  /** Abre el simulador de voz con la modalidad ya elegida. */
  onPracticeCall: (modalityId: string) => void;
}

const LOAD_ERROR = '__load__'; // marcador: el texto se resuelve al renderizar (idioma actual)

type Phase =
  | { name: 'list' }
  | { name: 'loading'; lessonId: string }
  | { name: 'playing'; started: StartedLesson }
  | { name: 'result'; started: StartedLesson; result: AttemptResult };

export default function QuizView({ onPracticeCall }: QuizViewProps) {
  const { text, language } = useQuizText();
  const [lessons, setLessons] = useState<LessonSummary[] | null>(null);
  const [progress, setProgress] = useState<MyProgress | null>(null);
  const [phase, setPhase] = useState<Phase>({ name: 'list' });
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [lessonList, mine] = await Promise.all([quizApi.listLessons(language), quizApi.myProgress()]);
      setLessons(lessonList);
      setProgress(mine);
    } catch {
      setError(LOAD_ERROR);
    }
  }, [language]);

  useEffect(() => { void load(); }, [load]);

  const start = async (lessonId: string) => {
    setError(null);
    setPhase({ name: 'loading', lessonId });
    try {
      setPhase({ name: 'playing', started: await quizApi.startLesson(lessonId, language) });
    } catch (err) {
      setPhase({ name: 'list' });
      setError((err as Error).message || text('quiz_error_load'));
    }
  };

  const backToList = () => {
    setPhase({ name: 'list' });
    void load(); // refresca mejor puntaje, racha y XP
  };

  if (phase.name === 'playing') {
    return <QuizPlayer started={phase.started} stats={progress} onExit={backToList} onFinished={(result) => setPhase({ name: 'result', started: phase.started, result })} />;
  }

  if (phase.name === 'result') {
    const { started, result } = phase;
    return (
      <QuizResult
        result={result}
        lessonName={started.lesson.fullName}
        onPracticeCall={() => onPracticeCall(started.lesson.id)}
        onRetry={() => void start(started.lesson.id)}
        onBack={backToList}
      />
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-[#ECEAE5]">
      <div className="max-w-5xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
          <div>
            <h1 className="text-3xl font-display font-bold text-slate-900">{text('quiz_title')}</h1>
            <p className="text-slate-600 mt-1 max-w-prose">{text('quiz_subtitle')}</p>
          </div>
          <QuizChips stats={progress} />
        </header>

        {error && (
          <div role="alert" className="flex items-center gap-3 flex-wrap bg-rose-50 border border-rose-200 text-rose-900 rounded-2xl px-4 py-3">
            <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="flex-1 text-sm font-semibold">{error === LOAD_ERROR ? text('quiz_error_load') : error}</span>
            <button type="button" onClick={() => void load()} className="px-3 py-1.5 rounded-lg bg-white border border-rose-300 text-sm font-semibold cursor-pointer">{text('quiz_retry')}</button>
          </div>
        )}

        <section aria-labelledby="quiz-lessons-title" className="space-y-3">
          <h2 id="quiz-lessons-title" className="text-xl font-display font-bold text-slate-900">{text('quiz_lessons_heading')}</h2>

          {!lessons && !error && (
            <p className="flex items-center gap-2 text-slate-600" role="status"><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />{text('quiz_loading')}</p>
          )}

          <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {lessons?.map((lesson) => {
              const best = progress?.perLesson.find((p) => p.lessonId === lesson.id);
              const isLoading = phase.name === 'loading' && phase.lessonId === lesson.id;
              return (
                <li key={lesson.id} className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col gap-3">
                  <div className="flex items-start gap-3">
                    <span aria-hidden="true" className="w-11 h-11 shrink-0 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center">
                      <BookOpenCheck className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-lg font-display font-bold text-slate-900 leading-tight">{lesson.name}</h3>
                      <p className="text-sm text-slate-600 leading-snug">{lesson.fullName}</p>
                    </div>
                  </div>
                  <p className="text-sm text-slate-700 leading-snug line-clamp-3 flex-1">{lesson.tagline}</p>
                  <p className="text-sm text-slate-600">
                    {text('quiz_questions_n', { n: lesson.questionCount })} · {best ? text('quiz_best', { score: best.bestScore, total: best.total }) : text('quiz_not_started')}
                  </p>
                  <button
                    type="button"
                    onClick={() => void start(lesson.id)}
                    disabled={phase.name === 'loading'}
                    className="min-h-11 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-70 text-slate-950 font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-wait"
                  >
                    {isLoading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                    <span>{best ? text('quiz_continue_lesson') : text('quiz_start')}</span>
                    <span className="sr-only"> — {lesson.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
