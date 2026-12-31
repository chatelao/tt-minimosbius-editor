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

export interface FlashOptions {
  /** Re-shift the same 192 bits while sampling uo_out[0] and compare (default: true). */
  verify?: boolean;
  /** Optional IBIAS (ua[0]) current in µA, applied through the DevKit's analog current source. */
  ibiasMicroamps?: number;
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
    options?: FlashOptions,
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

export interface WebSerialTransportOptions {
  /** USB-CDC ignores the baud rate, but WebSerial requires one. */
  baudRate?: number;
  /** Tiny Tapeout design to select on the DevKit. */
  project?: string;
  /** Max time to wait for the on-device script (shift + verify) to finish. */
  execTimeoutMs?: number;
  /** Max time to wait for the raw REPL prompt after interrupting the board. */
  replTimeoutMs?: number;
  /** Pause after the Ctrl-C interrupt so the board can print its traceback/prompt. */
  settleMs?: number;
  /** Raw REPL (non raw-paste) has no flow control: upload in small chunks. */
  chunkSize?: number;
  chunkDelayMs?: number;
}

export const MOSBIUS_PROJECT = 'tt_um_tnt_mosbius';
const RAW_REPL_BANNER = /raw REPL; CTRL-B to exit\r?\n>/;
const RAW_REPL_RESULT = /OK([\s\S]*?)\x04([\s\S]*?)\x04>/;
/** Approximate full scale of the DevKit analog current source (upstream: "~250 uA"). */
const IBIAS_FULL_SCALE_AMPS = 250e-6;

function getNavigatorSerial(): SerialApiLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & { serial?: SerialApiLike };
  return nav.serial ?? null;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function ibiasMicroampsToLevel(microamps: number): number {
  const level = Math.round(((microamps * 1e-6) / IBIAS_FULL_SCALE_AMPS) * 0xffff);
  return Math.max(0, Math.min(0xffff, level));
}

/**
 * Persistent reader for the lifetime of a connection. Never cancels the stream between
 * reads (cancelling a WebSerial readable closes it), it just accumulates decoded text.
 */
class SerialReadPump {
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  private buffer = '';
  private waiters: Array<() => void> = [];
  private ended = false;

  constructor(readable: ReadableStream<Uint8Array>) {
    this.reader = readable.getReader();
    void this.run();
  }

  private async run() {
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value) {
          this.buffer += decoder.decode(value, { stream: true });
          this.notify();
        }
      }
    } catch {
      // stream errored (e.g. device unplugged)
    } finally {
      this.ended = true;
      this.notify();
    }
  }

  private notify() {
    const pending = this.waiters;
    this.waiters = [];
    for (const w of pending) w();
  }

  get text(): string {
    return this.buffer;
  }

  get isEnded(): boolean {
    return this.ended;
  }

  clear() {
    this.buffer = '';
  }

  consume(count: number) {
    this.buffer = this.buffer.slice(count);
  }

  /** Resolves true when new data arrives, false on timeout or end of stream. */
  waitForData(timeoutMs: number): Promise<boolean> {
    if (this.ended) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== onData);
        resolve(false);
      }, timeoutMs);
      const onData = () => {
        clearTimeout(timer);
        resolve(!this.ended);
      };
      this.waiters.push(onData);
    });
  }

  /** Waits until `re` matches the buffer, consumes through the match end, returns the match. */
  async waitForMatch(re: RegExp, timeoutMs: number): Promise<RegExpExecArray | null> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const m = re.exec(this.buffer);
      if (m) {
        this.consume(m.index + m[0].length);
        return m;
      }
      const left = deadline - Date.now();
      if (left <= 0 || this.ended) return null;
      await this.waitForData(left);
    }
  }

  async close() {
    try {
      await this.reader.cancel();
    } catch {
      // ignore cancel errors on closing streams
    }
    try {
      this.reader.releaseLock();
    } catch {
      // ignore
    }
  }
}

