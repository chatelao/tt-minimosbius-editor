import { compileBitstream } from '../../src/core/bitstream';
import { runDrc } from '../../src/core/drc';
import { extractNetlist } from '../../src/core/netlist';
import {
  createBlankConfig,
  createCmosInverterPreset,
  createMini555Preset,
  createMini555WarningDemoPreset,
} from '../../src/hardware/presets';
import { BUS_A_1_3, BUS_A_LIST, BUS_B_1_3, BUS_B_LIST } from '../../src/hardware/hardware-map';
import type { BusA, BusB, MiniMosbiusConfig, Mult14, Mult28 } from '../../src/core/types';

export interface E2eSample {
  name: string;
  hex_48: string;
  expectedClosedSwitches: number;
  expectedHamming: number;
  expectedStatusPrefix: 'DRC OK' | 'DRC Warning' | 'DRC Blocked';
}

function finalizeSample(name: string, cfg: MiniMosbiusConfig): E2eSample {
  const net = extractNetlist(cfg);
  const drc = runDrc(cfg, net);
  const compiled = compileBitstream(cfg, drc);
  if (!compiled.hex_48 || compiled.hamming_weight === null) {
    throw new Error(`Sample "${name}" failed to compile: ${compiled.blockingReasons.join(', ')}`);
  }
  const expectedStatusPrefix: E2eSample['expectedStatusPrefix'] = drc.hasHardBlock
    ? 'DRC Blocked'
    : drc.warningCount > 0
      ? 'DRC Warning'
      : 'DRC OK';

  // Count only switch bits (0..191 excluding 22 sizing bits)
  const sizingBits = new Set([156, 157, 160, 161, 162, 163, 164, 165, 166, 167, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 188, 189]);
  let switchCount = 0;
  if (compiled.bits) {
    for (let i = 0; i < 192; i++) {
      if (compiled.bits[i] === 1 && !sizingBits.has(i)) switchCount++;
    }
  }

  return {
    name,
    hex_48: compiled.hex_48,
    expectedClosedSwitches: switchCount,
    expectedHamming: compiled.hamming_weight,
    expectedStatusPrefix,
  };
}

