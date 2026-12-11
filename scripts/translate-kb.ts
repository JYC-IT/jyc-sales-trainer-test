/**
 * Genera/actualiza server/quiz/data/kb.es.json con la traducción al español de los textos
 * de la Base Maestra que muestra el Study Quiz. Solo traduce los textos que faltan.
 *
 * Uso:  npm run kb:translate     (requiere GEMINI_API_KEY en .env)
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { collectTranslatableTexts, translationKey } from '../server/quiz/kbTranslator';
import { loadKnowledgeBase } from '../server/quiz/knowledgeBase';

dotenv.config();

const OUTPUT = path.join(process.cwd(), 'server', 'quiz', 'data', 'kb.es.json');
const BATCH_SIZE = 25;
const MODEL = 'gemini-2.5-flash';

const SYSTEM = `Eres traductor técnico de equipos de imagenología médica (JYC Medical, compraventa de equipos usados).
Traduce del inglés al español latinoamericano neutro, tono profesional y claro.
Reglas:
- Conserva siglas, marcas y modelos tal cual (CT, MRI, PET/CT, DOM, mAs, GE, Siemens, Philips, Canon, OEM, etc.).
- Conserva cifras, símbolos de moneda, rangos y unidades.
- Conserva términos que en la industria se usan en inglés ("Deal-Breaker", "slice", "gantry", "bore") dejándolos entre comillas o con su explicación solo si el original ya la trae.
- No agregues ni quites información. No uses markdown.
Devuelve ÚNICAMENTE un JSON válido: un objeto donde cada clave recibida apunta a su traducción.`;

async function translateBatch(ai: GoogleGenAI, batch: { k: string; t: string }[]): Promise<Record<string, string>> {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(batch) }] }],
        config: {
          systemInstruction: SYSTEM,
          responseMimeType: 'application/json',
          temperature: 0.1,
          thinkingConfig: { thinkingBudget: 0 },
        },
      });
      const parsed = JSON.parse(response.text ?? '{}') as Record<string, string>;
      const missing = batch.filter((item) => typeof parsed[item.k] !== 'string' || !parsed[item.k].trim());
      if (missing.length === 0) return parsed;
      console.warn(`Intento ${attempt}: faltan ${missing.length} traducciones en el lote, reintentando…`);
    } catch (error) {
      console.warn(`Intento ${attempt} falló:`, (error as Error).message.slice(0, 160));
    }
    await sleep(attempt * 20_000); // la cuota gratuita permite ~15 peticiones por minuto
  }
  throw new Error('No se pudo traducir un lote completo tras 5 intentos.');
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function save(result: Record<string, string>) {
  // Orden estable para que los diffs de git sean legibles
  const sorted = Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(OUTPUT, `${JSON.stringify(sorted, null, 2)}\n`, 'utf8');
}

async function main() {
  if (!process.env.GEMINI_API_KEY) throw new Error('Falta GEMINI_API_KEY en el entorno (.env).');

  const kb = loadKnowledgeBase();
  const existing: Record<string, string> = existsSync(OUTPUT) ? JSON.parse(readFileSync(OUTPUT, 'utf8')) : {};
  const wanted = collectTranslatableTexts(kb);
  const pending = wanted.filter((text) => !existing[translationKey(text)]).map((t) => ({ k: translationKey(t), t }));

  console.log(`Textos: ${wanted.length} · ya traducidos: ${wanted.length - pending.length} · por traducir: ${pending.length}`);
  if (pending.length === 0) return;

  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const result = { ...existing };

  for (let i = 0; i < pending.length; i += BATCH_SIZE) {
    const batch = pending.slice(i, i + BATCH_SIZE);
    const translated = await translateBatch(ai, batch);
    batch.forEach((item) => { result[item.k] = translated[item.k].trim(); });
    save(result); // guarda tras cada lote: si se corta, al relanzar continúa donde quedó
    console.log(`Traducidos ${Math.min(i + BATCH_SIZE, pending.length)}/${pending.length}`);
    await sleep(5_000);
  }
  console.log(`Guardado ${OUTPUT}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
