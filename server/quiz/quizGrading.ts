import type { Option, QuestionType, QuizQuestion } from './questionBank';

export type Translate = (englishText: string) => string;

/** Pregunta tal como se envía al cliente: SIN la respuesta correcta. */
export interface PublicQuestion {
  id: string;
  type: QuestionType;
  modalityId: string;
  subject: string;
  askedCategories: string[];
  options: Option[]; // opciones (opción única) o elementos a ordenar
}

export interface SubmittedAnswer {
  questionId: string;
  selectedOptionId?: unknown;
  order?: unknown;
}

export interface GradedAnswer {
  questionId: string;
  correct: boolean;
  selected: string; // texto compacto guardado en QuizAnswer.selected
  correctOptionId?: string;
  correctOrder?: string[];
  explanation: string;
}

export type AnswerValidation = { ok: true } | { ok: false; error: string };

const localizeOptions = (options: Option[], tr: Translate): Option[] => options.map((o) => ({ id: o.id, text: tr(o.text) }));

export function toPublicQuestion(question: QuizQuestion, tr: Translate = (t) => t): PublicQuestion {
  if (question.type === 'order') {
    return {
      id: question.id,
      type: question.type,
      modalityId: question.modalityId,
      subject: tr(question.subject),
      askedCategories: [],
      options: localizeOptions(question.items, tr),
    };
  }
  return {
    id: question.id,
    type: question.type,
    modalityId: question.modalityId,
    subject: tr(question.subject),
    askedCategories: question.askedCategories.map(tr),
    options: localizeOptions(question.options, tr),
  };
}

/** Comprueba que la respuesta enviada tiene la forma correcta para el tipo de pregunta. */
export function validateAnswerShape(question: QuizQuestion, answer: SubmittedAnswer): AnswerValidation {
  if (question.type === 'order') {
    const order = answer.order;
    if (!Array.isArray(order) || order.some((id) => typeof id !== 'string')) {
      return { ok: false, error: 'El orden debe ser una lista de ids.' };
    }
    const valid = new Set(question.items.map((i) => i.id));
    const given = order as string[];
    if (given.length !== valid.size || new Set(given).size !== given.length || given.some((id) => !valid.has(id))) {
      return { ok: false, error: 'El orden contiene ids inválidos o repetidos.' };
    }
    return { ok: true };
  }

  const selected = answer.selectedOptionId;
  if (typeof selected !== 'string' || !question.options.some((o) => o.id === selected)) {
    return { ok: false, error: 'La opción elegida no pertenece a la pregunta.' };
  }
  return { ok: true };
}

/** Califica una respuesta ya validada con validateAnswerShape. */
export function gradeAnswer(question: QuizQuestion, answer: SubmittedAnswer): GradedAnswer {
  if (question.type === 'order') {
    const given = answer.order as string[];
    return {
      questionId: question.id,
      correct: given.every((id, index) => id === question.correctOrder[index]),
      selected: given.join(','),
      correctOrder: question.correctOrder,
      explanation: question.explanation,
    };
  }
  const selected = answer.selectedOptionId as string;
  return {
    questionId: question.id,
    correct: selected === question.correctOptionId,
    selected,
    correctOptionId: question.correctOptionId,
    explanation: question.explanation,
  };
}
