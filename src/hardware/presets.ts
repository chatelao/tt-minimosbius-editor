import type { MiniMosbiusConfig } from '../core/types';

export function createBlankConfig(): MiniMosbiusConfig {
  return {
    schema: {
      name: 'minimosbius-full-configurator',
      version: '0.5.0-studio',
      standard: 'YAML 1.2.2',
      bit_mapping_complete: true,
    },
    hardware_interface: {
      top_module: 'tt_um_tnt_mosbius',
      pdk_target: 'sky130',
      tile_footprint: '3x2',
      analog_supply_v: 3.3,
      shift_register: {
        clock_pin: 'clk',
        reset_pin: 'rst_n',
        data_in_pin: 'ui_in[0]',
        enable_pin: 'ui_in[1]',
        data_out_pin: 'uo_out[0]',
        total_bits: 192,
        switch_polarity: 'active_high',
        bit_order: 'lsb_ctrl0_msb_ctrl191',
      },
      analog_pins: {
        'ua[0]': { pcb_pin: 'K', bus: null, function: 'reference_bias' },
        'ua[1]': { pcb_pin: 'C', bus: '1A', function: 'bus_io' },
        'ua[2]': { pcb_pin: 'J', bus: '3A', function: 'bus_io' },
        'ua[3]': { pcb_pin: 'D', bus: '5A', function: 'bus_io' },
        'ua[4]': { pcb_pin: 'G', bus: '2B', function: 'bus_io' },
        'ua[5]': { pcb_pin: 'F', bus: '4B', function: 'bus_io' },
      },
    },
    studio_ui: {
      active_view: 'swimlanes',
      mosfet_notation: 'dot_nodot',
      auto_order_mode: 'minimal_tension',
      order_locked: false,
      stage_order: ['offchip_rc', 'ota_5t', 'cmos_inverter', 'discharge_nmos'],
      pin_locks: {},
      strict_drc: false,
      placed_devices: {},
      canvas_positions: {
        offchip_rc: { x: 60, y: 120 },
        ota_5t: { x: 280, y: 120 },
        cmos_inverter: { x: 540, y: 120 },
        pmos_left: { x: 540, y: 110 },
        nmos_left: { x: 540, y: 270 },
        nmos_right: { x: 770, y: 270 },
        pmos_right: { x: 770, y: 110 },
        pmos_dp: { x: 300, y: 270 },
        nmos_dp: { x: 300, y: 270 },
        mirp_a: { x: 160, y: 110 },
        mirp_b: { x: 920, y: 110 },
        mirn_a: { x: 160, y: 270 },
        mirn_b: { x: 920, y: 270 },
      },
      ron_heatmap: false,
    },
    buses: {
      center_bridges: {
        '1A_1B': { closed: false, bit_index: 0 },
        '2A_2B': { closed: false, bit_index: 2 },
        '3A_3B': { closed: false, bit_index: 4 },
        '4A_4B': { closed: false, bit_index: 1 },
        '5A_5B': { closed: false, bit_index: 3 },
        '6A_6B': { closed: false, bit_index: 5 },
      },
      power_ties: {
        '1B_VAPWR': { closed: false, bit_index: 168 },
        '4A_VAPWR': { closed: false, bit_index: 169 },
        '6B_VAPWR': { closed: false, bit_index: 170 },
        '2A_VGND': { closed: false, bit_index: 172 },
        '5B_VGND': { closed: false, bit_index: 173 },
        '6A_VGND': { closed: false, bit_index: 174 },
      },
    },
    devices: {
      ota_5t: {
        type: 'nmos_input_5t_ota',
        tail_current_source: {
          programmable: true,
          mult: 2,
          bias_rail: 'nmos_global_bias',
        },
        pmos_active_load: {
          gates_permanently_joined: true,
          left_diode_tie: { closed: false, bit_index: 190 },
          right_diode_tie: { closed: false, bit_index: 191 },
        },
        left: { fixed_mult: 4, gate: [], drain: [] },
        right: { fixed_mult: 4, gate: [], drain: [] },
      },
      standalone_mosfets: {
        pmos_left: {
          type: 'pmos_programmable',
          mult: 1,
          gate: [],
          drain: [],
          source: [],
          vdd_tie: { closed: false, bit_index: 158 },
        },
        pmos_right: {
          type: 'pmos_programmable',
          mult: 1,
          gate: [],
          drain: [],
          source: [],
          vdd_tie: { closed: false, bit_index: 159 },
        },
        nmos_left: {
          type: 'nmos_programmable',
          mult: 1,
          gate: [],
          drain: [],
          source: [],
          gnd_tie: { closed: false, bit_index: 187 },
        },
        nmos_right: {
          type: 'nmos_programmable',
          mult: 1,
          gate: [],
          drain: [],
          source: [],
          gnd_tie: { closed: false, bit_index: 186 },
        },
      },
      diff_pairs: {
        pmos_dp: {
          type: 'pmos_diff_pair',
          tail_mult: 2,
          rail_bypass: { closed: false, bit_index: 171 },
          left: { fixed_mult: 4, gate: [], drain: [] },
          right: { fixed_mult: 4, gate: [], drain: [] },
        },
        nmos_dp: {
          type: 'nmos_diff_pair',
          tail_mult: 2,
          rail_bypass: { closed: false, bit_index: 175 },
          left: { fixed_mult: 4, gate: [], drain: [] },
          right: { fixed_mult: 4, gate: [], drain: [] },
        },
      },
      current_sources: {
        mirp_a: {
          type: 'pmos_current_source',
          mult: 1,
          output: [],
          bias_rail: 'pmos_global_bias',
        },
        mirp_b: {
          type: 'pmos_current_source',
          mult: 1,
          output: [],
          bias_rail: 'pmos_global_bias',
        },
        mirn_a: {
          type: 'nmos_current_source',
          mult: 1,
          output: [],
          bias_rail: 'nmos_global_bias',
        },
        mirn_b: {
          type: 'nmos_current_source',
          mult: 1,
          output: [],
          bias_rail: 'nmos_global_bias',
        },
      },
    },
    offchip_breadboard: {
      components: [],
    },
    bitstream: {
      status: 'ready',
      hex_48: '000000000000000000000000000000000000000000000000',
      hamming_weight: 0,
      flashable: true,
    },
  };
}

