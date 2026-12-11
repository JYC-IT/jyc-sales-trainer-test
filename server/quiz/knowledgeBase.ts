import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

export interface KbPurchaseQuestion {
  category: string;
  criticality: string; // 'Deal-Breaker' | 'High Impact' | 'Standard'
  question: string;
  why_it_matters: string;
}

export interface KbModality {
  id: string;
  name: string;
  full_name: string;
  tagline: string;
  accent: string;
  typical_buyers: string[];
  how_it_works: { step: string; detail: string }[];
  key_jargon: { term: string; meaning: string }[];
  purchase_questions: KbPurchaseQuestion[];
}

export interface KnowledgeBase {
  modalities: KbModality[];
}

export const DEAL_BREAKER = 'Deal-Breaker';

type Json = Record<string, unknown>;

function fail(where: string): never {
  throw new Error(`Base Maestra inválida: ${where}`);
}

function asObject(value: unknown, where: string): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(where);
  return value as Json;
}

function asArray(value: unknown, where: string): unknown[] {
  if (!Array.isArray(value)) fail(where);
  return value as unknown[];
}

function asText(value: unknown, where: string): string {
  if (typeof value !== 'string' || value.trim() === '') fail(where);
  return (value as string).trim();
}

/** Valida y normaliza el JSON de la Base Maestra; falla con un mensaje claro si falta algo. */
export function parseKnowledgeBase(raw: unknown): KnowledgeBase {
  const root = asObject(raw, 'raíz');
  const modalities = asArray(root.modalities, 'modalities').map((entry, i) => {
    const m = asObject(entry, `modalities[${i}]`);
    const id = asText(m.id, `modalities[${i}].id`);
    const where = `modalities[${id}]`;

    return {
      id,
      name: asText(m.name, `${where}.name`),
      full_name: asText(m.full_name, `${where}.full_name`),
      tagline: typeof m.tagline === 'string' ? m.tagline : '',
      accent: typeof m.accent === 'string' ? m.accent : '#F97316',
      typical_buyers: asArray(m.typical_buyers ?? [], `${where}.typical_buyers`).map((b, j) =>
        asText(b, `${where}.typical_buyers[${j}]`)
      ),
      how_it_works: asArray(m.how_it_works ?? [], `${where}.how_it_works`).map((s, j) => {
        const step = asObject(s, `${where}.how_it_works[${j}]`);
        return { step: asText(step.step, `${where}.how_it_works[${j}].step`), detail: typeof step.detail === 'string' ? step.detail : '' };
      }),
      key_jargon: asArray(m.key_jargon ?? [], `${where}.key_jargon`).map((s, j) => {
        const jar = asObject(s, `${where}.key_jargon[${j}]`);
        return { term: asText(jar.term, `${where}.key_jargon[${j}].term`), meaning: asText(jar.meaning, `${where}.key_jargon[${j}].meaning`) };
      }),
      purchase_questions: asArray(m.purchase_questions, `${where}.purchase_questions`).map((q, j) => {
        const item = asObject(q, `${where}.purchase_questions[${j}]`);
        return {
          category: asText(item.category, `${where}.purchase_questions[${j}].category`),
          criticality: asText(item.criticality, `${where}.purchase_questions[${j}].criticality`),
          question: asText(item.question, `${where}.purchase_questions[${j}].question`),
          why_it_matters: asText(item.why_it_matters, `${where}.purchase_questions[${j}].why_it_matters`),
        };
      }),
    } satisfies KbModality;
  });

  if (modalities.length === 0) fail('no hay modalidades');
  const ids = new Set(modalities.map((m) => m.id));
  if (ids.size !== modalities.length) fail('ids de modalidad duplicados');
  return { modalities };
}

const DEFAULT_KB_PATH = path.join(process.cwd(), 'server', 'quiz', 'data', 'jyc_medical_master_kb.json');

let cache: { filePath: string; mtimeMs: number; kb: KnowledgeBase } | null = null;

/**
 * Carga la Base Maestra. Se recarga sola si el archivo cambia (mtime),
 * de modo que actualizar el JSON actualiza el quiz sin tocar código.
 */
export function loadKnowledgeBase(filePath: string = process.env.QUIZ_KB_PATH || DEFAULT_KB_PATH): KnowledgeBase {
  const { mtimeMs } = statSync(filePath);
  if (cache && cache.filePath === filePath && cache.mtimeMs === mtimeMs) return cache.kb;

  const kb = parseKnowledgeBase(JSON.parse(readFileSync(filePath, 'utf8')));
  cache = { filePath, mtimeMs, kb };
  return kb;
}
