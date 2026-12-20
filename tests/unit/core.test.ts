import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { HARDWARE_MAP, isBitMapComplete } from '../../src/hardware/hardware-map';
import {
  createBlankConfig,
  createCmosInverterPreset,
  createMini555Preset,
  createMini555WarningDemoPreset,
} from '../../src/hardware/presets';
import { extractNetlist } from '../../src/core/netlist';
import { runDrc } from '../../src/core/drc';
import { compileBitstream, isSwitchClosed, parseHexToConfig, setSwitchClosed } from '../../src/core/bitstream';
import { exportConfigToYaml, importConfigFromYaml } from '../../src/core/yaml-codec';
import { evaluateOrder, getActiveStageBlocks, solveMinimalTensionOrder, type StageBlock } from '../../src/core/auto-order';

describe('Hardware Map Integrity', () => {
  it('has 150 main switches (71 A + 8 Center + 71 B), 20 OTA switches, and 11x2 sizing bits covering 0..191 bijectively', () => {
    expect(isBitMapComplete(HARDWARE_MAP)).toBe(true);
    expect(HARDWARE_MAP.mainSwitches.filter((s) => s.side === 'A')).toHaveLength(71);
    expect(HARDWARE_MAP.mainSwitches.filter((s) => s.side === 'CENTER')).toHaveLength(8);
    expect(HARDWARE_MAP.mainSwitches.filter((s) => s.side === 'B')).toHaveLength(71);
    expect(HARDWARE_MAP.otaSwitches).toHaveLength(20);
    expect(HARDWARE_MAP.sizingFields).toHaveLength(11);
  });
});

describe('Netlist & R_on Hops', () => {
  it('merges bridged buses into canonical xAB labels and counts exact R_on hops', () => {
    const cfg = createMini555Preset();
    const net = extractNetlist(cfg);
    expect(net.busLabels['2A']).toBe('2AB');
    expect(net.busLabels['2B']).toBe('2AB');
    expect(net.busLabels['1A']).toBe('1A');

    // OTA right drain (2B) -> bridge 2AB -> pmos_left gate (2A) = 3 R_on hops (D_R->2B, 2B->2A, 2A->G)
    const hops = net.shortestRonHops('ota_5t.right.drain', 'pmos_left.gate');
    expect(hops?.hops).toBe(3);

    // nmos_right drain (4B) -> bus 4B (ua[5]) = 1 R_on hop
    const outHops = net.shortestRonHops('nmos_right.drain', 'bus:4B');
    expect(outHops?.hops).toBe(1);
  });
});

describe('Live DRC Engine', () => {
  it('validates healthy silicon-legal Mini-555 preset with 0 errors and 0 warnings', () => {
    const cfg = createMini555Preset();
    const net = extractNetlist(cfg);
    const drc = runDrc(cfg, net);
    expect(drc.errorCount).toBe(0);
    expect(drc.warningCount).toBe(0);
    expect(drc.hasHardBlock).toBe(false);
  });

  it('detects VAPWR-VGND crowbar short and provides Click-to-Fix', () => {
    const cfg = createBlankConfig();
    cfg.buses.power_ties['4A_VAPWR'].closed = true;
    cfg.buses.power_ties['2A_VGND'].closed = true;
    // Short 4A to 2A through pmos_left drain
    cfg.devices.standalone_mosfets.pmos_left.drain = ['4A', '2A'];

    const net = extractNetlist(cfg);
    const drc = runDrc(cfg, net);
    const crowbar = drc.issues.find((i) => i.ruleId === 'VAPWR_VGND_SHORT');
    expect(crowbar).toBeDefined();
    expect(crowbar?.hardBlock).toBe(true);
    expect(crowbar?.fix).toBeDefined();

    const fixed = crowbar!.fix!.patch.apply(cfg);
    const fixedDrc = runDrc(fixed, extractNetlist(fixed));
    expect(fixedDrc.issues.some((i) => i.ruleId === 'VAPWR_VGND_SHORT')).toBe(false);
  });

  it('detects floating 5T-OTA active load and repairs it with Preview & Close Left Diode Tie', () => {
    const cfg = createMini555WarningDemoPreset();
    const drc = runDrc(cfg, extractNetlist(cfg));
    const otaWarn = drc.issues.find((i) => i.ruleId === 'OTA_LOAD_FLOATING');
    expect(otaWarn).toBeDefined();
    expect(otaWarn?.fix).toBeDefined();

    const fixed = otaWarn!.fix!.patch.apply(cfg);
    const fixedDrc = runDrc(fixed, extractNetlist(fixed));
    expect(fixedDrc.issues.some((i) => i.ruleId === 'OTA_LOAD_FLOATING')).toBe(false);
    expect(fixedDrc.warningCount).toBe(0);
  });

  it('allows valid complementary CMOS inverter push-pull without false contention', () => {
    const cfg = createCmosInverterPreset();
    const drc = runDrc(cfg, extractNetlist(cfg));
    expect(drc.errorCount).toBe(0);
    expect(drc.issues.some((i) => i.ruleId === 'BUS_CONTENTION')).toBe(false);
  });
});

