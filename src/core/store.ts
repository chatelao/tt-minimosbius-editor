import { compileBitstream, isSwitchClosed, parseHexToConfig, setSwitchClosed } from './bitstream';
import { assignAndBridgeTerminal, autoRouteTerminal } from './bus-autorouter';
import { runDrc } from './drc';
import { extractNetlist } from './netlist';
import { exportConfigToYaml, importConfigFromYaml } from './yaml-codec';
import {
  createBlankConfig,
  createCmosInverterPreset,
  createMini555Preset,
  createMini555WarningDemoPreset,
  createTwoTransistorPreset,
  type TwoTransistorPresetId,
} from '../hardware/presets';
import { ANALOG_PIN_MAPS, HARDWARE_MAP } from '../hardware/hardware-map';
import type {
  BridgeId,
  BusA,
  BusA13,
  BusB,
  BusB13,
  BusId,
  CompiledBitstream,
  DrcIssue,
  DrcReport,
  MiniMosbiusConfig,
  MosfetNotation,
  Mult14,
  Mult28,
  NetlistResult,
  PdkTarget,
  ViewMode,
} from './types';

export type PresetName = 'mini555' | 'mini555_warning' | 'cmos_inverter' | 'blank' | TwoTransistorPresetId;

export interface ResourceBudget {
  otaUsed: number;
  otaTotal: 1;
  standaloneUsed: number;
  standaloneTotal: 4;
  diffPairsUsed: number;
  diffPairsTotal: 2;
  currentSourcesUsed: number;
  currentSourcesTotal: 4;
  busesUsed: number;
  busesTotal: 6;
  switchesClosed: number;
  switchesTotal: 170;
}

export interface StudioDerivedState {
  config: MiniMosbiusConfig;
  netlist: NetlistResult;
  drc: DrcReport;
  bitstream: CompiledBitstream;
  yamlText: string;
  budget: ResourceBudget;
  canUndo: boolean;
  canRedo: boolean;
}

type Listener = () => void;

const MAX_HISTORY = 100;

export function computeBudget(cfg: MiniMosbiusConfig): ResourceBudget {
  const placed = cfg.studio_ui.placed_devices;
  const ota = cfg.devices.ota_5t;
  const otaUsed =
    placed.ota_5t ||
    ota.left.gate.length > 0 ||
    ota.right.gate.length > 0 ||
    ota.left.drain.length > 0 ||
    ota.right.drain.length > 0 ||
    ota.pmos_active_load.left_diode_tie.closed ||
    ota.pmos_active_load.right_diode_tie.closed
      ? 1
      : 0;

  const fets = cfg.devices.standalone_mosfets;
  let standaloneUsed = 0;
  for (const [id, fet] of [
    ['pmos_left', fets.pmos_left],
    ['pmos_right', fets.pmos_right],
    ['nmos_left', fets.nmos_left],
    ['nmos_right', fets.nmos_right],
  ] as const) {
    if (
      placed[id] ||
      fet.gate.length > 0 ||
      fet.drain.length > 0 ||
      fet.source.length > 0 ||
      fet.vdd_tie?.closed ||
      fet.gnd_tie?.closed
    ) {
      standaloneUsed++;
    }
  }

  let diffPairsUsed = 0;
  for (const [id, dp] of [
    ['pmos_dp', cfg.devices.diff_pairs.pmos_dp],
    ['nmos_dp', cfg.devices.diff_pairs.nmos_dp],
  ] as const) {
    if (
      placed[id] ||
      dp.left.gate.length > 0 ||
      dp.right.gate.length > 0 ||
      dp.left.drain.length > 0 ||
      dp.right.drain.length > 0 ||
      dp.rail_bypass.closed
    ) {
      diffPairsUsed++;
    }
  }

  let currentSourcesUsed = 0;
  for (const [id, cs] of [
    ['mirp_a', cfg.devices.current_sources.mirp_a],
    ['mirp_b', cfg.devices.current_sources.mirp_b],
    ['mirn_a', cfg.devices.current_sources.mirn_a],
    ['mirn_b', cfg.devices.current_sources.mirn_b],
  ] as const) {
    if (placed[id] || cs.output.length > 0) {
      currentSourcesUsed++;
    }
  }

  const usedRows = new Set<number>();
  let switchesClosed = 0;
  for (const sw of [...HARDWARE_MAP.mainSwitches, ...HARDWARE_MAP.otaSwitches]) {
    if (isSwitchClosed(cfg, sw.id)) {
      switchesClosed++;
      if (sw.row >= 1 && sw.row <= 6) {
        usedRows.add(sw.row);
      }
    }
  }

  return {
    otaUsed,
    otaTotal: 1,
    standaloneUsed,
    standaloneTotal: 4,
    diffPairsUsed,
    diffPairsTotal: 2,
    currentSourcesUsed,
    currentSourcesTotal: 4,
    busesUsed: usedRows.size,
    busesTotal: 6,
    switchesClosed,
    switchesTotal: 170,
  };
}

