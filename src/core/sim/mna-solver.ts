import type { AnalogUaPin } from '../../hardware/hardware-map';
import type { DrcReport, MiniMosbiusConfig } from '../types';
import { buildSimCircuit, evalPadWaveform, PAD_BUS_MAP, type SimCircuit } from './circuit-builder';
import { evaluateMosfetEkv, SIM_PROCESS_DECKS } from './models';
import type { SimBenchConfig, SimKpis, SimResult, SimTrace } from './types';

const GMIN_BASE = 1e-12;
const V_TOL = 1e-6;
const I_TOL = 1e-10;
const WALL_BUDGET_MS = 500;

const TRACE_COLORS = [
  '#0284c7', // sky
  '#dc2626', // red
  '#7c3aed', // purple
  '#0d9488', // teal
  '#d97706', // amber
  '#16a34a', // green
];

/** Dense Float64 Gaussian elimination with partial pivoting (fast for N <= 60). */
function solveLinear(mat: Float64Array, rhs: Float64Array, n: number): Float64Array | null {
  const a = new Float64Array(mat);
  const b = new Float64Array(rhs);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let pivotAbs = Math.abs(a[col * n + col]!);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(a[r * n + col]!);
      if (val > pivotAbs) {
        pivotAbs = val;
        pivotRow = r;
      }
    }
    if (pivotAbs < 1e-24 || !Number.isFinite(pivotAbs)) {
      return null;
    }
    if (pivotRow !== col) {
      for (let c = col; c < n; c++) {
        const tmp = a[col * n + c]!;
        a[col * n + c] = a[pivotRow * n + c]!;
        a[pivotRow * n + c] = tmp;
      }
      const tb = b[col]!;
      b[col] = b[pivotRow]!;
      b[pivotRow] = tb;
    }
    const diag = a[col * n + col]!;
    for (let r = col + 1; r < n; r++) {
      const factor = a[r * n + col]! / diag;
      if (factor === 0) continue;
      for (let c = col + 1; c < n; c++) {
        a[r * n + c] = a[r * n + c]! - factor * a[col * n + c]!;
      }
      b[r] = b[r]! - factor * b[col]!;
    }
  }

  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let sum = b[r]!;
    for (let c = r + 1; c < n; c++) {
      sum -= a[r * n + c]! * x[c]!;
    }
    const diag = a[r * n + r]!;
    if (Math.abs(diag) < 1e-24 || !Number.isFinite(diag)) return null;
    x[r] = sum / diag;
    if (!Number.isFinite(x[r]!)) return null;
  }
  return x;
}

function getV(x: Float64Array, idx: number): number {
  return idx < 0 ? 0 : x[idx]!;
}

function addG(mat: Float64Array, n: number, r: number, c: number, val: number) {
  if (r >= 0 && c >= 0) {
    mat[r * n + c] = mat[r * n + c]! + val;
  }
}

function addRhs(rhs: Float64Array, r: number, val: number) {
  if (r >= 0) {
    rhs[r] = rhs[r]! + val;
  }
}

function clampStep(vOld: number, vNew: number, maxStep = 0.25): number {
  const diff = vNew - vOld;
  if (diff > maxStep) return vOld + maxStep;
  if (diff < -maxStep) return vOld - maxStep;
  return vNew;
}

interface CapHistory {
  prevV: Float64Array;
  prevI: Float64Array;
}

interface SolvePointOpts {
  circuit: SimCircuit;
  guess?: Float64Array;
  gmin?: number;
  sourceScale?: number;
  maxIters?: number;
  vOverrides?: Map<number, number>; // by branchIdx
  iOverrides?: Map<string, number>; // by isource.name
  // Transient integration params
  dt?: number;
  method?: 'be' | 'trap';
  capHist?: CapHistory;
}

