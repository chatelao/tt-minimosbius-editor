import { getSerialShiftSequence } from './bitstream';
import type { CompiledBitstream } from './types';

export interface FlashResult {
  ok: boolean;
  message: string;
}

export interface FlashTransport {
  readonly id: string;
  readonly label: string;
  isAvailable(): boolean;
  flash(compiled: CompiledBitstream): Promise<FlashResult>;
}

/**
 * Stubbed WebSerial / RP2040 Tiny Tapeout bridge adapter.
 * Always enforces fail-closed gate on compiled.flashable === true.
 */
export const webSerialStubTransport: FlashTransport = {
  id: 'webserial-tt-bridge',
  label: 'Tiny Tapeout USB-Serial Bridge',
  isAvailable(): boolean {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  },
  async flash(compiled: CompiledBitstream): Promise<FlashResult> {
    if (!compiled.flashable || !compiled.bits || !compiled.hex_48) {
      return {
        ok: false,
        message: `Flash hard-blocked: ${compiled.blockingReasons.join('; ') || 'Bitstream not ready.'}`,
      };
    }
    const seq = getSerialShiftSequence(compiled.bits);
    if (!this.isAvailable()) {
      return {
        ok: false,
        message: `WebSerial not available in this browser. Copy the 48-char hex (${compiled.hex_48}) or shift ${seq.length} bits (MSB ctrl[191] first, enable=0 during shift).`,
      };
    }
    return {
      ok: false,
      message: `Transport adapter ready (${seq.length} bits queued, MSB ctrl[191] first). Connect a Tiny Tapeout firmware bridge or copy 48-char hex.`,
    };
  },
};
