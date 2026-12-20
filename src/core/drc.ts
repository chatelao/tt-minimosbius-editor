import {
  BUS_A_1_3,
  BUS_A_LIST,
  BUS_B_1_3,
  BUS_B_LIST,
  HARDWARE_MAP,
  isBitMapComplete,
} from '../hardware/hardware-map';
import type { BusId, DrcIssue, DrcReport, MiniMosbiusConfig, NetlistResult } from './types';

function cloneCfg(cfg: MiniMosbiusConfig): MiniMosbiusConfig {
  return structuredClone(cfg);
}

/**
 * Disconnect a single switch identified by netlist switchId.
 */
export function disconnectSwitchId(cfg: MiniMosbiusConfig, switchId: string): MiniMosbiusConfig {
  const next = cloneCfg(cfg);

  if (switchId.startsWith('bridge.')) {
    const br = switchId.slice('bridge.'.length) as keyof typeof next.buses.center_bridges;
    if (next.buses.center_bridges[br]) {
      next.buses.center_bridges[br].closed = false;
    }
    return next;
  }
  if (switchId.startsWith('pwr.')) {
    const pt = switchId.slice('pwr.'.length) as keyof typeof next.buses.power_ties;
    if (next.buses.power_ties[pt]) {
      next.buses.power_ties[pt].closed = false;
    }
    return next;
  }
  if (switchId === 'ota.left_diode_tie') {
    next.devices.ota_5t.pmos_active_load.left_diode_tie.closed = false;
    return next;
  }
  if (switchId === 'ota.right_diode_tie') {
    next.devices.ota_5t.pmos_active_load.right_diode_tie.closed = false;
    return next;
  }

  const parts = switchId.split('.');
  const dev = parts[0];
  const term = parts[1];
  const bus = parts[2] as BusId | undefined;

  if (dev === 'ota' && bus) {
    if (term === 'G_L') next.devices.ota_5t.left.gate = next.devices.ota_5t.left.gate.filter((b) => b !== bus);
    if (term === 'G_R') next.devices.ota_5t.right.gate = next.devices.ota_5t.right.gate.filter((b) => b !== bus);
    if (term === 'D_L') next.devices.ota_5t.left.drain = next.devices.ota_5t.left.drain.filter((b) => b !== bus);
    if (term === 'D_R') next.devices.ota_5t.right.drain = next.devices.ota_5t.right.drain.filter((b) => b !== bus);
    return next;
  }

  if (dev === 'pmos_left' || dev === 'pmos_right' || dev === 'nmos_left' || dev === 'nmos_right') {
    const fet = next.devices.standalone_mosfets[dev];
    if (term === 'vdd_tie' && fet.vdd_tie) fet.vdd_tie.closed = false;
    if (term === 'gnd_tie' && fet.gnd_tie) fet.gnd_tie.closed = false;
    if (term === 'G' && bus) fet.gate = fet.gate.filter((b) => b !== bus) as typeof fet.gate;
    if (term === 'D' && bus) fet.drain = fet.drain.filter((b) => b !== bus) as typeof fet.drain;
    if (term === 'S' && bus) fet.source = fet.source.filter((b) => b !== bus) as typeof fet.source;
    return next;
  }

  if (dev === 'pmos_dp' || dev === 'nmos_dp') {
    const dp = next.devices.diff_pairs[dev];
    if (term === 'rail_bypass') dp.rail_bypass.closed = false;
    if (term === 'G_L' && bus) dp.left.gate = dp.left.gate.filter((b) => b !== bus) as typeof dp.left.gate;
    if (term === 'G_R' && bus) dp.right.gate = dp.right.gate.filter((b) => b !== bus) as typeof dp.right.gate;
    if (term === 'D_L' && bus) dp.left.drain = dp.left.drain.filter((b) => b !== bus) as typeof dp.left.drain;
    if (term === 'D_R' && bus) dp.right.drain = dp.right.drain.filter((b) => b !== bus) as typeof dp.right.drain;
    return next;
  }

  if (dev === 'mirp_a' || dev === 'mirp_b' || dev === 'mirn_a' || dev === 'mirn_b') {
    const mir = next.devices.current_sources[dev];
    if (term === 'out' && bus) mir.output = mir.output.filter((b) => b !== bus) as typeof mir.output;
  }

  return next;
}

