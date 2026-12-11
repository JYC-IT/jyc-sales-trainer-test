import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { KnowledgeBase } from './knowledgeBase';
import { shortHash } from './questionBank';
import type { Translate } from './quizGrading';

export type Lang = 'en' | 'es';

export function parseLang(value: unknown): Lang {
  return value === 'en' ? 'en' : 'es';
}

/** Clave estable de un texto de la Base Maestra dentro del archivo de traducciones. */
export const translationKey = (englishText: string): string => shortHash(englishText);

const OVERLAY_PATH = path.join(process.cwd(), 'server', 'quiz', 'data', 'kb.es.json');
let overlayCache: { mtimeMs: number; map: Record<string, string> } | null = null;

/** Traducciones al español (clave -> texto). Si el archivo no existe, no hay traducciones. */
export function loadSpanishOverlay(filePath: string = OVERLAY_PATH): Record<string, string> {
  try {
    const { mtimeMs } = statSync(filePath);
    if (overlayCache && overlayCache.mtimeMs === mtimeMs) return overlayCache.map;
    const map = JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, string>;
    overlayCache = { mtimeMs, map };
    return map;
  } catch {
    return {};
  }
}

/** Traductor: inglés tal cual; español usa el archivo de traducciones y vuelve al inglés si falta una. */
export function makeTranslator(lang: Lang, overlay: Record<string, string> = loadSpanishOverlay()): Translate {
  if (lang === 'en') return (text) => text;
  return (text) => overlay[translationKey(text)] ?? text;
}

/** Todos los textos de la Base Maestra que el quiz muestra y que, por tanto, necesitan traducción. */
export function collectTranslatableTexts(kb: KnowledgeBase): string[] {
  const texts = new Set<string>();
  kb.modalities.forEach((m) => {
    [m.full_name, m.tagline, ...m.typical_buyers].forEach((t) => t && texts.add(t));
    m.how_it_works.forEach((s) => {
      texts.add(s.step.replace(/^\s*\d+\.\s*/, '').trim());
      if (s.detail) texts.add(s.detail);
    });
    m.key_jargon.forEach((j) => {
      texts.add(j.term);
      texts.add(j.meaning);
    });
    m.purchase_questions.forEach((q) => {
      texts.add(q.category);
      texts.add(q.question);
      texts.add(q.why_it_matters);
    });
  });
  return [...texts];
}

/** Textos sin traducción en el archivo (para avisar cuando se actualice la Base Maestra). */
export function findMissingTranslations(kb: KnowledgeBase, overlay: Record<string, string>): string[] {
  return collectTranslatableTexts(kb).filter((text) => !overlay[translationKey(text)]);
}
