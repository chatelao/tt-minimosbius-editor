import type { MiniMosbiusConfig, NetlistResult } from './types';

export interface StageBlock {
  id: string;
  label: string;
  nets: string[];
  ioBias: number; // -1 = input/left preferred, 0 = neutral, +1 = output/right preferred
}

export interface AutoOrderResult {
  order: string[];
  tension: number;
  crossings: number;
  score: number;
  elapsedMs: number;
}

export function getActiveStageBlocks(cfg: MiniMosbiusConfig, netlist: NetlistResult): StageBlock[] {
  const blocks: StageBlock[] = [];
  const placed = cfg.studio_ui.placed_devices;

  const netOf = (node: string): string | null => {
    const netId = netlist.nodeToNet[node];
    if (!netId) return null;
    const info = netlist.nets[netId];
    if (!info || (info.buses.length === 0 && !info.hasVapwr && !info.hasVgnd && !info.hasIbias)) {
      return null;
    }
    return netId;
  };

  // Off-chip RC block
  if (cfg.offchip_breadboard.components.length > 0) {
    const rcNets = new Set<string>();
    const ua1Net = netOf('bus:1A');
    const ua2Net = netOf('bus:3A');
    const ua5Net = netOf('bus:4B');
    if (ua1Net) rcNets.add(ua1Net);
    if (ua2Net) rcNets.add(ua2Net);
    if (ua5Net) rcNets.add(ua5Net);
    blocks.push({ id: 'offchip_rc', label: 'Off-Chip RC & Pads', nets: [...rcNets], ioBias: -1 });
  }

  // 5T-OTA
  const ota = cfg.devices.ota_5t;
  const otaUsed =
    placed.ota_5t ||
    ota.left.gate.length > 0 ||
    ota.right.gate.length > 0 ||
    ota.left.drain.length > 0 ||
    ota.right.drain.length > 0;
  if (otaUsed) {
    const nets = new Set<string>();
    for (const n of ['ota_5t.left.gate', 'ota_5t.right.gate', 'ota_5t.left.drain', 'ota_5t.right.drain']) {
      const id = netOf(n);
      if (id) nets.add(id);
    }
    blocks.push({ id: 'ota_5t', label: '5T-OTA Comparator', nets: [...nets], ioBias: 0 });
  }

  // Current sources (programmable mirrors) — placed before standalone FETs so
  // left-side sources (mirp_a, mirn_a) naturally sit left of NMOS stages.
  const mirDefs: ReadonlyArray<{
    id: 'mirp_a' | 'mirp_b' | 'mirn_a' | 'mirn_b';
    label: string;
    ioBias: number;
  }> = [
    { id: 'mirp_a', label: 'I_SRC P (L)', ioBias: -1 },
    { id: 'mirn_a', label: 'I_SRC N (L)', ioBias: -1 },
    { id: 'mirp_b', label: 'I_SRC P (R)', ioBias: 1 },
    { id: 'mirn_b', label: 'I_SRC N (R)', ioBias: 1 },
  ];
  for (const def of mirDefs) {
    const mir = cfg.devices.current_sources[def.id];
    if (placed[def.id] || mir.output.length > 0) {
      const id = netOf(`${def.id}.output`);
      blocks.push({
        id: def.id,
        label: def.label,
        nets: id ? [id] : [],
        ioBias: def.ioBias,
      });
    }
  }

  // Check if pmos_left + nmos_left form a composite CMOS inverter
  const pl = cfg.devices.standalone_mosfets.pmos_left;
  const nl = cfg.devices.standalone_mosfets.nmos_left;
  const plUsed =
    placed.pmos_left ||
    pl.gate.length > 0 ||
    pl.drain.length > 0 ||
    pl.source.length > 0 ||
    Boolean(pl.vdd_tie?.closed);
  const nlUsed =
    placed.nmos_left ||
    nl.gate.length > 0 ||
    nl.drain.length > 0 ||
    nl.source.length > 0 ||
    Boolean(nl.gnd_tie?.closed);

  const hasExplicitSourceBus = pl.source.length > 0 || nl.source.length > 0;
  const shareGateOrDrain =
    plUsed &&
    nlUsed &&
    !hasExplicitSourceBus &&
    (pl.gate.some((b) => nl.gate.includes(b)) || pl.drain.some((b) => nl.drain.includes(b)));

  if (shareGateOrDrain) {
    const nets = new Set<string>();
    for (const n of ['pmos_left.gate', 'pmos_left.drain', 'nmos_left.gate', 'nmos_left.drain']) {
      const id = netOf(n);
      if (id) nets.add(id);
    }
    blocks.push({ id: 'cmos_inverter', label: 'CMOS Inverter (L)', nets: [...nets], ioBias: 0 });
  } else {
    if (plUsed) {
      const nets = new Set<string>();
      for (const n of ['pmos_left.gate', 'pmos_left.drain', 'pmos_left.source']) {
        const id = netOf(n);
        if (id) nets.add(id);
      }
      blocks.push({ id: 'pmos_left', label: 'PMOS Left', nets: [...nets], ioBias: 0 });
    }
    if (nlUsed) {
      const nets = new Set<string>();
      for (const n of ['nmos_left.gate', 'nmos_left.drain', 'nmos_left.source']) {
        const id = netOf(n);
        if (id) nets.add(id);
      }
      blocks.push({ id: 'nmos_left', label: 'NMOS Left', nets: [...nets], ioBias: 0 });
    }
  }

  // Right-side standalone FETs
  const pr = cfg.devices.standalone_mosfets.pmos_right;
  const nr = cfg.devices.standalone_mosfets.nmos_right;
  if (
    placed.pmos_right ||
    pr.gate.length > 0 ||
    pr.drain.length > 0 ||
    pr.source.length > 0 ||
    Boolean(pr.vdd_tie?.closed)
  ) {
    const nets = new Set<string>();
    for (const n of ['pmos_right.gate', 'pmos_right.drain', 'pmos_right.source']) {
      const id = netOf(n);
      if (id) nets.add(id);
    }
    blocks.push({ id: 'pmos_right', label: 'PMOS Right', nets: [...nets], ioBias: 1 });
  }
  if (
    placed.nmos_right ||
    nr.gate.length > 0 ||
    nr.drain.length > 0 ||
    nr.source.length > 0 ||
    Boolean(nr.gnd_tie?.closed)
  ) {
    const nets = new Set<string>();
    for (const n of ['nmos_right.gate', 'nmos_right.drain', 'nmos_right.source']) {
      const id = netOf(n);
      if (id) nets.add(id);
    }
    const isDischarge = nr.drain.includes('4B') && nr.gnd_tie?.closed;
    blocks.push({
      id: isDischarge ? 'discharge_nmos' : 'nmos_right',
      label: isDischarge ? 'Open-Drain Discharge' : 'NMOS Right',
      nets: [...nets],
      ioBias: 1,
    });
  }

  // Diff pairs
  for (const dpId of ['pmos_dp', 'nmos_dp'] as const) {
    const dp = cfg.devices.diff_pairs[dpId];
    if (placed[dpId] || dp.left.gate.length > 0 || dp.right.gate.length > 0 || dp.left.drain.length > 0 || dp.right.drain.length > 0) {
      const nets = new Set<string>();
      for (const n of [`${dpId}.left.gate`, `${dpId}.right.gate`, `${dpId}.left.drain`, `${dpId}.right.drain`]) {
        const id = netOf(n);
        if (id) nets.add(id);
      }
      blocks.push({ id: dpId, label: dpId === 'pmos_dp' ? 'PMOS Diff Pair' : 'NMOS Diff Pair', nets: [...nets], ioBias: 0 });
    }
  }

  return blocks.slice(0, 9);
}