export class StudioStore {
  private config: MiniMosbiusConfig;
  private past: MiniMosbiusConfig[] = [];
  private future: MiniMosbiusConfig[] = [];
  private listeners = new Set<Listener>();
  private cached: StudioDerivedState | null = null;

  constructor(initial: MiniMosbiusConfig = createMini555Preset()) {
    this.config = initial;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.cached = null;
    for (const fn of this.listeners) fn();
  }

  getState(): StudioDerivedState {
    if (!this.cached) {
      const netlist = extractNetlist(this.config);
      const drc = runDrc(this.config, netlist);
      const bitstream = compileBitstream(this.config, drc);
      const yamlText = exportConfigToYaml(this.config, bitstream);
      const budget = computeBudget(this.config);
      this.cached = {
        config: this.config,
        netlist,
        drc,
        bitstream,
        yamlText,
        budget,
        canUndo: this.past.length > 0,
        canRedo: this.future.length > 0,
      };
    }
    return this.cached;
  }

  /** Mutates config with Undo history */
  commit(mutator: (prev: MiniMosbiusConfig) => MiniMosbiusConfig) {
    const prev = this.config;
    const next = mutator(structuredClone(prev));
    this.past.push(prev);
    if (this.past.length > MAX_HISTORY) this.past.shift();
    this.future = [];
    this.config = next;
    this.emit();
  }

  /** Mutates UI-only preferences without polluting Undo history */
  updateUiOnly(mutator: (prev: MiniMosbiusConfig) => MiniMosbiusConfig) {
    this.config = mutator(structuredClone(this.config));
    this.emit();
  }

  undo() {
    const prev = this.past.pop();
    if (!prev) return;
    this.future.push(this.config);
    this.config = prev;
    this.emit();
  }

  redo() {
    const nxt = this.future.pop();
    if (!nxt) return;
    this.past.push(this.config);
    this.config = nxt;
    this.emit();
  }

  setView(view: ViewMode) {
    this.updateUiOnly((c) => {
      c.studio_ui.active_view = view;
      return c;
    });
  }

  setMosfetNotation(notation: MosfetNotation) {
    this.updateUiOnly((c) => {
      c.studio_ui.mosfet_notation = notation;
      return c;
    });
  }

  setPdkTarget(pdk: PdkTarget) {
    this.commit((c) => {
      c.hardware_interface.pdk_target = pdk;
      c.hardware_interface.analog_supply_v = pdk === 'sky130' ? 3.3 : 5.0;
      const pinMap = ANALOG_PIN_MAPS[pdk].pins;
      (Object.keys(pinMap) as Array<keyof typeof pinMap>).forEach((ua) => {
        c.hardware_interface.analog_pins[ua].pcb_pin = pinMap[ua];
      });
      return c;
    });
  }

  setStrictDrc(strict: boolean) {
    this.updateUiOnly((c) => {
      c.studio_ui.strict_drc = strict;
      return c;
    });
  }

  setRonHeatmap(enabled: boolean) {
    this.updateUiOnly((c) => {
      c.studio_ui.ron_heatmap = enabled;
      return c;
    });
  }

  toggleOrderLock() {
    this.updateUiOnly((c) => {
      c.studio_ui.order_locked = !c.studio_ui.order_locked;
      return c;
    });
  }

  applyStageOrder(order: string[]) {
    this.commit((c) => {
      if (c.studio_ui.order_locked) return c;
      c.studio_ui.stage_order = order;
      return c;
    });
  }

  toggleSwitch(switchId: string) {
    this.commit((c) => setSwitchClosed(c, switchId, !isSwitchClosed(c, switchId)));
  }