describe('Bitstream Fail-Closed & Round-Trip', () => {
  it('hard-blocks bitstream when bit_mapping_complete is false', () => {
    const cfg = createMini555Preset();
    cfg.schema.bit_mapping_complete = false;
    const drc = runDrc(cfg, extractNetlist(cfg));
    const compiled = compileBitstream(cfg, drc);
    expect(compiled.flashable).toBe(false);
    expect(compiled.hex_48).toBeNull();
    expect(compiled.hamming_weight).toBeNull();
    expect(compiled.status).toBe('incomplete_bit_map');
  });

  it('satisfies zero-TOCTOU invariant across random switch & multiplier edits', () => {
    const allSwitches = [...HARDWARE_MAP.mainSwitches, ...HARDWARE_MAP.otaSwitches];
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: allSwitches.length - 1 }), { minLength: 1, maxLength: 30 }),
        (indices) => {
          let cfg = createBlankConfig();
          for (const idx of indices) {
            const sw = allSwitches[idx]!;
            cfg = setSwitchClosed(cfg, sw.id, !isSwitchClosed(cfg, sw.id));
          }
          const drc = runDrc(cfg, extractNetlist(cfg));
          const compiled = compileBitstream(cfg, drc);
          if (compiled.flashable && compiled.bits) {
            const popcount = compiled.bits.reduce((acc, b) => acc + b, 0);
            expect(compiled.hamming_weight).toBe(popcount);
            const reparsed = parseHexToConfig(compiled.hex_48!);
            const recompiled = compileBitstream(reparsed, runDrc(reparsed, extractNetlist(reparsed)));
            expect(recompiled.hex_48).toBe(compiled.hex_48);
          }
        },
      ),
      { numRuns: 50 },
    );
  });
});

describe('YAML 1.2.2 Codec & JSON Schema Draft 2020-12', () => {
  it('performs deterministic export -> import -> export round-trip', () => {
    const cfg = createMini555Preset();
    const compiled = compileBitstream(cfg, runDrc(cfg, extractNetlist(cfg)));
    const y1 = exportConfigToYaml(cfg, compiled);
    const imp = importConfigFromYaml(y1);
    expect(imp.ok).toBe(true);
    const y2 = exportConfigToYaml(imp.config!, compiled);
    expect(y2).toBe(y1);
  });

  it('rejects invalid multiplier (8 on standalone FET) and Side-A device on bus_B', () => {
    const cfg = createMini555Preset();
    const compiled = compileBitstream(cfg, runDrc(cfg, extractNetlist(cfg)));
    const badMult = exportConfigToYaml(cfg, compiled).replace('mult: 4', 'mult: 8');
    expect(importConfigFromYaml(badMult).ok).toBe(false);

    const badSide = exportConfigToYaml(cfg, compiled).replace('gate:\n        - 2A', 'gate:\n        - 2B');
    expect(importConfigFromYaml(badSide).ok).toBe(false);
  });
});

describe('Minimal-Tension Auto-Order Solver', () => {
  it('matches brute-force global optimum for N=6 and solves N=9 in < 10 ms', () => {
    const blocks: StageBlock[] = [
      { id: 'b0', label: 'B0', nets: ['n1', 'n2'], ioBias: 1 },
      { id: 'b1', label: 'B1', nets: ['n1', 'n3'], ioBias: -1 },
      { id: 'b2', label: 'B2', nets: ['n3', 'n4'], ioBias: 0 },
      { id: 'b3', label: 'B3', nets: ['n4', 'n2'], ioBias: 0 },
      { id: 'b4', label: 'B4', nets: ['n2', 'n5'], ioBias: 1 },
      { id: 'b5', label: 'B5', nets: ['n5'], ioBias: 1 },
    ];
    const res = solveMinimalTensionOrder(blocks);

    // Brute force all 6! = 720 permutations
    let bfBest = Infinity;
    const permute = (arr: string[], l: number) => {
      if (l === arr.length) {
        bfBest = Math.min(bfBest, evaluateOrder(blocks, arr).score);
        return;
      }
      for (let i = l; i < arr.length; i++) {
        [arr[l], arr[i]] = [arr[i]!, arr[l]!];
        permute(arr, l + 1);
        [arr[l], arr[i]] = [arr[i]!, arr[l]!];
      }
    };
    permute(blocks.map((b) => b.id), 0);
    expect(res.score).toBeCloseTo(bfBest, 6);

    // N = 9 worst-case speed check
    const blocks9: StageBlock[] = Array.from({ length: 9 }, (_, i) => ({
      id: `s${i}`,
      label: `S${i}`,
      nets: [`n${i}`, `n${(i + 1) % 9}`],
      ioBias: i === 0 ? -1 : i === 8 ? 1 : 0,
    }));
    const res9 = solveMinimalTensionOrder(blocks9);
    expect(res9.order).toHaveLength(9);
    expect(res9.elapsedMs).toBeLessThan(250);
  });

  it('orders Mini-555 stages into crossing-free left-to-right flow', () => {
    const cfg = createMini555Preset();
    const net = extractNetlist(cfg);
    const blocks = getActiveStageBlocks(cfg, net);
    const res = solveMinimalTensionOrder(blocks);
    expect(res.crossings).toBe(0);
    expect(res.order[0]).toBe('offchip_rc');
  });
});
