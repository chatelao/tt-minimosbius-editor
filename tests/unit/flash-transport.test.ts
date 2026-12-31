import { afterEach, describe, expect, it, vi } from 'vitest';
import { compileBitstream } from '../../src/core/bitstream';
import { runDrc } from '../../src/core/drc';
import {
  buildMosbiusDeviceScript,
  createWebSerialTransport,
  ibiasMicroampsToLevel,
  type FlashProgress,
  type SerialPortLike,
} from '../../src/core/flash-transport';
import { extractNetlist } from '../../src/core/netlist';
import { createMini555Preset } from '../../src/hardware/presets';
import {
  firmwareAvailable,
  requireFirmware,
  startEmulator,
  type Emulator,
} from '../helpers/devkit-emulator';

const cfg = createMini555Preset();
const compiled = compileBitstream(cfg, runDrc(cfg, extractNetlist(cfg)));
const MINI555_HEX = '4f0000007020000004000000000000000120080800844034';

const FAST = { settleMs: 0, chunkDelayMs: 0, replTimeoutMs: 3000, execTimeoutMs: 8000 };

describe('device script', () => {
  it('embeds 192 bits, the project, and keeps enable low before shifting', () => {
    const s = buildMosbiusDeviceScript(compiled, { verify: true });
    expect(s).toMatch(/[01]{192}/);
    expect(s).toContain('tt_um_tnt_mosbius');
    expect(s).toContain('probe');
  });
  it('rejects bad project names', () => {
    expect(() => buildMosbiusDeviceScript(compiled, { project: 'x"; import os' })).toThrow();
  });
  it('clamps ibias level', () => {
    expect(ibiasMicroampsToLevel(-5)).toBe(0);
    expect(ibiasMicroampsToLevel(1e9)).toBeLessThanOrEqual(0xffff);
  });
});

describe('transport gating', () => {
  it('blocks unflashable bitstreams without serial I/O', async () => {
    const requestPort = vi.fn();
    const t = createWebSerialTransport(() => ({ requestPort }), FAST);
    const r = await t.flash({
      status: 'blocked_by_drc',
      flashable: false,
      bits: null,
      hex_48: null,
      hamming_weight: null,
      blockingReasons: ['VAPWR_VGND_SHORT'],
    });
    expect(r.ok).toBe(false);
    expect(r.message).toContain('VAPWR_VGND_SHORT');
    expect(requestPort).not.toHaveBeenCalled();
  });
  it('reports unavailable WebSerial', async () => {
    const t = createWebSerialTransport(() => null, FAST);
    expect(t.isAvailable()).toBe(false);
    const r = await t.flash(compiled);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('not available');
  });
  it('times out when the board never answers', async () => {
    const port: SerialPortLike = {
      readable: new ReadableStream<Uint8Array>({ start() {} }),
      writable: new WritableStream<Uint8Array>({ write() {} }),
      open: async () => {},
      close: async () => {},
    };
    const t = createWebSerialTransport(() => ({ requestPort: async () => port }), {
      ...FAST,
      replTimeoutMs: 100,
    });
    const r = await t.flash(compiled);
    expect(r.ok).toBe(false);
  });
});

const emuDescribe = firmwareAvailable || requireFirmware ? describe : describe.skip;

emuDescribe('against emulated tt-micropython-firmware v3.1.3', () => {
  let emu: Emulator | null = null;
  afterEach(() => emu?.kill());

  function setup(flags: string[] = []) {
    emu = startEmulator(flags);
    return createWebSerialTransport(() => emu!.serial, FAST);
  }

  it('flashes Mini-555 exactly, verified, enable never high during clocks', async () => {
    const t = setup();
    const stages: FlashProgress['stage'][] = [];
    const r = await t.flash(compiled, (p) => stages.push(p.stage));
    expect(r.ok).toBe(true);
    expect(r.verified).toBe(true);
    expect(stages[0]).toBe('validating');
    expect(stages.at(-1)).toBe('done');
    const st = emu!.readState();
    expect(st.ctrl_hex).toBe(MINI555_HEX);
    expect(st.edges_with_enable_high).toBe(0);
    expect(st.enabled_design).toBe('tt_um_tnt_mosbius');
    await t.disconnect();
  });

  it('works when clk starts high', async () => {
    const t = setup(['--start-clk-high']);
    const r = await t.flash(compiled);
    expect(r.ok).toBe(true);
    expect(emu!.readState().ctrl_hex).toBe(MINI555_HEX);
  });

  it('flashes twice on one connection', async () => {
    const t = setup();
    expect((await t.flash(compiled)).ok).toBe(true);
    expect((await t.flash(compiled)).ok).toBe(true);
    expect(emu!.readState().ctrl_hex).toBe(MINI555_HEX);
  });

  it('fails when the project is missing', async () => {
    const t = setup(['--no-mosbius']);
    const r = await t.flash(compiled);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/not found/i);
  });

  it('detects a stuck flop through readback', async () => {
    const t = setup(['--stuck-flop', '2']);
    const r = await t.flash(compiled);
    expect(r.ok).toBe(false);
    expect(r.verified).toBe(false);
    expect(r.message).toMatch(/mismatch/i);
  });

  it('applies IBIAS despite the upstream level-setter typo', async () => {
    const t = setup();
    const r = await t.flash(compiled, undefined, { ibiasMicroamps: 10 });
    expect(r.ok).toBe(true);
    const st = emu!.readState();
    expect(st.ibias.enabled).toBe(true);
    expect(st.ibias.pwm_active).toBe(true);
  });

  it('fails IBIAS without a current source', async () => {
    const t = setup(['--no-current-source']);
    const r = await t.flash(compiled, undefined, { ibiasMicroamps: 10 });
    expect(r.ok).toBe(false);
  });

  it('verify:false skips readback', async () => {
    const t = setup();
    const r = await t.flash(compiled, undefined, { verify: false });
    expect(r.ok).toBe(true);
    expect(r.verified).toBeFalsy();
  });
});
