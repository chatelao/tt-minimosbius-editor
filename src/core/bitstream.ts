import { HARDWARE_MAP, isBitMapComplete } from '../hardware/hardware-map';
import { createBlankConfig } from '../hardware/presets';
import type {
  BridgeId,
  BusA,
  BusA13,
  BusB,
  BusB13,
  BusId,
  CompiledBitstream,
  DrcReport,
  MiniMosbiusConfig,
  Mult14,
  Mult28,
  PowerTieId,
} from './types';

export function isSwitchClosed(cfg: MiniMosbiusConfig, switchId: string): boolean {
  if (switchId.startsWith('bridge.')) {
    const br = switchId.slice('bridge.'.length) as BridgeId;
    return cfg.buses.center_bridges[br]?.closed ?? false;
  }
  if (switchId.startsWith('pwr_a.') || switchId.startsWith('pwr_b.')) {
    const pt = switchId.split('.')[1] as PowerTieId;
    return cfg.buses.power_ties[pt]?.closed ?? false;
  }
  if (switchId === 'ota.left_diode_tie') {
    return cfg.devices.ota_5t.pmos_active_load.left_diode_tie.closed;
  }
  if (switchId === 'ota.right_diode_tie') {
    return cfg.devices.ota_5t.pmos_active_load.right_diode_tie.closed;
  }
  if (switchId === 'dpp.rail_bypass') {
    return cfg.devices.diff_pairs.pmos_dp.rail_bypass.closed;
  }
  if (switchId === 'dpn.rail_bypass') {
    return cfg.devices.diff_pairs.nmos_dp.rail_bypass.closed;
  }
  if (switchId === 'pfeta_s.VAPWR') return cfg.devices.standalone_mosfets.pmos_left.vdd_tie?.closed ?? false;
  if (switchId === 'pfetb_s.VAPWR') return cfg.devices.standalone_mosfets.pmos_right.vdd_tie?.closed ?? false;
  if (switchId === 'nfeta_s.VGND') return cfg.devices.standalone_mosfets.nmos_left.gnd_tie?.closed ?? false;
  if (switchId === 'nfetb_s.VGND') return cfg.devices.standalone_mosfets.nmos_right.gnd_tie?.closed ?? false;

  const [col, bus] = switchId.split('.') as [string, BusId];
  switch (col) {
    case 'mirp_a':
      return cfg.devices.current_sources.mirp_a.output.includes(bus as BusA);
    case 'mirp_b':
      return cfg.devices.current_sources.mirp_b.output.includes(bus as BusB);
    case 'mirn_a':
      return cfg.devices.current_sources.mirn_a.output.includes(bus as BusA);
    case 'mirn_b':
      return cfg.devices.current_sources.mirn_b.output.includes(bus as BusB);
    case 'pfeta_g':
      return cfg.devices.standalone_mosfets.pmos_left.gate.includes(bus as BusA);
    case 'pfeta_d':
      return cfg.devices.standalone_mosfets.pmos_left.drain.includes(bus as BusA);
    case 'pfeta_s':
      return cfg.devices.standalone_mosfets.pmos_left.source.includes(bus as BusA);
    case 'pfetb_g':
      return cfg.devices.standalone_mosfets.pmos_right.gate.includes(bus as BusB);
    case 'pfetb_d':
      return cfg.devices.standalone_mosfets.pmos_right.drain.includes(bus as BusB);
    case 'pfetb_s':
      return cfg.devices.standalone_mosfets.pmos_right.source.includes(bus as BusB);
    case 'nfeta_g':
      return cfg.devices.standalone_mosfets.nmos_left.gate.includes(bus as BusA);
    case 'nfeta_d':
      return cfg.devices.standalone_mosfets.nmos_left.drain.includes(bus as BusA);
    case 'nfeta_s':
      return cfg.devices.standalone_mosfets.nmos_left.source.includes(bus as BusA);
    case 'nfetb_g':
      return cfg.devices.standalone_mosfets.nmos_right.gate.includes(bus as BusB);
    case 'nfetb_d':
      return cfg.devices.standalone_mosfets.nmos_right.drain.includes(bus as BusB);
    case 'nfetb_s':
      return cfg.devices.standalone_mosfets.nmos_right.source.includes(bus as BusB);
    case 'dpp_inp':
      return cfg.devices.diff_pairs.pmos_dp.left.gate.includes(bus as BusA13);
    case 'dpp_outp':
      return cfg.devices.diff_pairs.pmos_dp.left.drain.includes(bus as BusA);
    case 'dpp_inm':
      return cfg.devices.diff_pairs.pmos_dp.right.gate.includes(bus as BusB13);
    case 'dpp_outm':
      return cfg.devices.diff_pairs.pmos_dp.right.drain.includes(bus as BusB);
    case 'dpn_inp':
      return cfg.devices.diff_pairs.nmos_dp.left.gate.includes(bus as BusA13);
    case 'dpn_outp':
      return cfg.devices.diff_pairs.nmos_dp.left.drain.includes(bus as BusA);
    case 'dpn_inm':
      return cfg.devices.diff_pairs.nmos_dp.right.gate.includes(bus as BusB13);
    case 'dpn_outm':
      return cfg.devices.diff_pairs.nmos_dp.right.drain.includes(bus as BusB);
    case 'ota': {
      // e.g. ota.G_L.1A
      const [, term, otaBus] = switchId.split('.') as [string, string, BusId];
      if (term === 'G_L') return cfg.devices.ota_5t.left.gate.includes(otaBus as BusA13);
      if (term === 'G_R') return cfg.devices.ota_5t.right.gate.includes(otaBus as BusB13);
      if (term === 'D_L') return cfg.devices.ota_5t.left.drain.includes(otaBus as BusA);
      if (term === 'D_R') return cfg.devices.ota_5t.right.drain.includes(otaBus as BusB);
      return false;
    }
    default:
      return false;
  }
}

