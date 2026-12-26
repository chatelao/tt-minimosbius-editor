import { describe, expect, it } from 'vitest';
import { extractNetlist } from '../../src/core/netlist';
import { runDrc } from '../../src/core/drc';
import { compileBitstream, parseHexToConfig } from '../../src/core/bitstream';
import {
  createBlankConfig,
  createCmosInverterPreset,
  createMini555Preset,
  createMini555WarningDemoPreset,
} from '../../src/hardware/presets';
import { BITSTREAM_EXAMPLES } from '../../src/hardware/bitstream-examples';
import { evaluateMosfetEkv, SIM_PROCESS_DECKS } from '../../src/core/sim/models';
import { runDcSweep, runSimulation, runTransient } from '../../src/core/sim/mna-solver';
import { autoConfigureSimBench, buildBenchForPreset } from '../../src/core/sim/presets-bench';
import { exportResultToCsv, exportToSpiceDeck } from '../../src/core/sim/spice-exporter';

function loadHex(hex: string) {
  const cfg = parseHexToConfig(hex);
  const net = extractNetlist(cfg);
  const drc = runDrc(cfg, net);
  return { cfg, net, drc };
}

describe('EKV v2.6 MOSFET Physics & Analytical Jacobian', () => {
  const deck = SIM_PROCESS_DECKS.sky130_3v3;

  it('matches finite-difference derivatives (gD, gG, gS, gB) across subthreshold, moderate, and strong inversion', () => {
    const h = 1e-6;
    const ops = [
      { vd: 1.5, vg: 0.3, vs: 0.0, vb: 0.0 }, // subthreshold
      { vd: 1.5, vg: 0.7, vs: 0.0, vb: 0.0 }, // moderate inversion
      { vd: 2.0, vg: 2.2, vs: 0.4, vb: 0.0 }, // strong inversion + body effect
      { vd: 0.2, vg: 2.0, vs: 0.0, vb: 0.0 }, // triode
    ];

    for (const op of ops) {
      const ev = evaluateMosfetEkv('nmos', op.vd, op.vg, op.vs, op.vb, 10, 0.5, 1, deck);
      const dD =
        (evaluateMosfetEkv('nmos', op.vd + h, op.vg, op.vs, op.vb, 10, 0.5, 1, deck).ids -
          evaluateMosfetEkv('nmos', op.vd - h, op.vg, op.vs, op.vb, 10, 0.5, 1, deck).ids) /
        (2 * h);
      const dG =
        (evaluateMosfetEkv('nmos', op.vd, op.vg + h, op.vs, op.vb, 10, 0.5, 1, deck).ids -
          evaluateMosfetEkv('nmos', op.vd, op.vg - h, op.vs, op.vb, 10, 0.5, 1, deck).ids) /
        (2 * h);
      const dS =
        (evaluateMosfetEkv('nmos', op.vd, op.vg, op.vs + h, op.vb, 10, 0.5, 1, deck).ids -
          evaluateMosfetEkv('nmos', op.vd, op.vg, op.vs - h, op.vb, 10, 0.5, 1, deck).ids) /
        (2 * h);
      const dB =
        (evaluateMosfetEkv('nmos', op.vd, op.vg, op.vs, op.vb + h, 10, 0.5, 1, deck).ids -
          evaluateMosfetEkv('nmos', op.vd, op.vg, op.vs, op.vb - h, 10, 0.5, 1, deck).ids) /
        (2 * h);

      expect(Math.abs(ev.gD - dD)).toBeLessThan(Math.max(1e-8, Math.abs(dD) * 1e-4));
      expect(Math.abs(ev.gG - dG)).toBeLessThan(Math.max(1e-8, Math.abs(dG) * 1e-4));
      expect(Math.abs(ev.gS - dS)).toBeLessThan(Math.max(1e-8, Math.abs(dS) * 1e-4));
      expect(Math.abs(ev.gB - dB)).toBeLessThan(Math.max(1e-8, Math.abs(dB) * 1e-4));
    }
  });

  it('preserves exact S <-> D reversal symmetry and models PMOS current polarity', () => {
    const fwd = evaluateMosfetEkv('nmos', 1.8, 1.5, 0.2, 0, 10, 0.5, 1, deck);
    const rev = evaluateMosfetEkv('nmos', 0.2, 1.5, 1.8, 0, 10, 0.5, 1, deck);
    expect(fwd.ids).toBeGreaterThan(0);
    expect(rev.ids).toBeCloseTo(-fwd.ids, 8);

    const pmos = evaluateMosfetEkv('pmos', 0.5, 1.0, 3.3, 3.3, 30, 0.5, 1, deck);
    expect(pmos.ids).toBeLessThan(0); // sources out of drain
  });

  it('models body effect (Vsb > 0 increases threshold and reduces Ids)', () => {
    const id0 = evaluateMosfetEkv('nmos', 2.0, 1.2, 0.0, 0.0, 10, 0.5, 1, deck).ids;
    const idBody = evaluateMosfetEkv('nmos', 2.8, 2.0, 0.8, 0.0, 10, 0.5, 1, deck).ids;
    // Same Vgs=1.2V and Vds=2.0V, but Vsb=0.8V raises Vt -> lower current
    expect(idBody).toBeLessThan(id0);
  });
});

