import type { AnalogUaPin } from '../../hardware/hardware-map';
import type { MiniMosbiusConfig } from '../types';
import { SIM_PROCESS_DECKS } from './models';
import type { PadStimulus, SimBenchConfig, SimProcessDeckId } from './types';

function makeDefaultPad(pin: Exclude<AnalogUaPin, 'ua[0]'>, vdd: number): PadStimulus {
  return {
    pin,
    kind: 'hiz',
    dcV: vdd * 0.5,
    dcIUa: 0,
    rSeries: 1,
    vOffset: vdd * 0.5,
    vAmp: vdd * 0.2,
    vLow: 0,
    vHigh: vdd,
    freqHz: 1000,
    phaseDeg: 0,
    dutyPct: 50,
    riseNs: 50,
    symmetryPct: 50,
    delayMs: 0.1,
    pulseWidthMs: 0.5,
    loadKind: 'open',
    loadR: 100_000,
    loadC: 10e-12,
  };
}

export function createBaseSimBench(deckId: SimProcessDeckId = 'sky130_3v3'): SimBenchConfig {
  const vdd = SIM_PROCESS_DECKS[deckId].vdd;
  return {
    mode: 'dc',
    deckId,
    benchPresetId: 'auto',
    ua0: {
      mode: 'ibias_current',
      iBiasUa: 10,
      rBiasOhms: 220_000,
      vBiasV: 0.85,
    },
    pads: {
      'ua[1]': makeDefaultPad('ua[1]', vdd),
      'ua[2]': makeDefaultPad('ua[2]', vdd),
      'ua[3]': makeDefaultPad('ua[3]', vdd),
      'ua[4]': makeDefaultPad('ua[4]', vdd),
      'ua[5]': makeDefaultPad('ua[5]', vdd),
    },
    links: [],
    dc: {
      kind: 'pad_v',
      pin: 'ua[1]',
      pinNeg: 'ua[2]',
      vCm: vdd * 0.5,
      start: 0,
      stop: vdd,
      points: 101,
      bidirectional: false,
      stepEnabled: false,
      stepKind: 'pad_v',
      stepPin: 'ua[2]',
      stepStart: 0.5,
      stepStop: vdd * 0.85,
      stepCount: 4,
      showGain: true,
      showIdd: false,
      yUnit: 'V',
      yPin: 'ua[2]',
    },
    tran: {
      tStopMs: 2.0,
      maxStepUs: 10,
      showIdd: false,
      probePins: ['ua[1]', 'ua[2]', 'ua[4]', 'ua[5]'],
    },
  };
}

export interface BenchPresetOption {
  id: string;
  label: string;
}

export const SIM_BENCH_PRESETS: readonly BenchPresetOption[] = [
  { id: 'auto', label: 'Auto (Match Circuit)' },
  { id: 'mini555_astable', label: 'Mini-555: Hysteretic Astable Osc' },
  { id: 'mini555_ramp', label: 'Mini-555: Comparator Ramp Test' },
  { id: 'ring_vco', label: 'Ring Oscillator (VCO)' },
  { id: 'cmos_vtc', label: 'CMOS Inverter VTC (DC)' },
  { id: 'cmos_tran', label: 'CMOS Inverter Transient (Sine)' },
  { id: 'fet_iv_family', label: 'Single FET I_D(V_DS) Family' },
  { id: 'fet_id_vgs', label: 'Single FET I_D(V_GS) & g_m' },
  { id: 'mirror_out', label: 'Current Mirror I_out(V_out)' },
  { id: 'ota_diff_dc', label: '5T-OTA / Diff-Pair V_id Sweep' },
  { id: 'ota_follower_tran', label: '5T-OTA Follower (1 kHz Sine)' },
];