export function setSwitchClosed(cfg: MiniMosbiusConfig, switchId: string, closed: boolean): MiniMosbiusConfig {
  const next = structuredClone(cfg);

  const toggleArr = <T extends string>(arr: T[], val: T): T[] => {
    if (closed) return arr.includes(val) ? arr : [...arr, val];
    return arr.filter((x) => x !== val);
  };

  if (switchId.startsWith('bridge.')) {
    const br = switchId.slice('bridge.'.length) as BridgeId;
    next.buses.center_bridges[br].closed = closed;
    return next;
  }
  if (switchId.startsWith('pwr_a.') || switchId.startsWith('pwr_b.')) {
    const pt = switchId.split('.')[1] as PowerTieId;
    next.buses.power_ties[pt].closed = closed;
    return next;
  }
  if (switchId === 'ota.left_diode_tie') {
    next.devices.ota_5t.pmos_active_load.left_diode_tie.closed = closed;
    return next;
  }
  if (switchId === 'ota.right_diode_tie') {
    next.devices.ota_5t.pmos_active_load.right_diode_tie.closed = closed;
    return next;
  }
  if (switchId === 'dpp.rail_bypass') {
    next.devices.diff_pairs.pmos_dp.rail_bypass.closed = closed;
    return next;
  }
  if (switchId === 'dpn.rail_bypass') {
    next.devices.diff_pairs.nmos_dp.rail_bypass.closed = closed;
    return next;
  }
  if (switchId === 'pfeta_s.VAPWR') {
    next.devices.standalone_mosfets.pmos_left.vdd_tie!.closed = closed;
    return next;
  }
  if (switchId === 'pfetb_s.VAPWR') {
    next.devices.standalone_mosfets.pmos_right.vdd_tie!.closed = closed;
    return next;
  }
  if (switchId === 'nfeta_s.VGND') {
    next.devices.standalone_mosfets.nmos_left.gnd_tie!.closed = closed;
    return next;
  }
  if (switchId === 'nfetb_s.VGND') {
    next.devices.standalone_mosfets.nmos_right.gnd_tie!.closed = closed;
    return next;
  }

  const [col, bus] = switchId.split('.') as [string, BusId];
  switch (col) {
    case 'mirp_a':
      next.devices.current_sources.mirp_a.output = toggleArr(next.devices.current_sources.mirp_a.output, bus as BusA);
      break;
    case 'mirp_b':
      next.devices.current_sources.mirp_b.output = toggleArr(next.devices.current_sources.mirp_b.output, bus as BusB);
      break;
    case 'mirn_a':
      next.devices.current_sources.mirn_a.output = toggleArr(next.devices.current_sources.mirn_a.output, bus as BusA);
      break;
    case 'mirn_b':
      next.devices.current_sources.mirn_b.output = toggleArr(next.devices.current_sources.mirn_b.output, bus as BusB);
      break;
    case 'pfeta_g':
      next.devices.standalone_mosfets.pmos_left.gate = toggleArr(next.devices.standalone_mosfets.pmos_left.gate, bus as BusA);
      break;
    case 'pfeta_d':
      next.devices.standalone_mosfets.pmos_left.drain = toggleArr(next.devices.standalone_mosfets.pmos_left.drain, bus as BusA);
      break;
    case 'pfeta_s':
      next.devices.standalone_mosfets.pmos_left.source = toggleArr(next.devices.standalone_mosfets.pmos_left.source, bus as BusA);
      break;
    case 'pfetb_g':
      next.devices.standalone_mosfets.pmos_right.gate = toggleArr(next.devices.standalone_mosfets.pmos_right.gate, bus as BusB);
      break;
    case 'pfetb_d':
      next.devices.standalone_mosfets.pmos_right.drain = toggleArr(next.devices.standalone_mosfets.pmos_right.drain, bus as BusB);
      break;
    case 'pfetb_s':
      next.devices.standalone_mosfets.pmos_right.source = toggleArr(next.devices.standalone_mosfets.pmos_right.source, bus as BusB);
      break;
    case 'nfeta_g':
      next.devices.standalone_mosfets.nmos_left.gate = toggleArr(next.devices.standalone_mosfets.nmos_left.gate, bus as BusA);
      break;
    case 'nfeta_d':
      next.devices.standalone_mosfets.nmos_left.drain = toggleArr(next.devices.standalone_mosfets.nmos_left.drain, bus as BusA);
      break;
    case 'nfeta_s':
      next.devices.standalone_mosfets.nmos_left.source = toggleArr(next.devices.standalone_mosfets.nmos_left.source, bus as BusA);
      break;
    case 'nfetb_g':
      next.devices.standalone_mosfets.nmos_right.gate = toggleArr(next.devices.standalone_mosfets.nmos_right.gate, bus as BusB);
      break;
    case 'nfetb_d':
      next.devices.standalone_mosfets.nmos_right.drain = toggleArr(next.devices.standalone_mosfets.nmos_right.drain, bus as BusB);
      break;
    case 'nfetb_s':
      next.devices.standalone_mosfets.nmos_right.source = toggleArr(next.devices.standalone_mosfets.nmos_right.source, bus as BusB);
      break;
    case 'dpp_inp':
      next.devices.diff_pairs.pmos_dp.left.gate = toggleArr(next.devices.diff_pairs.pmos_dp.left.gate, bus as BusA13);
      break;
    case 'dpp_outp':
      next.devices.diff_pairs.pmos_dp.left.drain = toggleArr(next.devices.diff_pairs.pmos_dp.left.drain, bus as BusA);
      break;
    case 'dpp_inm':
      next.devices.diff_pairs.pmos_dp.right.gate = toggleArr(next.devices.diff_pairs.pmos_dp.right.gate, bus as BusB13);
      break;
    case 'dpp_outm':
      next.devices.diff_pairs.pmos_dp.right.drain = toggleArr(next.devices.diff_pairs.pmos_dp.right.drain, bus as BusB);
      break;
    case 'dpn_inp':
      next.devices.diff_pairs.nmos_dp.left.gate = toggleArr(next.devices.diff_pairs.nmos_dp.left.gate, bus as BusA13);
      break;
    case 'dpn_outp':
      next.devices.diff_pairs.nmos_dp.left.drain = toggleArr(next.devices.diff_pairs.nmos_dp.left.drain, bus as BusA);
      break;
    case 'dpn_inm':
      next.devices.diff_pairs.nmos_dp.right.gate = toggleArr(next.devices.diff_pairs.nmos_dp.right.gate, bus as BusB13);
      break;
    case 'dpn_outm':
      next.devices.diff_pairs.nmos_dp.right.drain = toggleArr(next.devices.diff_pairs.nmos_dp.right.drain, bus as BusB);
      break;
    case 'ota': {
      const [, term, otaBus] = switchId.split('.') as [string, string, BusId];
      if (term === 'G_L') next.devices.ota_5t.left.gate = toggleArr(next.devices.ota_5t.left.gate, otaBus as BusA13);
      if (term === 'G_R') next.devices.ota_5t.right.gate = toggleArr(next.devices.ota_5t.right.gate, otaBus as BusB13);
      if (term === 'D_L') next.devices.ota_5t.left.drain = toggleArr(next.devices.ota_5t.left.drain, otaBus as BusA);
      if (term === 'D_R') next.devices.ota_5t.right.drain = toggleArr(next.devices.ota_5t.right.drain, otaBus as BusB);
      break;
    }
  }
  return next;
}

