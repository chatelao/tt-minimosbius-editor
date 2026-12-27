import { describe, expect, it, vi } from 'vitest';
import { compileBitstream } from '../../src/core/bitstream';
import { runDrc } from '../../src/core/drc';
import {
  createWebSerialTransport,
  formatBridgeFrame,
  type FlashProgress,
  type SerialApiLike,
  type SerialPortLike,
} from '../../src/core/flash-transport';
import { extractNetlist } from '../../src/core/netlist';
import { createMini555Preset } from '../../src/hardware/presets';

function makeMockSerial(replyLine: string | null): {
  serial: SerialApiLike;
  written: string[];
  closeSpy: ReturnType<typeof vi.fn>;
} {
  const written: string[] = [];
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const closeSpy = vi.fn(async () => {});

  const port: SerialPortLike = {
    open: vi.fn(async () => {}),
    close: closeSpy,
    getInfo: () => ({ usbVendorId: 0x2e8a, usbProductId: 0x000a }),
    writable: new WritableStream<Uint8Array>({
      write(chunk) {
        written.push(decoder.decode(chunk));
      },
    }),
    readable:
      replyLine === null
        ? null
        : new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(encoder.encode(`${replyLine}\n`));
              controller.close();
            },
          }),
  };

  return {
    serial: { requestPort: vi.fn(async () => port) },
    written,
    closeSpy,
  };
}

describe('WebSerial RP2040 Flash Transport', () => {
  const cfg = createMini555Preset();
  const compiled = compileBitstream(cfg, runDrc(cfg, extractNetlist(cfg)));

  it('formats MSB-first MOSBIUS_LOAD frame with exact 192 bits', () => {
    const frame = formatBridgeFrame(compiled);
    expect(frame.startsWith(`MOSBIUS_LOAD ${compiled.hex_48} `)).toBe(true);
    const bitsPart = frame.trim().split(' ')[2]!;
    expect(bitsPart).toMatch(/^[01]{192}$/);
  });

  it('hard-blocks flashing when compiled.flashable is false without touching serial', async () => {
    const mock = makeMockSerial(`OK ${compiled.hex_48}`);
    const transport = createWebSerialTransport(() => mock.serial, 115200, 100);
    const blocked = await transport.flash({
      status: 'blocked_by_drc',
      flashable: false,
      bits: null,
      hex_48: null,
      hamming_weight: null,
      blockingReasons: ['VAPWR_VGND_SHORT'],
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.message).toContain('VAPWR_VGND_SHORT');
    expect(mock.written).toHaveLength(0);
    expect(mock.serial.requestPort).not.toHaveBeenCalled();
  });

  it('reports unavailable WebSerial cleanly when navigator.serial is absent', async () => {
    const transport = createWebSerialTransport(() => null, 115200, 50);
    expect(transport.isAvailable()).toBe(false);
    const res = await transport.flash(compiled);
    expect(res.ok).toBe(false);
    expect(res.message).toContain('not available');
  });

  it('connects, shifts 192 bits, verifies readback echo, and emits progress stages', async () => {
    const mock = makeMockSerial(`OK ${compiled.hex_48}`);
    const transport = createWebSerialTransport(() => mock.serial, 115200, 200);
    const stages: FlashProgress['stage'][] = [];

    const res = await transport.flash(compiled, (p) => stages.push(p.stage));
    expect(res.ok).toBe(true);
    expect(res.verified).toBe(true);
    expect(transport.isConnected()).toBe(true);
    expect(mock.written.join('')).toBe(formatBridgeFrame(compiled));
    expect(stages).toEqual(['validating', 'connecting', 'shifting', 'latching', 'verifying', 'done']);

    await transport.disconnect();
    expect(transport.isConnected()).toBe(false);
    expect(mock.closeSpy).toHaveBeenCalledTimes(1);
  });

  it('fails cleanly when the bridge reports an error line', async () => {
    const mock = makeMockSerial('ERR bad checksum');
    const transport = createWebSerialTransport(() => mock.serial, 115200, 200);
    const res = await transport.flash(compiled);
    expect(res.ok).toBe(false);
    expect(res.verified).toBe(false);
    expect(res.message).toContain('bad checksum');
  });
});
