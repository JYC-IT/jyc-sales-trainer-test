import { Building2, User } from 'lucide-react';
import type { QuizQuestionPublic } from './quizApi';
import { useQuizText } from './useQuizText';

interface ProspectSceneProps {
  question: QuizQuestionPublic;
  modalityName: string;
  modalityFullName: string;
}

function Bubble({ side, label, children }: { side: 'prospect' | 'you'; label: string; children: React.ReactNode }) {
  const isYou = side === 'you';
  return (
    <div className={`flex items-end gap-3 ${isYou ? 'flex-row-reverse' : ''}`}>
      <div aria-hidden="true" className={`w-11 h-11 shrink-0 rounded-full flex items-center justify-center ${isYou ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-100'}`}>
        {isYou ? <User className="w-5 h-5" /> : <Building2 className="w-5 h-5" />}
      </div>
      <div className={`max-w-[85%] rounded-2xl px-4 py-3 border ${isYou ? 'bg-amber-50 border-amber-200 rounded-br-md' : 'bg-white border-slate-200 rounded-bl-md'}`}>
        <p className="text-xs font-semibold text-slate-500 mb-0.5">{label}</p>
        <div className="text-base text-slate-900 leading-snug">{children}</div>
      </div>
    </div>
  );
}

/** Ilustración simple del prospecto con su frase, como un chat. */
export default function ProspectScene({ question, modalityName, modalityFullName }: ProspectSceneProps) {
  const { text } = useQuizText();
  const prospect = question.buyerType || text('quiz_you');
  const phrase = text('quiz_prospect_say', { modality: modalityName });

  return (
    <div className="space-y-3">
      {question.type === 'mcq-why' && (
        <>
          <Bubble side="prospect" label={prospect}>{phrase}</Bubble>
          <Bubble side="you" label={text('quiz_you')}>“{question.subject}”</Bubble>
        </>
      )}

      {question.type === 'mcq-jargon' && <Bubble side="prospect" label={prospect}>“{question.subject}”</Bubble>}

      {question.type === 'deal-breaker' && (
        <Bubble side="prospect" label={prospect}>
          <p>{phrase}</p>
          <p className="mt-2 text-sm font-semibold text-slate-600">{text('quiz_asked_so_far')}</p>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {question.askedCategories.map((category) => (
              <li key={category} className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-sm text-slate-700">{category}</li>
            ))}
          </ul>
        </Bubble>
      )}

      {question.type === 'order' && <Bubble side="prospect" label={prospect}>{modalityFullName}</Bubble>}
    </div>
  );
}