export function runDrc(cfg: MiniMosbiusConfig, netlist: NetlistResult): DrcReport {
  const issues: DrcIssue[] = [];
  const strictFloating = cfg.studio_ui.strict_drc;

  // 1. Fail-closed bitmap check
  if (!isBitMapComplete(HARDWARE_MAP) || !cfg.schema.bit_mapping_complete) {
    issues.push({
      id: 'bitmap_incomplete',
      ruleId: 'BITMAP_INCOMPLETE',
      severity: 'ERROR',
      hardBlock: true,
      title: 'Incomplete Shift-Register Bit Map',
      detail: 'One or more switches lack verified RTL bit_index mappings. Hex export and flashing are hard-blocked.',
      affectedDevices: [],
      affectedSwitches: [],
    });
  }

  // 2. VAPWR - VGND crowbar short
  const crowbar = netlist.shortestRonHops('VAPWR', 'VGND');
  if (crowbar) {
    const offending = crowbar.pathSwitches[crowbar.pathSwitches.length - 1] ?? crowbar.pathSwitches[0];
    issues.push({
      id: 'vapwr_vgnd_short',
      ruleId: 'VAPWR_VGND_SHORT',
      severity: 'ERROR',
      hardBlock: true,
      title: 'VAPWR – VGND Supply Crowbar Short',
      detail: `Direct low-impedance switch path (${crowbar.hops} switch hops) connects VAPWR to VGND via: ${crowbar.pathSwitches.join(' → ')}.`,
      affectedDevices: ['pwr'],
      affectedSwitches: crowbar.pathSwitches,
      fix: offending
        ? {
            label: `Preview & Open ${offending}`,
            patch: {
              description: `Opens switch "${offending}" to break the VAPWR–VGND short path.`,
              apply: (c) => disconnectSwitchId(c, offending),
            },
          }
        : undefined,
    });
  }

  // 3. Side-A / Side-B physical mismatch & Diff-pair/OTA 1-3 bus rule
  const sideA = new Set<string>(BUS_A_LIST);
  const sideB = new Set<string>(BUS_B_LIST);
  const sideA13 = new Set<string>(BUS_A_1_3);
  const sideB13 = new Set<string>(BUS_B_1_3);

  const fets = cfg.devices.standalone_mosfets;
  for (const [id, fet, expectedSide] of [
    ['pmos_left', fets.pmos_left, 'A'],
    ['nmos_left', fets.nmos_left, 'A'],
    ['pmos_right', fets.pmos_right, 'B'],
    ['nmos_right', fets.nmos_right, 'B'],
  ] as const) {
    const allowed = expectedSide === 'A' ? sideA : sideB;
    for (const [termKey, termCode, arr] of [
      ['gate', 'G', fet.gate],
      ['drain', 'D', fet.drain],
      ['source', 'S', fet.source],
    ] as const) {
      for (const b of arr) {
        if (!allowed.has(b)) {
          issues.push({
            id: `side_mismatch_${id}_${termKey}_${b}`,
            ruleId: 'SIDE_MISMATCH',
            severity: 'ERROR',
            hardBlock: true,
            title: `Side-${expectedSide} Hardware Violation on ${id}.${termKey}`,
            detail: `${id} is physically wired to Side ${expectedSide} only and cannot connect directly to ${b}.`,
            affectedDevices: [id],
            affectedSwitches: [`${id}.${termCode}.${b}`],
            fix: {
              label: `Disconnect ${id}.${termKey} (${b})`,
              patch: {
                description: `Removes illegal ${b} connection from ${id}.${termKey}.`,
                apply: (c) => disconnectSwitchId(c, `${id}.${termCode}.${b}`),
              },
            },
          });
        }
      }
    }
  }

  // OTA & Diff-pair gate 1-3 and side checks
  const ota = cfg.devices.ota_5t;
  for (const b of ota.left.gate) {
    if (!sideA13.has(b)) {
      issues.push({
        id: `illegal_ota_gl_${b}`,
        ruleId: 'ILLEGAL_BUS_ROUTING',
        severity: 'ERROR',
        hardBlock: true,
        title: 'Illegal 5T-OTA Left Gate Bus',
        detail: `5T-OTA left gate only has switches on 1A–3A (attempted ${b}).`,
        affectedDevices: ['ota_5t'],
        affectedSwitches: [`ota.G_L.${b}`],
        fix: {
          label: `Disconnect ota.G_L (${b})`,
          patch: {
            description: `Removes illegal ${b} connection from 5T-OTA left gate.`,
            apply: (c) => disconnectSwitchId(c, `ota.G_L.${b}`),
          },
        },
      });
    }
  }
  for (const b of ota.right.gate) {
    if (!sideB13.has(b)) {
      issues.push({
        id: `illegal_ota_gr_${b}`,
        ruleId: 'ILLEGAL_BUS_ROUTING',
        severity: 'ERROR',
        hardBlock: true,
        title: 'Illegal 5T-OTA Right Gate Bus',
        detail: `5T-OTA right gate only has switches on 1B–3B (attempted ${b}).`,
        affectedDevices: ['ota_5t'],
        affectedSwitches: [`ota.G_R.${b}`],
        fix: {
          label: `Disconnect ota.G_R (${b})`,
          patch: {
            description: `Removes illegal ${b} connection from 5T-OTA right gate.`,
            apply: (c) => disconnectSwitchId(c, `ota.G_R.${b}`),
          },
        },
      });
    }
  }

  for (const [dpId, dp] of [
    ['pmos_dp', cfg.devices.diff_pairs.pmos_dp],
    ['nmos_dp', cfg.devices.diff_pairs.nmos_dp],
  ] as const) {
    for (const b of dp.left.gate) {
      if (!sideA13.has(b)) {
        issues.push({
          id: `illegal_${dpId}_gl_${b}`,
          ruleId: 'ILLEGAL_BUS_ROUTING',
          severity: 'ERROR',
          hardBlock: true,
          title: `Illegal ${dpId} Left Gate Bus`,
          detail: `Differential-pair gates are restricted to 1A–3A (attempted ${b}).`,
          affectedDevices: [dpId],
          affectedSwitches: [`${dpId}.G_L.${b}`],
        });
      }
    }
    for (const b of dp.right.gate) {
      if (!sideB13.has(b)) {
        issues.push({
          id: `illegal_${dpId}_gr_${b}`,
          ruleId: 'ILLEGAL_BUS_ROUTING',
          severity: 'ERROR',
          hardBlock: true,
          title: `Illegal ${dpId} Right Gate Bus`,
          detail: `Differential-pair gates are restricted to 1B–3B (attempted ${b}).`,
          affectedDevices: [dpId],
          affectedSwitches: [`${dpId}.G_R.${b}`],
        });
      }
    }
  }

  // 4. 5T-OTA Active Load Checks (left_diode_tie = ctrl[190], right_diode_tie = ctrl[191])
  const otaActive =
    ota.left.gate.length > 0 ||
    ota.right.gate.length > 0 ||
    ota.left.drain.length > 0 ||
    ota.right.drain.length > 0 ||
    Boolean(cfg.studio_ui.placed_devices.ota_5t);

  if (otaActive) {
    const leftTie = ota.pmos_active_load.left_diode_tie.closed;
    const rightTie = ota.pmos_active_load.right_diode_tie.closed;
    if (!leftTie && !rightTie) {
      issues.push({
        id: 'ota_load_floating',
        ruleId: 'OTA_LOAD_FLOATING',
        severity: strictFloating ? 'ERROR' : 'WARNING',
        hardBlock: strictFloating,
        title: 'Floating Gate: 5T-OTA PMOS Active Load',
        detail:
          'Both left_diode_tie (ctrl[190]) and right_diode_tie (ctrl[191]) are open, leaving the shared PMOS mirror gate floating.',
        affectedDevices: ['ota_5t'],
        affectedSwitches: ['ota.left_diode_tie', 'ota.right_diode_tie'],
        fix: {
          label: 'Preview & Close Left Diode Tie',
          patch: {
            description: 'Closes ota_5t.pmos_active_load.left_diode_tie (ctrl[190]) to bias the active-load mirror.',
            apply: (c) => {
              const next = cloneCfg(c);
              next.devices.ota_5t.pmos_active_load.left_diode_tie.closed = true;
              return next;
            },
          },
        },
      });
    } else if (leftTie && rightTie) {
      issues.push({
        id: 'ota_load_shorted',
        ruleId: 'OTA_LOAD_SHORTED',
        severity: 'WARNING',
        hardBlock: false,
        title: '5T-OTA Differential Outputs Shorted',
        detail:
          'Both left_diode_tie and right_diode_tie are closed, shorting outp and outm together via the mirror gate.',
        affectedDevices: ['ota_5t'],
        affectedSwitches: ['ota.left_diode_tie', 'ota.right_diode_tie'],
        fix: {
          label: 'Preview & Open Right Diode Tie',
          patch: {
            description: 'Opens right_diode_tie (ctrl[191]) so outm acts as a high-gain single-ended output.',
            apply: (c) => disconnectSwitchId(c, 'ota.right_diode_tie'),
          },
        },
      });
    }
  }

  // 5. Floating Gate check on active standalone FETs & OTA/Diff-pair inputs
  const driverTerminals = new Set<string>();
  for (const [id, fet] of [
    ['pmos_left', fets.pmos_left],
    ['pmos_right', fets.pmos_right],
    ['nmos_left', fets.nmos_left],
    ['nmos_right', fets.nmos_right],
  ] as const) {
    if (fet.drain.length > 0 || fet.source.length > 0 || fet.vdd_tie?.closed || fet.gnd_tie?.closed) {
      driverTerminals.add(`${id}.drain`);
      driverTerminals.add(`${id}.source`);
    }
  }
  driverTerminals.add('ota_5t.left.drain');
  driverTerminals.add('ota_5t.right.drain');
  driverTerminals.add('pmos_dp.left.drain');
  driverTerminals.add('pmos_dp.right.drain');
  driverTerminals.add('nmos_dp.left.drain');
  driverTerminals.add('nmos_dp.right.drain');
  driverTerminals.add('mirp_a.output');
  driverTerminals.add('mirp_b.output');
  driverTerminals.add('mirn_a.output');
  driverTerminals.add('mirn_b.output');

  const gateChecks: Array<{ deviceId: string; gateNode: string; connected: boolean }> = [
    { deviceId: 'pmos_left', gateNode: 'pmos_left.gate', connected: fets.pmos_left.gate.length > 0 || fets.pmos_left.drain.length > 0 || Boolean(fets.pmos_left.vdd_tie?.closed) },
    { deviceId: 'pmos_right', gateNode: 'pmos_right.gate', connected: fets.pmos_right.gate.length > 0 || fets.pmos_right.drain.length > 0 || Boolean(fets.pmos_right.vdd_tie?.closed) },
    { deviceId: 'nmos_left', gateNode: 'nmos_left.gate', connected: fets.nmos_left.gate.length > 0 || fets.nmos_left.drain.length > 0 || Boolean(fets.nmos_left.gnd_tie?.closed) },
    { deviceId: 'nmos_right', gateNode: 'nmos_right.gate', connected: fets.nmos_right.gate.length > 0 || fets.nmos_right.drain.length > 0 || Boolean(fets.nmos_right.gnd_tie?.closed) },
  ];

  for (const g of gateChecks) {
    if (!g.connected) continue;
    const netId = netlist.nodeToNet[g.gateNode];
    const net = netId ? netlist.nets[netId] : undefined;
    if (!net) continue;
    const hasDriver =
      net.hasVapwr ||
      net.hasVgnd ||
      net.hasIbias ||
      net.pads.length > 0 ||
      net.terminals.some((t) => driverTerminals.has(t));
    if (!hasDriver) {
      issues.push({
        id: `floating_gate_${g.deviceId}`,
        ruleId: 'FLOATING_GATE',
        severity: strictFloating ? 'ERROR' : 'WARNING',
        hardBlock: strictFloating,
        title: `Floating Gate on ${g.deviceId}`,
        detail: `${g.deviceId}.gate (${net.canonicalLabel}) has no driving drain, current source, or external ua[1..5] pad.`,
        affectedDevices: [g.deviceId],
        affectedSwitches: [],
      });
    }
  }

  // 6. Pin Multi-Bus Short & Shorted FET Channel
  for (const [id, fet] of [
    ['pmos_left', fets.pmos_left],
    ['pmos_right', fets.pmos_right],
    ['nmos_left', fets.nmos_left],
    ['nmos_right', fets.nmos_right],
  ] as const) {
    for (const [termName, arr] of [
      ['gate', fet.gate],
      ['drain', fet.drain],
      ['source', fet.source],
    ] as const) {
      if (arr.length > 1) {
        issues.push({
          id: `multi_bus_${id}_${termName}`,
          ruleId: 'PIN_MULTI_BUS_SHORT',
          severity: 'WARNING',
          hardBlock: false,
          title: `Multi-Bus Tie on ${id}.${termName}`,
          detail: `${id}.${termName} closes ${arr.length} bus switches simultaneously (${arr.join(', ')}), bridging those buses through 2× R_on.`,
          affectedDevices: [id],
          affectedSwitches: [],
        });
      }
    }
    const dNet = netlist.nodeToNet[`${id}.drain`];
    const sNet = netlist.nodeToNet[`${id}.source`];
    if ((fet.drain.length > 0 || fet.source.length > 0 || fet.vdd_tie?.closed || fet.gnd_tie?.closed) && dNet && dNet === sNet) {
      issues.push({
        id: `shorted_channel_${id}`,
        ruleId: 'SHORTED_FET_CHANNEL',
        severity: 'WARNING',
        hardBlock: false,
        title: `Shorted Drain–Source Channel on ${id}`,
        detail: `${id}.drain and ${id}.source resolve to the same net (${netlist.nets[dNet]?.canonicalLabel ?? dNet}).`,
        affectedDevices: [id],
        affectedSwitches: [],
      });
    }
  }

  // 7. Hard rail/pad contention (multiple pads bridged directly together without crowbar)
  for (const net of Object.values(netlist.nets)) {
    if ((net.hasVapwr || net.hasVgnd) && net.pads.length > 0) {
      issues.push({
        id: `rail_pad_contention_${net.netId}`,
        ruleId: 'BUS_CONTENTION',
        severity: 'WARNING',
        hardBlock: false,
        title: `External Pad Tied to Supply Rail (${net.canonicalLabel})`,
        detail: `Analog pad(s) ${net.pads.join(', ')} are directly shorted to ${net.hasVapwr ? 'VAPWR' : 'VGND'} via on-chip switches.`,
        affectedDevices: [],
        affectedSwitches: [],
      });
    }
  }

  const errorCount = issues.filter((i) => i.severity === 'ERROR').length;
  const warningCount = issues.filter((i) => i.severity === 'WARNING').length;
  const infoCount = issues.filter((i) => i.severity === 'INFO').length;
  const hasHardBlock = issues.some((i) => i.hardBlock);

  let statusText = 'DRC OK';
  if (hasHardBlock) statusText = `DRC Blocked (${errorCount})`;
  else if (warningCount > 0) statusText = `DRC Warning (${warningCount})`;

  return {
    issues,
    errorCount,
    warningCount,
    infoCount,
    hasHardBlock,
    statusText,
  };
}