/**
 * Verified Silicon-Legal 1-OTA Hysteretic Mini-555 Relaxation Oscillator
 * 1/1 5T-OTA + 3/4 Standalone FETs + Off-Chip R_ext/C_ext on ua[1,2,5]
 * Golden 48-char hex: 4f0000007020000004000000000000000120080800844034 (20 bits)
 */
export function createMini555Preset(): MiniMosbiusConfig {
  const cfg = createBlankConfig();
  cfg.studio_ui.placed_devices = {
    ota_5t: true,
    pmos_left: true,
    nmos_left: true,
    nmos_right: true,
  };
  cfg.buses.center_bridges['2A_2B'].closed = true;
  cfg.buses.center_bridges['3A_3B'].closed = true;
  cfg.buses.center_bridges['6A_6B'].closed = true;

  cfg.devices.ota_5t.pmos_active_load.left_diode_tie.closed = true;
  cfg.devices.ota_5t.left.gate = ['1A'];
  cfg.devices.ota_5t.right.gate = ['3B'];
  cfg.devices.ota_5t.right.drain = ['2B'];

  cfg.devices.standalone_mosfets.pmos_left.mult = 4;
  cfg.devices.standalone_mosfets.pmos_left.gate = ['2A'];
  cfg.devices.standalone_mosfets.pmos_left.drain = ['6A'];
  cfg.devices.standalone_mosfets.pmos_left.vdd_tie!.closed = true;

  cfg.devices.standalone_mosfets.nmos_left.mult = 1;
  cfg.devices.standalone_mosfets.nmos_left.gate = ['2A'];
  cfg.devices.standalone_mosfets.nmos_left.drain = ['6A'];
  cfg.devices.standalone_mosfets.nmos_left.gnd_tie!.closed = true;

  cfg.devices.standalone_mosfets.nmos_right.mult = 4;
  cfg.devices.standalone_mosfets.nmos_right.gate = ['6B'];
  cfg.devices.standalone_mosfets.nmos_right.drain = ['4B'];
  cfg.devices.standalone_mosfets.nmos_right.gnd_tie!.closed = true;

  cfg.offchip_breadboard.components = [
    { id: 'R_ext', kind: 'resistor', value: '100kΩ', nodes: ['VAPWR', 'V_C (ua[1])'] },
    { id: 'C_ext', kind: 'capacitor', value: '10nF', nodes: ['V_C (ua[1])', 'VGND'] },
    { id: 'fb_wire', kind: 'external_wire', value: 'Feedback', nodes: ['ua[5] (4B)', 'V_C (ua[1])'] },
  ];
  return cfg;
}

