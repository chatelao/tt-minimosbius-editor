import { getSerialShiftSequence } from './bitstream';
import type { CompiledBitstream } from './types';

export type FlashStage =
  | 'idle'
  | 'validating'
  | 'connecting'
  | 'shifting'
  | 'latching'
  | 'verifying'
  | 'done'
  | 'error';

export interface FlashProgress {
  stage: FlashStage;
  percent: number;
  message: string;
}

export interface FlashResult {
  ok: boolean;
  verified?: boolean;
  message: string;
}

export interface FlashTransport {
  readonly id: string;
  readonly label: string;
  isAvailable(): boolean;
  isConnected(): boolean;
  connect(): Promise<FlashResult>;
  disconnect(): Promise<void>;
  flash(
    compiled: CompiledBitstream,
    onProgress?: (progress: FlashProgress) => void,
  ): Promise<FlashResult>;
}

/** Minimal WebSerial interfaces (avoids adding @types/w3c-web-serial dependency). */
export interface SerialPortLike {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  getInfo?: () => { usbVendorId?: number; usbProductId?: number };
}

export interface SerialApiLike {
  requestPort(options?: { filters?: Array<{ usbVendorId?: number }> }): Promise<SerialPortLike>;
}

const DEFAULT_BAUD_RATE = 115200;
const READBACK_TIMEOUT_MS = 1500;

function getNavigatorSerial(): SerialApiLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & { serial?: SerialApiLike };
  return nav.serial ?? null;
}

async function readLineWithTimeout(
  readable: ReadableStream<Uint8Array>,
  timeoutMs: number,
): Promise<string | null> {
  const reader = readable.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const readLoop = (async (): Promise<string | null> => {
      while (true) {
        const { value, done } = await reader.read();
        if (done) return buf.trim() || null;
        if (value) {
          buf += decoder.decode(value, { stream: true });
          const nl = buf.indexOf('\n');
          if (nl !== -1) {
            return buf.slice(0, nl).trim();
          }
        }
      }
    })();
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs);
    });
    return await Promise.race([readLoop, timeout]);
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    try {
      await reader.cancel();
    } catch {
      // ignore cancel errors on closing streams
    }
    reader.releaseLock();
  }
}

/**
 * Formats the framed serial payload for the RP2040 / Tiny Tapeout Mini-MOSbius bridge:
 * - Bit sequence is strictly MSB-first: ctrl[191] -> ctrl[0]
 * - Hardware shifts with enable=0, then latches with enable=1 after bit 0.
 */
export function formatBridgeFrame(compiled: CompiledBitstream): string {
  if (!compiled.bits || !compiled.hex_48) {
    throw new Error('Cannot format frame for incomplete bitstream.');
  }
  const seq = getSerialShiftSequence(compiled.bits);
  return `MOSBIUS_LOAD ${compiled.hex_48} ${seq.join('')}\n`;
}

/**
 * Real WebSerial transport adapter for the RP2040 Tiny Tapeout USB-Serial bridge.
 * Always enforces the fail-closed gate on compiled.flashable === true before touching serial I/O.
 */
