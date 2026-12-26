import { BRIDGE_IDS, POWER_TIE_DEFS, type AnalogUaPin } from '../../hardware/hardware-map';
import type { BusId, MiniMosbiusConfig } from '../types';
import type { OffchipNode, PadStimulus, SimBenchConfig, SimProcessDeck } from './types';

export const PAD_BUS_MAP: Record<Exclude<AnalogUaPin, 'ua[0]'>, BusId> = {
  'ua[1]': '1A',
  'ua[2]': '3A',
  'ua[3]': '5A',
  'ua[4]': '2B',
  'ua[5]': '4B',
};

export interface MosInstance {
  name: string;
  polarity: 'nmos' | 'pmos';
  d: number; // -1 = VGND
  g: number;
  s: number;
  b: number;
  wUm: number;
  lUm: number;
  mult: number;
}

export interface ResInstance {
  name: string;
  a: number;
  b: number;
  r: number;
  isSwitch?: boolean;
}

export interface CapInstance {
  name: string;
  a: number;
  b: number;
  c: number;
  initialV?: number;
}

export interface VSourceInstance {
  name: string;
  p: number; // positive node (-1 = VGND)
  n: number; // negative node (-1 = VGND)
  branchIdx: number; // index into branch current unknowns
  kind: 'vdd' | 'ua0' | 'pad';
  padPin?: Exclude<AnalogUaPin, 'ua[0]'>;
  dcValue: number;
}

export interface ISourceInstance {
  name: string;
  from: number; // current leaves 'from'
  to: number; // current enters 'to'
  kind: 'ua0' | 'pad';
  padPin?: Exclude<AnalogUaPin, 'ua[0]'>;
  dcValue: number;
}

export interface SimCircuit {
  deck: SimProcessDeck;
  nodeNames: string[]; // index 0..numNodes-1 (VGND is -1)
  nodeIndex: Map<string, number>;
  numNodes: number;
  numVSources: number;
  vapwrIdx: number;
  ua0Idx: number;
  padIdx: Record<Exclude<AnalogUaPin, 'ua[0]'>, number>;
  mosfets: MosInstance[];
  resistors: ResInstance[];
  capacitors: CapInstance[];
  vsources: VSourceInstance[];
  isources: ISourceInstance[];
}

export function evalPadWaveform(stim: PadStimulus, tSec: number): number {
  const f = Math.max(1e-3, stim.freqHz);
  const period = 1 / f;
  switch (stim.kind) {
    case 'dc_v':
      return stim.dcV;
    case 'sine': {
      const phase = (stim.phaseDeg * Math.PI) / 180;
      return stim.vOffset + stim.vAmp * Math.sin(2 * Math.PI * f * tSec + phase);
    }
    case 'square': {
      const tMod = ((tSec % period) + period) % period;
      const duty = Math.max(0.05, Math.min(0.95, stim.dutyPct / 100));
      const tr = Math.max(1e-10, Math.min(period * 0.1, stim.riseNs * 1e-9));
      const highDur = period * duty;
      if (tMod < tr) {
        return stim.vLow + (stim.vHigh - stim.vLow) * (tMod / tr);
      }
      if (tMod < highDur) {
        return stim.vHigh;
      }
      if (tMod < highDur + tr) {
        return stim.vHigh - (stim.vHigh - stim.vLow) * ((tMod - highDur) / tr);
      }
      return stim.vLow;
    }
    case 'triangle': {
      const tMod = ((tSec % period) + period) % period;
      const sym = Math.max(0.01, Math.min(0.99, stim.symmetryPct / 100));
      const riseDur = period * sym;
      if (tMod <= riseDur) {
        return stim.vLow + (stim.vHigh - stim.vLow) * (tMod / riseDur);
      }
      return stim.vHigh - (stim.vHigh - stim.vLow) * ((tMod - riseDur) / (period - riseDur));
    }
    case 'pulse': {
      const td = Math.max(0, stim.delayMs * 1e-3);
      const tr = Math.max(1e-10, stim.riseNs * 1e-9);
      const pw = Math.max(1e-9, stim.pulseWidthMs * 1e-3);
      if (tSec < td) return stim.vLow;
      if (tSec < td + tr) return stim.vLow + (stim.vHigh - stim.vLow) * ((tSec - td) / tr);
      if (tSec < td + tr + pw) return stim.vHigh;
      if (tSec < td + tr + pw + tr) {
        return stim.vHigh - (stim.vHigh - stim.vLow) * ((tSec - td - tr - pw) / tr);
      }
      return stim.vLow;
    }
    default:
      return 0;
  }
}

