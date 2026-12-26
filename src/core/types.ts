export type BusA = '1A' | '2A' | '3A' | '4A' | '5A' | '6A';
export type BusB = '1B' | '2B' | '3B' | '4B' | '5B' | '6B';
export type BusId = BusA | BusB;
export type BusA13 = '1A' | '2A' | '3A';
export type BusB13 = '1B' | '2B' | '3B';
export type BridgeId = '1A_1B' | '2A_2B' | '3A_3B' | '4A_4B' | '5A_5B' | '6A_6B';
export type PowerTieId =
  | '1B_VAPWR'
  | '4A_VAPWR'
  | '6B_VAPWR'
  | '2A_VGND'
  | '5B_VGND'
  | '6A_VGND';

export type Mult14 = 1 | 2 | 3 | 4;
export type Mult28 = 2 | 4 | 6 | 8;

export type PdkTarget = 'sky130' | 'gf180mcu';
export type ViewMode = 'swimlanes' | 'crossbar' | 'simulation';
export type MosfetNotation = 'dot_nodot' | 'standard_schematic';
export type AutoOrderMode = 'minimal_tension' | 'manual';

export interface SwitchState {
  closed: boolean;
  bit_index: number | null;
}

export interface StandaloneFetConfig<TBus extends BusId = BusId> {
  type: 'pmos_programmable' | 'nmos_programmable';
  mult: Mult14;
  gate: TBus[];
  drain: TBus[];
  source: TBus[];
  vdd_tie?: SwitchState;
  gnd_tie?: SwitchState;
}

export interface DiffPairConfig {
  type: 'pmos_diff_pair' | 'nmos_diff_pair';
  tail_mult: Mult28;
  rail_bypass: SwitchState;
  left: {
    fixed_mult: 4;
    gate: BusA13[];
    drain: BusA[];
  };
  right: {
    fixed_mult: 4;
    gate: BusB13[];
    drain: BusB[];
  };
}

export interface CurrentSourceConfig<TBus extends BusId = BusId> {
  type: 'pmos_current_source' | 'nmos_current_source';
  mult: Mult14;
  output: TBus[];
  bias_rail: 'pmos_global_bias' | 'nmos_global_bias';
}

export interface Ota5tConfig {
  type: 'nmos_input_5t_ota';
  tail_current_source: {
    programmable: true;
    mult: Mult28;
    bias_rail: 'nmos_global_bias';
  };
  pmos_active_load: {
    gates_permanently_joined: true;
    left_diode_tie: SwitchState;
    right_diode_tie: SwitchState;
  };
  left: {
    fixed_mult: 4;
    gate: BusA13[];
    drain: BusA[];
  };
  right: {
    fixed_mult: 4;
    gate: BusB13[];
    drain: BusB[];
  };
}

export interface OffchipComponent {
  id: string;
  kind: 'resistor' | 'capacitor' | 'external_wire';
  value: string;
  nodes: string[];
}

export interface StudioUiConfig {
  active_view: ViewMode;
  mosfet_notation: MosfetNotation;
  auto_order_mode: AutoOrderMode;
  order_locked: boolean;
  stage_order: string[];
  pin_locks: Record<string, boolean>;
  strict_drc: boolean;
  placed_devices: Record<string, boolean>;
  canvas_positions: Record<string, { x: number; y: number }>;
  ron_heatmap: boolean;
}

export interface AnalogPinInfo {
  pcb_pin: string;
  bus: BusId | null;
  function: 'reference_bias' | 'bus_io';
}

export interface BitstreamSnapshot {
  status: 'incomplete_bit_map' | 'blocked_by_drc' | 'ready';
  hex_48: string | null;
  hamming_weight: number | null;
  flashable: boolean;
}

export interface MiniMosbiusConfig {
  schema: {
    name: string;
    version: string;
    standard: 'YAML 1.2.2';
    bit_mapping_complete: boolean;
  };
  hardware_interface: {
    top_module: 'tt_um_tnt_mosbius';
    pdk_target: PdkTarget;
    tile_footprint: '3x2';
    analog_supply_v: 3.3 | 5.0;
    shift_register: {
      clock_pin: string;
      reset_pin: string;
      data_in_pin: string;
      enable_pin: string;
      data_out_pin: string;
      total_bits: 192;
      switch_polarity: 'active_high';
      bit_order: 'lsb_ctrl0_msb_ctrl191';
    };
    analog_pins: Record<'ua[0]' | 'ua[1]' | 'ua[2]' | 'ua[3]' | 'ua[4]' | 'ua[5]', AnalogPinInfo>;
  };
  studio_ui: StudioUiConfig;
  buses: {
    center_bridges: Record<BridgeId, SwitchState>;
    power_ties: Record<PowerTieId, SwitchState>;
  };
  devices: {
    ota_5t: Ota5tConfig;
    standalone_mosfets: {
      pmos_left: StandaloneFetConfig<BusA>;
      pmos_right: StandaloneFetConfig<BusB>;
      nmos_left: StandaloneFetConfig<BusA>;
      nmos_right: StandaloneFetConfig<BusB>;
    };
    diff_pairs: {
      pmos_dp: DiffPairConfig;
      nmos_dp: DiffPairConfig;
    };
    current_sources: {
      mirp_a: CurrentSourceConfig<BusA>;
      mirp_b: CurrentSourceConfig<BusB>;
      mirn_a: CurrentSourceConfig<BusA>;
      mirn_b: CurrentSourceConfig<BusB>;
    };
  };
  offchip_breadboard: {
    components: OffchipComponent[];
  };
  bitstream: BitstreamSnapshot;
}