/**
 * MicroPython program executed on the DevKit RP2350 through the raw REPL.
 *
 * The 192-bit chain is shifted ON the board with the SDK (not bit-by-bit over USB), MSB first
 * (ctrl[191] -> ctrl[0]) with `enable` (ui_in[1]) held LOW for the entire shift and raised exactly
 * once afterwards. Verification re-shifts the same bits while sampling uo_out[0].
 *
 * Mirrors the sequence bench-verified in mattvenn/mini-mosbius-configurator (mosbius/program.py)
 * on a TTDBv3 demoboard with a ttsky25a chip.
 */
export function buildMosbiusDeviceScript(
  compiled: CompiledBitstream,
  opts: { project?: string; verify?: boolean; ibiasLevel?: number | null } = {},
): string {
  if (!compiled.bits || !compiled.hex_48) {
    throw new Error('Cannot build device script for incomplete bitstream.');
  }
  const bits = getSerialShiftSequence(compiled.bits).join('');
  if (!/^[01]{192}$/.test(bits)) {
    throw new Error('Serial shift sequence must be exactly 192 bits.');
  }
  const project = opts.project ?? MOSBIUS_PROJECT;
  if (!/^[A-Za-z0-9_]+$/.test(project)) {
    throw new Error(`Invalid project name: ${project}`);
  }
  const verify = opts.verify !== false;
  const ibias = opts.ibiasLevel === undefined || opts.ibiasLevel === null ? 'None' : String(opts.ibiasLevel | 0);

  return `import json
BITS = "${bits}"
PROJECT = "${project}"
DO_VERIFY = ${verify ? 'True' : 'False'}
IBIAS_LEVEL = ${ibias}
res = {"ok": False, "error": None, "verify_ok": None, "ibias_set": None}
def stage(name):
    print("MOSBIUS_STAGE:" + name)
try:
    stage("probe")
    from ttboard.boot.demoboard_detect import DemoboardDetect
    DemoboardDetect.probe()
    from ttboard.demoboard import DemoBoard
    from ttboard.mode import RPMode
    tt = DemoBoard.get()
    tt.mode = RPMode.ASIC_RP_CONTROL
    if not tt.shuttle.has(PROJECT):
        raise RuntimeError("project " + PROJECT + " not found on this shuttle")
    tt.shuttle.get(PROJECT).enable()
    res["enabled_design"] = str(tt.shuttle.enabled)
    if PROJECT not in res["enabled_design"]:
        raise RuntimeError("project select did not stick: " + res["enabled_design"])
    if IBIAS_LEVEL is not None:
        src = tt.analog_current_source
        if src is None:
            res["ibias_set"] = False
        else:
            src.level = IBIAS_LEVEL
            src.enabled = True
            res["ibias_set"] = bool(src.enabled)
    stage("shifting")
    tt.clock_project_stop()
    tt.ui_in[1] = 0
    tt.reset_project(True)
    tt.clock_project_once()
    tt.reset_project(False)
    for c in BITS:
        tt.ui_in[0] = 1 if c == "1" else 0
        tt.clock_project_once()
    stage("latching")
    tt.ui_in[1] = 1
    if DO_VERIFY:
        stage("verifying")
        tt.ui_in[1] = 0
        cap = ""
        for c in BITS:
            cap += "1" if tt.uo_out[0] else "0"
            tt.ui_in[0] = 1 if c == "1" else 0
            tt.clock_project_once()
        tt.ui_in[1] = 1
        res["verify_ok"] = (cap == BITS)
        if not res["verify_ok"]:
            res["captured"] = cap
    res["ok"] = True
    rom = getattr(tt, "chip_ROM", None)
    res["shuttle"] = getattr(rom, "shuttle", None)
except Exception as e:
    res["error"] = str(e)
print("MOSBIUS_RESULT:" + json.dumps(res))
`;
}

interface DeviceResult {
  ok: boolean;
  error?: string | null;
  verify_ok?: boolean | null;
  ibias_set?: boolean | null;
  enabled_design?: string;
  shuttle?: string | null;
}

/**
 * Real WebSerial transport for the Tiny Tapeout DevKit (RP2350, tt-micropython-firmware).
 * Always enforces the fail-closed gate on compiled.flashable === true before touching serial I/O.
 */
