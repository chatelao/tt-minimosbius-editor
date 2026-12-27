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

export interface BoxObstacle {
  colIndex: number;
  x1?: number;
  x2?: number;
  y1: number;
  y2: number;
}

export interface RouteBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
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
  obstacles: BoxObstacle[] = [],
  extraVerticals: Array<{ x: number; y1: number; y2: number }> = [],
  bounds?: RouteBounds,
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
  let topTrackSlot = 0;

  // Order nets so shorter horizontal spans claim inner tracks and longer spans claim outer tracks,
  // avoiding unnecessary crossings between nested lower-channel routes.
  const orderedNetEntries = [...byNet.entries()].sort(([, a], [, b]) => {
    const spanA = Math.max(...a.map((p) => p.x)) - Math.min(...a.map((p) => p.x));
    const spanB = Math.max(...b.map((p) => p.x)) - Math.min(...b.map((p) => p.x));
    return spanA - spanB;
  });

  // River-route same-column right/left pins exiting into non-adjacent tracks:
  // stagger lead-out X bottom-to-top (lowest/closest-to-bottom-rail pin stays innermost)
  // so their vertical drops and horizontal exits never cross or trigger awkward separation jogs.
  const leadXOverride = new Map<string, number>();
  const rightByCol = new Map<number, PinAnchor[]>();
  const leftByCol = new Map<number, PinAnchor[]>();
  for (const [, group] of orderedNetEntries) {
    if (group.length < 2) continue;
    const minCol = Math.min(...group.map((a) => a.colIndex));
    const maxCol = Math.max(...group.map((a) => a.colIndex));
    if (maxCol - minCol <= 1) continue;
    const hasTop = group.some((a) => a.dir === 'top');
    const hasBot = group.some((a) => a.dir === 'bottom');
    if (hasTop && !hasBot) continue; // upper-channel net
    for (const a of group) {
      if (a.dir === 'right') {
        const list = rightByCol.get(a.colIndex) ?? [];
        if (!list.some((x) => x.id === a.id)) list.push(a);
        rightByCol.set(a.colIndex, list);
      } else if (a.dir === 'left') {
        const list = leftByCol.get(a.colIndex) ?? [];
        if (!list.some((x) => x.id === a.id)) list.push(a);
        leftByCol.set(a.colIndex, list);
      }
    }
  }
  const RIVER_STEP = 8;
  for (const [, list] of rightByCol) {
    if (list.length < 2) continue;
    const sortedBottomUp = [...list].sort((a, b) => b.y - a.y);
    const maxPinX = Math.max(...sortedBottomUp.map((a) => a.x));
    const room = bounds ? Math.max(0, bounds.maxX - maxPinX) : Infinity;
    const effStep = Number.isFinite(room) && room < 10 + (sortedBottomUp.length - 1) * RIVER_STEP
      ? Math.max(0, Math.floor((room - 4) / Math.max(1, sortedBottomUp.length - 1)))
      : RIVER_STEP;
    const baseOff = Number.isFinite(room) && room < 10 + (sortedBottomUp.length - 1) * effStep
      ? Math.max(2, room - (sortedBottomUp.length - 1) * effStep)
      : 10;
    sortedBottomUp.forEach((a, idx) => {
      const raw = a.x + baseOff + idx * effStep;
      leadXOverride.set(a.id, bounds ? Math.min(bounds.maxX, raw) : raw);
    });
  }
  for (const [, list] of leftByCol) {
    if (list.length < 2) continue;
    const sortedBottomUp = [...list].sort((a, b) => b.y - a.y);
    const minPinX = Math.min(...sortedBottomUp.map((a) => a.x));
    const room = bounds ? Math.max(0, minPinX - bounds.minX) : Infinity;
    const effStep = Number.isFinite(room) && room < 10 + (sortedBottomUp.length - 1) * RIVER_STEP
      ? Math.max(0, Math.floor((room - 4) / Math.max(1, sortedBottomUp.length - 1)))
      : RIVER_STEP;
    const baseOff = Number.isFinite(room) && room < 10 + (sortedBottomUp.length - 1) * effStep
      ? Math.max(2, room - (sortedBottomUp.length - 1) * effStep)
      : 10;
    sortedBottomUp.forEach((a, idx) => {
      const raw = a.x - baseOff - idx * effStep;
      leadXOverride.set(a.id, bounds ? Math.max(bounds.minX, raw) : raw);
    });
  }

  for (const [netId, group] of orderedNetEntries) {
    // Deduplicate co-located anchors (e.g. shared CMOS inverter drain node)
    const unique: PinAnchor[] = [];
    for (const a of group) {
      if (!unique.some((u) => Math.abs(u.x - a.x) < 1 && Math.abs(u.y - a.y) < 1)) {
        unique.push(a);
      }
    }
    if (unique.length < 2) continue;

    // Sort left-to-right, then top-to-bottom
    const sorted = [...unique].sort((a, b) => a.x - b.x || a.y - b.y);
    const firstBus = sorted[0]!.bus!;
    const row = getRowFromBus(firstBus);
    const brId = BRIDGE_IDS[row - 1]!;
    const bridged = cfg.buses.center_bridges[brId].closed;
    const label = netlist.busLabels[firstBus] ?? firstBus;
    const side: 'A' | 'B' | 'CENTER' = bridged ? 'CENTER' : firstBus.endsWith('A') ? 'A' : 'B';
    const color = getBusLineHex(row, side, bridged);
    const strokeWidth = bridged ? 2.6 : 2.1;

    const segments: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const junctions: Array<{ x: number; y: number }> = [];

    const addSeg = (x1: number, y1: number, x2: number, y2: number) => {
      if (Math.abs(x1 - x2) < 0.5 && Math.abs(y1 - y2) < 0.5) return;
      segments.push({ x1, y1, x2, y2 });
    };

    const minCol = Math.min(...sorted.map((a) => a.colIndex));
    const maxCol = Math.max(...sorted.map((a) => a.colIndex));

    if (maxCol - minCol <= 1) {
      // Adjacent columns or same column: clean direct orthogonal routing
      const src = sorted[0]!;
      const targets = sorted.slice(1);
      const rightTargets = targets.filter((t) => t.x > src.x + 1);
      const sameXTargets = targets.filter((t) => Math.abs(t.x - src.x) <= 1);
      const vertPins = sorted.filter((a) => a.dir === 'top' || a.dir === 'bottom');
      const horizPins = sorted.filter((a) => a.dir === 'left' || a.dir === 'right');

      // When a top/bottom port (e.g. standalone FET drain) connects to a horizontal port on the same
      // module (diode-connected FET), give clear breathing room outside the box and route the vertical
      // trunk in the external gap between boxes rather than inside the box.
      if (vertPins.length > 0 && horizPins.length > 0) {
        const VERT_PAD = 14;
        const EXT_OFFSET = 14;
        const leftHoriz = horizPins.filter((h) => h.dir === 'right');
        const rightHoriz = horizPins.filter((h) => h.dir === 'left');

        let trunkX: number;
        if (leftHoriz.length > 0 && rightHoriz.length > 0) {
          const maxLeftX = Math.max(...leftHoriz.map((h) => h.x));
          const minRightX = Math.min(...rightHoriz.map((h) => h.x));
          trunkX = Math.round((maxLeftX + minRightX) / 2);
        } else if (leftHoriz.length > 0) {
          trunkX = Math.max(...leftHoriz.map((h) => h.x)) + EXT_OFFSET;
        } else {
          trunkX = Math.min(...rightHoriz.map((h) => h.x)) - EXT_OFFSET;
        }

        const trunkYs: number[] = [];
        for (const v of vertPins) {
          const stubY = v.dir === 'bottom' ? v.y + VERT_PAD : v.y - VERT_PAD;
          addSeg(v.x, v.y, v.x, stubY);
          addSeg(v.x, stubY, trunkX, stubY);
          trunkYs.push(stubY);
        }
        for (const h of horizPins) {
          addSeg(h.x, h.y, trunkX, h.y);
          trunkYs.push(h.y);
        }

        const minY = Math.min(...trunkYs);
        const maxY = Math.max(...trunkYs);
        addSeg(trunkX, minY, trunkX, maxY);

        // Place junction dots at any 3+-way T-junctions on the external trunk (including top/bottom ends)
        const seenY = new Set<number>();
        for (const ty of trunkYs) {
          const ry = Math.round(ty);
          if (seenY.has(ry)) continue;
          seenY.add(ry);
          const hasLeft =
            vertPins.some((v) => Math.abs((v.dir === 'bottom' ? v.y + VERT_PAD : v.y - VERT_PAD) - ty) < 1 && v.x < trunkX - 1) ||
            horizPins.some((h) => Math.abs(h.y - ty) < 1 && h.x < trunkX - 1);
          const hasRight =
            vertPins.some((v) => Math.abs((v.dir === 'bottom' ? v.y + VERT_PAD : v.y - VERT_PAD) - ty) < 1 && v.x > trunkX + 1) ||
            horizPins.some((h) => Math.abs(h.y - ty) < 1 && h.x > trunkX + 1);
          const hasUp = minY < ty - 1;
          const hasDown = maxY > ty + 1;
          const degree = (hasLeft ? 1 : 0) + (hasRight ? 1 : 0) + (hasUp ? 1 : 0) + (hasDown ? 1 : 0);
          if (degree >= 3) {
            junctions.push({ x: trunkX, y: ty });
          }
        }
      } else if (vertPins.length >= 2 && horizPins.length === 0) {
        // Vertical-to-vertical pins (e.g. NMOS top drain <-> PMOS bottom drain):
        // route with a single straight horizontal line at the vertical midpoint
        const ys = vertPins.map((v) => v.y);
        const midY = Math.round((Math.min(...ys) + Math.max(...ys)) / 2);
        const xs = vertPins.map((v) => v.x);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        addSeg(minX, midY, maxX, midY);
        for (const v of vertPins) {
          addSeg(v.x, v.y, v.x, midY);
          if (v.x > minX + 1 && v.x < maxX - 1) {
            junctions.push({ x: v.x, y: midY });
          }
        }
      } else if (rightTargets.length === 0) {
        // Vertical same-column net
        const allYs = [src.y, ...sameXTargets.map((t) => t.y)];
        addSeg(src.x, Math.min(...allYs), src.x, Math.max(...allYs));
      } else if (
        rightTargets.length === 1 &&
        sameXTargets.length === 0 &&
        src.dir === 'right' &&
        rightTargets[0]!.dir === 'right'
      ) {
        // Target port exits on the far (right) side of its module box — route cleanly below the box
        // and turn up outside the pill instead of cutting through the middle of the module.
        const t = rightTargets[0]!;
        const PIN_CLEARANCE = 16;
        const lx = src.x + PIN_CLEARANCE;
        const rx = t.x + PIN_CLEARANCE;
        const LOWER_SLOTS = 4;
        const LOWER_STRIDE = 9;
        const rawY = baseTrackY + (trackSlot % LOWER_SLOTS) * LOWER_STRIDE;
        const yTrack = bounds ? Math.min(rawY, bounds.maxY) : rawY;
        trackSlot++;
        addSeg(src.x, src.y, lx, src.y);
        addSeg(lx, src.y, lx, yTrack);
        addSeg(lx, yTrack, rx, yTrack);
        addSeg(rx, yTrack, rx, t.y);
        addSeg(rx, t.y, t.x, t.y);
      } else if (
        rightTargets.length === 1 &&
        sameXTargets.length === 0 &&
        src.dir === 'left' &&
        rightTargets[0]!.dir === 'left'
      ) {
        // Source port exits on the far (left) side of its module box — route cleanly above (or below)
        // the module box instead of cutting straight across its transistors and crossing the right-side drain.
        const t = rightTargets[0]!;
        const PIN_CLEARANCE = 16;
        const lx = bounds ? Math.max(bounds.minX, src.x - PIN_CLEARANCE) : src.x - PIN_CLEARANCE;
        const rx = t.x - PIN_CLEARANCE;
        const useTop = Math.min(src.y, t.y) <= 240;
        const yTrack = useTop
          ? 76 - (topTrackSlot++ % 2) * 10
          : bounds
            ? Math.min(baseTrackY + (trackSlot++ % 4) * 9, bounds.maxY)
            : baseTrackY + (trackSlot++ % 4) * 9;
        addSeg(src.x, src.y, lx, src.y);
        addSeg(lx, src.y, lx, yTrack);
        addSeg(lx, yTrack, rx, yTrack);
        addSeg(rx, yTrack, rx, t.y);
        addSeg(rx, t.y, t.x, t.y);
      } else if (rightTargets.length === 1 && sameXTargets.length === 0 && Math.abs(src.y - rightTargets[0]!.y) < 2) {
        // Straight horizontal connection
        addSeg(src.x, src.y, rightTargets[0]!.x, rightTargets[0]!.y);
      } else {
        // Place the vertical trunk cleanly in the middle of the gap between src and the nearest right-side target
        const trunkX = Math.round((src.x + Math.min(...rightTargets.map((t) => t.x))) / 2);

        if (sameXTargets.length > 0) {
          const leftYs = [src.y, ...sameXTargets.map((t) => t.y)];
          const leftMinY = Math.min(...leftYs);
          const leftMaxY = Math.max(...leftYs);
          // Connect same-column anchors together first with a small stub to trunkX
          addSeg(src.x, leftMinY, src.x, leftMaxY);
          const branchY = src.y;
          addSeg(src.x, branchY, trunkX, branchY);
          junctions.push({ x: src.x, y: branchY });
          const rightYs = [branchY, ...rightTargets.map((t) => t.y)];
          addSeg(trunkX, Math.min(...rightYs), trunkX, Math.max(...rightYs));
          for (const t of rightTargets) {
            addSeg(trunkX, t.y, t.x, t.y);
          }
          if (rightTargets.length >= 2) {
            junctions.push({ x: trunkX, y: branchY });
          }
        } else {
          addSeg(src.x, src.y, trunkX, src.y);
          const allYs = [src.y, ...rightTargets.map((t) => t.y)];
          addSeg(trunkX, Math.min(...allYs), trunkX, Math.max(...allYs));
          for (const t of rightTargets) {
            addSeg(trunkX, t.y, t.x, t.y);
          }
          if (rightTargets.length >= 2) {
            junctions.push({ x: trunkX, y: src.y });
          }
        }
      }
    } else {
      // Non-adjacent columns: route via dedicated horizontal channel track,
      // keeping a clean minimal lead-out clearance from every pin/dropdown before turning up or down.
      // Closeby vertical drops of the SAME net are unified into a single shared trunk.
      const PIN_CLEARANCE = 16;
      const CLUSTER_DIST = 36;
      const hasTopPin = sorted.some((a) => a.dir === 'top');
      const hasBottomPin = sorted.some((a) => a.dir === 'bottom');
      const useTopTrack = hasTopPin && !hasBottomPin;

      const hitsIntermediateBox = (y: number): boolean =>
        obstacles.some(
          (obs) =>
            obs.colIndex > minCol &&
            obs.colIndex < maxCol &&
            y >= obs.y1 - 4 &&
            y <= obs.y2 + 4,
        );

      let yTrack: number;
      const bottomPins = sorted.filter((a) => a.dir === 'bottom');
      const topPins = sorted.filter((a) => a.dir === 'top');
      const maxBottomY = bottomPins.length > 0 ? Math.max(...bottomPins.map((a) => a.y)) : -Infinity;
      const minTopY = topPins.length > 0 ? Math.min(...topPins.map((a) => a.y)) : Infinity;
      const midBandY =
        hasTopPin && hasBottomPin && maxBottomY < minTopY
          ? Math.round((maxBottomY + minTopY) / 2)
          : null;

      if (midBandY !== null && !hitsIntermediateBox(midBandY)) {
        // Opposing bottom-of-upper-FET -> top-of-lower-FET net (source follower / cascode):
        // route cleanly across the open horizontal corridor between both device rows.
        yTrack = midBandY;
      } else if (useTopTrack) {
        const horizYs = sorted.filter((a) => a.dir === 'left' || a.dir === 'right').map((a) => a.y);
        const minHorizY = horizYs.length > 0 ? Math.min(...horizYs) : Infinity;
        const preferredY =
          minHorizY < minTopY - 20
            ? Math.max(82, minHorizY - (topTrackSlot % 4) * 14)
            : Math.max(82, minTopY - 36 - (topTrackSlot % 4) * 14);
        if (hitsIntermediateBox(preferredY)) {
          // Clear tall intermediate boxes (e.g. Diff Pairs / 5T-OTA spanning y=96..380) via top highway
          yTrack = 76 - (topTrackSlot % 2) * 10;
        } else {
          yTrack = preferredY;
        }
        topTrackSlot++;
      } else {
        const LOWER_SLOTS = 4;
        const LOWER_STRIDE = 9;
        const rawY = baseTrackY + (trackSlot % LOWER_SLOTS) * LOWER_STRIDE;
        yTrack = bounds ? Math.min(rawY, bounds.maxY) : rawY;
        trackSlot++;
      }

      const rawLeads = sorted.map((a) => {
        const override = leadXOverride.get(a.id);
        if (override !== undefined) return { a, lx: override };
        if (a.dir === 'right') return { a, lx: a.x + PIN_CLEARANCE };
        if (a.dir === 'left') return { a, lx: a.x - PIN_CLEARANCE };
        return { a, lx: a.x };
      });

      // Cluster raw lead X values that are close together so same-signal lines share one vertical trunk
      const byX = [...rawLeads].sort((p, q) => p.lx - q.lx);
      const clusters: Array<typeof rawLeads> = [];
      for (const lp of byX) {
        const last = clusters[clusters.length - 1];
        if (last && lp.lx - last[last.length - 1]!.lx <= CLUSTER_DIST) {
          last.push(lp);
        } else {
          clusters.push([lp]);
        }
      }

      const trunks = clusters.map((cluster) => {
        const tx = Math.round(cluster.reduce((sum, lp) => sum + lp.lx, 0) / cluster.length);
        return { tx, members: cluster };
      });

      const xs = trunks.map((t) => t.tx);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      addSeg(minX, yTrack, maxX, yTrack);

      for (const { tx, members } of trunks) {
        const ys = [...members.map((m) => m.a.y), yTrack];
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        addSeg(tx, minY, tx, maxY);

        for (const { a } of members) {
          if (Math.abs(tx - a.x) > 0.5) {
            addSeg(a.x, a.y, tx, a.y);
          }
        }

        // Place junction dots where 3+ segments meet on the unified trunk
        const seenY = new Set<number>();
        for (const ty of members.map((m) => m.a.y)) {
          const ry = Math.round(ty);
          if (seenY.has(ry)) continue;
          seenY.add(ry);
          const hasLeft = members.some((m) => Math.abs(m.a.y - ty) < 1 && m.a.x < tx - 1);
          const hasRight = members.some((m) => Math.abs(m.a.y - ty) < 1 && m.a.x > tx + 1);
          const hasUp = minY < ty - 1;
          const hasDown = maxY > ty + 1;
          const degree = (hasLeft ? 1 : 0) + (hasRight ? 1 : 0) + (hasUp ? 1 : 0) + (hasDown ? 1 : 0);
          if (degree >= 3) {
            junctions.push({ x: tx, y: ty });
          }
        }

        if (tx > minX + 1 && tx < maxX - 1) {
          junctions.push({ x: tx, y: yTrack });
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
      pathD: '',
      segments,
      junctions,
    });
  }

  // Separate any collinear or overly close parallel horizontal/vertical segments between different nets
  // so two unconnected wires always maintain clear visual distance.
  const SEP_TOL = 7; // treat segments within 7px as too close
  const SEP_STEP = 8; // minimum parallel spacing between separated wires
  const segsOverlap1D = (a1: number, a2: number, b1: number, b2: number): boolean => {
    const loA = Math.min(a1, a2);
    const hiA = Math.max(a1, a2);
    const loB = Math.min(b1, b2);
    const hiB = Math.max(b1, b2);
    return Math.min(hiA, hiB) - Math.max(loA, loB) > 1;
  };
  const midCanvasX = bounds ? (bounds.minX + bounds.maxX) / 2 : Infinity;
  const vertHitsBox = (x: number, y1: number, y2: number): boolean =>
    obstacles.some(
      (obs) =>
        obs.x1 !== undefined &&
        obs.x2 !== undefined &&
        x > obs.x1 - 2 &&
        x < obs.x2 + 2 &&
        segsOverlap1D(y1, y2, obs.y1, obs.y2),
    );

  for (let i = 0; i < wires.length; i++) {
    const wi = wires[i]!;
    const added: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    for (let si = 0; si < wi.segments.length; si++) {
      const s = wi.segments[si]!;
      const isHoriz = Math.abs(s.y1 - s.y2) < 0.5;
      const isVert = Math.abs(s.x1 - s.x2) < 0.5;
      if (!isHoriz && !isVert) continue;

      if (isHoriz) {
        const collides = (y: number) => {
          if (bounds && (y < bounds.minY || y > bounds.maxY)) return true;
          for (let j = 0; j < i; j++) {
            for (const other of wires[j]!.segments) {
              if (
                Math.abs(other.y1 - other.y2) < 0.5 &&
                Math.abs(other.y1 - y) < SEP_TOL &&
                segsOverlap1D(s.x1, s.x2, other.x1, other.x2)
              ) {
                return true;
              }
            }
          }
          return false;
        };

        if (collides(s.y1)) {
          const origY = s.y1;
          const inLowerChannel = origY >= baseTrackY - 4;
          let targetY = origY;
          for (let step = 1; step <= 8; step++) {
            const upY = origY - step * SEP_STEP;
            const downY = origY + step * SEP_STEP;
            const allowUp = !inLowerChannel || upY >= 389;
            if (allowUp && !collides(upY)) {
              targetY = upY;
              break;
            }
            if (!collides(downY)) {
              targetY = downY;
              break;
            }
          }
          // If the bounded lower corridor is completely saturated, promote this segment to a free upper-highway lane
          if (targetY === origY && inLowerChannel && bounds) {
            for (const upperY of [76, 68, 84]) {
              if (!collides(upperY)) {
                targetY = upperY;
                break;
              }
            }
          }
          if (targetY !== origY) {
            s.y1 = targetY;
            s.y2 = targetY;
            // Reconnect endpoints with short vertical jogs to keep the wire continuous
            added.push({ x1: s.x1, y1: origY, x2: s.x1, y2: targetY });
            added.push({ x1: s.x2, y1: origY, x2: s.x2, y2: targetY });
          }
        }
      } else if (isVert) {
        const collides = (x: number) => {
          if (bounds && (x < bounds.minX || x > bounds.maxX)) return true;
          for (let j = 0; j < i; j++) {
            for (const other of wires[j]!.segments) {
              if (
                Math.abs(other.x1 - other.x2) < 0.5 &&
                Math.abs(other.x1 - x) < SEP_TOL &&
                segsOverlap1D(s.y1, s.y2, other.y1, other.y2)
              ) {
                return true;
              }
            }
          }
          return false;
        };

        if (collides(s.x1)) {
          const origX = s.x1;
          const preferInward = bounds !== undefined && origX > midCanvasX;
          let targetX = origX;
          for (let step = 1; step <= 8; step++) {
            const outX = origX + step * SEP_STEP;
            const inX = origX - step * SEP_STEP;
            if (preferInward) {
              if (!vertHitsBox(inX, s.y1, s.y2) && !collides(inX)) {
                targetX = inX;
                break;
              }
              if (!collides(outX)) {
                targetX = outX;
                break;
              }
            } else {
              if (!collides(outX)) {
                targetX = outX;
                break;
              }
              if (!collides(inX)) {
                targetX = inX;
                break;
              }
            }
          }
          if (targetX !== origX) {
            s.x1 = targetX;
            s.x2 = targetX;
            added.push({ x1: origX, y1: s.y1, x2: targetX, y2: s.y1 });
            added.push({ x1: origX, y1: s.y2, x2: targetX, y2: s.y2 });
          }
        }
      }
    }
    if (added.length > 0) {
      wi.segments.push(...added);
    }
  }

  // Detect true orthogonal crossings (horizontal segment from wire A crossing vertical segment from wire B)
  // Track crossing X coordinates per horizontal segment so we can emit clean semicircular "bump" hops.
  const crossings: WireCrossing[] = [];
  const bumpsBySeg = new Map<string, number[]>();

  const recordBump = (wireIdx: number, segIdx: number, cx: number) => {
    const key = `${wireIdx}:${segIdx}`;
    const list = bumpsBySeg.get(key) ?? [];
    if (!list.some((x) => Math.abs(x - cx) < 1)) {
      list.push(cx);
      bumpsBySeg.set(key, list);
    }
  };

  for (let i = 0; i < wires.length; i++) {
    for (let j = i + 1; j < wires.length; j++) {
      const wa = wires[i]!;
      const wb = wires[j]!;
      wa.segments.forEach((sa, sia) => {
        wb.segments.forEach((sb, sib) => {
          const aHoriz = Math.abs(sa.y1 - sa.y2) < 0.5;
          const bVert = Math.abs(sb.x1 - sb.x2) < 0.5;
          const aVert = Math.abs(sa.x1 - sa.x2) < 0.5;
          const bHoriz = Math.abs(sb.y1 - sb.y2) < 0.5;

          if (aHoriz && bVert) {
            const x = sb.x1;
            const y = sa.y1;
            const inX = x > Math.min(sa.x1, sa.x2) + 2 && x < Math.max(sa.x1, sa.x2) - 2;
            const inY = y > Math.min(sb.y1, sb.y2) + 2 && y < Math.max(sb.y1, sb.y2) - 2;
            if (inX && inY) {
              crossings.push({ x, y, netA: wa.netId, netB: wb.netId });
              recordBump(i, sia, x);
            }
          } else if (aVert && bHoriz) {
            const x = sa.x1;
            const y = sb.y1;
            const inX = x > Math.min(sb.x1, sb.x2) + 2 && x < Math.max(sb.x1, sb.x2) - 2;
            const inY = y > Math.min(sa.y1, sa.y2) + 2 && y < Math.max(sa.y1, sa.y2) - 2;
            if (inX && inY) {
              crossings.push({ x, y, netA: wa.netId, netB: wb.netId });
              recordBump(j, sib, x);
            }
          }
        });
      });
    }
  }

  // Also emit bump hops where horizontal signal wires cross static vertical lines (e.g. VGND drops, IBIAS rails)
  if (extraVerticals.length > 0) {
    wires.forEach((wa, i) => {
      wa.segments.forEach((sa, sia) => {
        if (Math.abs(sa.y1 - sa.y2) >= 0.5) return;
        const y = sa.y1;
        for (const ev of extraVerticals) {
          const inX = ev.x > Math.min(sa.x1, sa.x2) + 2 && ev.x < Math.max(sa.x1, sa.x2) - 2;
          const inY = y > Math.min(ev.y1, ev.y2) + 2 && y < Math.max(ev.y1, ev.y2) - 2;
          if (inX && inY) {
            recordBump(i, sia, ev.x);
          }
        }
      });
    });
  }

  // Build final SVG pathD for each wire, inserting smooth upward semicircular hop arcs at crossings
  const BUMP_R = 6;
  wires.forEach((w, wi) => {
    const parts: string[] = [];
    w.segments.forEach((s, si) => {
      const bumps = bumpsBySeg.get(`${wi}:${si}`);
      const isHoriz = Math.abs(s.y1 - s.y2) < 0.5;
      if (!isHoriz || !bumps || bumps.length === 0) {
        parts.push(`M ${s.x1} ${s.y1} L ${s.x2} ${s.y2}`);
        return;
      }
      parts.push(buildHoppedHorizontalPath(s.x1, s.x2, s.y1, bumps, BUMP_R));
    });
    w.pathD = parts.join(' ');
  });

  return { wires, crossings };
}