export type ColumnGroup = 'PWR' | 'I_SRC' | 'PMOS' | 'NMOS' | 'DIFF' | 'CENTER';
export type TerminalKind =
  | 'VAPWR'
  | 'VGND'
  | 'I_SRC'
  | 'G'
  | 'D'
  | 'S'
  | 'BRIDGE'
  | 'SOURCE_TIE'
  | 'TAIL_BYPASS';

export interface MainSwitchEntry {
  id: string;
  matrix: 'main';
  columnIndex: number;
  columnId: string;
  columnLabel: string;
  columnGroup: ColumnGroup;
  terminalType: TerminalKind;
  side: 'A' | 'B' | 'CENTER';
  row: number; // 1..6 (0 for non-bus center switches)
  bus: BusId | BridgeId | null;
  deviceId: string;
  terminalKey: string;
  bit_index: number | null;
}

export interface OtaSwitchEntry {
  id: string;
  matrix: 'ota';
  terminal: 'G_L' | 'G_R' | 'D_L' | 'D_R' | 'left_diode_tie' | 'right_diode_tie';
  side: 'A' | 'B' | 'LOAD';
  row: number; // 1..6 or 0 for load switches
  bus: BusId | null;
  deviceId: 'ota_5t';
  bit_index: number | null;
}

export type SwitchEntry = MainSwitchEntry | OtaSwitchEntry;

export interface SizingFieldEntry {
  deviceId: string;
  label: string;
  kind: 'linear_1_4' | 'linear_2_8';
  defaultMult: 1 | 2;
  legalMults: readonly number[];
  bit_indices: [number, number] | null;
  /** Map from multiplier value to list of ctrl bit indices that must be 1 */
  activeBitsByMult: Record<number, number[]>;
}

export interface HardwareMap {
  version: string;
  sources: string[];
  mainSwitches: MainSwitchEntry[];
  otaSwitches: OtaSwitchEntry[];
  sizingFields: SizingFieldEntry[];
}

export interface NetNodeInfo {
  netId: string;
  canonicalLabel: string;
  buses: BusId[];
  mergedRows: number[];
  pads: string[];
  hasVapwr: boolean;
  hasVgnd: boolean;
  hasIbias: boolean;
  terminals: string[];
}

export interface NetlistResult {
  parent: Record<string, string>;
  nets: Record<string, NetNodeInfo>;
  nodeToNet: Record<string, string>;
  busLabels: Record<BusId, string>;
  adj: Record<string, Array<{ to: string; switchId: string; label: string }>>;
  shortestRonHops: (nodeA: string, nodeB: string) => { hops: number; pathSwitches: string[] } | null;
}

export type DrcSeverity = 'ERROR' | 'WARNING' | 'INFO';

export interface DrcPatchAction {
  description: string;
  apply: (cfg: MiniMosbiusConfig) => MiniMosbiusConfig;
}

export interface DrcIssue {
  id: string;
  ruleId:
    | 'BITMAP_INCOMPLETE'
    | 'VAPWR_VGND_SHORT'
    | 'SIDE_MISMATCH'
    | 'ILLEGAL_BUS_ROUTING'
    | 'OTA_LOAD_FLOATING'
    | 'OTA_LOAD_SHORTED'
    | 'FLOATING_GATE'
    | 'BUS_CONTENTION'
    | 'PIN_MULTI_BUS_SHORT'
    | 'SHORTED_FET_CHANNEL'
    | 'BRIDGE_RON_ADVISORY';
  severity: DrcSeverity;
  hardBlock: boolean;
  title: string;
  detail: string;
  affectedDevices: string[];
  affectedSwitches: string[];
  fix?: {
    label: string;
    patch: DrcPatchAction;
  };
}

export interface DrcReport {
  issues: DrcIssue[];
  errorCount: number;
  warningCount: number;
  infoCount: number;
  hasHardBlock: boolean;
  statusText: string;
}

export interface CompiledBitstream {
  status: 'incomplete_bit_map' | 'blocked_by_drc' | 'ready';
  bits: Uint8Array | null;
  hex_48: string | null;
  hamming_weight: number | null;
  flashable: boolean;
  blockingReasons: string[];
}
