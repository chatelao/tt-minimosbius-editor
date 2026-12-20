import type { BusId } from '../../core/types';

export function getRowFromBus(bus: BusId | string): number {
  const m = /^([1-6])/.exec(bus);
  return m ? Number(m[1]) : 1;
}

export function getBusColor(bus: BusId | string, bridged = false): string {
  const row = getRowFromBus(bus);
  if (bridged || bus.includes('AB')) {
    return `var(--row-${row}-main)`;
  }
  if (bus.endsWith('A')) {
    return `var(--row-${row}-main)`;
  }
  return `var(--row-${row}-b)`;
}

export function getBusLineHex(row: number, side: 'A' | 'B' | 'CENTER', bridged: boolean): string {
  const palette: Record<number, { main: string; a: string; b: string }> = {
    1: { main: '#0284c7', a: '#7dd3fc', b: '#0369a1' },
    2: { main: '#d97706', a: '#fcd34d', b: '#b45309' },
    3: { main: '#7c3aed', a: '#c4b5fd', b: '#5b21b6' },
    4: { main: '#0d9488', a: '#5eead4', b: '#0f766e' },
    5: { main: '#ea580c', a: '#fdba74', b: '#c2410c' },
    6: { main: '#475569', a: '#94a3b8', b: '#334155' },
  };
  const entry = palette[row] ?? palette[1]!;
  if (bridged) return entry.main;
  return side === 'A' ? entry.a : entry.b;
}