  toggleBridge(bridgeId: BridgeId) {
    this.commit((c) => {
      c.buses.center_bridges[bridgeId].closed = !c.buses.center_bridges[bridgeId].closed;
      return c;
    });
  }

  setBridge(bridgeId: BridgeId, closed: boolean) {
    this.commit((c) => {
      c.buses.center_bridges[bridgeId].closed = closed;
      return c;
    });
  }

  togglePinLock(terminalKey: string) {
    this.commit((c) => {
      c.studio_ui.pin_locks[terminalKey] = !c.studio_ui.pin_locks[terminalKey];
      return c;
    });
  }

  autoRoutePin(deviceId: string, terminal: string): { ok: boolean; reason: string } {
    const proposal = autoRouteTerminal(this.config, deviceId, terminal);
    if (!proposal.ok || !proposal.nextConfig) {
      return { ok: false, reason: proposal.reason };
    }
    this.commit(() => proposal.nextConfig!);
    return { ok: true, reason: proposal.reason };
  }

  assignAndBridgePin(deviceId: string, terminal: string, row: number) {
    this.commit((c) => assignAndBridgeTerminal(c, deviceId, terminal, row));
  }

  setPinBusSingle(deviceId: string, terminal: string, bus: BusId | null) {
    this.commit((c) => {
      const next = structuredClone(c);
      if (deviceId === 'ota_5t') {
        if (terminal === 'left.gate') next.devices.ota_5t.left.gate = bus ? [bus as BusA13] : [];
        if (terminal === 'right.gate') next.devices.ota_5t.right.gate = bus ? [bus as BusB13] : [];
        if (terminal === 'left.drain') next.devices.ota_5t.left.drain = bus ? [bus as BusA] : [];
        if (terminal === 'right.drain') next.devices.ota_5t.right.drain = bus ? [bus as BusB] : [];
      } else if (
        deviceId === 'pmos_left' ||
        deviceId === 'pmos_right' ||
        deviceId === 'nmos_left' ||
        deviceId === 'nmos_right'
      ) {
        const fet = next.devices.standalone_mosfets[deviceId];
        if (terminal === 'gate') fet.gate = bus ? [bus as never] : [];
        if (terminal === 'drain') fet.drain = bus ? [bus as never] : [];
        if (terminal === 'source') fet.source = bus ? [bus as never] : [];
      } else if (deviceId === 'pmos_dp' || deviceId === 'nmos_dp') {
        const dp = next.devices.diff_pairs[deviceId];
        if (terminal === 'left.gate') dp.left.gate = bus ? [bus as BusA13] : [];
        if (terminal === 'right.gate') dp.right.gate = bus ? [bus as BusB13] : [];
        if (terminal === 'left.drain') dp.left.drain = bus ? [bus as BusA] : [];
        if (terminal === 'right.drain') dp.right.drain = bus ? [bus as BusB] : [];
      } else if (
        deviceId === 'mirp_a' ||
        deviceId === 'mirp_b' ||
        deviceId === 'mirn_a' ||
        deviceId === 'mirn_b'
      ) {
        next.devices.current_sources[deviceId].output = bus ? [bus as never] : [];
      }
      next.studio_ui.placed_devices[deviceId] = true;
      return next;
    });
  }

  setDeviceMult(deviceId: string, mult: number) {
    this.commit((c) => {
      if (
        deviceId === 'pmos_left' ||
        deviceId === 'pmos_right' ||
        deviceId === 'nmos_left' ||
        deviceId === 'nmos_right'
      ) {
        c.devices.standalone_mosfets[deviceId].mult = mult as Mult14;
      } else if (
        deviceId === 'mirp_a' ||
        deviceId === 'mirp_b' ||
        deviceId === 'mirn_a' ||
        deviceId === 'mirn_b'
      ) {
        c.devices.current_sources[deviceId].mult = mult as Mult14;
      } else if (deviceId === 'pmos_dp' || deviceId === 'nmos_dp') {
        c.devices.diff_pairs[deviceId].tail_mult = mult as Mult28;
      } else if (deviceId === 'ota_5t') {
        c.devices.ota_5t.tail_current_source.mult = mult as Mult28;
      }
      return c;
    });
  }

  placeDevice(deviceId: string) {
    this.commit((c) => {
      c.studio_ui.placed_devices[deviceId] = true;
      return c;
    });
  }

