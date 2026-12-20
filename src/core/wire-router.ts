import type { BusId, MiniMosbiusConfig, NetlistResult } from './types';
import { BRIDGE_IDS } from '../hardware/hardware-map';
import { getBusLineHex, getRowFromBus } from '../components/symbols/busColors';

export interface PinAnchor {
  id: string; // e.g. "ota_5t.right.drain" or "bus:1A"
  node: string; // netlist node name
  x: number;
  y: number;
  dir: 'left' | 'right' | 'top' | 'bottom';
  bus: BusId | null;
  colIndex: number;
}

export interface RoutedWire {
  netId: string;
  label: string;
  row: number;
  bridged: boolean;
  color: string;
  strokeWidth: number;
  pathD: string;
  segments: Array<{ x1: number; y1: number; x2: number; y2: number }>;
  junctions: Array<{ x: number; y: number }>;
}

export interface WireCrossing {
  x: number;
  y: number;
  netA: string;
  netB: string;
}

export interface WireRouteResult {
  wires: RoutedWire[];
  crossings: WireCrossing[];
}

/**
 * Deterministic orthogonal Manhattan channel router connecting PinAnchors
 * that share a netlist connected component.
 */
export function routeSignalWires(
  anchors: PinAnchor[],
  cfg: MiniMosbiusConfig,
  netlist: NetlistResult,
  baseTrackY = 390,
): WireRouteResult {
  // Group anchors by netId (ignoring unconnected single-anchor nets)
  const byNet = new Map<string, PinAnchor[]>();
  for (const a of anchors) {
    if (!a.bus) continue;
    const netId = netlist.nodeToNet[a.node];
    if (!netId) continue;
    const list = byNet.get(netId) ?? [];
    list.push(a);
    byNet.set(netId, list);
  }

  const wires: RoutedWire[] = [];
  let trackSlot = 0;

  for (const [netId, group] of byNet.entries()) {
    if (group.length < 2) continue;

    // Sort left-to-right, then top-to-bottom
    const sorted = [...group].sort((a, b) => a.x - b.x || a.y - b.y);
    const firstBus = sorted[0]!.bus!;
    const row = getRowFromBus(firstBus);
    const brId = BRIDGE_IDS[row - 1]!;
    const bridged = cfg.buses.center_bridges[brId].closed;
    const label = netlist.busLabels[firstBus] ?? firstBus;
    const side: 'A' | 'B' | 'CENTER' = bridged ? 'CENTER' : firstBus.endsWith('A') ? 'A' : 'B';
    const color = getBusLineHex(row, side, bridged);
    const strokeWidth = bridged ? 2.8 : 2.2;

    const segments: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const junctions: Array<{ x: number; y: number }> = [];
    const pathParts: string[] = [];

    const addSeg = (x1: number, y1: number, x2: number, y2: number) => {
      if (Math.abs(x1 - x2) < 0.5 && Math.abs(y1 - y2) < 0.5) return;
      segments.push({ x1, y1, x2, y2 });
      pathParts.push(`M ${x1} ${y1} L ${x2} ${y2}`);
    };

    const minCol = Math.min(...sorted.map((a) => a.colIndex));
    const maxCol = Math.max(...sorted.map((a) => a.colIndex));

    if (maxCol - minCol <= 1) {
      // Adjacent columns or same column: clean direct orthogonal routing
      const src = sorted[0]!;
      const targets = sorted.slice(1);
      if (targets.length === 1 && targets[0]!.dir === 'right' && src.dir === 'right') {
        const t = targets[0]!;
        addSeg(src.x, src.y, t.x, src.y);
        addSeg(t.x, src.y, t.x, t.y);
      } else {
        const midX =
          targets.length === 1 && Math.abs(src.y - targets[0]!.y) < 4
            ? (src.x + targets[0]!.x) / 2
            : Math.round((src.x + Math.min(...targets.map((t) => t.x))) / 2);

        addSeg(src.x, src.y, midX, src.y);
        const allYs = [src.y, ...targets.map((t) => t.y)];
        addSeg(midX, Math.min(...allYs), midX, Math.max(...allYs));
        for (const t of targets) {
          addSeg(midX, t.y, t.x, t.y);
        }
        if (targets.length >= 2) {
          junctions.push({ x: midX, y: src.y });
        }
      }
    } else {
      // Non-adjacent columns: route via dedicated horizontal channel track below devices
      const yTrack = baseTrackY + (trackSlot % 5) * 11;
      trackSlot++;

      const xs = sorted.map((a) => a.x);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      addSeg(minX, yTrack, maxX, yTrack);

      for (const a of sorted) {
        addSeg(a.x, a.y, a.x, yTrack);
        if (a.x > minX + 1 && a.x < maxX - 1) {
          junctions.push({ x: a.x, y: yTrack });
        }
      }
    }

    wires.push({
      netId,
      label,
      row,
      bridged,
      color,
      strokeWidth,
      pathD: pathParts.join(' '),
      segments,
      junctions,
    });
  }

  // Detect true orthogonal crossings (horizontal segment from wire A crossing vertical segment from wire B)
  const crossings: WireCrossing[] = [];
  for (let i = 0; i < wires.length; i++) {
    for (let j = i + 1; j < wires.length; j++) {
      const wa = wires[i]!;
      const wb = wires[j]!;
      for (const sa of wa.segments) {
        for (const sb of wb.segments) {
          const aHoriz = Math.abs(sa.y1 - sa.y2) < 0.5;
          const bVert = Math.abs(sb.x1 - sb.x2) < 0.5;
          const aVert = Math.abs(sa.x1 - sa.x2) < 0.5;
          const bHoriz = Math.abs(sb.y1 - sb.y2) < 0.5;

          if (aHoriz && bVert) {
            const x = sb.x1;
            const y = sa.y1;
            const inX = x > Math.min(sa.x1, sa.x2) + 2 && x < Math.max(sa.x1, sa.x2) - 2;
            const inY = y > Math.min(sb.y1, sb.y2) + 2 && y < Math.max(sb.y1, sb.y2) - 2;
            if (inX && inY) crossings.push({ x, y, netA: wa.netId, netB: wb.netId });
          } else if (aVert && bHoriz) {
            const x = sa.x1;
            const y = sb.y1;
            const inX = x > Math.min(sb.x1, sb.x2) + 2 && x < Math.max(sb.x1, sb.x2) - 2;
            const inY = y > Math.min(sa.y1, sa.y2) + 2 && y < Math.max(sa.y1, sa.y2) - 2;
            if (inX && inY) crossings.push({ x, y, netA: wa.netId, netB: wb.netId });
          }
        }
      }
    }
  }

  return { wires, crossings };
}