describe('Analog MNA Solver — Circuit Benchmarks', () => {
  it('simulates CMOS Inverter VTC with rail-to-rail swing and high gain', () => {
    const cfg = createCmosInverterPreset();
    const drc = runDrc(cfg, extractNetlist(cfg));
    const bench = buildBenchForPreset('cmos_vtc', 'sky130_3v3');
    const res = runDcSweep(cfg, bench, drc);

    expect(res.blockedByDrc).toBe(false);
    expect(res.kpis.converged).toBe(true);
    const vtc = res.traces[0]!;
    expect(vtc.y[0]!).toBeGreaterThan(3.3 * 0.98);
    expect(vtc.y[vtc.y.length - 1]!).toBeLessThan(3.3 * 0.02);
    expect(Math.abs(res.kpis.peakGain ?? 0)).toBeGreaterThan(8);
    expect(res.kpis.vmV).toBeGreaterThan(1.0);
    expect(res.kpis.vmV).toBeLessThan(2.3);
  });

  it('simulates Lab 1 NMOS I_D(V_DS) Kennlinienschar with 4 monotonic curves', () => {
    const ex = BITSTREAM_EXAMPLES.find((b) => b.id === 'lab1_nmos_iv')!;
    const { cfg, drc } = loadHex(ex.hex);
    const bench = buildBenchForPreset('fet_iv_family', 'cmos5l_5v0');
    const res = runDcSweep(cfg, bench, drc);

    expect(res.blockedByDrc).toBe(false);
    expect(res.traces.length).toBe(4);
    const finalIds = res.traces.map((t) => t.y[t.y.length - 1]!);
    expect(finalIds[1]!).toBeGreaterThan(finalIds[0]!);
    expect(finalIds[2]!).toBeGreaterThan(finalIds[1]!);
    expect(finalIds[3]!).toBeGreaterThan(finalIds[2]!);
  });

  it('mirrors ua[0] I_BIAS into both NMOS sink (mirn_a) and PMOS source (mirp_a)', () => {
    const cfg = createBlankConfig();
    cfg.studio_ui.placed_devices = { mirn_a: true, mirp_a: true };
    cfg.devices.current_sources.mirn_a.mult = 2;
    cfg.devices.current_sources.mirn_a.output = ['1A']; // ua[1]
    cfg.devices.current_sources.mirp_a.mult = 2;
    cfg.devices.current_sources.mirp_a.output = ['3A']; // ua[2]
    const drc = runDrc(cfg, extractNetlist(cfg));

    const bench = autoConfigureSimBench(cfg, 'sky130_3v3');
    bench.mode = 'dc';
    bench.ua0.mode = 'ibias_current';
    bench.ua0.iBiasUa = 10;
    bench.pads['ua[1]'].kind = 'dc_v';
    bench.pads['ua[1]'].dcV = 1.65;
    bench.pads['ua[2]'].kind = 'dc_v';
    bench.pads['ua[2]'].dcV = 1.65;
    bench.dc.kind = 'ibias';
    bench.dc.start = 10;
    bench.dc.stop = 20;
    bench.dc.points = 11;
    bench.dc.yUnit = 'uA';
    bench.dc.yPin = 'ua[1]';

    const resN = runDcSweep(cfg, bench, drc);
    // At I_bias=10uA and mult=2x, mirn_a sinks ~20uA (positive into ua[1])
    expect(resN.traces[0]!.y[0]!).toBeGreaterThan(15);
    expect(resN.traces[0]!.y[0]!).toBeLessThan(26);

    bench.dc.yPin = 'ua[2]';
    const resP = runDcSweep(cfg, bench, drc);
    // At I_bias=10uA and mult=2x, mirp_a sources ~20uA (negative into ua[2])
    expect(resP.traces[0]!.y[0]!).toBeLessThan(-14);
    expect(resP.traces[0]!.y[0]!).toBeGreaterThan(-28);
  });

  it('tracks a 1 kHz sine wave on the 5T-OTA Unity-Gain Follower (ex9_11_gm_c)', () => {
    const ex = BITSTREAM_EXAMPLES.find((b) => b.id === 'ex9_11_gm_c')!;
    const { cfg, drc } = loadHex(ex.hex);
    const bench = buildBenchForPreset('ota_follower_tran', 'sky130_3v3');
    const res = runTransient(cfg, bench, drc);

    expect(res.blockedByDrc).toBe(false);
    const vIn = res.traces.find((t) => t.id === 'tran-ua[1]')!;
    const vOut = res.traces.find((t) => t.id === 'tran-ua[4]')!;
    let maxErr = 0;
    for (let i = 5; i < vIn.y.length; i++) {
      const err = Math.abs(vIn.y[i]! - vOut.y[i]!);
      if (err > maxErr) maxErr = err;
    }
    expect(maxErr).toBeLessThan(0.08);
  });

  it('oscillates on Mini-555 Hysteretic Astable Bench without mutating golden hex', () => {
    const cfg = createMini555Preset();
    const drc = runDrc(cfg, extractNetlist(cfg));
    const compiled = compileBitstream(cfg, drc);
    expect(compiled.hex_48).toBe('4f0000007020000004000000000000000120080800844034');

    const bench = buildBenchForPreset('mini555_astable', 'sky130_3v3');
    const res = runTransient(cfg, bench, drc);
    expect(res.blockedByDrc).toBe(false);
    expect(res.traces.length).toBeGreaterThanOrEqual(4);
    expect(res.kpis.vppV ?? 0).toBeGreaterThan(1.0);
    expect(res.kpis.solveMs).toBeLessThan(600);
  });

  it('hard-blocks simulation on VAPWR-VGND crowbar short and stays finite on floating-gate warnings', () => {
    const bad = createBlankConfig();
    bad.buses.center_bridges['1A_1B'].closed = true;
    bad.buses.power_ties['1B_VAPWR'].closed = true;
    bad.devices.standalone_mosfets.nmos_left.source = ['1A'];
    bad.devices.standalone_mosfets.nmos_left.gnd_tie!.closed = true;
    const badDrc = runDrc(bad, extractNetlist(bad));
    expect(badDrc.hasHardBlock).toBe(true);
    const badRes = runSimulation(bad, buildBenchForPreset('cmos_vtc', 'sky130_3v3'), badDrc);
    expect(badRes.blockedByDrc).toBe(true);
    expect(badRes.traces.length).toBe(0);

    const warn = createMini555WarningDemoPreset();
    const warnDrc = runDrc(warn, extractNetlist(warn));
    const warnRes = runSimulation(warn, buildBenchForPreset('mini555_ramp', 'sky130_3v3'), warnDrc);
    expect(warnRes.blockedByDrc).toBe(false);
    expect(warnRes.traces[0]!.y.every((v) => Number.isFinite(v))).toBe(true);
  });

  it('exports valid .spice netlist decks and .csv tables', () => {
    const cfg = createCmosInverterPreset();
    const drc = runDrc(cfg, extractNetlist(cfg));
    const bench = buildBenchForPreset('cmos_vtc', 'cmos5l_5v0');
    const spice = exportToSpiceDeck(cfg, bench);
    expect(spice).toContain('CMOS5L (5.0V)');
    expect(spice).toContain('M_pmos_left');
    expect(spice).toContain('M_nmos_left');
    expect(spice).toContain('.dc ');
    expect(spice).toContain('.end');

    const res = runDcSweep(cfg, bench, drc);
    const csv = exportResultToCsv(res);
    const lines = csv.trim().split('\n');
    expect(lines.length).toBeGreaterThan(50);
  });
});
