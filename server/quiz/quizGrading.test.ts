import { describe, expect, it } from 'vitest';
import { loadKnowledgeBase } from './knowledgeBase';
import { buildModalityPool, type QuizQuestion } from './questionBank';
import { gradeAnswer, toPublicQuestion, validateAnswerShape } from './quizGrading';

const pool = buildModalityPool(loadKnowledgeBase(), 'ct');
const choice = pool.find((q) => q.type === 'mcq-why')!;
const dealBreaker = pool.find((q) => q.type === 'deal-breaker')!;
const order = pool.find((q) => q.type === 'order')!;

const correctOf = (q: QuizQuestion) => (q.type === 'order' ? q.correctOrder : q.correctOptionId);

describe('toPublicQuestion', () => {
  it('nunca incluye la respuesta correcta ni la explicación', () => {
    pool.forEach((q) => {
      const json = JSON.stringify(toPublicQuestion(q));
      expect(json).not.toContain('correctOptionId');
      expect(json).not.toContain('correctOrder');
      expect(json).not.toContain('explanation');
    });
  });

  it('aplica la traducción a todos los textos visibles', () => {
    const pub = toPublicQuestion(dealBreaker, (t) => `ES:${t}`);
    expect(pub.options.every((o) => o.text.startsWith('ES:'))).toBe(true);
    expect(pub.askedCategories.every((c) => c.startsWith('ES:'))).toBe(true);
  });

  it('expone los pasos de una pregunta de orden como opciones', () => {
    expect(toPublicQuestion(order).options.length).toBeGreaterThanOrEqual(3);
  });
});

describe('validateAnswerShape', () => {
  it('acepta una opción que pertenece a la pregunta', () => {
    expect(validateAnswerShape(choice, { questionId: choice.id, selectedOptionId: (choice as any).options[0].id })).toEqual({ ok: true });
  });

  it.each([undefined, null, 5, '', 'o_inexistente', { a: 1 }])('rechaza opción inválida (%j)', (value) => {
    expect(validateAnswerShape(choice, { questionId: choice.id, selectedOptionId: value }).ok).toBe(false);
  });

  it('valida el orden: debe ser una permutación exacta de los ids', () => {
    const ids = (order as any).items.map((i: any) => i.id) as string[];
    expect(validateAnswerShape(order, { questionId: order.id, order: ids })).toEqual({ ok: true });
    expect(validateAnswerShape(order, { questionId: order.id, order: ids.slice(1) }).ok).toBe(false);
    expect(validateAnswerShape(order, { questionId: order.id, order: [ids[0], ids[0], ids[1]] }).ok).toBe(false);
    expect(validateAnswerShape(order, { questionId: order.id, order: [...ids.slice(1), 'x'] }).ok).toBe(false);
    expect(validateAnswerShape(order, { questionId: order.id, order: 'no' }).ok).toBe(false);
    expect(validateAnswerShape(order, { questionId: order.id, order: [1, 2, 3] }).ok).toBe(false);
  });
});

describe('gradeAnswer', () => {
  it('marca correcta la opción correcta y devuelve la explicación', () => {
    const result = gradeAnswer(choice, { questionId: choice.id, selectedOptionId: correctOf(choice) });
    expect(result.correct).toBe(true);
    expect(result.explanation.length).toBeGreaterThan(0);
  });

  it('marca incorrecta cualquier otra opción y revela la correcta', () => {
    const wrong = (choice as any).options.find((o: any) => o.id !== correctOf(choice)).id;
    const result = gradeAnswer(choice, { questionId: choice.id, selectedOptionId: wrong });
    expect(result.correct).toBe(false);
    expect(result.correctOptionId).toBe(correctOf(choice));
  });

  it('califica el orden: exacto es correcto, invertido es incorrecto', () => {
    const right = correctOf(order) as string[];
    expect(gradeAnswer(order, { questionId: order.id, order: right }).correct).toBe(true);
    const result = gradeAnswer(order, { questionId: order.id, order: [...right].reverse() });
    expect(result.correct).toBe(false);
    expect(result.correctOrder).toEqual(right);
  });
});