/**
 * Mini-555 Demo with Floating 5T-OTA Active Load (left_diode_tie & right_diode_tie both open)
 * Demonstrates Click-to-Fix DRC Warning -> Preview -> Apply -> DRC OK.
 */
export function createMini555WarningDemoPreset(): MiniMosbiusConfig {
  const cfg = createMini555Preset();
  cfg.devices.ota_5t.pmos_active_load.left_diode_tie.closed = false;
  return cfg;
}

/**
 * Baseline 1x/1x CMOS Inverter on pmos_left / nmos_left bridged to ua[4] (2B) and ua[5] (4B)
 * Matches PDF Figure 1 baseline configurator example.
 */
export function createCmosInverterPreset(): MiniMosbiusConfig {
  const cfg = createBlankConfig();
  cfg.studio_ui.placed_devices = {
    pmos_left: true,
    nmos_left: true,
  };
  cfg.studio_ui.stage_order = ['cmos_inverter'];
  cfg.buses.center_bridges['2A_2B'].closed = true;
  cfg.buses.center_bridges['4A_4B'].closed = true;

  cfg.devices.standalone_mosfets.pmos_left.mult = 1;
  cfg.devices.standalone_mosfets.pmos_left.gate = ['2A'];
  cfg.devices.standalone_mosfets.pmos_left.drain = ['4A'];
  cfg.devices.standalone_mosfets.pmos_left.vdd_tie!.closed = true;

  cfg.devices.standalone_mosfets.nmos_left.mult = 1;
  cfg.devices.standalone_mosfets.nmos_left.gate = ['2A'];
  cfg.devices.standalone_mosfets.nmos_left.drain = ['4A'];
  cfg.devices.standalone_mosfets.nmos_left.gnd_tie!.closed = true;

  return cfg;
}

export type TwoTransistorPresetId =
  | 'tt_inv_2x1x'
  | 'tt_inv_4x2x'
  | 'tt_inv_1x4x'
  | 'tt_inv_side_b'
  | 'tt_cs_nmos_pmos_load'
  | 'tt_cs_pmos_nmos_load'
  | 'tt_sf_nmos'
  | 'tt_sf_pmos'
  | 'tt_nmos_mirror_1_1'
  | 'tt_nmos_mirror_1_4'
  | 'tt_pmos_mirror_1_1'
  | 'tt_pmos_mirror_1_4'
  | 'tt_transmission_gate'
  | 'tt_cascode_nmos'
  | 'tt_cascode_pmos';

