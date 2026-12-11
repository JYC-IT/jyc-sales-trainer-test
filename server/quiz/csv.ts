/**
 * Utilidades CSV con protección contra inyección de fórmulas (Excel/Sheets):
 * las celdas que empiezan por = + - @ o tabulación se prefijan con una comilla simple.
 */
export function escapeCsvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(','));
  // BOM UTF-8 para que Excel muestre bien las tildes
  return `﻿${lines.join('\r\n')}\r\n`;
}