function getDeviceMult(cfg: MiniMosbiusConfig, deviceId: string): number {
  switch (deviceId) {
    case 'pmos_left':
      return cfg.devices.standalone_mosfets.pmos_left.mult;
    case 'pmos_right':
      return cfg.devices.standalone_mosfets.pmos_right.mult;
    case 'nmos_left':
      return cfg.devices.standalone_mosfets.nmos_left.mult;
    case 'nmos_right':
      return cfg.devices.standalone_mosfets.nmos_right.mult;
    case 'mirp_a':
      return cfg.devices.current_sources.mirp_a.mult;
    case 'mirp_b':
      return cfg.devices.current_sources.mirp_b.mult;
    case 'mirn_a':
      return cfg.devices.current_sources.mirn_a.mult;
    case 'mirn_b':
      return cfg.devices.current_sources.mirn_b.mult;
    case 'pmos_dp':
      return cfg.devices.diff_pairs.pmos_dp.tail_mult;
    case 'nmos_dp':
      return cfg.devices.diff_pairs.nmos_dp.tail_mult;
    case 'ota_5t':
      return cfg.devices.ota_5t.tail_current_source.mult;
    default:
      return 1;
  }
}

export function compileBitstream(cfg: MiniMosbiusConfig, drc: DrcReport): CompiledBitstream {
  const blockingReasons: string[] = [];
  if (!isBitMapComplete(HARDWARE_MAP) || !cfg.schema.bit_mapping_complete) {
    blockingReasons.push('Shift-register bit mapping is incomplete.');
  }
  if (drc.hasHardBlock) {
    for (const issue of drc.issues.filter((i) => i.hardBlock)) {
      blockingReasons.push(issue.title);
    }
  }

  if (blockingReasons.length > 0) {
    return {
      status: !isBitMapComplete(HARDWARE_MAP) || !cfg.schema.bit_mapping_complete ? 'incomplete_bit_map' : 'blocked_by_drc',
      bits: null,
      hex_48: null,
      hamming_weight: null,
      flashable: false,
      blockingReasons,
    };
  }

  const bits = new Uint8Array(192);

  for (const sw of HARDWARE_MAP.mainSwitches) {
    if (sw.bit_index !== null && isSwitchClosed(cfg, sw.id)) {
      bits[sw.bit_index] = 1;
    }
  }
  for (const sw of HARDWARE_MAP.otaSwitches) {
    if (sw.bit_index !== null && isSwitchClosed(cfg, sw.id)) {
      bits[sw.bit_index] = 1;
    }
  }
  for (const sz of HARDWARE_MAP.sizingFields) {
    const mult = getDeviceMult(cfg, sz.deviceId);
    const activeBits = sz.activeBitsByMult[mult] ?? [];
    for (const b of activeBits) {
      bits[b] = 1;
    }
  }

  let bitmask = 0n;
  let hamming = 0;
  for (let i = 0; i < 192; i++) {
    if (bits[i] === 1) {
      bitmask |= 1n << BigInt(i);
      hamming++;
    }
  }
  const hex_48 = bitmask.toString(16).padStart(48, '0');

  return {
    status: 'ready',
    bits,
    hex_48,
    hamming_weight: hamming,
    flashable: true,
    blockingReasons: [],
  };
}

