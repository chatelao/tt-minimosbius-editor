import type { AnalogUaPin } from '../../hardware/hardware-map';
import type { BusId } from '../types';

export type SimProcessDeckId = 'cmos5l_5v0' | 'sky130_3v3' | 'gf180mcu_5v0';
export type SimMode = 'dc' | 'tran';

export interface SimProcessDeck {
  id: SimProcessDeckId;
  label: string;
  vdd: number;
  vtoN: number;
  vtoP: number;
  kpN: number;
  kpP: number;
  n0N: number;
  n0P: number;
  gammaN: number;
  gammaP: number;
  phiF2: number;
  lambdaN: number; // at L = 0.5 um
  lambdaP: number; // at L = 0.5 um
  cox: number;
  cov: number; // F/m overlap cap
  cjW: number; // F/m junction cap approx per unit width
  rOnSwitch: number;
  cBus: number; // F per bus segment
  cPad: number; // F per analog pad
}

export type Ua0Mode = 'ibias_current' | 'rbias_to_vdd' | 'vbias_voltage';

export interface Ua0BiasConfig {
  mode: Ua0Mode;
  iBiasUa: number; // uA injected into ua[0] toward VGND
  rBiasOhms: number; // Ohm resistor from VAPWR to ua[0]
  vBiasV: number; // V direct voltage on ua[0]
}

export type PadStimulusKind =
  | 'hiz'
  | 'dc_v'
  | 'dc_i'
  | 'sine'
  | 'square'
  | 'triangle'
  | 'pulse';

export type PadLoadKind = 'open' | 'r_gnd' | 'r_vdd' | 'c_gnd' | 'rc_gnd';

export interface PadStimulus {
  pin: Exclude<AnalogUaPin, 'ua[0]'>;
  kind: PadStimulusKind;
  dcV: number;
  dcIUa: number;
  rSeries: number; // Ohm (for voltage sources; 0 -> ideal V source)
  // Waveform params
  vOffset: number;
  vAmp: number;
  vLow: number;
  vHigh: number;
  freqHz: number;
  phaseDeg: number;
  dutyPct: number; // 5..95
  riseNs: number;
  symmetryPct: number; // 0..100 for triangle (100 = sawtooth ramp)
  delayMs: number;
  pulseWidthMs: number;
  // Passive load for Hi-Z / probe mode
  loadKind: PadLoadKind;
  loadR: number;
  loadC: number;
}

export type OffchipNode = 'VAPWR' | 'VGND' | AnalogUaPin;

export interface OffchipLink {
  id: string;
  kind: 'resistor' | 'capacitor' | 'wire';
  nodeA: OffchipNode;
  nodeB: OffchipNode;
  value: number; // Ohms for R, Farads for C
  initialV?: number; // Initial capacitor voltage V(nodeA) - V(nodeB) at t = 0
}

export type DcSweepKind = 'pad_v' | 'pad_i' | 'ibias' | 'diff_v';

export interface DcSweepSpec {
  kind: DcSweepKind;
  pin: Exclude<AnalogUaPin, 'ua[0]'>; // primary pin (or positive pin for diff_v)
  pinNeg: Exclude<AnalogUaPin, 'ua[0]'>; // negative pin for diff_v
  vCm: number; // common-mode voltage for diff_v
  start: number; // V or uA
  stop: number; // V or uA
  points: number; // 21..251
  bidirectional: boolean; // hysteresis forward + reverse sweep
  // Secondary parameter step (Kennlinienschar)
  stepEnabled: boolean;
  stepKind: 'pad_v' | 'pad_i' | 'ibias';
  stepPin: Exclude<AnalogUaPin, 'ua[0]'>;
  stepStart: number;
  stepStop: number;
  stepCount: number; // 2..6
  // Overlays
  showGain: boolean;
  showIdd: boolean;
  yUnit: 'V' | 'uA';
  yPin: Exclude<AnalogUaPin, 'ua[0]'>;
}

export interface TranSpec {
  tStopMs: number;
  maxStepUs: number;
  showIdd: boolean;
  probePins: Array<Exclude<AnalogUaPin, 'ua[0]'>>;
}

export interface SimBenchConfig {
  mode: SimMode;
  deckId: SimProcessDeckId;
  benchPresetId: string;
  ua0: Ua0BiasConfig;
  pads: Record<Exclude<AnalogUaPin, 'ua[0]'>, PadStimulus>;
  links: OffchipLink[];
  dc: DcSweepSpec;
  tran: TranSpec;
}

export interface SimTrace {
  id: string;
  label: string;
  color: string;
  axis: 'left' | 'right';
  unit: 'V' | 'uA' | 'mA' | 'V/V' | 'uS';
  dashed?: boolean;
  x: number[];
  y: number[];
  bus?: BusId;
}

export interface SimKpis {
  solveMs: number;
  points: number;
  converged: boolean;
  // DC KPIs
  vmV?: number;
  peakGain?: number;
  iddMaxUa?: number;
  // Transient KPIs
  freqHz?: number;
  vppV?: number;
  dutyPct?: number;
  dcMeanV?: number;
}

export interface SimResult {
  mode: SimMode;
  deckId: SimProcessDeckId;
  vdd: number;
  xLabel: string;
  xUnit: 'V' | 'uA' | 'ms';
  yLeftLabel: string;
  yLeftUnit: 'V' | 'uA' | 'mA';
  yRightLabel?: string;
  yRightUnit?: 'V/V' | 'uA' | 'mA' | 'uS';
  traces: SimTrace[];
  kpis: SimKpis;
  blockedByDrc: boolean;
  blockingReasons: string[];
  warnings: string[];
  error?: string;
  nodeNames: string[];
}