function solveNewtonPoint(opts: SolvePointOpts): { x: Float64Array; iters: number; ok: boolean } {
  const {
    circuit,
    gmin = GMIN_BASE,
    sourceScale = 1,
    maxIters = 60,
    vOverrides,
    iOverrides,
    dt,
    method = 'be',
    capHist,
  } = opts;
  const { numNodes, numVSources } = circuit;
  const dim = numNodes + numVSources;
  const x = opts.guess ? new Float64Array(opts.guess) : new Float64Array(dim);
  const mat = new Float64Array(dim * dim);
  const rhs = new Float64Array(dim);

  let ok = false;
  let iter = 0;

  for (iter = 0; iter < maxIters; iter++) {
    mat.fill(0);
    rhs.fill(0);

    // 1. Gmin to ground on every node
    for (let i = 0; i < numNodes; i++) {
      mat[i * dim + i] = mat[i * dim + i]! + gmin;
    }

    // 2. Resistors
    for (const r of circuit.resistors) {
      const g = 1 / r.r;
      addG(mat, dim, r.a, r.a, g);
      addG(mat, dim, r.b, r.b, g);
      addG(mat, dim, r.a, r.b, -g);
      addG(mat, dim, r.b, r.a, -g);
    }

    // 3. Independent current sources (from -> to)
    for (const isrc of circuit.isources) {
      const val = (iOverrides?.get(isrc.name) ?? isrc.dcValue) * sourceScale;
      addRhs(rhs, isrc.from, -val);
      addRhs(rhs, isrc.to, val);
    }

    // 4. Independent voltage sources
    for (const vs of circuit.vsources) {
      const bRow = numNodes + vs.branchIdx;
      const val = (vOverrides?.get(vs.branchIdx) ?? vs.dcValue) * sourceScale;
      if (vs.p >= 0) {
        addG(mat, dim, vs.p, bRow, 1);
        addG(mat, dim, bRow, vs.p, 1);
      }
      if (vs.n >= 0) {
        addG(mat, dim, vs.n, bRow, -1);
        addG(mat, dim, bRow, vs.n, -1);
      }
      rhs[bRow] = val;
    }

    // 5. Capacitors (transient companion model)
    if (dt !== undefined && dt > 0 && capHist) {
      const k = method === 'trap' ? 2 : 1;
      for (let ci = 0; ci < circuit.capacitors.length; ci++) {
        const cap = circuit.capacitors[ci]!;
        const gEq = (k * cap.c) / dt;
        const iEq =
          method === 'trap'
            ? gEq * capHist.prevV[ci]! + capHist.prevI[ci]!
            : gEq * capHist.prevV[ci]!;
        addG(mat, dim, cap.a, cap.a, gEq);
        addG(mat, dim, cap.b, cap.b, gEq);
        addG(mat, dim, cap.a, cap.b, -gEq);
        addG(mat, dim, cap.b, cap.a, -gEq);
        addRhs(rhs, cap.a, iEq);
        addRhs(rhs, cap.b, -iEq);
      }
    }

    // 6. MOSFETs (4-terminal EKV v2.6 + intrinsic capacitances in transient)
    for (const m of circuit.mosfets) {
      const vd = getV(x, m.d);
      const vg = getV(x, m.g);
      const vs = getV(x, m.s);
      const vb = getV(x, m.b);
      const ev = evaluateMosfetEkv(m.polarity, vd, vg, vs, vb, m.wUm, m.lUm, m.mult, circuit.deck);

      // Linearize ids around (vd, vg, vs, vb):
      // ids_lin = gD*Vd + gG*Vg + gS*Vs + gB*Vb + iEq, where iEq = ids - (gD*vd + gG*vg + gS*vs + gB*vb)
      const iEq = ev.ids - (ev.gD * vd + ev.gG * vg + ev.gS * vs + ev.gB * vb);
      // KCL: +ids leaves D, -ids leaves S
      addG(mat, dim, m.d, m.d, ev.gD);
      addG(mat, dim, m.d, m.g, ev.gG);
      addG(mat, dim, m.d, m.s, ev.gS);
      addG(mat, dim, m.d, m.b, ev.gB);
      addRhs(rhs, m.d, -iEq);

      addG(mat, dim, m.s, m.d, -ev.gD);
      addG(mat, dim, m.s, m.g, -ev.gG);
      addG(mat, dim, m.s, m.s, -ev.gS);
      addG(mat, dim, m.s, m.b, -ev.gB);
      addRhs(rhs, m.s, iEq);

      // Intrinsic MOSFET capacitances stamped with Backward Euler for unconditional transient stability
      if (dt !== undefined && dt > 0 && capHist) {
        const stampMosCap = (a: number, b: number, cVal: number, prevV: number) => {
          if (cVal <= 0) return;
          const gC = cVal / dt;
          const iC = gC * prevV;
          addG(mat, dim, a, a, gC);
          addG(mat, dim, b, b, gC);
          addG(mat, dim, a, b, -gC);
          addG(mat, dim, b, a, -gC);
          addRhs(rhs, a, iC);
          addRhs(rhs, b, -iC);
        };
        const pV = capHist.prevV;
        // Store gate-source / gate-drain / bulk prev voltages relative to previous node snapshot
        const prevG = getV(pV, m.g); // wait: capHist.prevV holds cap voltages, so we use opts.guess for simple BE stamp
        void prevG;
        if (opts.guess) {
          stampMosCap(m.g, m.s, ev.cgs, getV(opts.guess, m.g) - getV(opts.guess, m.s));
          stampMosCap(m.g, m.d, ev.cgd, getV(opts.guess, m.g) - getV(opts.guess, m.d));
          stampMosCap(m.s, m.b, ev.csb, getV(opts.guess, m.s) - getV(opts.guess, m.b));
          stampMosCap(m.d, m.b, ev.cdb, getV(opts.guess, m.d) - getV(opts.guess, m.b));
        }
      }
    }

    const next = solveLinear(mat, rhs, dim);
    if (!next) {
      return { x, iters: iter + 1, ok: false };
    }

    let maxDv = 0;
    let maxDi = 0;
    const dampedMax = iter > 25 ? 0.15 : 0.35;
    for (let i = 0; i < numNodes; i++) {
      const dv = Math.abs(next[i]! - x[i]!);
      if (dv > maxDv) maxDv = dv;
      x[i] = clampStep(x[i]!, next[i]!, dampedMax);
    }
    for (let i = numNodes; i < dim; i++) {
      const di = Math.abs(next[i]! - x[i]!);
      if (di > maxDi) maxDi = di;
      x[i] = next[i]!;
    }

    if (maxDv < V_TOL && maxDi < I_TOL) {
      ok = true;
      break;
    }
  }

  return { x, iters: iter + 1, ok };
}