export function build50PresetSamples(): E2eSample[] {
  const samples: E2eSample[] = [];

  // 1-4: Core built-in presets
  samples.push(finalizeSample('01-blank', createBlankConfig()));
  samples.push(finalizeSample('02-mini555', createMini555Preset()));
  samples.push(finalizeSample('03-mini555-warning', createMini555WarningDemoPreset()));
  samples.push(finalizeSample('04-cmos-inverter-fig1', createCmosInverterPreset()));

  // 5-16: 12 CMOS Inverters across all 4 Side-A/Side-B mults [1..4] and bus pairs
  const mults14: Mult14[] = [1, 2, 3, 4];
  for (let i = 0; i < 12; i++) {
    const cfg = createBlankConfig();
    const mP = mults14[i % 4]!;
    const mN = mults14[(i + 1) % 4]!;
    if (i % 2 === 0) {
      const gBus = BUS_A_LIST[i % 6]!;
      const dBus = BUS_A_LIST[(i + 1) % 6]!;
      cfg.devices.standalone_mosfets.pmos_left.mult = mP;
      cfg.devices.standalone_mosfets.pmos_left.gate = [gBus];
      cfg.devices.standalone_mosfets.pmos_left.drain = [dBus];
      cfg.devices.standalone_mosfets.pmos_left.vdd_tie!.closed = true;
      cfg.devices.standalone_mosfets.nmos_left.mult = mN;
      cfg.devices.standalone_mosfets.nmos_left.gate = [gBus];
      cfg.devices.standalone_mosfets.nmos_left.drain = [dBus];
      cfg.devices.standalone_mosfets.nmos_left.gnd_tie!.closed = true;
    } else {
      const gBus = BUS_B_LIST[i % 6]!;
      const dBus = BUS_B_LIST[(i + 2) % 6]!;
      cfg.devices.standalone_mosfets.pmos_right.mult = mP;
      cfg.devices.standalone_mosfets.pmos_right.gate = [gBus];
      cfg.devices.standalone_mosfets.pmos_right.drain = [dBus];
      cfg.devices.standalone_mosfets.pmos_right.vdd_tie!.closed = true;
      cfg.devices.standalone_mosfets.nmos_right.mult = mN;
      cfg.devices.standalone_mosfets.nmos_right.gate = [gBus];
      cfg.devices.standalone_mosfets.nmos_right.drain = [dBus];
      cfg.devices.standalone_mosfets.nmos_right.gnd_tie!.closed = true;
    }
    samples.push(finalizeSample(`inv-${i + 5}`, cfg));
  }

  // 17-28: 12 5T-OTA configurations (unity-gain followers, comparators, tail mults [2,4,6,8])
  const mults28: Mult28[] = [2, 4, 6, 8];
  for (let i = 0; i < 12; i++) {
    const cfg = createBlankConfig();
    cfg.devices.ota_5t.tail_current_source.mult = mults28[i % 4]!;
    cfg.devices.ota_5t.pmos_active_load.left_diode_tie.closed = i % 3 !== 2;
    cfg.devices.ota_5t.pmos_active_load.right_diode_tie.closed = i % 3 === 2;
    cfg.devices.ota_5t.left.gate = [BUS_A_1_3[i % 3]!];
    cfg.devices.ota_5t.right.gate = [BUS_B_1_3[(i + 1) % 3]!];
    cfg.devices.ota_5t.right.drain = [BUS_B_LIST[(i + 2) % 6]!];
    if (i % 2 === 0) {
      cfg.buses.center_bridges['2A_2B'].closed = true;
    }
    samples.push(finalizeSample(`ota-${i + 17}`, cfg));
  }

  // 29-38: 10 Differential pair + current mirror stages
  for (let i = 0; i < 10; i++) {
    const cfg = createBlankConfig();
    const isNmos = i % 2 === 0;
    const dp = isNmos ? cfg.devices.diff_pairs.nmos_dp : cfg.devices.diff_pairs.pmos_dp;
    dp.tail_mult = mults28[i % 4]!;
    dp.left.gate = [BUS_A_1_3[i % 3]!];
    dp.right.gate = [BUS_B_1_3[i % 3]!];
    dp.left.drain = [BUS_A_LIST[(i + 3) % 6]!];
    dp.right.drain = [BUS_B_LIST[(i + 4) % 6]!];
    cfg.devices.current_sources.mirp_a.mult = mults14[i % 4]!;
    cfg.devices.current_sources.mirp_a.output = [BUS_A_LIST[(i + 1) % 6]!];
    samples.push(finalizeSample(`dp-mir-${i + 29}`, cfg));
  }

  // 39-50: 12 Bridge & source-degenerated / pad-routed analog stages (total = 50)
  for (let i = 0; i < 12; i++) {
    const cfg = createBlankConfig();
    const row = (i % 6) + 1;
    const bridgeKey = `${row}A_${row}B` as keyof typeof cfg.buses.center_bridges;
    cfg.buses.center_bridges[bridgeKey].closed = true;
    cfg.devices.standalone_mosfets.nmos_left.mult = mults14[i % 4]!;
    cfg.devices.standalone_mosfets.nmos_left.gate = [`${row}A` as BusA];
    cfg.devices.standalone_mosfets.nmos_left.drain = [BUS_A_LIST[(row % 6)]!];
    cfg.devices.standalone_mosfets.nmos_left.source = [BUS_A_LIST[((row + 1) % 6)]!];
    cfg.devices.current_sources.mirn_b.mult = mults14[(i + 2) % 4]!;
    cfg.devices.current_sources.mirn_b.output = [`${row}B` as BusB];
    samples.push(finalizeSample(`bridge-stage-${i + 39}`, cfg));
  }

  return samples;
}
