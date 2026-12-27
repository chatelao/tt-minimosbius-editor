import { describe, expect, it } from 'vitest';
import { compileBitstream, encodeConfigToHex, parseHexToConfig } from '../../src/core/bitstream';
import { runDrc } from '../../src/core/drc';
import { extractNetlist } from '../../src/core/netlist';
import { BITSTREAM_EXAMPLES } from '../../src/hardware/bitstream-examples';
import {
  TWO_TRANSISTOR_PRESETS,
  createBlankConfig,
  createTwoTransistorPreset,
} from '../../src/hardware/presets';

describe('Top 15 Two-Transistor Presets', () => {
  it('contains exactly 15 presets', () => {
    expect(TWO_TRANSISTOR_PRESETS).toHaveLength(15);
  });

  for (const preset of TWO_TRANSISTOR_PRESETS) {
    it(`compiles ${preset.id} cleanly with zero DRC errors or warnings`, () => {
      const cfg = createTwoTransistorPreset(preset.id);
      const net = extractNetlist(cfg);
      const drc = runDrc(cfg, net);
      expect(drc.hasHardBlock).toBe(false);
      expect(drc.errorCount).toBe(0);
      expect(drc.warningCount).toBe(0);
      const compiled = compileBitstream(cfg, drc);
      expect(compiled.flashable).toBe(true);
      expect(compiled.hex_48).toMatch(/^[0-9a-f]{48}$/);
    });
  }
});

describe('MOSbius Lab Bitstream Examples', () => {
  it('contains all 22 lab examples', () => {
    expect(BITSTREAM_EXAMPLES).toHaveLength(22);
  });

  for (const ex of BITSTREAM_EXAMPLES) {
    it(`round-trips ${ex.id} (${ex.hex.slice(0, 8)}…) cleanly`, () => {
      expect(ex.hex).toMatch(/^[0-9a-f]{48}$/);
      const cfg = parseHexToConfig(ex.hex, createBlankConfig());
      expect(encodeConfigToHex(cfg)).toBe(ex.hex);
    });
  }
});