export function buildSimCircuit(
  cfg: MiniMosbiusConfig,
  bench: SimBenchConfig,
  deck: SimProcessDeck,
  overrides?: {
    padV?: Partial<Record<Exclude<AnalogUaPin, 'ua[0]'>, number>>;
    padI?: Partial<Record<Exclude<AnalogUaPin, 'ua[0]'>, number>>;
    iBiasUa?: number;
  },
): SimCircuit {
  const nodeNames: string[] = [];
  const nodeIndex = new Map<string, number>();

  const getNode = (name: string): number => {
    if (name === 'VGND') return -1;
    const existing = nodeIndex.get(name);
    if (existing !== undefined) return existing;
    const idx = nodeNames.length;
    nodeNames.push(name);
    nodeIndex.set(name, idx);
    return idx;
  };

  const mosfets: MosInstance[] = [];
  const resistors: ResInstance[] = [];
  const capacitors: CapInstance[] = [];
  const vsources: VSourceInstance[] = [];
  const isources: ISourceInstance[] = [];

  const vapwrIdx = getNode('VAPWR');
  vsources.push({
    name: 'V_VAPWR',
    p: vapwrIdx,
    n: -1,
    branchIdx: vsources.length,
    kind: 'vdd',
    dcValue: deck.vdd,
  });

  // Always seed the 12 bus segments and 6 analog pads
  const busNode = (b: BusId) => getNode(`bus:${b}`);
  const ua0Idx = getNode('ua[0]');
  const padIdx: Record<Exclude<AnalogUaPin, 'ua[0]'>, number> = {
    'ua[1]': getNode('ua[1]'),
    'ua[2]': getNode('ua[2]'),
    'ua[3]': getNode('ua[3]'),
    'ua[4]': getNode('ua[4]'),
    'ua[5]': getNode('ua[5]'),
  };

  // Hardwired pad <-> bus connections (via tiny 1 ohm metal trace)
  for (const [pin, bus] of Object.entries(PAD_BUS_MAP) as Array<
    [Exclude<AnalogUaPin, 'ua[0]'>, BusId]
  >) {
    resistors.push({ name: `R_pad_${pin}`, a: padIdx[pin], b: busNode(bus), r: 1 });
    capacitors.push({ name: `C_pad_${pin}`, a: padIdx[pin], b: -1, c: deck.cPad });
  }

  // Track which buses are actually connected so parasitic bus caps stay realistic
  const activeBuses = new Set<BusId>();

  const addSwitch = (name: string, a: number, b: number) => {
    resistors.push({ name, a, b, r: deck.rOnSwitch, isSwitch: true });
  };

  // 1. Center bridges
  for (const br of BRIDGE_IDS) {
    if (cfg.buses.center_bridges[br].closed) {
      const [bA, bB] = br.split('_') as [BusId, BusId];
      activeBuses.add(bA);
      activeBuses.add(bB);
      addSwitch(`SW_br_${br}`, busNode(bA), busNode(bB));
    }
  }

  // 2. Power ties
  for (const pt of POWER_TIE_DEFS) {
    if (cfg.buses.power_ties[pt.id].closed) {
      activeBuses.add(pt.bus);
      const railIdx = pt.rail === 'VAPWR' ? vapwrIdx : -1;
      addSwitch(`SW_pwr_${pt.id}`, busNode(pt.bus), railIdx);
    }
  }

  // Check if any IBIAS-biased block is active
  const ota = cfg.devices.ota_5t;
  const otaActive =
    Boolean(cfg.studio_ui.placed_devices.ota_5t) ||
    ota.left.gate.length > 0 ||
    ota.right.gate.length > 0 ||
    ota.left.drain.length > 0 ||
    ota.right.drain.length > 0 ||
    ota.pmos_active_load.left_diode_tie.closed ||
    ota.pmos_active_load.right_diode_tie.closed;

  const pmosDp = cfg.devices.diff_pairs.pmos_dp;
  const pmosDpActive =
    Boolean(cfg.studio_ui.placed_devices.pmos_dp) ||
    pmosDp.left.gate.length > 0 ||
    pmosDp.right.gate.length > 0 ||
    pmosDp.left.drain.length > 0 ||
    pmosDp.right.drain.length > 0 ||
    pmosDp.rail_bypass.closed;

  const nmosDp = cfg.devices.diff_pairs.nmos_dp;
  const nmosDpActive =
    Boolean(cfg.studio_ui.placed_devices.nmos_dp) ||
    nmosDp.left.gate.length > 0 ||
    nmosDp.right.gate.length > 0 ||
    nmosDp.left.drain.length > 0 ||
    nmosDp.right.drain.length > 0 ||
    nmosDp.rail_bypass.closed;

  const mirs = cfg.devices.current_sources;
  const mirActive = {
    mirp_a: Boolean(cfg.studio_ui.placed_devices.mirp_a) || mirs.mirp_a.output.length > 0,
    mirp_b: Boolean(cfg.studio_ui.placed_devices.mirp_b) || mirs.mirp_b.output.length > 0,
    mirn_a: Boolean(cfg.studio_ui.placed_devices.mirn_a) || mirs.mirn_a.output.length > 0,
    mirn_b: Boolean(cfg.studio_ui.placed_devices.mirn_b) || mirs.mirn_b.output.length > 0,
  };

  const needsPmosBias = pmosDpActive || mirActive.mirp_a || mirActive.mirp_b;
  const needsNmosBias =
    otaActive || nmosDpActive || mirActive.mirn_a || mirActive.mirn_b || needsPmosBias;

  // On-chip Master Bias Topology (Trap T1):
  // - ua[0] == nmos_global_bias (diode-connected NMOS M_refN 1x 10/1um to VGND)
  // - Transfer NMOS (1x 10/1um) mirrors I_BIAS into diode-connected PMOS M_refP (1x 30/1um)
  //   creating pmos_global_bias referenced to VAPWR.
  const nmosBiasIdx = ua0Idx;
  let pmosBiasIdx = -1;
  if (needsNmosBias) {
    mosfets.push({
      name: 'M_refN',
      polarity: 'nmos',
      d: nmosBiasIdx,
      g: nmosBiasIdx,
      s: -1,
      b: -1,
      wUm: 10,
      lUm: 1.0,
      mult: 1,
    });
  }
  if (needsPmosBias) {
    pmosBiasIdx = getNode('pmos_global_bias');
    mosfets.push({
      name: 'M_xferN',
      polarity: 'nmos',
      d: pmosBiasIdx,
      g: nmosBiasIdx,
      s: -1,
      b: -1,
      wUm: 10,
      lUm: 1.0,
      mult: 1,
    });
    mosfets.push({
      name: 'M_refP',
      polarity: 'pmos',
      d: pmosBiasIdx,
      g: pmosBiasIdx,
      s: vapwrIdx,
      b: vapwrIdx,
      wUm: 30,
      lUm: 1.0,
      mult: 1,
    });
  }

  // ua[0] bias stimulus (only stamp when at least one IBIAS-biased block is active,
  // otherwise ua[0] is floating and injecting 10uA into 1e-12 S Gmin drives it to 10 MV!)
  if (needsNmosBias) {
    const iBiasOverride = overrides?.iBiasUa;
    if (iBiasOverride !== undefined) {
      isources.push({
        name: 'I_UA0',
        from: -1,
        to: ua0Idx,
        kind: 'ua0',
        dcValue: Math.max(0, iBiasOverride) * 1e-6,
      });
    } else if (bench.ua0.mode === 'ibias_current') {
      isources.push({
        name: 'I_UA0',
        from: -1,
        to: ua0Idx,
        kind: 'ua0',
        dcValue: Math.max(0, bench.ua0.iBiasUa) * 1e-6,
      });
    } else if (bench.ua0.mode === 'rbias_to_vdd') {
      resistors.push({
        name: 'R_BIAS',
        a: vapwrIdx,
        b: ua0Idx,
        r: Math.max(100, bench.ua0.rBiasOhms),
      });
    } else {
      vsources.push({
        name: 'V_UA0',
        p: ua0Idx,
        n: -1,
        branchIdx: vsources.length,
        kind: 'ua0',
        dcValue: bench.ua0.vBiasV,
      });
    }
  }

  // 3. 5T-OTA
  if (otaActive) {
    const gL = getNode('ota_5t.gL');
    const gR = getNode('ota_5t.gR');
    const dL = getNode('ota_5t.dL');
    const dR = getNode('ota_5t.dR');
    const mGate = getNode('ota_5t.mirror_gate');
    const tail = getNode('ota_5t.tail');

    mosfets.push(
      { name: 'M_ota_inL', polarity: 'nmos', d: dL, g: gL, s: tail, b: -1, wUm: 10, lUm: 0.5, mult: 4 },
      { name: 'M_ota_inR', polarity: 'nmos', d: dR, g: gR, s: tail, b: -1, wUm: 10, lUm: 0.5, mult: 4 },
      { name: 'M_ota_loadL', polarity: 'pmos', d: dL, g: mGate, s: vapwrIdx, b: vapwrIdx, wUm: 30, lUm: 0.5, mult: 4 },
      { name: 'M_ota_loadR', polarity: 'pmos', d: dR, g: mGate, s: vapwrIdx, b: vapwrIdx, wUm: 30, lUm: 0.5, mult: 4 },
      { name: 'M_ota_tail', polarity: 'nmos', d: tail, g: nmosBiasIdx, s: -1, b: -1, wUm: 10, lUm: 1.0, mult: ota.tail_current_source.mult },
    );

    if (ota.pmos_active_load.left_diode_tie.closed) {
      addSwitch('SW_ota_ltie', dL, mGate);
    }
    if (ota.pmos_active_load.right_diode_tie.closed) {
      addSwitch('SW_ota_rtie', dR, mGate);
    }
    for (const b of ota.left.gate) {
      activeBuses.add(b);
      addSwitch(`SW_ota_gL_${b}`, gL, busNode(b));
    }
    for (const b of ota.right.gate) {
      activeBuses.add(b);
      addSwitch(`SW_ota_gR_${b}`, gR, busNode(b));
    }
    for (const b of ota.left.drain) {
      activeBuses.add(b);
      addSwitch(`SW_ota_dL_${b}`, dL, busNode(b));
    }
    for (const b of ota.right.drain) {
      activeBuses.add(b);
      addSwitch(`SW_ota_dR_${b}`, dR, busNode(b));
    }
  }

  // 4. Standalone MOSFETs
  const fets = cfg.devices.standalone_mosfets;
  for (const [id, fet] of [
    ['pmos_left', fets.pmos_left],
    ['pmos_right', fets.pmos_right],
    ['nmos_left', fets.nmos_left],
    ['nmos_right', fets.nmos_right],
  ] as const) {
    const active =
      Boolean(cfg.studio_ui.placed_devices[id]) ||
      fet.gate.length > 0 ||
      fet.drain.length > 0 ||
      fet.source.length > 0 ||
      Boolean(fet.vdd_tie?.closed || fet.gnd_tie?.closed);
    if (!active) continue;

    const isPmos = fet.type === 'pmos_programmable';
    const g = getNode(`${id}.g`);
    const d = getNode(`${id}.d`);
    const s = getNode(`${id}.s`);

    mosfets.push({
      name: `M_${id}`,
      polarity: isPmos ? 'pmos' : 'nmos',
      d,
      g,
      s,
      b: isPmos ? vapwrIdx : -1,
      wUm: isPmos ? 30 : 10,
      lUm: 0.5,
      mult: fet.mult,
    });

    for (const b of fet.gate) {
      activeBuses.add(b);
      addSwitch(`SW_${id}_g_${b}`, g, busNode(b));
    }
    for (const b of fet.drain) {
      activeBuses.add(b);
      addSwitch(`SW_${id}_d_${b}`, d, busNode(b));
    }
    for (const b of fet.source) {
      activeBuses.add(b);
      addSwitch(`SW_${id}_s_${b}`, s, busNode(b));
    }
    if (fet.vdd_tie?.closed) addSwitch(`SW_${id}_vdd`, s, vapwrIdx);
    if (fet.gnd_tie?.closed) addSwitch(`SW_${id}_gnd`, s, -1);
  }

  // 5. Differential Pairs
  for (const [id, dp, active] of [
    ['pmos_dp', pmosDp, pmosDpActive],
    ['nmos_dp', nmosDp, nmosDpActive],
  ] as const) {
    if (!active) continue;
    const isPmos = id === 'pmos_dp';
    const gL = getNode(`${id}.gL`);
    const gR = getNode(`${id}.gR`);
    const dL = getNode(`${id}.dL`);
    const dR = getNode(`${id}.dR`);
    const tail = getNode(`${id}.itail`);
    const bIdx = isPmos ? vapwrIdx : -1;

    mosfets.push(
      {
        name: `M_${id}_L`,
        polarity: isPmos ? 'pmos' : 'nmos',
        d: dL,
        g: gL,
        s: tail,
        b: bIdx,
        wUm: isPmos ? 30 : 10,
        lUm: 0.5,
        mult: 4,
      },
      {
        name: `M_${id}_R`,
        polarity: isPmos ? 'pmos' : 'nmos',
        d: dR,
        g: gR,
        s: tail,
        b: bIdx,
        wUm: isPmos ? 30 : 10,
        lUm: 0.5,
        mult: 4,
      },
      {
        name: `M_${id}_tail`,
        polarity: isPmos ? 'pmos' : 'nmos',
        d: tail,
        g: isPmos ? pmosBiasIdx : nmosBiasIdx,
        s: bIdx,
        b: bIdx,
        wUm: isPmos ? 30 : 10,
        lUm: 1.0,
        mult: dp.tail_mult,
      },
    );

    if (dp.rail_bypass.closed) {
      addSwitch(`SW_${id}_bypass`, tail, bIdx);
    }
    for (const b of dp.left.gate) {
      activeBuses.add(b);
      addSwitch(`SW_${id}_gL_${b}`, gL, busNode(b));
    }
    for (const b of dp.right.gate) {
      activeBuses.add(b);
      addSwitch(`SW_${id}_gR_${b}`, gR, busNode(b));
    }
    for (const b of dp.left.drain) {
      activeBuses.add(b);
      addSwitch(`SW_${id}_dL_${b}`, dL, busNode(b));
    }
    for (const b of dp.right.drain) {
      activeBuses.add(b);
      addSwitch(`SW_${id}_dR_${b}`, dR, busNode(b));
    }
  }

  // 6. Current Sources
  for (const [id, mir, active] of [
    ['mirp_a', mirs.mirp_a, mirActive.mirp_a],
    ['mirp_b', mirs.mirp_b, mirActive.mirp_b],
    ['mirn_a', mirs.mirn_a, mirActive.mirn_a],
    ['mirn_b', mirs.mirn_b, mirActive.mirn_b],
  ] as const) {
    if (!active) continue;
    const isPmos = mir.type === 'pmos_current_source';
    const out = getNode(`${id}.out`);
    mosfets.push({
      name: `M_${id}`,
      polarity: isPmos ? 'pmos' : 'nmos',
      d: out,
      g: isPmos ? pmosBiasIdx : nmosBiasIdx,
      s: isPmos ? vapwrIdx : -1,
      b: isPmos ? vapwrIdx : -1,
      wUm: isPmos ? 30 : 10,
      lUm: 1.0,
      mult: mir.mult,
    });
    for (const b of mir.output) {
      activeBuses.add(b);
      addSwitch(`SW_${id}_out_${b}`, out, busNode(b));
    }
  }

  // Parasitic capacitance on active buses
  for (const b of activeBuses) {
    capacitors.push({ name: `C_bus_${b}`, a: busNode(b), b: -1, c: deck.cBus });
  }

  // 7. Pad stimuli & passive loads on ua[1..5]
  for (const pin of ['ua[1]', 'ua[2]', 'ua[3]', 'ua[4]', 'ua[5]'] as const) {
    const stim = bench.pads[pin];
    const pIdx = padIdx[pin];
    const ovV = overrides?.padV?.[pin];
    const ovI = overrides?.padI?.[pin];

    if (ovV !== undefined) {
      if (stim.rSeries >= 1) {
        const srcIdx = getNode(`src_${pin}`);
        vsources.push({
          name: `V_${pin}`,
          p: srcIdx,
          n: -1,
          branchIdx: vsources.length,
          kind: 'pad',
          padPin: pin,
          dcValue: ovV,
        });
        resistors.push({ name: `Rs_${pin}`, a: srcIdx, b: pIdx, r: stim.rSeries });
      } else {
        vsources.push({
          name: `V_${pin}`,
          p: pIdx,
          n: -1,
          branchIdx: vsources.length,
          kind: 'pad',
          padPin: pin,
          dcValue: ovV,
        });
      }
    } else if (ovI !== undefined) {
      // Positive current flows INTO the chip pin from VGND
      isources.push({
        name: `I_${pin}`,
        from: -1,
        to: pIdx,
        kind: 'pad',
        padPin: pin,
        dcValue: ovI * 1e-6,
      });
    } else if (stim.kind === 'dc_i') {
      isources.push({
        name: `I_${pin}`,
        from: -1,
        to: pIdx,
        kind: 'pad',
        padPin: pin,
        dcValue: stim.dcIUa * 1e-6,
      });
    } else if (stim.kind === 'hiz') {
      if (stim.loadKind === 'r_gnd' || stim.loadKind === 'rc_gnd') {
        resistors.push({ name: `RL_${pin}`, a: pIdx, b: -1, r: Math.max(10, stim.loadR) });
      } else if (stim.loadKind === 'r_vdd') {
        resistors.push({ name: `RL_${pin}`, a: pIdx, b: vapwrIdx, r: Math.max(10, stim.loadR) });
      }
      if (stim.loadKind === 'c_gnd' || stim.loadKind === 'rc_gnd') {
        capacitors.push({ name: `CL_${pin}`, a: pIdx, b: -1, c: Math.max(1e-15, stim.loadC) });
      }
    } else {
      // Voltage source (DC or waveform)
      const val0 = stim.kind === 'dc_v' ? stim.dcV : evalPadWaveform(stim, 0);
      if (stim.rSeries >= 1) {
        const srcIdx = getNode(`src_${pin}`);
        vsources.push({
          name: `V_${pin}`,
          p: srcIdx,
          n: -1,
          branchIdx: vsources.length,
          kind: 'pad',
          padPin: pin,
          dcValue: val0,
        });
        resistors.push({ name: `Rs_${pin}`, a: srcIdx, b: pIdx, r: stim.rSeries });
      } else {
        vsources.push({
          name: `V_${pin}`,
          p: pIdx,
          n: -1,
          branchIdx: vsources.length,
          kind: 'pad',
          padPin: pin,
          dcValue: val0,
        });
      }
    }
  }

  // 8. Off-chip breadboard passives / jumpers
  const resolveOffchipNode = (n: OffchipNode): number => {
    if (n === 'VGND') return -1;
    if (n === 'VAPWR') return vapwrIdx;
    if (n === 'ua[0]') return ua0Idx;
    return padIdx[n];
  };

  for (const link of bench.links) {
    const a = resolveOffchipNode(link.nodeA);
    const b = resolveOffchipNode(link.nodeB);
    if (a === b) continue;
    if (link.kind === 'resistor') {
      resistors.push({ name: `R_ext_${link.id}`, a, b, r: Math.max(1, link.value) });
    } else if (link.kind === 'capacitor') {
      capacitors.push({
        name: `C_ext_${link.id}`,
        a,
        b,
        c: Math.max(1e-15, link.value),
        initialV: link.initialV,
      });
    } else if (link.kind === 'wire') {
      resistors.push({ name: `W_ext_${link.id}`, a, b, r: 0.5 });
    }
  }

  return {
    deck,
    nodeNames,
    nodeIndex,
    numNodes: nodeNames.length,
    numVSources: vsources.length,
    vapwrIdx,
    ua0Idx,
    padIdx,
    mosfets,
    resistors,
    capacitors,
    vsources,
    isources,
  };
}