/**
 * Builds an SVG path string for a horizontal segment from (x1, y) to (x2, y)
 * with smooth upward semicircular hop arcs at each crossing X coordinate.
 * Clamps arc radii cleanly so adjacent hops or corners never leave gaps.
 */
export function buildHoppedHorizontalPath(
  x1: number,
  x2: number,
  y: number,
  crossingXs: number[],
  bumpR = 6,
): string {
  const startX = Math.min(x1, x2);
  const endX = Math.max(x1, x2);
  const filtered = crossingXs
    .filter((bx) => bx > startX + 2 && bx < endX - 2)
    .sort((a, b) => a - b);

  if (filtered.length === 0) {
    return `M ${startX} ${y} L ${endX} ${y}`;
  }

  const parts: string[] = [`M ${startX} ${y}`];
  let curX = startX;
  for (const bx of filtered) {
    const left = Math.max(curX, bx - bumpR);
    const right = Math.min(endX, bx + bumpR);
    const span = right - left;
    if (span < 2) continue;
    const r = Math.min(bumpR, Math.round((span / 2) * 10) / 10);
    if (left > curX) {
      parts.push(`L ${left} ${y}`);
    }
    // Smooth upward semicircular arc (sweep-flag 1 goes clockwise -> over the top from left to right)
    parts.push(`A ${r} ${r} 0 0 1 ${right} ${y}`);
    curX = right;
  }
  if (curX < endX) {
    parts.push(`L ${endX} ${y}`);
  }
  return parts.join(' ');
}