/**
 * Encodes the current physical switch and sizing state into a 48-char hex string
 * for non-flashing purposes such as shareable URL anchors.
 */
export function encodeConfigToHex(cfg: MiniMosbiusConfig): string {
  const bits = new Uint8Array(192);
  for (const sw of HARDWARE_MAP.mainSwitches) {
    if (sw.bit_index !== null && isSwitchClosed(cfg, sw.id)) {
      bits[sw.bit_index] = 1;
    }
  }
  for (const sw of HARDWARE_MAP.otaSwitches) {
    if (sw.bit_index !== null && isSwitchClosed(cfg, sw.id)) {
      bits[sw.bit_index] = 1;
    }
  }
  for (const sz of HARDWARE_MAP.sizingFields) {
    const mult = getDeviceMult(cfg, sz.deviceId);
    const activeBits = sz.activeBitsByMult[mult] ?? [];
    for (const b of activeBits) {
      bits[b] = 1;
    }
  }
  let bitmask = 0n;
  for (let i = 0; i < 192; i++) {
    if (bits[i] === 1) {
      bitmask |= 1n << BigInt(i);
    }
  }
  return bitmask.toString(16).padStart(48, '0');
}

/**
 * Parses a 48-character hex bitstream (mosbius.html compatible) into a MiniMosbiusConfig.
 */