export const TWO_TRANSISTOR_PRESETS: ReadonlyArray<{ id: TwoTransistorPresetId; label: string }> = [
  { id: 'tt_inv_2x1x', label: '1. CMOS Inverter (2×P / 1×N Balanced)' },
  { id: 'tt_inv_4x2x', label: '2. CMOS Inverter (4×P / 2×N High-Drive)' },
  { id: 'tt_inv_1x4x', label: '3. CMOS Inverter (1×P / 4×N Low-Skew)' },
  { id: 'tt_inv_side_b', label: '4. CMOS Inverter (Side B, 2×P / 1×N)' },
  { id: 'tt_cs_nmos_pmos_load', label: '5. CS Amp (NMOS + Diode PMOS Load)' },
  { id: 'tt_cs_pmos_nmos_load', label: '6. CS Amp (PMOS + Diode NMOS Load)' },
  { id: 'tt_sf_nmos', label: '7. NMOS Source Follower (Buffer)' },
  { id: 'tt_sf_pmos', label: '8. PMOS Source Follower (Level Shifter)' },
  { id: 'tt_nmos_mirror_1_1', label: '9. NMOS Current Mirror (1:1)' },
  { id: 'tt_nmos_mirror_1_4', label: '10. NMOS Current Mirror (1:4)' },
  { id: 'tt_pmos_mirror_1_1', label: '11. PMOS Current Mirror (1:1)' },
  { id: 'tt_pmos_mirror_1_4', label: '12. PMOS Current Mirror (1:4)' },
  { id: 'tt_transmission_gate', label: '13. CMOS Transmission Gate (Analog Switch)' },
  { id: 'tt_cascode_nmos', label: '14. NMOS Cascode Stack (2-FET)' },
  { id: 'tt_cascode_pmos', label: '15. PMOS Cascode Stack (2-FET)' },
];

