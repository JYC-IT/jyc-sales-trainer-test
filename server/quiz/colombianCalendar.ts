/**
 * Calendario laboral de Colombia: fines de semana y festivos (Ley Emiliani 51/1983).
 * Todas las fechas se manejan como cadenas 'YYYY-MM-DD' en hora de Bogotá (UTC-5, sin horario de verano).
 */

const BOGOTA_OFFSET_MS = -5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Convierte un timestamp (ms) a la fecha local de Bogotá 'YYYY-MM-DD'. */
export function toBogotaDate(timestampMs: number): string {
  return new Date(timestampMs + BOGOTA_OFFSET_MS).toISOString().slice(0, 10);
}

function dateFromParts(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day));
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** Domingo de Pascua (algoritmo anónimo gregoriano). */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return dateFromParts(year, month, day);
}

/** Si la fecha no cae lunes, la traslada al lunes siguiente (Ley Emiliani). */
function moveToNextMonday(date: Date): Date {
  const dow = date.getUTCDay(); // 0 domingo ... 6 sábado
  const daysToAdd = dow === 1 ? 0 : (8 - dow) % 7;
  return addDays(date, daysToAdd);
}

const holidaysCache = new Map<number, ReadonlySet<string>>();

/** Festivos de Colombia para un año, como conjunto de 'YYYY-MM-DD'. */
export function getColombianHolidays(year: number): ReadonlySet<string> {
  const cached = holidaysCache.get(year);
  if (cached) return cached;

  const result = new Set<string>();
  const add = (date: Date) => result.add(formatDate(date));

  // Fijos
  [[1, 1], [5, 1], [7, 20], [8, 7], [12, 8], [12, 25]].forEach(([m, d]) => add(dateFromParts(year, m, d)));

  // Trasladables al lunes siguiente
  [[1, 6], [3, 19], [6, 29], [8, 15], [10, 12], [11, 1], [11, 11]].forEach(([m, d]) =>
    add(moveToNextMonday(dateFromParts(year, m, d)))
  );

  // Semana Santa (jueves y viernes) y festivos ligados a la Pascua (trasladados al lunes)
  const easter = easterSunday(year);
  add(addDays(easter, -3)); // Jueves Santo
  add(addDays(easter, -2)); // Viernes Santo
  add(moveToNextMonday(addDays(easter, 39))); // Ascensión
  add(moveToNextMonday(addDays(easter, 60))); // Corpus Christi
  add(moveToNextMonday(addDays(easter, 68))); // Sagrado Corazón

  holidaysCache.set(year, result);
  return result;
}

/** ¿La fecha 'YYYY-MM-DD' es un día hábil colombiano (lunes a viernes y no festivo)? */
export function isBusinessDay(dateStr: string): boolean {
  const date = new Date(`${dateStr}T00:00:00Z`);
  const dow = date.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !getColombianHolidays(date.getUTCFullYear()).has(dateStr);
}

/** Día hábil inmediatamente anterior a la fecha dada (estrictamente anterior). */
export function previousBusinessDay(dateStr: string): string {
  let cursor = new Date(`${dateStr}T00:00:00Z`);
  do {
    cursor = addDays(cursor, -1);
  } while (!isBusinessDay(formatDate(cursor)));
  return formatDate(cursor);
}

/** Lunes (00:00 Bogotá) de la semana de la fecha dada, como 'YYYY-MM-DD'. */
export function startOfWeekDate(dateStr: string): string {
  const date = new Date(`${dateStr}T00:00:00Z`);
  const dow = (date.getUTCDay() + 6) % 7; // lunes = 0
  return formatDate(addDays(date, -dow));
}