/** Robust DC operating point solver: Direct NR -> Gmin stepping -> Source stepping. */
export function solveDcOperatingPoint(
  circuit: SimCircuit,
  guess?: Float64Array,
  vOverrides?: Map<number, number>,
  iOverrides?: Map<string, number>,
): { x: Float64Array; ok: boolean } {
  const dim = circuit.numNodes + circuit.numVSources;
  const init = guess ? new Float64Array(guess) : new Float64Array(dim);
  if (!guess) {
    // Seed power rail & approximate mid-rail bias for faster convergence
    for (let i = 0; i < circuit.numNodes; i++) init[i] = circuit.deck.vdd * 0.5;
    if (circuit.vapwrIdx >= 0) init[circuit.vapwrIdx] = circuit.deck.vdd;
    if (circuit.ua0Idx >= 0) init[circuit.ua0Idx] = 0.85;
  }

  // 1. Direct Newton-Raphson
  const direct = solveNewtonPoint({ circuit, guess: init, vOverrides, iOverrides, maxIters: 60 });
  if (direct.ok) return { x: direct.x, ok: true };

  // 2. Gmin stepping fallback
  let cur: Float64Array = new Float64Array(init);
  const gSteps = [1e-6, 1e-7, 1e-8, 1e-10, 1e-12];
  let gminOk = true;
  for (const g of gSteps) {
    const r = solveNewtonPoint({ circuit, guess: cur, gmin: g, vOverrides, iOverrides, maxIters: 50 });
    cur = new Float64Array(r.x);
    if (!r.ok) {
      gminOk = false;
      break;
    }
  }
  if (gminOk) return { x: cur, ok: true };

  // 3. Source stepping fallback
  cur = new Float64Array(dim);
  let srcOk = true;
  for (let s = 1; s <= 10; s++) {
    const alpha = s / 10;
    const r = solveNewtonPoint({
      circuit,
      guess: cur,
      sourceScale: alpha,
      gmin: 1e-11,
      vOverrides,
      iOverrides,
      maxIters: 50,
    });
    cur = new Float64Array(r.x);
    if (!r.ok) {
      srcOk = false;
      break;
    }
  }
  if (srcOk) return { x: cur, ok: true };

  return { x: direct.x, ok: false };
}

