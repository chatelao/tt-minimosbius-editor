import { describe, expect, it } from 'vitest';
import {
  createBlankConfig,
  createCmosInverterPreset,
  createMini555Preset,
} from '../../src/hardware/presets';
import { extractNetlist } from '../../src/core/netlist';
import { runDrc } from '../../src/core/drc';
import { compileBitstream, parseHexToConfig } from '../../src/core/bitstream';

describe('Golden Bitstream Vectors (mosbius.html Parity)', () => {
  it('matches Blank config (48 zeros, Hamming weight 0)', () => {
    const cfg = createBlankConfig();
    const compiled = compileBitstream(cfg, runDrc(cfg, extractNetlist(cfg)));
    expect(compiled.hex_48).toBe('000000000000000000000000000000000000000000000000');
    expect(compiled.hamming_weight).toBe(0);
  });

  it('matches Silicon-Legal Mini-555 golden hex vector (20 active bits)', () => {
    const cfg = createMini555Preset();
    const compiled = compileBitstream(cfg, runDrc(cfg, extractNetlist(cfg)));
    expect(compiled.flashable).toBe(true);
    expect(compiled.hamming_weight).toBe(20);
    expect(compiled.hex_48).toBe('4f0000007020000004000000000000000120080800844034');

    // Parse back and verify exact round-trip
    const parsed = parseHexToConfig(compiled.hex_48!);
    const recompiled = compileBitstream(parsed, runDrc(parsed, extractNetlist(parsed)));
    expect(recompiled.hex_48).toBe(compiled.hex_48);
  });

  it('matches Baseline 1x/1x CMOS Inverter (PDF Figure 1)', () => {
    const cfg = createCmosInverterPreset();
    const compiled = compileBitstream(cfg, runDrc(cfg, extractNetlist(cfg)));
    // Closed bits: 2A_2B(2), 4A_4B(1), pfeta_g.2A(122), pfeta_d.4A(145), pfeta_s.VAPWR(158),
    // nfeta_g.2A(56), nfeta_d.4A(31), nfeta_s.VGND(187) -> 8 bits
    const expectedBits = [1, 2, 31, 56, 122, 145, 158, 187];
    const expectedHex = expectedBits
      .reduce((acc, b) => acc | (1n << BigInt(b)), 0n)
      .toString(16)
      .padStart(48, '0');
    expect(compiled.hamming_weight).toBe(8);
    expect(compiled.hex_48).toBe(expectedHex);
  });
});