  removeDevice(deviceId: string) {
    this.commit((c) => {
      const next = structuredClone(c);
      next.studio_ui.placed_devices[deviceId] = false;
      if (deviceId === 'ota_5t') {
        next.devices.ota_5t.left.gate = [];
        next.devices.ota_5t.right.gate = [];
        next.devices.ota_5t.left.drain = [];
        next.devices.ota_5t.right.drain = [];
        next.devices.ota_5t.pmos_active_load.left_diode_tie.closed = false;
        next.devices.ota_5t.pmos_active_load.right_diode_tie.closed = false;
      } else if (
        deviceId === 'pmos_left' ||
        deviceId === 'pmos_right' ||
        deviceId === 'nmos_left' ||
        deviceId === 'nmos_right'
      ) {
        const fet = next.devices.standalone_mosfets[deviceId];
        fet.gate = [];
        fet.drain = [];
        fet.source = [];
        if (fet.vdd_tie) fet.vdd_tie.closed = false;
        if (fet.gnd_tie) fet.gnd_tie.closed = false;
      } else if (deviceId === 'pmos_dp' || deviceId === 'nmos_dp') {
        const dp = next.devices.diff_pairs[deviceId];
        dp.left.gate = [];
        dp.right.gate = [];
        dp.left.drain = [];
        dp.right.drain = [];
        dp.rail_bypass.closed = false;
      } else if (
        deviceId === 'mirp_a' ||
        deviceId === 'mirp_b' ||
        deviceId === 'mirn_a' ||
        deviceId === 'mirn_b'
      ) {
        next.devices.current_sources[deviceId].output = [];
      }
      return next;
    });
  }

  previewDrcFix(issue: DrcIssue): { ok: boolean; newErrors: string[]; description: string } {
    if (!issue.fix) return { ok: false, newErrors: ['No fix available'], description: '' };
    const candidate = issue.fix.patch.apply(this.config);
    const net = extractNetlist(candidate);
    const drc = runDrc(candidate, net);
    const newErrors = drc.issues.filter((i) => i.severity === 'ERROR').map((i) => i.title);
    return {
      ok: newErrors.length === 0,
      newErrors,
      description: issue.fix.patch.description,
    };
  }

  applyDrcFix(issue: DrcIssue) {
    if (!issue.fix) return;
    this.commit((c) => issue.fix!.patch.apply(c));
  }

  loadPreset(name: PresetName) {
    this.commit((prev) => {
      let next: MiniMosbiusConfig;
      switch (name) {
        case 'mini555':
          next = createMini555Preset();
          break;
        case 'mini555_warning':
          next = createMini555WarningDemoPreset();
          break;
        case 'cmos_inverter':
          next = createCmosInverterPreset();
          break;
        case 'blank':
          next = createBlankConfig();
          break;
        default:
          next = createTwoTransistorPreset(name);
          break;
      }
      next.studio_ui.active_view = prev.studio_ui.active_view;
      return next;
    });
  }

  clearMatrix() {
    this.loadPreset('blank');
  }

  importYaml(yamlText: string): { ok: boolean; errors: string[] } {
    const res = importConfigFromYaml(yamlText);
    if (!res.ok || !res.config) {
      return { ok: false, errors: res.errors };
    }
    this.commit(() => res.config!);
    return { ok: true, errors: [] };
  }

  importHex(hexText: string): { ok: boolean; error?: string } {
    try {
      const parsed = parseHexToConfig(hexText, this.config);
      if (!parsed.studio_ui.order_locked) {
        parsed.studio_ui.stage_order = [];
      }
      this.commit(() => parsed);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  loadHexPreset(hexText: string): { ok: boolean; error?: string } {
    try {
      const prev = this.config;
      const base = createBlankConfig();
      base.hardware_interface.pdk_target = prev.hardware_interface.pdk_target;
      base.hardware_interface.analog_supply_v = prev.hardware_interface.analog_supply_v;
      base.hardware_interface.analog_pins = { ...prev.hardware_interface.analog_pins };
      base.studio_ui.active_view = prev.studio_ui.active_view;
      base.studio_ui.stage_order = [];
      const parsed = parseHexToConfig(hexText, base);
      this.commit(() => parsed);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}

export const studioStore = new StudioStore();