export function createWebSerialTransport(
  serialProvider: () => SerialApiLike | null = getNavigatorSerial,
  options: WebSerialTransportOptions = {},
): FlashTransport {
  const baudRate = options.baudRate ?? 115200;
  const execTimeoutMs = options.execTimeoutMs ?? 30_000;
  const replTimeoutMs = options.replTimeoutMs ?? 3_000;
  const settleMs = options.settleMs ?? 150;
  const chunkSize = options.chunkSize ?? 256;
  const chunkDelayMs = options.chunkDelayMs ?? 10;
  const project = options.project ?? MOSBIUS_PROJECT;

  let port: SerialPortLike | null = null;
  let pump: SerialReadPump | null = null;
  let connected = false;

  const teardown = async () => {
    if (pump) {
      await pump.close();
      pump = null;
    }
    if (port) {
      try {
        await port.close();
      } catch {
        // ignore close errors if already unplugged
      }
    }
    port = null;
    connected = false;
  };

  const ensureConnected = async (): Promise<FlashResult> => {
    if (connected && port && pump) {
      return { ok: true, message: 'Connected to Tiny Tapeout DevKit.' };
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
      if (!port.readable || !port.writable) {
        throw new Error('Serial port is not readable/writable.');
      }
      pump = new SerialReadPump(port.readable);
      connected = true;
      const info = port.getInfo?.();
      const vid = info?.usbVendorId !== undefined ? `0x${info.usbVendorId.toString(16).padStart(4, '0')}` : null;
      return {
        ok: true,
        message: vid ? `Connected to DevKit (VID ${vid}).` : 'Connected to DevKit.',
      };
    } catch (err) {
      await teardown();
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, message: `Serial connection cancelled or failed: ${msg}` };
    }
  };

  const write = async (text: string) => {
    const writable = port?.writable;
    if (!writable) throw new Error('Serial port is not writable.');
    const writer = writable.getWriter();
    try {
      await writer.write(new TextEncoder().encode(text));
    } finally {
      writer.releaseLock();
    }
  };

  const enterRawRepl = async (): Promise<boolean> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      // Ctrl-C x2 interrupts any running program (e.g. factory-test auto clocking script)
      await write('\x03\x03');
      if (settleMs > 0) await sleep(settleMs);
      pump!.clear();
      await write('\x01'); // Ctrl-A: raw REPL
      if (await pump!.waitForMatch(RAW_REPL_BANNER, replTimeoutMs)) return true;
    }
    return false;
  };

  return {
    id: 'webserial-tt-devkit',
    label: 'Tiny Tapeout DevKit (WebSerial)',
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
      await teardown();
    },
    async flash(
      compiled: CompiledBitstream,
      onProgress?: (progress: FlashProgress) => void,
      flashOptions: FlashOptions = {},
    ): Promise<FlashResult> {
      const fail = (message: string, verified?: boolean): FlashResult => {
        onProgress?.({ stage: 'error', percent: 0, message });
        return verified === undefined ? { ok: false, message } : { ok: false, verified, message };
      };

      onProgress?.({ stage: 'validating', percent: 10, message: 'Validating 192-bit DRC gate…' });
      if (!compiled.flashable || !compiled.bits || !compiled.hex_48) {
        return fail(`Flash hard-blocked: ${compiled.blockingReasons.join('; ') || 'Bitstream not ready.'}`);
      }
      if (!this.isAvailable()) {
        return fail(`WebSerial not available in this browser. Copy 48-char hex (${compiled.hex_48}) to flash externally.`);
      }

      let script: string;
      try {
        script = buildMosbiusDeviceScript(compiled, {
          project,
          verify: flashOptions.verify,
          ibiasLevel:
            flashOptions.ibiasMicroamps === undefined ? null : ibiasMicroampsToLevel(flashOptions.ibiasMicroamps),
        });
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }

      onProgress?.({ stage: 'connecting', percent: 25, message: 'Opening DevKit serial port…' });
      const conn = await ensureConnected();
      if (!conn.ok || !pump) return fail(conn.message);

      try {
        onProgress?.({ stage: 'connecting', percent: 35, message: 'Entering MicroPython raw REPL…' });
        if (!(await enterRawRepl())) {
          return fail(
            'DevKit did not answer with a MicroPython raw REPL. Is a Tiny Tapeout DevKit with tt-micropython-firmware connected and not in use by another tab?',
          );
        }

        onProgress?.({ stage: 'shifting', percent: 50, message: 'Uploading shift program to the board…' });
        for (let i = 0; i < script.length; i += chunkSize) {
          await write(script.slice(i, i + chunkSize));
          if (chunkDelayMs > 0) await sleep(chunkDelayMs);
        }
        await write('\x04'); // Ctrl-D: execute

        const deadline = Date.now() + execTimeoutMs;
        const seenStages = new Set<string>();
        let exec: RegExpExecArray | null = null;
        for (;;) {
          exec = RAW_REPL_RESULT.exec(pump.text);
          const scan = exec ? exec[1]! : pump.text;
          for (const m of scan.matchAll(/MOSBIUS_STAGE:(\w+)/g)) {
            const name = m[1]!;
            if (seenStages.has(name)) continue;
            seenStages.add(name);
            if (name === 'shifting') {
              onProgress?.({
                stage: 'shifting',
                percent: 55,
                message: 'Shifting 192 bits on-board (MSB ctrl[191] first, enable=0)…',
              });
            } else if (name === 'latching') {
              onProgress?.({ stage: 'latching', percent: 78, message: 'Latching configuration (enable=1)…' });
            } else if (name === 'verifying') {
              onProgress?.({
                stage: 'verifying',
                percent: 90,
                message: 'Verifying: re-shifting while sampling uo_out[0]…',
              });
            }
          }
          if (exec) break;
          const left = deadline - Date.now();
          if (left <= 0 || pump.isEnded) {
            return fail(
              pump.isEnded
                ? 'DevKit disconnected while programming.'
                : `Timed out after ${execTimeoutMs} ms waiting for the DevKit to finish programming.`,
            );
          }
          await pump.waitForData(left);
        }
        pump.consume(exec.index + exec[0].length);

        const stdout = exec[1]!;
        const stderr = exec[2]!.trim();
        const resLine = /MOSBIUS_RESULT:(\{.*\})/.exec(stdout);
        if (!resLine) {
          const lastErr = stderr.split(/\r?\n/).filter(Boolean).pop();
          return fail(`DevKit program failed${lastErr ? `: ${lastErr}` : ' without a result line.'}`);
        }
        let result: DeviceResult;
        try {
          result = JSON.parse(resLine[1]!) as DeviceResult;
        } catch {
          return fail('DevKit returned an unreadable result line.');
        }
        if (!result.ok) {
          return fail(`DevKit rejected programming: ${result.error ?? 'unknown error'}`);
        }
        if (result.verify_ok === false) {
          return fail('Readback mismatch: bits clocked out of uo_out[0] differ from the 192 bits sent.', false);
        }
        if (flashOptions.ibiasMicroamps !== undefined && result.ibias_set !== true) {
          return fail('Configuration applied, but the DevKit has no analog current source to supply IBIAS.', result.verify_ok === true);
        }

        const verified = result.verify_ok === true;
        const msg = verified
          ? `Flashed & verified 192 bits (${compiled.hex_48.slice(0, 12)}…)${result.shuttle ? ` on ${result.shuttle}` : ''}.`
          : `Flashed 192 bits (${compiled.hex_48.slice(0, 12)}…) without readback verification.`;
        onProgress?.({ stage: 'done', percent: 100, message: msg });
        return { ok: true, verified, message: msg };
      } catch (err) {
        return fail(`Serial I/O failed: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        try {
          if (connected) await write('\x02'); // Ctrl-B: leave raw REPL so terminals keep working
        } catch {
          // ignore if the board went away
        }
      }
    },
  };
}

export const webSerialTransport: FlashTransport = createWebSerialTransport();