export function buildBenchForPreset(
  presetId: string,
  deckId: SimProcessDeckId,
): SimBenchConfig {
  const b = createBaseSimBench(deckId);
  const vdd = SIM_PROCESS_DECKS[deckId].vdd;
  b.benchPresetId = presetId;

  switch (presetId) {
    case 'mini555_astable': {
      // Golden Mini-555 hex (4f0000007020000004000000000000000120080800844034):
      // ota_5t: IN+(1A/ua[1]), IN-(3AB/ua[2]), out(2AB/ua[4]) -> inv(2A->6AB) -> disch(6B->4B/ua[5])
      // Schmitt feedback on ua[1] (IN+) from ua[4] (2AB), timing RC + ua[5] discharge on ua[2] (IN-)!
      b.mode = 'tran';
      b.ua0.mode = 'ibias_current';
      b.ua0.iBiasUa = 20;
      b.links = [
        { id: 'R_ext', kind: 'resistor', nodeA: 'VAPWR', nodeB: 'ua[2]', value: 100_000 },
        { id: 'C_ext', kind: 'capacitor', nodeA: 'ua[2]', nodeB: 'VGND', value: 10e-9, initialV: 0 },
        { id: 'D_wire', kind: 'wire', nodeA: 'ua[5]', nodeB: 'ua[2]', value: 0 },
        { id: 'R_th1', kind: 'resistor', nodeA: 'VAPWR', nodeB: 'ua[1]', value: 100_000 },
        { id: 'R_th2', kind: 'resistor', nodeA: 'ua[1]', nodeB: 'VGND', value: 100_000 },
        { id: 'R_hyst', kind: 'resistor', nodeA: 'ua[4]', nodeB: 'ua[1]', value: 220_000 },
      ];
      b.tran = {
        tStopMs: 2.5,
        maxStepUs: 18,
        showIdd: false,
        probePins: ['ua[1]', 'ua[2]', 'ua[4]', 'ua[5]'],
      };
      break;
    }

    case 'mini555_ramp': {
      b.mode = 'tran';
      b.ua0.mode = 'ibias_current';
      b.ua0.iBiasUa = 20;
      b.pads['ua[1]'].kind = 'triangle';
      b.pads['ua[1]'].vLow = 0.2;
      b.pads['ua[1]'].vHigh = vdd - 0.2;
      b.pads['ua[1]'].freqHz = 1000;
      b.pads['ua[1]'].symmetryPct = 50;
      b.pads['ua[2]'].kind = 'dc_v';
      b.pads['ua[2]'].dcV = vdd * 0.5;
      b.pads['ua[5]'].kind = 'hiz';
      b.pads['ua[5]'].loadKind = 'r_vdd';
      b.pads['ua[5]'].loadR = 10_000;
      b.tran = {
        tStopMs: 2.5,
        maxStepUs: 10,
        showIdd: false,
        probePins: ['ua[1]', 'ua[2]', 'ua[4]', 'ua[5]'],
      };
      break;
    }

    case 'ring_vco': {
      b.mode = 'tran';
      b.ua0.mode = 'ibias_current';
      b.ua0.iBiasUa = 15;
      b.tran = {
        tStopMs: 0.05,
        maxStepUs: 0.08,
        showIdd: false,
        probePins: ['ua[1]', 'ua[4]'],
      };
      break;
    }

    case 'cmos_vtc': {
      b.mode = 'dc';
      b.dc = {
        ...b.dc,
        kind: 'pad_v',
        pin: 'ua[4]',
        start: 0,
        stop: vdd,
        points: 101,
        bidirectional: false,
        stepEnabled: false,
        showGain: true,
        showIdd: true,
        yUnit: 'V',
        yPin: 'ua[5]',
      };
      break;
    }

    case 'cmos_tran': {
      b.mode = 'tran';
      b.pads['ua[4]'].kind = 'sine';
      b.pads['ua[4]'].vOffset = vdd * 0.5;
      b.pads['ua[4]'].vAmp = vdd * 0.4;
      b.pads['ua[4]'].freqHz = 10_000;
      b.tran = {
        tStopMs: 0.3,
        maxStepUs: 2,
        showIdd: false,
        probePins: ['ua[4]', 'ua[5]'],
      };
      break;
    }

    case 'fet_iv_family': {
      b.mode = 'dc';
      b.pads['ua[3]'].kind = 'dc_v';
      b.pads['ua[3]'].dcV = 0; // S -> VGND
      b.pads['ua[1]'].kind = 'dc_v';
      b.pads['ua[1]'].dcV = 1.5;
      b.pads['ua[2]'].kind = 'dc_v';
      b.pads['ua[2]'].dcV = 1.5;
      b.dc = {
        ...b.dc,
        kind: 'pad_v',
        pin: 'ua[2]', // V_DS
        start: 0,
        stop: vdd,
        points: 81,
        bidirectional: false,
        stepEnabled: true,
        stepKind: 'pad_v',
        stepPin: 'ua[1]', // V_GS
        stepStart: 1.0,
        stepStop: Math.min(vdd, 3.0),
        stepCount: 4,
        showGain: false,
        showIdd: false,
        yUnit: 'uA',
        yPin: 'ua[2]',
      };
      break;
    }

    case 'fet_id_vgs': {
      b.mode = 'dc';
      b.pads['ua[3]'].kind = 'dc_v';
      b.pads['ua[3]'].dcV = 0;
      b.pads['ua[2]'].kind = 'dc_v';
      b.pads['ua[2]'].dcV = vdd * 0.6;
      b.dc = {
        ...b.dc,
        kind: 'pad_v',
        pin: 'ua[1]',
        start: 0,
        stop: vdd,
        points: 101,
        bidirectional: false,
        stepEnabled: false,
        showGain: true,
        showIdd: false,
        yUnit: 'uA',
        yPin: 'ua[2]',
      };
      break;
    }

    case 'mirror_out': {
      b.mode = 'dc';
      b.pads['ua[1]'].kind = 'dc_i';
      b.pads['ua[1]'].dcIUa = 15;
      b.pads['ua[5]'].kind = 'dc_v';
      b.pads['ua[5]'].dcV = 1.5;
      b.dc = {
        ...b.dc,
        kind: 'pad_v',
        pin: 'ua[5]',
        start: 0,
        stop: vdd,
        points: 81,
        bidirectional: false,
        stepEnabled: true,
        stepKind: 'pad_i',
        stepPin: 'ua[1]',
        stepStart: 5,
        stepStop: 25,
        stepCount: 4,
        showGain: false,
        showIdd: false,
        yUnit: 'uA',
        yPin: 'ua[5]',
      };
      break;
    }

    case 'ota_diff_dc': {
      b.mode = 'dc';
      b.ua0.mode = 'ibias_current';
      b.ua0.iBiasUa = 15;
      b.pads['ua[1]'].kind = 'dc_v';
      b.pads['ua[1]'].dcV = vdd * 0.5;
      b.pads['ua[4]'].kind = 'dc_v';
      b.pads['ua[4]'].dcV = vdd * 0.5;
      b.dc = {
        ...b.dc,
        kind: 'diff_v',
        pin: 'ua[1]',
        pinNeg: 'ua[4]',
        vCm: vdd * 0.5,
        start: -0.6,
        stop: 0.6,
        points: 101,
        bidirectional: false,
        stepEnabled: false,
        showGain: true,
        showIdd: false,
        yUnit: 'V',
        yPin: 'ua[5]',
      };
      break;
    }

    case 'ota_follower_tran': {
      b.mode = 'tran';
      b.ua0.mode = 'ibias_current';
      b.ua0.iBiasUa = 20;
      b.pads['ua[1]'].kind = 'sine';
      b.pads['ua[1]'].vOffset = vdd * 0.5;
      b.pads['ua[1]'].vAmp = Math.min(0.45, vdd * 0.15);
      b.pads['ua[1]'].freqHz = 1000;
      b.pads['ua[4]'].kind = 'hiz';
      b.pads['ua[4]'].loadKind = 'c_gnd';
      b.pads['ua[4]'].loadC = 20e-12;
      b.tran = {
        tStopMs: 2.0,
        maxStepUs: 10,
        showIdd: false,
        probePins: ['ua[1]', 'ua[4]'],
      };
      break;
    }

    default:
      break;
  }

  return b;
}