export function parseHexToConfig(hex: string, template?: MiniMosbiusConfig): MiniMosbiusConfig {
  const clean = hex.trim().replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{48}$/.test(clean)) {
    throw new Error('Bitstream must be exactly 48 hexadecimal characters.');
  }

  const bitmask = BigInt('0x' + clean);
  const activeBits = new Set<number>();
  for (let i = 0; i < 192; i++) {
    if ((bitmask >> BigInt(i)) & 1n) {
      activeBits.add(i);
    }
  }

  let next = template ? structuredClone(template) : createBlankConfig();
  // Clear all switches first
  for (const sw of [...HARDWARE_MAP.mainSwitches, ...HARDWARE_MAP.otaSwitches]) {
    if (sw.bit_index !== null) {
      next = setSwitchClosed(next, sw.id, activeBits.has(sw.bit_index));
    }
  }

  // Decode all 11 sizing fields
  for (const sz of HARDWARE_MAP.sizingFields) {
    let matchedMult = sz.defaultMult as number;
    for (const m of sz.legalMults) {
      const reqBits = sz.activeBitsByMult[m] ?? [];
      const allBits = sz.bit_indices ?? [];
      const matches = allBits.every((b) => activeBits.has(b) === reqBits.includes(b));
      if (matches) {
        matchedMult = m;
        break;
      }
    }
    switch (sz.deviceId) {
      case 'pmos_left':
        next.devices.standalone_mosfets.pmos_left.mult = matchedMult as Mult14;
        break;
      case 'pmos_right':
        next.devices.standalone_mosfets.pmos_right.mult = matchedMult as Mult14;
        break;
      case 'nmos_left':
        next.devices.standalone_mosfets.nmos_left.mult = matchedMult as Mult14;
        break;
      case 'nmos_right':
        next.devices.standalone_mosfets.nmos_right.mult = matchedMult as Mult14;
        break;
      case 'mirp_a':
        next.devices.current_sources.mirp_a.mult = matchedMult as Mult14;
        break;
      case 'mirp_b':
        next.devices.current_sources.mirp_b.mult = matchedMult as Mult14;
        break;
      case 'mirn_a':
        next.devices.current_sources.mirn_a.mult = matchedMult as Mult14;
        break;
      case 'mirn_b':
        next.devices.current_sources.mirn_b.mult = matchedMult as Mult14;
        break;
      case 'pmos_dp':
        next.devices.diff_pairs.pmos_dp.tail_mult = matchedMult as Mult28;
        break;
      case 'nmos_dp':
        next.devices.diff_pairs.nmos_dp.tail_mult = matchedMult as Mult28;
        break;
      case 'ota_5t':
        next.devices.ota_5t.tail_current_source.mult = matchedMult as Mult28;
        break;
    }
  }

  // Mark devices with any active switch as placed in UI inventory
  const placed: Record<string, boolean> = {};
  for (const sw of [...HARDWARE_MAP.mainSwitches, ...HARDWARE_MAP.otaSwitches]) {
    if (sw.bit_index !== null && activeBits.has(sw.bit_index)) {
      if (sw.deviceId !== 'center_bridges' && !sw.deviceId.startsWith('pwr_')) {
        placed[sw.deviceId] = true;
      }
    }
  }
  next.studio_ui.placed_devices = placed;
  return next;
}

/**
 * Returns serial shift-in bit sequence for tt_um_tnt_mosbius:
 * ctrl[191] shifted in first -> ctrl[0] shifted in last (enable=0 while shifting).
 */
export function getSerialShiftSequence(bits: Uint8Array): number[] {
  const seq: number[] = [];
  for (let i = 191; i >= 0; i--) {
    seq.push(bits[i] ?? 0);
  }
  return seq;
}