export function evaluateOrder(
  blocks: StageBlock[],
  orderIds: string[],
  lambda = 4.0,
  epsilon = 0.01,
): { tension: number; crossings: number; score: number } {
  const posById: Record<string, number> = {};
  orderIds.forEach((id, idx) => {
    posById[id] = idx;
  });

  // Pairwise spring tension
  let tension = 0;
  for (let i = 0; i < blocks.length; i++) {
    for (let j = i + 1; j < blocks.length; j++) {
      const a = blocks[i]!;
      const b = blocks[j]!;
      const shared = a.nets.filter((n) => b.nets.includes(n)).length;
      if (shared > 0) {
        const dx = (posById[a.id] ?? 0) - (posById[b.id] ?? 0);
        tension += shared * dx * dx;
      }
    }
  }

  // Net intervals [minX, maxX] on distinct track rows -> count crossings
  const netIntervals: Array<{ minX: number; maxX: number; net: string }> = [];
  const allNets = new Set<string>();
  for (const b of blocks) {
    for (const n of b.nets) allNets.add(n);
  }
  for (const net of allNets) {
    const xs = blocks.filter((b) => b.nets.includes(net)).map((b) => posById[b.id] ?? 0);
    if (xs.length >= 2) {
      netIntervals.push({ minX: Math.min(...xs), maxX: Math.max(...xs), net });
    }
  }

  // Two horizontal spans on different tracks cross when their intervals overlap partially
  // or when an intermediate block has a vertical drop crossing an active span
  let crossings = 0;
  for (let i = 0; i < netIntervals.length; i++) {
    for (let j = i + 1; j < netIntervals.length; j++) {
      const a = netIntervals[i]!;
      const b = netIntervals[j]!;
      const overlaps =
        (a.minX < b.minX && b.minX < a.maxX && a.maxX < b.maxX) ||
        (b.minX < a.minX && a.minX < b.maxX && b.maxX < a.maxX);
      if (overlaps) crossings++;
    }
  }

  // I/O bias (favors input blocks on left, output blocks on right)
  let ioBias = 0;
  const mid = (blocks.length - 1) / 2;
  for (const b of blocks) {
    const x = posById[b.id] ?? 0;
    ioBias += b.ioBias * (mid - x);
  }

  const score = tension + lambda * crossings + epsilon * ioBias;
  return { tension, crossings, score };
}

