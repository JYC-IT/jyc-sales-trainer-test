import { describe, expect, it } from 'vitest';
import {
  easterSunday,
  getColombianHolidays,
  isBusinessDay,
  previousBusinessDay,
  startOfWeekDate,
  toBogotaDate,
} from './colombianCalendar';

describe('colombianCalendar', () => {
  it('calcula el domingo de Pascua', () => {
    expect(easterSunday(2025).toISOString().slice(0, 10)).toBe('2025-04-20');
    expect(easterSunday(2026).toISOString().slice(0, 10)).toBe('2026-04-05');
  });

  it('coincide con los 18 festivos oficiales de 2025', () => {
    const expected = [
      '2025-01-01', '2025-01-06', '2025-03-24', '2025-04-17', '2025-04-18', '2025-05-01',
      '2025-06-02', '2025-06-23', '2025-06-30', '2025-07-20', '2025-08-07', '2025-08-18',
      '2025-10-13', '2025-11-03', '2025-11-17', '2025-12-08', '2025-12-25',
    ];
    const holidays = getColombianHolidays(2025);
    expected.forEach((d) => expect(holidays.has(d), d).toBe(true));
    expect(holidays.size).toBe(expected.length);
  });

  it('traslada al lunes los festivos de la Ley Emiliani en 2026', () => {
    const holidays = getColombianHolidays(2026);
    ['2026-01-12', '2026-03-23', '2026-05-18', '2026-06-08', '2026-06-15', '2026-06-29',
      '2026-08-17', '2026-10-12', '2026-11-02', '2026-11-16'].forEach((d) => {
      expect(holidays.has(d), d).toBe(true);
    });
  });

  it('reutiliza el resultado en caché', () => {
    expect(getColombianHolidays(2027)).toBe(getColombianHolidays(2027));
  });

  it('identifica días hábiles', () => {
    expect(isBusinessDay('2026-12-11')).toBe(true); // viernes normal
    expect(isBusinessDay('2026-12-12')).toBe(false); // sábado
    expect(isBusinessDay('2026-12-13')).toBe(false); // domingo
    expect(isBusinessDay('2026-12-08')).toBe(false); // festivo (martes)
    expect(isBusinessDay('2026-12-25')).toBe(false); // Navidad (viernes)
  });

  it('encuentra el día hábil anterior saltando fines de semana y festivos', () => {
    expect(previousBusinessDay('2026-12-14')).toBe('2026-12-11'); // lunes -> viernes
    expect(previousBusinessDay('2026-12-09')).toBe('2026-12-07'); // salta el 8 (festivo)
  });

  it('calcula el lunes de la semana', () => {
    expect(startOfWeekDate('2026-12-11')).toBe('2026-12-07');
    expect(startOfWeekDate('2026-12-13')).toBe('2026-12-07'); // domingo pertenece a la semana previa
    expect(startOfWeekDate('2026-12-07')).toBe('2026-12-07');
  });

  it('convierte timestamps a fecha de Bogotá (UTC-5)', () => {
    // 2026-12-12 02:00 UTC = 2026-12-11 21:00 en Bogotá
    expect(toBogotaDate(Date.UTC(2026, 11, 12, 2, 0, 0))).toBe('2026-12-11');
    expect(toBogotaDate(Date.UTC(2026, 11, 12, 6, 0, 0))).toBe('2026-12-12');
  });
});
