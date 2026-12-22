import { BRIDGE_IDS, BUS_A_LIST, BUS_B_LIST, POWER_TIE_DEFS } from '../hardware/hardware-map';
import type {
  BridgeId,
  BusId,
  MiniMosbiusConfig,
  NetNodeInfo,
  NetlistResult,
} from './types';

const ALL_BUSES: readonly BusId[] = [...BUS_A_LIST, ...BUS_B_LIST];

const PAD_BY_BUS: Partial<Record<BusId, string>> = {
  '1A': 'ua[1]',
  '3A': 'ua[2]',
  '5A': 'ua[3]',
  '2B': 'ua[4]',
  '4B': 'ua[5]',
};

export function extractNetlist(cfg: MiniMosbiusConfig): NetlistResult {
  const parent: Record<string, string> = {};
  const adj: Record<string, Array<{ to: string; switchId: string; label: string }>> = {};

  function ensure(node: string) {
    if (!(node in parent)) {
      parent[node] = node;
      adj[node] = [];
    }
  }

  function find(x: string): string {
    ensure(x);
    let r = x;
    while (parent[r] !== r) {
      r = parent[r]!;
    }
    let cur = x;
    while (cur !== r) {
      const nxt = parent[cur]!;
      parent[cur] = r;
      cur = nxt;
    }
    return r;
  }

  function connect(a: string, b: string, switchId: string, label: string) {
    ensure(a);
    ensure(b);
    adj[a]!.push({ to: b, switchId, label });
    adj[b]!.push({ to: a, switchId, label });
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) {
      parent[rb] = ra;
    }
  }

  // Seed fixed rails and all 12 bus segments
  ensure('VAPWR');
  ensure('VGND');
  ensure('IBIAS');
  for (const b of ALL_BUSES) {
    ensure(`bus:${b}`);
  }

  // 1. Center bridges
  for (const br of BRIDGE_IDS) {
    if (cfg.buses.center_bridges[br].closed) {
      const [a, b] = br.split('_') as [BusId, BusId];
      connect(`bus:${a}`, `bus:${b}`, `bridge.${br}`, `Bridge ${a}↔${b}`);
    }
  }

  // 2. Power ties
  for (const pt of POWER_TIE_DEFS) {
    if (cfg.buses.power_ties[pt.id].closed) {
      connect(`bus:${pt.bus}`, pt.rail, `pwr.${pt.id}`, `${pt.bus}↔${pt.rail}`);
    }
  }

  // 3. 5T-OTA
  const ota = cfg.devices.ota_5t;
  ensure('ota_5t.left.gate');
  ensure('ota_5t.right.gate');
  ensure('ota_5t.left.drain');
  ensure('ota_5t.right.drain');
  ensure('ota_5t.mirror_gate');
  ensure('ota_5t.tail.gate');
  connect('ota_5t.tail.gate', 'IBIAS', 'hardwired.ota_tail', 'ua[0] (ibias)');

  for (const b of ota.left.gate) {
    connect('ota_5t.left.gate', `bus:${b}`, `ota.G_L.${b}`, `OTA G_L↔${b}`);
  }
  for (const b of ota.right.gate) {
    connect('ota_5t.right.gate', `bus:${b}`, `ota.G_R.${b}`, `OTA G_R↔${b}`);
  }
  for (const b of ota.left.drain) {
    connect('ota_5t.left.drain', `bus:${b}`, `ota.D_L.${b}`, `OTA D_L↔${b}`);
  }
  for (const b of ota.right.drain) {
    connect('ota_5t.right.drain', `bus:${b}`, `ota.D_R.${b}`, `OTA D_R↔${b}`);
  }
  if (ota.pmos_active_load.left_diode_tie.closed) {
    connect('ota_5t.left.drain', 'ota_5t.mirror_gate', 'ota.left_diode_tie', 'OTA Left Diode Tie');
  }
  if (ota.pmos_active_load.right_diode_tie.closed) {
    connect('ota_5t.right.drain', 'ota_5t.mirror_gate', 'ota.right_diode_tie', 'OTA Right Diode Tie');
  }

  // 4. Standalone MOSFETs
  const fets = cfg.devices.standalone_mosfets;
  const fetEntries = [
    ['pmos_left', fets.pmos_left],
    ['pmos_right', fets.pmos_right],
    ['nmos_left', fets.nmos_left],
    ['nmos_right', fets.nmos_right],
  ] as const;

  for (const [id, fet] of fetEntries) {
    ensure(`${id}.gate`);
    ensure(`${id}.drain`);
    ensure(`${id}.source`);
    for (const b of fet.gate) connect(`${id}.gate`, `bus:${b}`, `${id}.G.${b}`, `${id}.G↔${b}`);
    for (const b of fet.drain) connect(`${id}.drain`, `bus:${b}`, `${id}.D.${b}`, `${id}.D↔${b}`);
    for (const b of fet.source) connect(`${id}.source`, `bus:${b}`, `${id}.S.${b}`, `${id}.S↔${b}`);
    if (fet.vdd_tie?.closed) {
      connect(`${id}.source`, 'VAPWR', `${id}.vdd_tie`, `${id}.S↔VAPWR`);
    }
    if (fet.gnd_tie?.closed) {
      connect(`${id}.source`, 'VGND', `${id}.gnd_tie`, `${id}.S↔VGND`);
    }
  }

  // 5. Differential Pairs
  const dps = cfg.devices.diff_pairs;
  for (const [id, dp] of [
    ['pmos_dp', dps.pmos_dp],
    ['nmos_dp', dps.nmos_dp],
  ] as const) {
    ensure(`${id}.left.gate`);
    ensure(`${id}.right.gate`);
    ensure(`${id}.left.drain`);
    ensure(`${id}.right.drain`);
    ensure(`${id}.itail`);
    ensure(`${id}.tail.gate`);
    connect(`${id}.tail.gate`, 'IBIAS', `hardwired.${id}_tail`, 'ua[0] (ibias)');
    for (const b of dp.left.gate) connect(`${id}.left.gate`, `bus:${b}`, `${id}.G_L.${b}`, `${id}.G_L↔${b}`);
    for (const b of dp.right.gate) connect(`${id}.right.gate`, `bus:${b}`, `${id}.G_R.${b}`, `${id}.G_R↔${b}`);
    for (const b of dp.left.drain) connect(`${id}.left.drain`, `bus:${b}`, `${id}.D_L.${b}`, `${id}.D_L↔${b}`);
    for (const b of dp.right.drain) connect(`${id}.right.drain`, `bus:${b}`, `${id}.D_R.${b}`, `${id}.D_R↔${b}`);
    if (dp.rail_bypass.closed) {
      const rail = dp.type === 'pmos_diff_pair' ? 'VAPWR' : 'VGND';
      connect(`${id}.itail`, rail, `${id}.rail_bypass`, `${id}.itail↔${rail}`);
    }
  }

  // 6. Current Sources
  const mirs = cfg.devices.current_sources;
  for (const [id, mir] of [
    ['mirp_a', mirs.mirp_a],
    ['mirp_b', mirs.mirp_b],
    ['mirn_a', mirs.mirn_a],
    ['mirn_b', mirs.mirn_b],
  ] as const) {
    ensure(`${id}.output`);
    for (const b of mir.output) {
      connect(`${id}.output`, `bus:${b}`, `${id}.out.${b}`, `${id}.out↔${b}`);
    }
  }

  // Build net summaries
  const nodeToNet: Record<string, string> = {};
  const nets: Record<string, NetNodeInfo> = {};

  for (const node of Object.keys(parent)) {
    const root = find(node);
    nodeToNet[node] = root;
    if (!nets[root]) {
      nets[root] = {
        netId: root,
        canonicalLabel: root,
        buses: [],
        mergedRows: [],
        pads: [],
        hasVapwr: false,
        hasVgnd: false,
        hasIbias: false,
        terminals: [],
      };
    }
    const info = nets[root]!;
    if (node === 'VAPWR') info.hasVapwr = true;
    else if (node === 'VGND') info.hasVgnd = true;
    else if (node === 'IBIAS') info.hasIbias = true;
    else if (node.startsWith('bus:')) {
      const b = node.slice(4) as BusId;
      info.buses.push(b);
      const pad = PAD_BY_BUS[b];
      if (pad) info.pads.push(pad);
    } else {
      info.terminals.push(node);
    }
  }

  // Compute canonical labels and merged rows (e.g. 2A + 2B => 2AB)
  const busLabels: Record<BusId, string> = {} as Record<BusId, string>;
  for (let row = 1; row <= 6; row++) {
    const bA = `${row}A` as BusId;
    const bB = `${row}B` as BusId;
    const bridgeId = `${row}A_${row}B` as BridgeId;
    const bridged = cfg.buses.center_bridges[bridgeId].closed;
    busLabels[bA] = bridged ? `${row}AB` : bA;
    busLabels[bB] = bridged ? `${row}AB` : bB;
  }

  for (const info of Object.values(nets)) {
    info.buses.sort();
    for (let row = 1; row <= 6; row++) {
      if (info.buses.includes(`${row}A` as BusId) && info.buses.includes(`${row}B` as BusId)) {
        info.mergedRows.push(row);
      }
    }
    if (info.hasVapwr && info.hasVgnd) {
      info.canonicalLabel = 'VAPWR ⚡ VGND';
    } else if (info.hasVapwr) {
      info.canonicalLabel = 'VAPWR';
    } else if (info.hasVgnd) {
      info.canonicalLabel = 'VGND';
    } else if (info.hasIbias) {
      info.canonicalLabel = 'ua[0] (ibias)';
    } else if (info.mergedRows.length > 0) {
      info.canonicalLabel = info.mergedRows.map((r) => `${r}AB`).join('+');
    } else if (info.buses.length > 0) {
      info.canonicalLabel = info.buses.join('+');
    }
  }

  function shortestRonHops(nodeA: string, nodeB: string): { hops: number; pathSwitches: string[] } | null {
    if (!(nodeA in parent) || !(nodeB in parent)) return null;
    if (find(nodeA) !== find(nodeB)) return null;
    if (nodeA === nodeB) return { hops: 0, pathSwitches: [] };

    const visited = new Set<string>([nodeA]);
    const queue: Array<{ node: string; switches: string[] }> = [{ node: nodeA, switches: [] }];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const edge of adj[cur.node] ?? []) {
        if (visited.has(edge.to)) continue;
        // hardwired connection counts as 0 R_on hops
        const nextSwitches = edge.switchId.startsWith('hardwired.')
          ? cur.switches
          : [...cur.switches, edge.switchId];
        if (edge.to === nodeB) {
          return { hops: nextSwitches.length, pathSwitches: nextSwitches };
        }
        visited.add(edge.to);
        queue.push({ node: edge.to, switches: nextSwitches });
      }
    }
    return null;
  }

  return {
    parent,
    nets,
    nodeToNet,
    busLabels,
    adj,
    shortestRonHops,
  };
}
