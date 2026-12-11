import { describe, expect, it } from 'vitest';
import { loadKnowledgeBase } from './knowledgeBase';
import { buildModalityPool, categoriesOverlap, LESSON_SIZE, seededRandom, seededShuffle, selectLessonQuestions } from './questionBank';

const kb = loadKnowledgeBase();

describe('seededShuffle / seededRandom', () => {
  it('es determinista para la misma semilla y cambia con otra', () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(seededShuffle(items, 'a')).toEqual(seededShuffle(items, 'a'));
    expect(seededShuffle(items, 'a')).not.toEqual(seededShuffle(items, 'b'));
    expect(items).toEqual([1, 2, 3, 4, 5, 6, 7, 8]); // no muta
  });

  it('produce valores en [0, 1)', () => {
    const rand = seededRandom('x');
    for (let i = 0; i < 50; i++) {
      const v = rand();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('buildModalityPool (Base Maestra real)', () => {
  it('genera una pregunta de "por qué importa" por cada pregunta de compra y una de Deal-Breaker por cada Deal-Breaker', () => {
    const all = kb.modalities.flatMap((m) => buildModalityPool(kb, m.id));
    expect(all.filter((q) => q.type === 'mcq-why')).toHaveLength(55);
    expect(all.filter((q) => q.type === 'deal-breaker')).toHaveLength(24);
  });

  it('cada pregunta tiene id único y una respuesta correcta entre sus opciones', () => {
    const all = kb.modalities.flatMap((m) => buildModalityPool(kb, m.id));
    expect(new Set(all.map((q) => q.id)).size).toBe(all.length);

    all.forEach((q) => {
      if (q.type === 'order') {
        expect(new Set(q.correctOrder)).toEqual(new Set(q.items.map((i) => i.id)));
      } else {
        expect(q.options.map((o) => o.id)).toContain(q.correctOptionId);
        expect(new Set(q.options.map((o) => o.id)).size).toBe(q.options.length);
        expect(q.options.length).toBeGreaterThanOrEqual(3);
      }
    });
  });

  it('en Deal-Breaker, la respuesta correcta no figura entre los temas ya preguntados', () => {
    const all = kb.modalities.flatMap((m) => buildModalityPool(kb, m.id)).filter((q) => q.type === 'deal-breaker');
    all.forEach((q) => {
      if (q.type !== 'deal-breaker') return;
      const correct = q.options.find((o) => o.id === q.correctOptionId)!.text;
      expect(q.askedCategories).not.toContain(correct);
      q.options.filter((o) => o.id !== q.correctOptionId).forEach((o) => expect(q.askedCategories).not.toContain(o.text));
    });
  });

  it('en Deal-Breaker, ninguna opción ni tema preguntado se parece a la respuesta correcta (sin ambigüedad)', () => {
    const all = kb.modalities.flatMap((m) => buildModalityPool(kb, m.id)).filter((q) => q.type === 'deal-breaker');
    expect(all.length).toBeGreaterThan(0);
    all.forEach((q) => {
      if (q.type !== 'deal-breaker') return;
      const correct = q.options.find((o) => o.id === q.correctOptionId)!.text;
      q.options.filter((o) => o.id !== q.correctOptionId).forEach((o) => expect(categoriesOverlap(o.text, correct), `${o.text} ~ ${correct}`).toBe(false));
      q.askedCategories.forEach((c) => expect(categoriesOverlap(c, correct), `${c} ~ ${correct}`).toBe(false));
    });
  });

  it('categoriesOverlap detecta palabras clave compartidas e ignora conectores y palabras cortas', () => {
    expect(categoriesOverlap('X-Ray Tube', 'Tube Health')).toBe(true);
    expect(categoriesOverlap('Software and Options', 'Gantry and Table')).toBe(false); // "and" es conector
    expect(categoriesOverlap('RF', 'CT')).toBe(false);
  });

  it('devuelve vacío para una modalidad inexistente', () => {
    expect(buildModalityPool(kb, 'no-existe')).toEqual([]);
  });

  it('omite el orden de pasos si hay menos de 3 pasos o están repetidos', () => {
    const base = kb.modalities[0];
    const twoSteps = { modalities: [{ ...base, how_it_works: base.how_it_works.slice(0, 2) }] };
    expect(buildModalityPool(twoSteps, base.id).some((q) => q.type === 'order')).toBe(false);

    const dup = { modalities: [{ ...base, how_it_works: base.how_it_works.map((s) => ({ ...s, step: '1. Igual' })) }] };
    expect(buildModalityPool(dup, base.id).some((q) => q.type === 'order')).toBe(false);
  });
});

describe('selectLessonQuestions', () => {
  it('arma lecciones de 5 a 8 preguntas por cada modalidad', () => {
    kb.modalities.forEach((m) => {
      const lesson = selectLessonQuestions(buildModalityPool(kb, m.id), m.id);
      expect(lesson.length).toBeGreaterThanOrEqual(5);
      expect(lesson.length).toBeLessThanOrEqual(LESSON_SIZE);
      expect(new Set(lesson.map((q) => q.id)).size).toBe(lesson.length);
    });
  });

  it('es determinista por semilla y varía entre semillas', () => {
    const pool = buildModalityPool(kb, 'ct');
    const ids = (seed: string) => selectLessonQuestions(pool, seed).map((q) => q.id);
    expect(ids('s1')).toEqual(ids('s1'));
    expect(ids('s1')).not.toEqual(ids('s2'));
  });

  it('rellena con otros tipos cuando faltan preguntas de un tipo', () => {
    const pool = buildModalityPool(kb, 'ct').filter((q) => q.type === 'mcq-why');
    expect(selectLessonQuestions(pool, 'x').length).toBe(Math.min(LESSON_SIZE, pool.length));
  });
});