export function createTwoTransistorPreset(id: TwoTransistorPresetId): MiniMosbiusConfig {
  const cfg = createBlankConfig();
  const f = cfg.devices.standalone_mosfets;

  switch (id) {
    case 'tt_inv_2x1x':
      cfg.studio_ui.placed_devices = { pmos_left: true, nmos_left: true };
      cfg.studio_ui.stage_order = ['cmos_inverter'];
      f.pmos_left.mult = 2;
      f.pmos_left.gate = ['1A'];
      f.pmos_left.drain = ['3A'];
      f.pmos_left.vdd_tie!.closed = true;
      f.nmos_left.mult = 1;
      f.nmos_left.gate = ['1A'];
      f.nmos_left.drain = ['3A'];
      f.nmos_left.gnd_tie!.closed = true;
      break;

    case 'tt_inv_4x2x':
      cfg.studio_ui.placed_devices = { pmos_left: true, nmos_left: true };
      cfg.studio_ui.stage_order = ['cmos_inverter'];
      f.pmos_left.mult = 4;
      f.pmos_left.gate = ['1A'];
      f.pmos_left.drain = ['3A'];
      f.pmos_left.vdd_tie!.closed = true;
      f.nmos_left.mult = 2;
      f.nmos_left.gate = ['1A'];
      f.nmos_left.drain = ['3A'];
      f.nmos_left.gnd_tie!.closed = true;
      break;

    case 'tt_inv_1x4x':
      cfg.studio_ui.placed_devices = { pmos_left: true, nmos_left: true };
      cfg.studio_ui.stage_order = ['cmos_inverter'];
      f.pmos_left.mult = 1;
      f.pmos_left.gate = ['1A'];
      f.pmos_left.drain = ['3A'];
      f.pmos_left.vdd_tie!.closed = true;
      f.nmos_left.mult = 4;
      f.nmos_left.gate = ['1A'];
      f.nmos_left.drain = ['3A'];
      f.nmos_left.gnd_tie!.closed = true;
      break;

    case 'tt_inv_side_b':
      cfg.studio_ui.placed_devices = { pmos_right: true, nmos_right: true };
      cfg.studio_ui.stage_order = ['pmos_right', 'nmos_right'];
      f.pmos_right.mult = 2;
      f.pmos_right.gate = ['2B'];
      f.pmos_right.drain = ['4B'];
      f.pmos_right.vdd_tie!.closed = true;
      f.nmos_right.mult = 1;
      f.nmos_right.gate = ['2B'];
      f.nmos_right.drain = ['4B'];
      f.nmos_right.gnd_tie!.closed = true;
      break;

    case 'tt_cs_nmos_pmos_load':
      cfg.studio_ui.placed_devices = { pmos_left: true, nmos_left: true };
      cfg.studio_ui.stage_order = ['cmos_inverter'];
      f.nmos_left.mult = 4;
      f.nmos_left.gate = ['1A'];
      f.nmos_left.drain = ['3A'];
      f.nmos_left.gnd_tie!.closed = true;
      f.pmos_left.mult = 1;
      f.pmos_left.gate = ['3A'];
      f.pmos_left.drain = ['3A'];
      f.pmos_left.vdd_tie!.closed = true;
      break;

    case 'tt_cs_pmos_nmos_load':
      cfg.studio_ui.placed_devices = { pmos_left: true, nmos_left: true };
      cfg.studio_ui.stage_order = ['cmos_inverter'];
      f.pmos_left.mult = 4;
      f.pmos_left.gate = ['1A'];
      f.pmos_left.drain = ['3A'];
      f.pmos_left.vdd_tie!.closed = true;
      f.nmos_left.mult = 1;
      f.nmos_left.gate = ['3A'];
      f.nmos_left.drain = ['3A'];
      f.nmos_left.gnd_tie!.closed = true;
      break;

    case 'tt_sf_nmos':
      cfg.studio_ui.placed_devices = { nmos_left: true, nmos_right: true };
      cfg.studio_ui.stage_order = ['nmos_left', 'nmos_right'];
      cfg.buses.center_bridges['3A_3B'].closed = true;
      cfg.buses.power_ties['4A_VAPWR'].closed = true;
      f.nmos_left.mult = 4;
      f.nmos_left.gate = ['1A'];
      f.nmos_left.drain = ['4A'];
      f.nmos_left.source = ['3A'];
      f.nmos_right.mult = 1;
      f.nmos_right.gate = ['2B'];
      f.nmos_right.drain = ['3B'];
      f.nmos_right.gnd_tie!.closed = true;
      break;

    case 'tt_sf_pmos':
      cfg.studio_ui.placed_devices = { pmos_left: true, pmos_right: true };
      cfg.studio_ui.stage_order = ['pmos_left', 'pmos_right'];
      cfg.buses.center_bridges['3A_3B'].closed = true;
      cfg.buses.power_ties['6A_VGND'].closed = true;
      f.pmos_left.mult = 4;
      f.pmos_left.gate = ['1A'];
      f.pmos_left.drain = ['6A'];
      f.pmos_left.source = ['3A'];
      f.pmos_right.mult = 1;
      f.pmos_right.gate = ['2B'];
      f.pmos_right.drain = ['3B'];
      f.pmos_right.vdd_tie!.closed = true;
      break;

    case 'tt_nmos_mirror_1_1':
      cfg.studio_ui.placed_devices = { nmos_left: true, nmos_right: true };
      cfg.studio_ui.stage_order = ['nmos_left', 'nmos_right'];
      cfg.buses.center_bridges['1A_1B'].closed = true;
      f.nmos_left.mult = 1;
      f.nmos_left.gate = ['1A'];
      f.nmos_left.drain = ['1A'];
      f.nmos_left.gnd_tie!.closed = true;
      f.nmos_right.mult = 1;
      f.nmos_right.gate = ['1B'];
      f.nmos_right.drain = ['4B'];
      f.nmos_right.gnd_tie!.closed = true;
      break;

    case 'tt_nmos_mirror_1_4':
      cfg.studio_ui.placed_devices = { nmos_left: true, nmos_right: true };
      cfg.studio_ui.stage_order = ['nmos_left', 'nmos_right'];
      cfg.buses.center_bridges['1A_1B'].closed = true;
      f.nmos_left.mult = 1;
      f.nmos_left.gate = ['1A'];
      f.nmos_left.drain = ['1A'];
      f.nmos_left.gnd_tie!.closed = true;
      f.nmos_right.mult = 4;
      f.nmos_right.gate = ['1B'];
      f.nmos_right.drain = ['4B'];
      f.nmos_right.gnd_tie!.closed = true;
      break;

    case 'tt_pmos_mirror_1_1':
      cfg.studio_ui.placed_devices = { pmos_left: true, pmos_right: true };
      cfg.studio_ui.stage_order = ['pmos_left', 'pmos_right'];
      cfg.buses.center_bridges['1A_1B'].closed = true;
      f.pmos_left.mult = 1;
      f.pmos_left.gate = ['1A'];
      f.pmos_left.drain = ['1A'];
      f.pmos_left.vdd_tie!.closed = true;
      f.pmos_right.mult = 1;
      f.pmos_right.gate = ['1B'];
      f.pmos_right.drain = ['4B'];
      f.pmos_right.vdd_tie!.closed = true;
      break;

    case 'tt_pmos_mirror_1_4':
      cfg.studio_ui.placed_devices = { pmos_left: true, pmos_right: true };
      cfg.studio_ui.stage_order = ['pmos_left', 'pmos_right'];
      cfg.buses.center_bridges['1A_1B'].closed = true;
      f.pmos_left.mult = 1;
      f.pmos_left.gate = ['1A'];
      f.pmos_left.drain = ['1A'];
      f.pmos_left.vdd_tie!.closed = true;
      f.pmos_right.mult = 4;
      f.pmos_right.gate = ['1B'];
      f.pmos_right.drain = ['4B'];
      f.pmos_right.vdd_tie!.closed = true;
      break;

    case 'tt_transmission_gate':
      cfg.studio_ui.placed_devices = { pmos_left: true, nmos_left: true };
      cfg.studio_ui.stage_order = ['pmos_left', 'nmos_left'];
      cfg.buses.center_bridges['2A_2B'].closed = true;
      f.nmos_left.mult = 2;
      f.nmos_left.gate = ['3A'];
      f.nmos_left.drain = ['1A'];
      f.nmos_left.source = ['5A'];
      f.pmos_left.mult = 2;
      f.pmos_left.gate = ['2A'];
      f.pmos_left.drain = ['1A'];
      f.pmos_left.source = ['5A'];
      break;

    case 'tt_cascode_nmos':
      cfg.studio_ui.placed_devices = { nmos_left: true, nmos_right: true };
      cfg.studio_ui.stage_order = ['nmos_left', 'nmos_right'];
      cfg.buses.center_bridges['3A_3B'].closed = true;
      f.nmos_left.mult = 2;
      f.nmos_left.gate = ['1A'];
      f.nmos_left.drain = ['3A'];
      f.nmos_left.gnd_tie!.closed = true;
      f.nmos_right.mult = 2;
      f.nmos_right.gate = ['2B'];
      f.nmos_right.drain = ['4B'];
      f.nmos_right.source = ['3B'];
      break;

    case 'tt_cascode_pmos':
      cfg.studio_ui.placed_devices = { pmos_left: true, pmos_right: true };
      cfg.studio_ui.stage_order = ['pmos_left', 'pmos_right'];
      cfg.buses.center_bridges['3A_3B'].closed = true;
      f.pmos_left.mult = 2;
      f.pmos_left.gate = ['1A'];
      f.pmos_left.drain = ['3A'];
      f.pmos_left.vdd_tie!.closed = true;
      f.pmos_right.mult = 2;
      f.pmos_right.gate = ['2B'];
      f.pmos_right.drain = ['4B'];
      f.pmos_right.source = ['3B'];
      break;
  }

  return cfg;
}

