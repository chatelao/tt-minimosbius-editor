import { describe, expect, it } from 'vitest';
import { compileBitstream } from '../../src/core/bitstream';
import { runDrc } from '../../src/core/drc';
import { extractNetlist } from '../../src/core/netlist';
import { TWO_TRANSISTOR_PRESETS, createTwoTransistorPreset } from '../../src/hardware/presets';

describe('Top 15 Two-Transistor Presets', () => {
  it('contains exactly 15 presets', () => {
    expect(TWO_TRANSISTOR_PRESETS).toHaveLength(15);
  });

  for (const preset of TWO_TRANSISTOR_PRESETS) {
    it(`compiles ${preset.id} cleanly with zero hard DRC errors`, () => {
      const cfg = createTwoTransistorPreset(preset.id);
      const net = extractNetlist(cfg);
      const drc = runDrc(cfg, net);
      expect(drc.hasHardBlock).toBe(false);
      expect(drc.errorCount).toBe(0);
      const compiled = compileBitstream(cfg, drc);
      expect(compiled.flashable).toBe(true);
      expect(compiled.hex_48).toMatch(/^[0-9a-f]{48}$/);
    });
  }
});
