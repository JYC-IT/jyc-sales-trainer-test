import { createHash } from 'node:crypto';
import { DEAL_BREAKER, type KbModality, type KnowledgeBase } from './knowledgeBase';

export type QuestionType = 'mcq-why' | 'mcq-jargon' | 'deal-breaker' | 'order';

export interface Option {
  id: string;
  text: string; // texto original de la Base Maestra (inglés)
}

interface QuestionBase {
  id: string;
  modalityId: string;
  explanation: string;
}

export interface ChoiceQuestion extends QuestionBase {
  type: 'mcq-why' | 'mcq-jargon' | 'deal-breaker';
  subject: string; // pregunta del asesor, término de jerga o (deal-breaker) vacío
  askedCategories: string[]; // solo deal-breaker: temas ya preguntados
  options: Option[];
  correctOptionId: string;
}

export interface OrderQuestion extends QuestionBase {
  type: 'order';
  subject: string;
  items: Option[];
  correctOrder: string[]; // ids en el orden correcto
  steps: { text: string; detail: string }[]; // en el orden correcto, para explicar y traducir
}

export type QuizQuestion = ChoiceQuestion | OrderQuestion;

export const LESSON_SIZE = 8;
const QUOTAS: Record<QuestionType, number> = { 'deal-breaker': 2, 'mcq-why': 3, 'mcq-jargon': 2, order: 1 };
const DISTRACTORS = 3;

export function shortHash(text: string): string {
  return createHash('sha1').update(text).digest('hex').slice(0, 8);
}