export function createWebSerialTransport(
  serialProvider: () => SerialApiLike | null = getNavigatorSerial,
  baudRate = DEFAULT_BAUD_RATE,
  readbackTimeoutMs = READBACK_TIMEOUT_MS,
): FlashTransport {
  let port: SerialPortLike | null = null;
  let connected = false;

  const ensureConnected = async (): Promise<FlashResult> => {
    if (connected && port) {
      return { ok: true, message: 'Connected to Tiny Tapeout USB-Serial Bridge.' };
    }
    const serial = serialProvider();
    if (!serial) {
      return {
        ok: false,
        message: 'WebSerial is not available in this browser. Use Chromium/Edge or copy the 48-char hex.',
      };
    }
    try {
      port = await serial.requestPort();
      await port.open({ baudRate });
      connected = true;
      const info = port.getInfo?.();
      const vid = info?.usbVendorId !== undefined ? `0x${info.usbVendorId.toString(16).padStart(4, '0')}` : null;
      return {
        ok: true,
        message: vid
          ? `Connected to USB-Serial bridge (VID ${vid} @ ${baudRate} baud).`
          : `Connected to USB-Serial bridge (${baudRate} baud).`,
      };
    } catch (err) {
      port = null;
      connected = false;
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, message: `Serial connection cancelled or failed: ${msg}` };
    }
  };

  return {
    id: 'webserial-tt-bridge',
    label: 'Tiny Tapeout USB-Serial Bridge',
    isAvailable(): boolean {
      return serialProvider() !== null;
    },
    isConnected(): boolean {
      return connected && port !== null;
    },
    async connect(): Promise<FlashResult> {
      return ensureConnected();
    },
    async disconnect(): Promise<void> {
      if (port) {
        try {
          await port.close();
        } catch {
          // ignore close errors if already unplugged
        }
      }
      port = null;
      connected = false;
    },
    async flash(
      compiled: CompiledBitstream,
      onProgress?: (progress: FlashProgress) => void,
    ): Promise<FlashResult> {
      onProgress?.({ stage: 'validating', percent: 10, message: 'Validating 192-bit DRC gate…' });
      if (!compiled.flashable || !compiled.bits || !compiled.hex_48) {
        const msg = `Flash hard-blocked: ${compiled.blockingReasons.join('; ') || 'Bitstream not ready.'}`;
        onProgress?.({ stage: 'error', percent: 0, message: msg });
        return { ok: false, message: msg };
      }

      if (!this.isAvailable()) {
        const msg = `WebSerial not available in this browser. Copy 48-char hex (${compiled.hex_48}) to flash externally.`;
        onProgress?.({ stage: 'error', percent: 0, message: msg });
        return { ok: false, message: msg };
      }

      if (!connected || !port) {
        onProgress?.({ stage: 'connecting', percent: 25, message: 'Opening USB-Serial bridge…' });
        const conn = await ensureConnected();
        if (!conn.ok || !port) {
          onProgress?.({ stage: 'error', percent: 0, message: conn.message });
          return conn;
        }
      }

      const writable = port.writable;
      if (!writable) {
        const msg = 'Serial port is not writable.';
        onProgress?.({ stage: 'error', percent: 0, message: msg });
        return { ok: false, message: msg };
      }

      const encoder = new TextEncoder();
      const frame = formatBridgeFrame(compiled);
      const writer = writable.getWriter();
      try {
        onProgress?.({
          stage: 'shifting',
          percent: 55,
          message: 'Shifting 192 bits (MSB ctrl[191] first, enable=0)…',
        });
        await writer.write(encoder.encode(frame));
        onProgress?.({
          stage: 'latching',
          percent: 78,
          message: 'Latching configuration (enable=1)…',
        });
      } catch (err) {
        const msg = `Serial write failed: ${err instanceof Error ? err.message : String(err)}`;
        onProgress?.({ stage: 'error', percent: 0, message: msg });
        return { ok: false, message: msg };
      } finally {
        writer.releaseLock();
      }

      onProgress?.({
        stage: 'verifying',
        percent: 90,
        message: 'Waiting for bridge readback verification…',
      });

      let verified = false;
      let reply: string | null = null;
      if (port.readable) {
        reply = await readLineWithTimeout(port.readable, readbackTimeoutMs);
        if (reply) {
          const norm = reply.toLowerCase();
          if (norm.includes(compiled.hex_48.toLowerCase())) {
            verified = true;
          } else if (norm.startsWith('err')) {
            const msg = `Bridge reported error: ${reply}`;
            onProgress?.({ stage: 'error', percent: 0, message: msg });
            return { ok: false, verified: false, message: msg };
          }
        }
      }

      const msg = verified
        ? `Flashed & verified 192 bits (${compiled.hex_48.slice(0, 12)}…).`
        : reply
          ? `Flashed 192 bits (bridge replied: "${reply}"). Verify readback manually.`
          : 'Flashed 192 bits (MSB ctrl[191] first). No readback received from bridge.';
      onProgress?.({ stage: 'done', percent: 100, message: msg });
      return { ok: true, verified, message: msg };
    },
  };
}

export const webSerialTransport: FlashTransport = createWebSerialTransport();
