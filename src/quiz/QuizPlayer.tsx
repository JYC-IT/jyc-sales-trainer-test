import { AlertCircle, CheckCircle2, Loader2, X, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import ChoiceOptions from './ChoiceOptions';
import OrderOptions from './OrderOptions';
import ProspectScene from './ProspectScene';
import QuizChips from './QuizChips';
import { quizApi, type AttemptResult, type GradedAnswer, type QuizOption, type StartedLesson, type UserStats } from './quizApi';
import { useQuizText } from './useQuizText';

interface QuizPlayerProps {
  started: StartedLesson;
  stats: UserStats | null;
  onExit: () => void;
  onFinished: (result: AttemptResult) => void;
}

const PROMPT_KEY = {
  'mcq-why': 'quiz_prompt_why',
  'mcq-jargon': 'quiz_prompt_jargon',
  'deal-breaker': 'quiz_prompt_deal',
  order: 'quiz_prompt_order',
} as const;

export default function QuizPlayer({ started, stats, onExit, onFinished }: QuizPlayerProps) {
  const { text, language } = useQuizText();
  const { questions, sessionId, lesson } = started;

  const [index, setIndex] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [order, setOrder] = useState<QuizOption[]>(questions[0].options);
  const [graded, setGraded] = useState<GradedAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const continueRef = useRef<HTMLButtonElement>(null);

  const question = questions[index];
  const isLast = index === questions.length - 1;
  const answeredCount = index + (graded ? 1 : 0);

  // Nueva pregunta: reinicia el estado y lleva el foco al enunciado
  useEffect(() => {
    setSelectedId(null);
    setOrder(questions[index].options);
    setGraded(null);
    setError(null);
    headingRef.current?.focus();
  }, [index, questions]);

  // Tras comprobar, el foco pasa al botón "Continuar"
  useEffect(() => {
    if (graded) continueRef.current?.focus();
  }, [graded]);

  const handleCheck = async () => {
    if (busy || graded) return;
    if (question.type !== 'order' && !selectedId) {
      setError(text('quiz_pick_first'));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const payload = question.type === 'order'
        ? { questionId: question.id, order: order.map((o) => o.id) }
        : { questionId: question.id, selectedOptionId: selectedId as string };
      setGraded(await quizApi.answer(sessionId, payload, language));
    } catch (err) {
      setError((err as Error).message || text('quiz_error_submit'));
    } finally {
      setBusy(false);
    }
  };

  const handleContinue = async () => {
    if (busy) return;
    if (!isLast) {
      setIndex(index + 1);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onFinished(await quizApi.finish(sessionId));
    } catch (err) {
      setError((err as Error).message || text('quiz_error_submit'));
      setBusy(false);
    }
  };

  const handleExit = () => {
    if (answeredCount === 0 || window.confirm(text('quiz_exit') + '?')) onExit();
  };

  const move = (position: number, delta: -1 | 1) => {
    setOrder((current) => {
      const next = [...current];
      [next[position], next[position + delta]] = [next[position + delta], next[position]];
      return next;
    });
  };

  const correctText = graded && question.type !== 'order'
    ? question.options.find((o) => o.id === graded.correctOptionId)?.text
    : undefined;
  const correctOptionText = graded && !graded.correct ? correctText : undefined;
  // En jerga y "por qué importa" la explicación puede ser idéntica a la opción correcta: no se repite
  const showExplanation = Boolean(graded) && graded?.explanation !== correctText;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#ECEAE5]">
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-2xl mx-auto w-full px-4 sm:px-6 py-5 space-y-6">
          {/* Barra superior: salir, progreso y chips */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleExit}
              aria-label={text('quiz_exit')}
              className="w-10 h-10 shrink-0 rounded-xl border border-slate-200 bg-white text-slate-600 hover:text-slate-900 flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
            <div
              role="progressbar"
              aria-label={text('quiz_progress', { current: index + 1, total: questions.length })}
              aria-valuemin={0}
              aria-valuemax={questions.length}
              aria-valuenow={answeredCount}
              className="flex-1 h-3.5 rounded-full bg-slate-300/70 overflow-hidden"
            >
              <div className="h-full bg-amber-500 rounded-full transition-[width] duration-300" style={{ width: `${(answeredCount / questions.length) * 100}%` }} />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-sm font-semibold text-slate-600">{text('quiz_progress', { current: index + 1, total: questions.length })} · {lesson.name}</p>
            <QuizChips stats={stats} />
          </div>

          <ProspectScene question={question} modalityName={lesson.name} modalityFullName={lesson.fullName} />

          <h2 ref={headingRef} tabIndex={-1} className="text-2xl font-display font-bold text-slate-900 outline-none">
            {text(PROMPT_KEY[question.type])}
          </h2>

          {question.type === 'order' ? (
            <OrderOptions options={order} onMove={move} graded={graded} />
          ) : (
            <ChoiceOptions
              name={`q-${question.id}`}
              legend={text(PROMPT_KEY[question.type])}
              options={question.options}
              selectedId={selectedId}
              onSelect={(id) => { setSelectedId(id); setError(null); }}
              graded={graded}
            />
          )}

          {graded && (
            <section
              role="status"
              aria-live="polite"
              className={`rounded-2xl border-2 p-4 space-y-1.5 ${graded.correct ? 'bg-emerald-50 border-emerald-500' : 'bg-rose-50 border-rose-500'}`}
            >
              <p className={`flex items-center gap-2 text-lg font-bold ${graded.correct ? 'text-emerald-900' : 'text-rose-900'}`}>
                {graded.correct ? <CheckCircle2 className="w-6 h-6" aria-hidden="true" /> : <XCircle className="w-6 h-6" aria-hidden="true" />}
                <span>{graded.correct ? text('quiz_correct') : text('quiz_incorrect')}</span>
              </p>
              {correctOptionText && (
                <p className="text-sm text-slate-900"><span className="font-semibold">{text('quiz_correct_answer')}: </span>{correctOptionText}</p>
              )}
              {showExplanation && <p className="text-sm text-slate-800 leading-relaxed">{graded.explanation}</p>}
            </section>
          )}
        </div>
      </div>

      {/* Acción principal siempre a la vista, también en celular */}
      <div className="border-t border-slate-300 bg-[#F7F6F3] px-4 sm:px-6 py-4">
        <div className="max-w-2xl mx-auto space-y-3">
          {error && (
            <p role="alert" className="flex items-center gap-2 text-sm font-semibold text-rose-900 bg-rose-50 border border-rose-300 rounded-xl px-3.5 py-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </p>
          )}
          <button
            ref={continueRef}
            type="button"
            onClick={graded ? handleContinue : handleCheck}
            disabled={busy}
            className="w-full min-h-12 px-6 rounded-2xl bg-amber-500 hover:bg-amber-400 disabled:opacity-70 text-slate-950 font-bold text-base inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-wait"
          >
            {busy && <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />}
            <span>{graded ? (isLast ? text('quiz_finish') : text('quiz_continue')) : text('quiz_check')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