/**
 * Exact branch-and-bound solver for N <= 9 blocks.
 * Guarantees global minimum of J(pi) = sum w_uv (x_u - x_v)^2 + lambda*crossings + eps*ioBias.
 */
export function solveMinimalTensionOrder(
  blocks: StageBlock[],
  lambda = 4.0,
  epsilon = 0.01,
): AutoOrderResult {
  const t0 = performance.now();
  const n = blocks.length;
  if (n <= 1) {
    const order = blocks.map((b) => b.id);
    return { order, tension: 0, crossings: 0, score: 0, elapsedMs: performance.now() - t0 };
  }

  // Precompute pairwise weights
  const w: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const shared = blocks[i]!.nets.filter((net) => blocks[j]!.nets.includes(net)).length;
      w[i]![j] = shared;
      w[j]![i] = shared;
    }
  }

  const mid = (n - 1) / 2;
  let bestScore = Infinity;
  let bestTension = 0;
  let bestCrossings = 0;
  let bestOrderIdx: number[] = blocks.map((_, i) => i);

  const used = new Array<boolean>(n).fill(false);
  const current = new Array<number>(n);

  function dfs(pos: number, partialTension: number, partialBias: number) {
    // Optimistic lower bound: partialTension + minimum possible remaining bias
    if (partialTension + epsilon * (partialBias - n * n) > bestScore) {
      return;
    }

    if (pos === n) {
      const orderIds = current.map((idx) => blocks[idx]!.id);
      const ev = evaluateOrder(blocks, orderIds, lambda, epsilon);
      if (ev.score < bestScore - 1e-9) {
        bestScore = ev.score;
        bestTension = ev.tension;
        bestCrossings = ev.crossings;
        bestOrderIdx = [...current];
      }
      return;
    }

    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      let deltaTension = 0;
      for (let p = 0; p < pos; p++) {
        const prev = current[p]!;
        const weight = w[i]![prev]!;
        if (weight > 0) {
          const dx = pos - p;
          deltaTension += weight * dx * dx;
        }
      }
      const nextTension = partialTension + deltaTension;
      if (nextTension - 1.0 > bestScore) continue;

      used[i] = true;
      current[pos] = i;
      const nextBias = partialBias + blocks[i]!.ioBias * (mid - pos);
      dfs(pos + 1, nextTension, nextBias);
      used[i] = false;
    }
  }

  dfs(0, 0, 0);

  return {
    order: bestOrderIdx.map((idx) => blocks[idx]!.id),
    tension: bestTension,
    crossings: bestCrossings,
    score: bestScore,
    elapsedMs: performance.now() - t0,
  };
}
