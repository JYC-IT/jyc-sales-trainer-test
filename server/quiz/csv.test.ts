import { describe, expect, it } from 'vitest';
import { escapeCsvCell, toCsv } from './csv';

describe('escapeCsvCell', () => {
  it('deja intactos los valores simples y convierte null/undefined en vacío', () => {
    expect(escapeCsvCell('Ana')).toBe('Ana');
    expect(escapeCsvCell(42)).toBe('42');
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(undefined)).toBe('');
  });

  it('entrecomilla comas, comillas y saltos de línea', () => {
    expect(escapeCsvCell('a,b')).toBe('"a,b"');
    expect(escapeCsvCell('di "hola"')).toBe('"di ""hola"""');
    expect(escapeCsvCell('x\ny')).toBe('"x\ny"');
  });

  it.each(['=SUM(A1)', '+1', '-1', '@cmd', '\tx'])('neutraliza fórmulas (%j)', (value) => {
    expect(escapeCsvCell(value).startsWith("'")).toBe(true);
  });
});

describe('toCsv', () => {
  it('une encabezados y filas con CRLF y BOM', () => {
    expect(toCsv(['a', 'b'], [[1, 'x,y']])).toBe('﻿a,b\r\n1,"x,y"\r\n');
  });
});
