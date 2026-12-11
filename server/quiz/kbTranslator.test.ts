import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  collectTranslatableTexts,
  findMissingTranslations,
  loadSpanishOverlay,
  makeTranslator,
  parseLang,
  translationKey,
} from './kbTranslator';
import { loadKnowledgeBase } from './knowledgeBase';

const kb = loadKnowledgeBase();

describe('parseLang', () => {
  it('usa español salvo que se pida inglés explícitamente', () => {
    expect(parseLang('en')).toBe('en');
    expect(parseLang('es')).toBe('es');
    expect(parseLang(undefined)).toBe('es');
    expect(parseLang('fr')).toBe('es');
    expect(parseLang(['en'])).toBe('es');
  });
});

describe('makeTranslator', () => {
  it('en inglés devuelve el texto original', () => {
    expect(makeTranslator('en', { [translationKey('Hello')]: 'Hola' })('Hello')).toBe('Hello');
  });

  it('en español usa la traducción y vuelve al inglés si falta', () => {
    const tr = makeTranslator('es', { [translationKey('Hello')]: 'Hola' });
    expect(tr('Hello')).toBe('Hola');
    expect(tr('Unknown text')).toBe('Unknown text');
  });
});

describe('loadSpanishOverlay', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'overlay-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('devuelve {} si el archivo no existe o es inválido', () => {
    expect(loadSpanishOverlay(path.join(dir, 'missing.json'))).toEqual({});
    const bad = path.join(dir, 'bad.json');
    writeFileSync(bad, '{no es json');
    expect(loadSpanishOverlay(bad)).toEqual({});
  });

  it('lee el archivo y usa la caché mientras no cambie', () => {
    const file = path.join(dir, 'es.json');
    writeFileSync(file, JSON.stringify({ a: 'b' }));
    const first = loadSpanishOverlay(file);
    expect(first).toEqual({ a: 'b' });
    expect(loadSpanishOverlay(file)).toBe(first);
  });
});

describe('cobertura de traducciones de la Base Maestra real', () => {
  it('recoge todos los textos visibles sin duplicados', () => {
    const texts = collectTranslatableTexts(kb);
    expect(texts.length).toBeGreaterThan(200);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it('el archivo kb.es.json cubre todos los textos (si falta alguno, regenera con npm run kb:translate)', () => {
    const missing = findMissingTranslations(kb, loadSpanishOverlay());
    expect(missing, `Faltan ${missing.length} traducciones. Ej.: ${missing.slice(0, 3).join(' | ')}`).toEqual([]);
  });
});
