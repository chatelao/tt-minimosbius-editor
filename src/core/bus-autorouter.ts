import { BRIDGE_IDS, getLegalBusesForTerminal } from '../hardware/hardware-map';
import { runDrc } from './drc';
import { extractNetlist } from './netlist';
import type { BridgeId, BusA, BusA13, BusB, BusB13, BusId, MiniMosbiusConfig } from './types';

export interface AutoRouteProposal {
  ok: boolean;
  bus: BusId | null;
  bridgeClosed?: BridgeId;
  reason: string;
  nextConfig?: MiniMosbiusConfig;
}

function applyPinBus(
  cfg: MiniMosbiusConfig,
  deviceId: string,
  terminal: string,
  bus: BusId,
): MiniMosbiusConfig {
  const next = structuredClone(cfg);
  if (deviceId === 'ota_5t') {
    if (terminal === 'left.gate') next.devices.ota_5t.left.gate = [bus as BusA13];
    if (terminal === 'right.gate') next.devices.ota_5t.right.gate = [bus as BusB13];
    if (terminal === 'left.drain') next.devices.ota_5t.left.drain = [bus as BusA];
    if (terminal === 'right.drain') next.devices.ota_5t.right.drain = [bus as BusB];
  } else if (
    deviceId === 'pmos_left' ||
    deviceId === 'pmos_right' ||
    deviceId === 'nmos_left' ||
    deviceId === 'nmos_right'
  ) {
    const fet = next.devices.standalone_mosfets[deviceId];
    if (terminal === 'gate') fet.gate = [bus as never];
    if (terminal === 'drain') fet.drain = [bus as never];
    if (terminal === 'source') fet.source = [bus as never];
  } else if (deviceId === 'pmos_dp' || deviceId === 'nmos_dp') {
    const dp = next.devices.diff_pairs[deviceId];
    if (terminal === 'left.gate') dp.left.gate = [bus as BusA13];
    if (terminal === 'right.gate') dp.right.gate = [bus as BusB13];
    if (terminal === 'left.drain') dp.left.drain = [bus as BusA];
    if (terminal === 'right.drain') dp.right.drain = [bus as BusB];
  } else if (
    deviceId === 'mirp_a' ||
    deviceId === 'mirp_b' ||
    deviceId === 'mirn_a' ||
    deviceId === 'mirn_b'
  ) {
    next.devices.current_sources[deviceId].output = [bus as never];
  }
  return next;
}

/**
 * Finds the best DRC-clean, lowest-congestion legal bus for a terminal.
 * Strictly refuses to modify any terminal locked via Pin Net (Locked).
 */
export function autoRouteTerminal(
  cfg: MiniMosbiusConfig,
  deviceId: string,
  terminal: string,
): AutoRouteProposal {
  const lockKey = `${deviceId}.${terminal}`;
  if (cfg.studio_ui.pin_locks[lockKey]) {
    return {
      ok: false,
      bus: null,
      reason: `Terminal ${lockKey} is pinned (locked) and cannot be auto-routed.`,
    };
  }

  const legalBuses = getLegalBusesForTerminal(deviceId, terminal);
  if (legalBuses.length === 0) {
    return { ok: false, bus: null, reason: `No legal buses available for ${lockKey}.` };
  }

  const curNet = extractNetlist(cfg);
  let best: { score: number; bus: BusId; nextCfg: MiniMosbiusConfig; bridgeClosed?: BridgeId } | null = null;

  for (const bus of legalBuses) {
    const candidate = applyPinBus(cfg, deviceId, terminal, bus);
    const candNet = extractNetlist(candidate);
    const candDrc = runDrc(candidate, candNet);
    if (candDrc.hasHardBlock) continue;

    // Score: lower is better. Prefer low bus occupancy & fewer DRC warnings.
    const existingNet = curNet.nets[curNet.nodeToNet[`bus:${bus}`] ?? ''];
    const occupancy = existingNet ? existingNet.terminals.length : 0;
    const isPadBus = existingNet && existingNet.pads.length > 0 ? 1 : 0;
    const score = candDrc.warningCount * 10 + occupancy * 3 + isPadBus;

    if (!best || score < best.score) {
      best = { score, bus, nextCfg: candidate };
    }
  }

  if (!best) {
    return {
      ok: false,
      bus: null,
      reason: `No DRC-clean legal bus found for ${lockKey}.`,
    };
  }

  return {
    ok: true,
    bus: best.bus,
    bridgeClosed: best.bridgeClosed,
    reason: `Assigned ${lockKey} to ${best.bus} (0 DRC errors).`,
    nextConfig: best.nextCfg,
  };
}

/**
 * Assigns a terminal to its same-side bus for `row` AND closes the corresponding
 * center bridge `rowA_rowB` atomically so cross-side nets connect in one click.
 */
export function assignAndBridgeTerminal(
  cfg: MiniMosbiusConfig,
  deviceId: string,
  terminal: string,
  row: number,
): MiniMosbiusConfig {
  const legal = getLegalBusesForTerminal(deviceId, terminal);
  const sideBus = legal.find((b) => b.startsWith(String(row)));
  if (!sideBus) return cfg;

  const next = applyPinBus(cfg, deviceId, terminal, sideBus);
  const brId = BRIDGE_IDS[row - 1]!;
  next.buses.center_bridges[brId].closed = true;
  next.studio_ui.placed_devices[deviceId] = true;
  return next;
}
