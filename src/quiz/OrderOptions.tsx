import { ArrowDown, ArrowUp, CheckCircle2, XCircle } from 'lucide-react';
import { useState } from 'react';
import type { GradedAnswer, QuizOption } from './quizApi';
import { useQuizText } from './useQuizText';

interface OrderOptionsProps {
  options: QuizOption[]; // en el orden actual
  onMove: (index: number, delta: -1 | 1) => void;
  graded: GradedAnswer | null;
}

/** Ordenar pasos con botones subir/bajar (operable con teclado y lector de pantalla). */
export default function OrderOptions({ options, onMove, graded }: OrderOptionsProps) {
  const { text } = useQuizText();
  const [announcement, setAnnouncement] = useState('');
  const locked = graded !== null;

  const move = (index: number, delta: -1 | 1) => {
    onMove(index, delta);
    setAnnouncement(`${options[index].text}: ${index + delta + 1}/${options.length}`);
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">{text('quiz_order_hint')}</p>
      <ol className="space-y-3">
        {options.map((option, index) => {
          const isRight = locked && graded.correctOrder?.[index] === option.id;
          const isWrong = locked && !isRight;
          const tone = isRight ? 'border-emerald-500 bg-emerald-50' : isWrong ? 'border-rose-500 bg-rose-50' : 'border-slate-200 bg-white';

          return (
            <li key={option.id} className={`flex items-center gap-3 p-3.5 rounded-2xl border-2 ${tone}`}>
              <span aria-hidden="true" className="w-8 h-8 shrink-0 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-sm font-bold flex items-center justify-center">
                {index + 1}
              </span>
              <span className="flex-1 text-base leading-snug text-slate-900">{option.text}</span>
              {locked ? (
                <span aria-hidden="true">{isRight ? <CheckCircle2 className="w-6 h-6 text-emerald-600" /> : <XCircle className="w-6 h-6 text-rose-600" />}</span>
              ) : (
                <span className="flex gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => move(index, -1)}
                    disabled={index === 0}
                    aria-label={`${text('quiz_move_up')}: ${option.text}`}
                    className="w-10 h-10 rounded-xl border border-slate-200 bg-white text-slate-700 flex items-center justify-center disabled:opacity-40 hover:bg-slate-50 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ArrowUp className="w-5 h-5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(index, 1)}
                    disabled={index === options.length - 1}
                    aria-label={`${text('quiz_move_down')}: ${option.text}`}
                    className="w-10 h-10 rounded-xl border border-slate-200 bg-white text-slate-700 flex items-center justify-center disabled:opacity-40 hover:bg-slate-50 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ArrowDown className="w-5 h-5" aria-hidden="true" />
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
    </div>
  );
}
