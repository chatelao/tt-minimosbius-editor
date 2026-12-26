import type { MiniMosbiusConfig } from '../types';
import { buildSimCircuit } from './circuit-builder';
import { SIM_PROCESS_DECKS } from './models';
import type { SimBenchConfig, SimResult } from './types';

function fmtEng(val: number): string {
  const abs = Math.abs(val);
  if (abs === 0) return '0';
  if (abs >= 1e6) return `${(val / 1e6).toPrecision(4)}Meg`;
  if (abs >= 1e3) return `${(val / 1e3).toPrecision(4)}k`;
  if (abs >= 1) return `${val.toPrecision(4)}`;
  if (abs >= 1e-3) return `${(val * 1e3).toPrecision(4)}m`;
  if (abs >= 1e-6) return `${(val * 1e6).toPrecision(4)}u`;
  if (abs >= 1e-9) return `${(val * 1e9).toPrecision(4)}n`;
  if (abs >= 1e-12) return `${(val * 1e12).toPrecision(4)}p`;
  return val.toExponential(3);
}

/**
 * Exports a standard ngspice / Xyce-compatible .spice netlist deck reflecting
 * active MOSFET W/L & mults, finite R_on crossbar switches, off-chip passives,
 * bench Signalgeneratoren, and .dc / .tran simulation directives.
 */
export function exportToSpiceDeck(cfg: MiniMosbiusConfig, bench: SimBenchConfig): string {
  const deck = SIM_PROCESS_DECKS[bench.deckId];
  const circuit = buildSimCircuit(cfg, bench, deck);
  const nName = (idx: number) => (idx < 0 ? '0' : circuit.nodeNames[idx]!.replace(/[\[\]:]/g, '_'));

  const lines: string[] = [
    `* Mini-MOSbius Studio — Exported SPICE Deck`,
    `* Target: ${cfg.hardware_interface.top_module} | Deck: ${deck.label} (VAPWR=${deck.vdd}V)`,
    `* Hex-48: ${cfg.bitstream.hex_48 ?? 'uncompiled'}`,
    ``,
    `.model MN_MM NMOS LEVEL=1 VTO=${deck.vtoN} KP=${deck.kpN.toExponential(3)} GAMMA=${deck.gammaN} PHI=${deck.phiF2} LAMBDA=${deck.lambdaN}`,
    `.model MP_MM PMOS LEVEL=1 VTO=${deck.vtoP} KP=${deck.kpP.toExponential(3)} GAMMA=${deck.gammaP} PHI=${deck.phiF2} LAMBDA=${deck.lambdaP}`,
    ``,
    `* Supply & Bias Sources`,
  ];

  for (const vs of circuit.vsources) {
    lines.push(`${vs.name.replace(/[\[\]:]/g, '_')} ${nName(vs.p)} ${nName(vs.n)} DC ${vs.dcValue.toFixed(4)}`);
  }
  for (const isrc of circuit.isources) {
    lines.push(`${isrc.name.replace(/[\[\]:]/g, '_')} ${nName(isrc.from)} ${nName(isrc.to)} DC ${fmtEng(isrc.dcValue)}`);
  }

  lines.push(``, `* On-Die MOSFETs`);
  for (const m of circuit.mosfets) {
    const model = m.polarity === 'pmos' ? 'MP_MM' : 'MN_MM';
    lines.push(
      `${m.name} ${nName(m.d)} ${nName(m.g)} ${nName(m.s)} ${nName(m.b)} ${model} W=${m.wUm}u L=${m.lUm}u M=${m.mult}`,
    );
  }

  lines.push(``, `* Crossbar Switches (R_on=${deck.rOnSwitch} Ohm) & Off-Chip Resistors`);
  for (const r of circuit.resistors) {
    lines.push(`${r.name.replace(/[\[\]:]/g, '_')} ${nName(r.a)} ${nName(r.b)} ${fmtEng(r.r)}`);
  }

  lines.push(``, `* Parasitic & Off-Chip Capacitors`);
  for (const c of circuit.capacitors) {
    const ic = c.initialV !== undefined ? ` IC=${c.initialV}` : '';
    lines.push(`${c.name.replace(/[\[\]:]/g, '_')} ${nName(c.a)} ${nName(c.b)} ${fmtEng(c.c)}${ic}`);
  }

  lines.push(``);
  if (bench.mode === 'dc') {
    const step = (bench.dc.stop - bench.dc.start) / Math.max(1, bench.dc.points - 1);
    const srcName =
      bench.dc.kind === 'ibias'
        ? 'I_UA0'
        : bench.dc.kind === 'pad_i'
          ? `I_${bench.dc.pin.replace(/[\[\]]/g, '_')}`
          : `V_${bench.dc.pin.replace(/[\[\]]/g, '_')}`;
    lines.push(`.dc ${srcName} ${bench.dc.start} ${bench.dc.stop} ${step.toPrecision(4)}`);
  } else {
    const tStop = bench.tran.tStopMs * 1e-3;
    const tStep = bench.tran.maxStepUs * 1e-6;
    lines.push(`.tran ${fmtEng(tStep)} ${fmtEng(tStop)} UIC`);
  }
  lines.push(`.end`, ``);

  return lines.join('\n');
}

/** Exports simulation result traces as a standard CSV table. */
export function exportResultToCsv(result: SimResult): string {
  if (result.traces.length === 0) return '';
  const refX = result.traces[0]!.x;
  const header = [`${result.xLabel} (${result.xUnit})`, ...result.traces.map((t) => `${t.label} (${t.unit})`)];
  const rows: string[] = [header.map((h) => `"${h.replace(/"/g, '""')}"`).join(',')];
  for (let i = 0; i < refX.length; i++) {
    const cols = [String(refX[i]!), ...result.traces.map((t) => String(t.y[i] ?? ''))];
    rows.push(cols.join(','));
  }
  return rows.join('\n') + '\n';
}