/** PRNG determinista (mulberry32) a partir de una semilla textual. */
export function seededRandom(seed: string): () => number {
  let state = parseInt(shortHash(seed), 16) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  const rand = seededRandom(seed);
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const option = (text: string): Option => ({ id: `o_${shortHash(text)}`, text });

/** Elige distractores únicos: primero los preferidos (misma modalidad), luego el resto. */
function pickDistractors(correct: string, preferred: string[], fallback: string[], seed: string): string[] {
  const seen = new Set<string>([correct]);
  const result: string[] = [];
  for (const group of [seededShuffle(preferred, `${seed}:p`), seededShuffle(fallback, `${seed}:f`)]) {
    for (const text of group) {
      if (result.length >= DISTRACTORS) break;
      if (!seen.has(text)) {
        seen.add(text);
        result.push(text);
      }
    }
  }
  return result;
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function choiceOptions(correct: string, distractors: string[], seed: string): Option[] {
  return seededShuffle([correct, ...distractors].map(option), `${seed}:opts`);
}

const STOP_WORDS = new Set(['and', 'the', 'for', 'with', 'of', 'to', 'in', 'on']);

/** Palabras clave de una categoría (minúsculas, sin signos, más de 3 letras, sin conectores). */
function keywords(category: string): Set<string> {
  return new Set(
    category
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 3 && !STOP_WORDS.has(word))
  );
}

/** Dos categorías son "parecidas" si comparten alguna palabra clave (p. ej. "X-Ray Tube" y "Tube Health"). */
export function categoriesOverlap(a: string, b: string): boolean {
  const first = keywords(a);
  return [...keywords(b)].some((word) => first.has(word));
}

function dealBreakerQuestions(m: KbModality, others: KbModality[]): ChoiceQuestion[] {
  const categories = unique(m.purchase_questions.map((q) => q.category));
  const otherDeal = unique(others.flatMap((o) => o.purchase_questions.filter((q) => q.criticality === DEAL_BREAKER).map((q) => q.category)));
  const otherAny = unique(others.flatMap((o) => o.purchase_questions.map((q) => q.category)));

  return m.purchase_questions
    .filter((q) => q.criticality === DEAL_BREAKER)
    .map((q) => {
      // Evita pistas contradictorias: no se listan como "ya preguntadas" categorías parecidas a la faltante
      const asked = categories.filter((c) => c !== q.category && !categoriesOverlap(c, q.category));
      const exclude = new Set([...asked, q.category]);
      // Y los distractores no pueden parecerse a la respuesta correcta (sería ambiguo)
      const usable = (list: string[]) => list.filter((c) => !exclude.has(c) && !categoriesOverlap(c, q.category));
      const distractors = pickDistractors(q.category, usable(otherDeal), usable(otherAny), `${m.id}:${q.category}`);
      const id = `${m.id}.deal-breaker.${shortHash(q.question)}`;
      return {
        id,
        type: 'deal-breaker' as const,
        modalityId: m.id,
        subject: '',
        askedCategories: asked,
        options: choiceOptions(q.category, distractors, id),
        correctOptionId: option(q.category).id,
        explanation: q.why_it_matters,
      };
    })
    .filter((q) => q.options.length >= 3 && q.askedCategories.length >= 2);
}

function whyQuestions(m: KbModality, others: KbModality[]): ChoiceQuestion[] {
  const sameWhy = m.purchase_questions.map((q) => q.why_it_matters);
  const otherWhy = others.flatMap((o) => o.purchase_questions.map((q) => q.why_it_matters));
  return m.purchase_questions.map((q) => {
    const id = `${m.id}.mcq-why.${shortHash(q.question)}`;
    const distractors = pickDistractors(q.why_it_matters, sameWhy, otherWhy, id);
    return {
      id,
      type: 'mcq-why' as const,
      modalityId: m.id,
      subject: q.question,
      askedCategories: [],
      options: choiceOptions(q.why_it_matters, distractors, id),
      correctOptionId: option(q.why_it_matters).id,
      explanation: q.why_it_matters,
    };
  });
}

function jargonQuestions(m: KbModality, others: KbModality[]): ChoiceQuestion[] {
  const sameMeaning = m.key_jargon.map((j) => j.meaning);
  const otherMeaning = others.flatMap((o) => o.key_jargon.map((j) => j.meaning));
  return m.key_jargon.map((j) => {
    const id = `${m.id}.mcq-jargon.${shortHash(j.term)}`;
    const distractors = pickDistractors(j.meaning, sameMeaning, otherMeaning, id);
    return {
      id,
      type: 'mcq-jargon' as const,
      modalityId: m.id,
      subject: j.term,
      askedCategories: [],
      options: choiceOptions(j.meaning, distractors, id),
      correctOptionId: option(j.meaning).id,
      explanation: j.meaning,
    };
  });
}

function orderQuestions(m: KbModality): OrderQuestion[] {
  const steps = m.how_it_works
    .map((s, index) => ({
      order: parseInt(s.step.match(/^\s*(\d+)\./)?.[1] ?? `${index + 1}`, 10),
      text: s.step.replace(/^\s*\d+\.\s*/, '').trim(),
      detail: s.detail,
    }))
    .sort((a, b) => a.order - b.order);
  if (steps.length < 3 || unique(steps.map((s) => s.text)).length !== steps.length) return [];

  const id = `${m.id}.order.${shortHash(steps.map((s) => s.text).join('|'))}`;
  return [
    {
      id,
      type: 'order',
      modalityId: m.id,
      subject: m.full_name,
      items: seededShuffle(steps.map((s) => option(s.text)), id),
      correctOrder: steps.map((s) => option(s.text).id),
      steps: steps.map((s) => ({ text: s.text, detail: s.detail })),
      explanation: steps.map((s, i) => `${i + 1}. ${s.text}: ${s.detail}`).join(' '),
    },
  ];
}

/** Genera todas las preguntas posibles de una modalidad a partir de la Base Maestra. */
export function buildModalityPool(kb: KnowledgeBase, modalityId: string): QuizQuestion[] {
  const m = kb.modalities.find((x) => x.id === modalityId);
  if (!m) return [];
  const others = kb.modalities.filter((x) => x.id !== modalityId);
  return [...dealBreakerQuestions(m, others), ...whyQuestions(m, others), ...jargonQuestions(m, others), ...orderQuestions(m)];
}

/** Selecciona las preguntas de una lección (5 a 8) con cuotas por tipo y orden determinista según la semilla. */
export function selectLessonQuestions(pool: QuizQuestion[], seed: string, size: number = LESSON_SIZE): QuizQuestion[] {
  const chosen: QuizQuestion[] = [];
  const leftovers: QuizQuestion[] = [];

  (Object.keys(QUOTAS) as QuestionType[]).forEach((type) => {
    const ofType = seededShuffle(pool.filter((q) => q.type === type), `${seed}:${type}`);
    chosen.push(...ofType.slice(0, QUOTAS[type]));
    leftovers.push(...ofType.slice(QUOTAS[type]));
  });

  const missing = Math.max(0, size - chosen.length);
  chosen.push(...seededShuffle(leftovers, `${seed}:fill`).slice(0, missing));
  return seededShuffle(chosen.slice(0, size), `${seed}:order`);
}
