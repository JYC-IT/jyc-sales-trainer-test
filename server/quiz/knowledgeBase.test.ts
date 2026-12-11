import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { DEAL_BREAKER, loadKnowledgeBase, parseKnowledgeBase } from './knowledgeBase';

const validModality = (id = 'ct') => ({
  id,
  name: id.toUpperCase(),
  full_name: `Full ${id}`,
  purchase_questions: [{ category: 'Tube', criticality: DEAL_BREAKER, question: 'Q?', why_it_matters: 'Because.' }],
});

describe('parseKnowledgeBase', () => {
  it('acepta una modalidad válida y rellena valores por defecto', () => {
    const kb = parseKnowledgeBase({ modalities: [validModality()] });
    expect(kb.modalities[0].how_it_works).toEqual([]);
    expect(kb.modalities[0].accent).toBe('#F97316');
  });

  it.each([
    ['la raíz no es un objeto', []],
    ['modalities no es un arreglo', { modalities: 'x' }],
    ['no hay modalidades', { modalities: [] }],
    ['falta el id', { modalities: [{ ...validModality(), id: '' }] }],
    ['una pregunta no tiene texto', { modalities: [{ ...validModality(), purchase_questions: [{ category: 'a', criticality: 'b', question: '', why_it_matters: 'c' }] }] }],
    ['hay ids duplicados', { modalities: [validModality('ct'), validModality('ct')] }],
  ])('rechaza la base cuando %s', (_label, input) => {
    expect(() => parseKnowledgeBase(input)).toThrow(/Base Maestra inválida/);
  });
});

describe('loadKnowledgeBase', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'kb-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('recarga el archivo cuando cambia', () => {
    const file = path.join(dir, 'kb.json');
    writeFileSync(file, JSON.stringify({ modalities: [validModality('ct')] }));
    expect(loadKnowledgeBase(file).modalities).toHaveLength(1);

    writeFileSync(file, JSON.stringify({ modalities: [validModality('ct'), validModality('mri')] }));
    utimesSync(file, new Date(), new Date(Date.now() + 5000)); // fuerza un mtime distinto
    expect(loadKnowledgeBase(file).modalities).toHaveLength(2);
  });

  it('usa la caché si el archivo no cambió', () => {
    const file = path.join(dir, 'kb.json');
    expect(loadKnowledgeBase(file)).toBe(loadKnowledgeBase(file));
  });
});

describe('Base Maestra real de JYC Medical', () => {
  it('cumple los conteos declarados en su metadata', () => {
    const kb = loadKnowledgeBase();
    const questions = kb.modalities.flatMap((m) => m.purchase_questions);
    expect(kb.modalities).toHaveLength(11);
    expect(questions).toHaveLength(55);
    expect(questions.filter((q) => q.criticality === DEAL_BREAKER)).toHaveLength(24);
  });
});
