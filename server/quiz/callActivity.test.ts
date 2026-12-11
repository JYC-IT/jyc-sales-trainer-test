import { describe, expect, it, vi } from 'vitest';

vi.mock('../db', () => ({
  getHistory: vi.fn(async () => [
    { id: '1', userId: 'u1', timestamp: 1000, score: 85, xpEarned: 80, durationSeconds: 300 },
    { id: '2', userId: 'u1', timestamp: 2000, score: 50, durationSeconds: 300 }, // sin xpEarned: se calcula
    { id: '3', userId: 'u2', timestamp: 3000, score: 95, durationSeconds: 20 }, // llamada corta: 0 XP
    { id: '4', userId: '', timestamp: 4000, score: 90 }, // sin usuario: se ignora
    { id: '5', userId: 'u3', timestamp: 0, score: 90 }, // sin fecha: se ignora
  ]),
}));

import { getCallActivity } from './callActivity';

describe('getCallActivity', () => {
  it('usa xpEarned guardado y calcula el XP de registros antiguos con las reglas existentes', async () => {
    const activity = await getCallActivity();
    expect(activity).toEqual([
      { userId: 'u1', at: 1000, xp: 80 },
      { userId: 'u1', at: 2000, xp: 30 }, // score < 70 => 30 XP por constancia
      { userId: 'u2', at: 3000, xp: 0 }, // < 45 s => 0 XP
    ]);
  });
});
