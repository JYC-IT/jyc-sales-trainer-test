import { CheckCircle2, Circle, CircleDot, XCircle } from 'lucide-react';
import type { GradedAnswer, QuizOption } from './quizApi';

interface ChoiceOptionsProps {
  name: string;
  legend: string;
  options: QuizOption[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  graded: GradedAnswer | null;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

/**
 * Opción única con tarjetas grandes. Usa radios nativos (teclado con flechas y lectores de pantalla).
 * Tras comprobar, el estado se marca con color E icono (no depende solo del color).
 */
export default function ChoiceOptions({ name, legend, options, selectedId, onSelect, graded }: ChoiceOptionsProps) {
  const locked = graded !== null;

  return (
    <fieldset className="space-y-3 min-w-0" disabled={locked}>
      <legend className="sr-only">{legend}</legend>
      {options.map((option, index) => {
        const isSelected = selectedId === option.id;
        const isCorrect = locked && option.id === graded.correctOptionId;
        const isWrongPick = locked && isSelected && !isCorrect;

        const tone = isCorrect
          ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
          : isWrongPick
            ? 'border-rose-500 bg-rose-50 text-rose-950'
            : isSelected
              ? 'border-amber-500 bg-amber-50 text-slate-900'
              : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300';

        return (
          <label
            key={option.id}
            className={`flex items-start gap-3.5 p-4 rounded-2xl border-2 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-slate-900 ${locked ? 'cursor-default' : 'cursor-pointer'} ${tone}`}
          >
            <input
              type="radio"
              name={name}
              value={option.id}
              checked={isSelected}
              onChange={() => onSelect(option.id)}
              className="sr-only"
            />
            <span
              aria-hidden="true"
              className={`mt-0.5 w-8 h-8 shrink-0 rounded-lg flex items-center justify-center text-sm font-bold border ${
                isCorrect ? 'bg-emerald-600 text-white border-emerald-600' : isWrongPick ? 'bg-rose-600 text-white border-rose-600' : isSelected ? 'bg-amber-500 text-slate-950 border-amber-500' : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}
            >
              {LETTERS[index] ?? index + 1}
            </span>
            <span className="flex-1 text-base leading-snug">{option.text}</span>
            <span className="mt-0.5 shrink-0" aria-hidden="true">
              {isCorrect ? <CheckCircle2 className="w-6 h-6 text-emerald-600" /> : isWrongPick ? <XCircle className="w-6 h-6 text-rose-600" /> : isSelected ? <CircleDot className="w-6 h-6 text-amber-600" /> : <Circle className="w-6 h-6 text-slate-300" />}
            </span>
            {isCorrect && <span className="sr-only">✓</span>}
            {isWrongPick && <span className="sr-only">✗</span>}
          </label>
        );
      })}
    </fieldset>
  );
}