/** Measures current (uA) flowing INTO a pad pin (positive = sunk into chip). */
function readPadCurrentUa(circuit: SimCircuit, x: Float64Array, pin: Exclude<AnalogUaPin, 'ua[0]'>): number {
  const vs = circuit.vsources.find((v) => v.kind === 'pad' && v.padPin === pin);
  if (vs) {
    // MNA branch current flows FROM p TO n inside source, so -iBranch flows OUT of p (INTO chip)
    return -x[circuit.numNodes + vs.branchIdx]! * 1e6;
  }
  const isrc = circuit.isources.find((s) => s.kind === 'pad' && s.padPin === pin);
  if (isrc) return isrc.dcValue * 1e6;
  return 0;
}

/** Measures total supply current (uA) leaving VAPWR source into the chip. */
function readIddUa(circuit: SimCircuit, x: Float64Array): number {
  const vs = circuit.vsources.find((v) => v.kind === 'vdd');
  if (!vs) return 0;
  return Math.max(0, -x[circuit.numNodes + vs.branchIdx]! * 1e6);
}

export function runDcSweep(
  cfg: MiniMosbiusConfig,
  bench: SimBenchConfig,
  drc: DrcReport,
): SimResult {
  const t0 = performance.now();
  const deck = SIM_PROCESS_DECKS[bench.deckId];
  const warnings = drc.issues.filter((i) => i.severity === 'WARNING').map((i) => i.title);

  if (drc.hasHardBlock) {
    return {
      mode: 'dc',
      deckId: bench.deckId,
      vdd: deck.vdd,
      xLabel: 'Input',
      xUnit: 'V',
      yLeftLabel: 'Output',
      yLeftUnit: 'V',
      traces: [],
      kpis: { solveMs: 0, points: 0, converged: false },
      blockedByDrc: true,
      blockingReasons: drc.issues.filter((i) => i.severity === 'ERROR').map((i) => i.title),
      warnings,
      nodeNames: [],
    };
  }

  const dc = bench.dc;
  const pts = Math.max(11, Math.min(251, Math.round(dc.points)));
  const stepCount = dc.stepEnabled ? Math.max(2, Math.min(6, Math.round(dc.stepCount))) : 1;
  const stepValues: number[] = [];
  for (let s = 0; s < stepCount; s++) {
    stepValues.push(
      stepCount === 1
        ? 0
        : dc.stepStart + ((dc.stepStop - dc.stepStart) * s) / (stepCount - 1),
    );
  }

  const traces: SimTrace[] = [];
  const xUnit: 'V' | 'uA' = dc.kind === 'pad_i' || dc.kind === 'ibias' ? 'uA' : 'V';
  const xLabel =
    dc.kind === 'diff_v'
      ? `V_id = V(${dc.pin}) − V(${dc.pinNeg})`
      : dc.kind === 'ibias'
        ? 'I_BIAS (ua[0])'
        : dc.kind === 'pad_i'
          ? `I(${dc.pin})`
          : `V(${dc.pin})`;

  const yLeftUnit: 'V' | 'uA' = dc.yUnit;
  const yLeftLabel = yLeftUnit === 'uA' ? `I(${dc.yPin})` : `V(${dc.yPin})`;

  let allConverged = true;
  let globalIddMax = 0;
  let peakGain = 0;
  let vmV: number | undefined;
  let nodeNames: string[] = [];

  for (let s = 0; s < stepCount; s++) {
    const stepVal = stepValues[s]!;
    const stepLabel = dc.stepEnabled
      ? dc.stepKind === 'ibias'
        ? `I_B=${stepVal.toFixed(0)}µA`
        : dc.stepKind === 'pad_i'
          ? `I(${dc.stepPin})=${stepVal.toFixed(0)}µA`
          : `V(${dc.stepPin})=${stepVal.toFixed(2)}V`
      : '';

    const directions: Array<'fwd' | 'rev'> = dc.bidirectional ? ['fwd', 'rev'] : ['fwd'];

    for (const dir of directions) {
      const xs: number[] = [];
      const ys: number[] = [];
      const idds: number[] = [];
      let prevX: Float64Array | undefined;

      for (let i = 0; i < pts; i++) {
        if (performance.now() - t0 > WALL_BUDGET_MS * 4) break;
        const frac = dir === 'fwd' ? i / (pts - 1) : 1 - i / (pts - 1);
        const sweepVal = dc.start + (dc.stop - dc.start) * frac;

        const padV: Partial<Record<Exclude<AnalogUaPin, 'ua[0]'>, number>> = {};
        const padI: Partial<Record<Exclude<AnalogUaPin, 'ua[0]'>, number>> = {};
        let iBiasOverride: number | undefined;

        if (dc.stepEnabled) {
          if (dc.stepKind === 'ibias') iBiasOverride = stepVal;
          else if (dc.stepKind === 'pad_i') padI[dc.stepPin] = stepVal;
          else padV[dc.stepPin] = stepVal;
        }

        if (dc.kind === 'pad_v') padV[dc.pin] = sweepVal;
        else if (dc.kind === 'pad_i') padI[dc.pin] = sweepVal;
        else if (dc.kind === 'ibias') iBiasOverride = sweepVal;
        else if (dc.kind === 'diff_v') {
          padV[dc.pin] = Math.max(0, Math.min(deck.vdd, dc.vCm + sweepVal * 0.5));
          padV[dc.pinNeg] = Math.max(0, Math.min(deck.vdd, dc.vCm - sweepVal * 0.5));
        }

        const circuit = buildSimCircuit(cfg, bench, deck, { padV, padI, iBiasUa: iBiasOverride });
        nodeNames = circuit.nodeNames;
        const sol = solveDcOperatingPoint(circuit, prevX);
        if (!sol.ok) allConverged = false;
        prevX = sol.x;

        const yVal =
          yLeftUnit === 'uA'
            ? readPadCurrentUa(circuit, sol.x, dc.yPin)
            : getV(sol.x, circuit.padIdx[dc.yPin]);
        const iddVal = readIddUa(circuit, sol.x);
        if (iddVal > globalIddMax) globalIddMax = iddVal;

        xs.push(sweepVal);
        ys.push(yVal);
        idds.push(iddVal);
      }

      const color = TRACE_COLORS[s % TRACE_COLORS.length]!;
      const dirSuffix = dc.bidirectional ? (dir === 'fwd' ? ' ↗' : ' ↙') : '';
      traces.push({
        id: `dc-${s}-${dir}`,
        label: stepLabel ? `${yLeftLabel} (${stepLabel})${dirSuffix}` : `${yLeftLabel}${dirSuffix}`,
        color,
        axis: 'left',
        unit: yLeftUnit,
        dashed: dir === 'rev',
        x: xs,
        y: ys,
        bus: PAD_BUS_MAP[dc.yPin],
      });

      // Primary trace KPIs (first step, forward sweep)
      if (s === 0 && dir === 'fwd' && xs.length >= 3) {
        const gainY: number[] = [];
        for (let i = 0; i < xs.length; i++) {
          const i0 = Math.max(0, i - 1);
          const i1 = Math.min(xs.length - 1, i + 1);
          const dx = xs[i1]! - xs[i0]!;
          const g = Math.abs(dx) > 1e-12 ? (ys[i1]! - ys[i0]!) / dx : 0;
          gainY.push(g);
          if (Math.abs(g) > Math.abs(peakGain)) peakGain = g;
        }
        if (yLeftUnit === 'V') {
          for (let i = 1; i < xs.length; i++) {
            const d0 = ys[i - 1]! - xs[i - 1]!;
            const d1 = ys[i]! - xs[i]!;
            if (d0 * d1 <= 0) {
              const t = Math.abs(d1 - d0) > 1e-12 ? -d0 / (d1 - d0) : 0.5;
              vmV = xs[i - 1]! + t * (xs[i]! - xs[i - 1]!);
              break;
            }
          }
        }
        if (dc.showGain) {
          traces.push({
            id: 'dc-gain',
            label: yLeftUnit === 'V' ? 'Gain (dV/dV)' : 'Slope (dI/dV)',
            color: '#ea580c',
            axis: 'right',
            unit: yLeftUnit === 'V' ? 'V/V' : 'uS',
            dashed: true,
            x: xs,
            y: gainY,
          });
        }
        if (dc.showIdd) {
          traces.push({
            id: 'dc-idd',
            label: 'I_DD (VAPWR)',
            color: '#dc2626',
            axis: 'right',
            unit: 'uA',
            dashed: true,
            x: xs,
            y: idds,
          });
        }
      }
    }
  }

  const solveMs = Math.round((performance.now() - t0) * 10) / 10;
  const kpis: SimKpis = {
    solveMs,
    points: pts * stepCount,
    converged: allConverged,
    vmV,
    peakGain,
    iddMaxUa: globalIddMax,
  };

  return {
    mode: 'dc',
    deckId: bench.deckId,
    vdd: deck.vdd,
    xLabel,
    xUnit,
    yLeftLabel,
    yLeftUnit,
    yRightLabel: dc.showGain ? (yLeftUnit === 'V' ? 'Gain (V/V)' : 'g (µS)') : dc.showIdd ? 'I_DD (µA)' : undefined,
    yRightUnit: dc.showGain ? (yLeftUnit === 'V' ? 'V/V' : 'uS') : dc.showIdd ? 'uA' : undefined,
    traces,
    kpis,
    blockedByDrc: false,
    blockingReasons: [],
    warnings,
    nodeNames,
  };
}