/**
 * Inspects the active MiniMosbiusConfig topology and selects the best ready-to-run
 * Signalgeneratoren & Kennkurven bench automatically.
 */
export function autoConfigureSimBench(
  cfg: MiniMosbiusConfig,
  deckId?: SimProcessDeckId,
): SimBenchConfig {
  const effectiveDeck: SimProcessDeckId =
    deckId ?? (cfg.hardware_interface.pdk_target === 'gf180mcu' ? 'gf180mcu_5v0' : 'sky130_3v3');

  const ota = cfg.devices.ota_5t;
  const f = cfg.devices.standalone_mosfets;
  const otaActive = ota.left.gate.length > 0 || ota.right.gate.length > 0 || ota.right.drain.length > 0;
  const invActive =
    f.pmos_left.gate.length > 0 &&
    f.nmos_left.gate.length > 0 &&
    f.pmos_left.drain.length > 0 &&
    f.nmos_left.drain.length > 0;

  // Mini-555 signature: OTA + Inverter + nmos_right discharge + off-chip RC
  if (otaActive && invActive && f.nmos_right.drain.includes('4B') && cfg.offchip_breadboard.components.length > 0) {
    return buildBenchForPreset('mini555_astable', effectiveDeck);
  }

  // Ring oscillator signature: OTA + pmos_left + pmos_right + nmos_left + nmos_right
  if (otaActive && f.pmos_left.gate.length > 0 && f.pmos_right.gate.length > 0 && f.nmos_left.gate.length > 0 && f.nmos_right.gate.length > 0) {
    return buildBenchForPreset('ring_vco', effectiveDeck);
  }

  // 5T-OTA Unity-Gain Follower signature: right.gate == right.drain == '2B'
  if (otaActive && ota.right.gate.includes('2B') && ota.right.drain.includes('2B')) {
    return buildBenchForPreset('ota_follower_tran', effectiveDeck);
  }

  // 5T-OTA / Diff pair DC
  if (otaActive) {
    return buildBenchForPreset('ota_diff_dc', effectiveDeck);
  }

  // CMOS Inverter Fig 1 (ua[4] -> ua[5])
  if (invActive) {
    const b = buildBenchForPreset('cmos_vtc', effectiveDeck);
    if (f.pmos_left.gate.includes('1A')) {
      b.dc.pin = 'ua[1]';
      b.dc.yPin = 'ua[2]';
    }
    return b;
  }

  // Single standalone FET characterization (Lab 1)
  if (f.nmos_left.gate.length > 0 && f.nmos_left.drain.length > 0 && f.nmos_left.source.length > 0 && !f.nmos_right.drain.length) {
    return buildBenchForPreset('fet_iv_family', effectiveDeck);
  }

  // Current mirror (1:4)
  if (f.nmos_left.gate.length > 0 && f.nmos_right.gate.length > 0 && f.nmos_right.drain.includes('4B')) {
    return buildBenchForPreset('mirror_out', effectiveDeck);
  }

  return createBaseSimBench(effectiveDeck);
}
