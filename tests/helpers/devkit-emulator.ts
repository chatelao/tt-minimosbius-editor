import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { SerialApiLike, SerialPortLike } from '../../src/core/flash-transport';

export const FIRMWARE_DIR = resolve(
  process.env.TT_FIRMWARE_DIR ?? join(__dirname, '..', '..', '.cache', 'tt-micropython-firmware'),
);
export const EMULATOR_PY = resolve(__dirname, '..', 'emulator', 'tt_devkit_emulator.py');
export const firmwareAvailable = existsSync(join(FIRMWARE_DIR, 'src'));
export const requireFirmware = process.env.TT_REQUIRE_FIRMWARE === '1';

export interface EmulatorState {
  ctrl_hex: string;
  edges: number;
  edges_with_enable_high: number;
  probe_calls: number;
  enabled_design: string | null;
  ibias: { enabled: boolean; level: number; pwm_active: boolean };
  [k: string]: unknown;
}

export interface Emulator {
  serial: SerialApiLike;
  readState(): EmulatorState;
  kill(): void;
}

export function startEmulator(flags: string[] = []): Emulator {
  const dir = mkdtempSync(join(tmpdir(), 'ttemu-'));
  const stateFile = join(dir, 'state.json');
  const child: ChildProcessWithoutNullStreams = spawn(
    'python3',
    [EMULATOR_PY, '--firmware', FIRMWARE_DIR, '--state-file', stateFile, ...flags],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += String(d)));
  const readable = new ReadableStream<Uint8Array>({
    start(c) {
      child.stdout.on('data', (d: Buffer) => {
        try {
          c.enqueue(new Uint8Array(d));
        } catch {
          /* reader cancelled */
        }
      });
      child.stdout.on('end', () => {
        try {
          c.close();
        } catch {
          /* already closed */
        }
      });
    },
  });
  const writable = new WritableStream<Uint8Array>({
    write(chunk) {
      return new Promise((res, rej) =>
        child.stdin.write(chunk, (e) => (e ? rej(e) : res())),
      );
    },
  });
  const port: SerialPortLike = {
    readable,
    writable,
    open: async () => {},
    close: async () => {},
    getInfo: () => ({ usbVendorId: 0x2e8a, usbProductId: 0x000a }),
  };
  return {
    serial: { requestPort: async () => port },
    readState: () => {
      if (!existsSync(stateFile)) throw new Error(`no emulator state file; stderr: ${stderr}`);
      return JSON.parse(readFileSync(stateFile, 'utf8')) as EmulatorState;
    },
    kill() {
      child.kill();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