export function runTransient(
  cfg: MiniMosbiusConfig,
  bench: SimBenchConfig,
  drc: DrcReport,
): SimResult {
  const t0 = performance.now();
  const deck = SIM_PROCESS_DECKS[bench.deckId];
  const warnings = drc.issues.filter((i) => i.severity === 'WARNING').map((i) => i.title);

  if (drc.hasHardBlock) {
    return {
      mode: 'tran',
      deckId: bench.deckId,
      vdd: deck.vdd,
      xLabel: 'Time',
      xUnit: 'ms',
      yLeftLabel: 'Voltage',
      yLeftUnit: 'V',
      traces: [],
      kpis: { solveMs: 0, points: 0, converged: false },
      blockedByDrc: true,
      blockingReasons: drc.issues.filter((i) => i.severity === 'ERROR').map((i) => i.title),
      warnings,
      nodeNames: [],
    };
  }

  const circuit = buildSimCircuit(cfg, bench, deck);
  const tStop = Math.max(1e-6, bench.tran.tStopMs * 1e-3);
  const maxStep = Math.max(1e-9, Math.min(tStop / 40, bench.tran.maxStepUs * 1e-6));
  const minStep = Math.max(1e-11, tStop / 4000);

  // Initial DC operating point; if any capacitor defines an explicit initialV (.ic),
  // compute a consistent initial operating point with those grounded capacitors pre-charged
  // so connected pads/wires/parasitics don't discharge multi-amp spikes at t=0.
  const icOverride = new Map<number, number>();
  const extraTempV = circuit.vsources.length;
  let addedIc = 0;
  for (const cap of circuit.capacitors) {
    if (cap.initialV !== undefined && cap.a >= 0 && cap.b < 0) {
      icOverride.set(circuit.numVSources + addedIc, cap.initialV);
      addedIc++;
    }
  }
  let dcOp: { x: Float64Array; ok: boolean };
  if (addedIc > 0) {
    const icCircuit: SimCircuit = {
      ...circuit,
      numVSources: circuit.numVSources + addedIc,
      vsources: [
        ...circuit.vsources,
        ...circuit.capacitors
          .filter((cap) => cap.initialV !== undefined && cap.a >= 0 && cap.b < 0)
          .map((cap, idx) => ({
            name: `__IC_${idx}`,
            p: cap.a,
            n: -1,
            branchIdx: extraTempV + idx,
            kind: 'pad' as const,
            dcValue: cap.initialV!,
          })),
      ],
    };
    const icSol = solveDcOperatingPoint(icCircuit);
    const trimmed = new Float64Array(circuit.numNodes + circuit.numVSources);
    for (let i = 0; i < circuit.numNodes; i++) trimmed[i] = icSol.x[i]!;
    for (let i = 0; i < circuit.numVSources; i++) {
      trimmed[circuit.numNodes + i] = icSol.x[icCircuit.numNodes + i]!;
    }
    dcOp = { x: trimmed, ok: icSol.ok };
  } else {
    dcOp = solveDcOperatingPoint(circuit);
  }
  void icOverride;

  const dim = circuit.numNodes + circuit.numVSources;
  let prevX = new Float64Array(dcOp.x);

  // Initialize EVERY capacitor's history consistently from prevX
  const capHist: CapHistory = {
    prevV: new Float64Array(circuit.capacitors.length),
    prevI: new Float64Array(circuit.capacitors.length),
  };
  for (let ci = 0; ci < circuit.capacitors.length; ci++) {
    const cap = circuit.capacitors[ci]!;
    capHist.prevV[ci] =
      cap.initialV !== undefined ? cap.initialV : getV(prevX, cap.a) - getV(prevX, cap.b);
    capHist.prevI[ci] = 0;
  }

  const probePins =
    bench.tran.probePins.length > 0
      ? bench.tran.probePins
      : (['ua[1]', 'ua[2]', 'ua[4]', 'ua[5]'] as Array<Exclude<AnalogUaPin, 'ua[0]'>>);

  const timesMs: number[] = [0];
  const probeSeries: Record<string, number[]> = {};
  for (const pin of probePins) {
    probeSeries[pin] = [getV(prevX, circuit.padIdx[pin])];
  }
  const iddSeries: number[] = [readIddUa(circuit, prevX)];

  let t = 0;
  let dt = Math.min(maxStep, tStop / 400);
  let stepIdx = 0;
  let allOk = dcOp.ok;

  const vOverrides = new Map<number, number>();
  const MAX_STEPS = 2000;

  while (t < tStop - 1e-15 && stepIdx < MAX_STEPS) {
    if (performance.now() - t0 > WALL_BUDGET_MS) break;
    if (t + dt > tStop) dt = tStop - t;
    const tNext = t + dt;

    // Evaluate time-varying voltage sources at tNext
    vOverrides.clear();
    for (const vs of circuit.vsources) {
      if (vs.kind === 'pad' && vs.padPin) {
        const stim = bench.pads[vs.padPin];
        if (stim.kind !== 'dc_v' && stim.kind !== 'dc_i' && stim.kind !== 'hiz') {
          vOverrides.set(vs.branchIdx, evalPadWaveform(stim, tNext));
        }
      }
    }

    const method: 'be' | 'trap' = stepIdx < 2 ? 'be' : 'trap';
    const sol = solveNewtonPoint({
      circuit,
      guess: prevX,
      vOverrides,
      maxIters: 45,
      dt,
      method,
      capHist,
    });

    let maxDv = 0;
    for (let i = 0; i < circuit.numNodes; i++) {
      const d = Math.abs(sol.x[i]! - prevX[i]!);
      if (d > maxDv) maxDv = d;
    }

    if (!sol.ok && dt > minStep * 1.1) {
      dt = Math.max(minStep, dt * 0.5);
      continue;
    }

    if (!sol.ok) allOk = false;

    // Update capacitor histories
    for (let ci = 0; ci < circuit.capacitors.length; ci++) {
      const cap = circuit.capacitors[ci]!;
      const vNew = getV(sol.x, cap.a) - getV(sol.x, cap.b);
      const vOld = capHist.prevV[ci]!;
      const iOld = capHist.prevI[ci]!;
      const iNew =
        method === 'trap' ? (2 * cap.c * (vNew - vOld)) / dt - iOld : (cap.c * (vNew - vOld)) / dt;
      capHist.prevV[ci] = vNew;
      capHist.prevI[ci] = Number.isFinite(iNew) ? iNew : 0;
    }

    t = tNext;
    prevX.set(sol.x);
    stepIdx++;

    timesMs.push(t * 1e3);
    for (const pin of probePins) {
      probeSeries[pin]!.push(getV(prevX, circuit.padIdx[pin]));
    }
    iddSeries.push(readIddUa(circuit, prevX));

    // Adaptive step control
    if (sol.iters <= 5 && maxDv < 0.15) {
      dt = Math.min(maxStep, dt * 1.5);
    } else if (sol.iters > 18 || maxDv > 0.35) {
      dt = Math.max(minStep, dt * 0.6);
    }
  }

  // Silence unused var lint if dim referenced
  void dim;

  const traces: SimTrace[] = probePins.map((pin, idx) => ({
    id: `tran-${pin}`,
    label: `V(${pin} · ${PAD_BUS_MAP[pin]})`,
    color: TRACE_COLORS[idx % TRACE_COLORS.length]!,
    axis: 'left',
    unit: 'V',
    x: timesMs,
    y: probeSeries[pin]!,
    bus: PAD_BUS_MAP[pin],
  }));

  if (bench.tran.showIdd) {
    traces.push({
      id: 'tran-idd',
      label: 'I_DD (VAPWR)',
      color: '#dc2626',
      axis: 'right',
      unit: 'uA',
      dashed: true,
      x: timesMs,
      y: iddSeries,
    });
  }

  // Compute transient KPIs on the primary (last) output probe with highest swing
  let bestPin = probePins[0]!;
  let bestSwing = -1;
  for (const pin of probePins) {
    const arr = probeSeries[pin]!;
    let mn = Infinity;
    let mx = -Infinity;
    for (const v of arr) {
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    if (mx - mn > bestSwing) {
      bestSwing = mx - mn;
      bestPin = pin;
    }
  }

  const refArr = probeSeries[bestPin]!;
  let vMin = Infinity;
  let vMax = -Infinity;
  let sum = 0;
  for (const v of refArr) {
    if (v < vMin) vMin = v;
    if (v > vMax) vMax = v;
    sum += v;
  }
  const dcMeanV = refArr.length > 0 ? sum / refArr.length : 0;
  const vppV = Math.max(0, vMax - vMin);
  const mid = (vMin + vMax) * 0.5;

  // Detect rising threshold crossings for frequency & duty cycle
  let freqHz: number | undefined;
  let dutyPct: number | undefined;
  if (vppV > 0.25 && refArr.length > 10) {
    const riseTimes: number[] = [];
    let highCount = 0;
    for (let i = 1; i < refArr.length; i++) {
      if (refArr[i]! >= mid) highCount++;
      if (refArr[i - 1]! < mid && refArr[i]! >= mid) {
        const tCross =
          timesMs[i - 1]! +
          ((mid - refArr[i - 1]!) / (refArr[i]! - refArr[i - 1]!)) *
            (timesMs[i]! - timesMs[i - 1]!);
        riseTimes.push(tCross);
      }
    }
    if (riseTimes.length >= 2) {
      const avgPeriodMs =
        (riseTimes[riseTimes.length - 1]! - riseTimes[0]!) / (riseTimes.length - 1);
      if (avgPeriodMs > 0) freqHz = 1000 / avgPeriodMs;
    }
    dutyPct = (highCount / (refArr.length - 1)) * 100;
  }

  const solveMs = Math.round((performance.now() - t0) * 10) / 10;
  return {
    mode: 'tran',
    deckId: bench.deckId,
    vdd: deck.vdd,
    xLabel: 'Time',
    xUnit: 'ms',
    yLeftLabel: 'Voltage',
    yLeftUnit: 'V',
    yRightLabel: bench.tran.showIdd ? 'I_DD (µA)' : undefined,
    yRightUnit: bench.tran.showIdd ? 'uA' : undefined,
    traces,
    kpis: {
      solveMs,
      points: timesMs.length,
      converged: allOk,
      freqHz,
      vppV,
      dutyPct,
      dcMeanV,
    },
    blockedByDrc: false,
    blockingReasons: [],
    warnings,
    nodeNames: circuit.nodeNames,
  };
}

export function runSimulation(
  cfg: MiniMosbiusConfig,
  bench: SimBenchConfig,
  drc: DrcReport,
): SimResult {
  return bench.mode === 'dc' ? runDcSweep(cfg, bench, drc) : runTransient(cfg, bench, drc);
}
