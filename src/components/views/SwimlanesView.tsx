import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { getActiveStageBlocks } from '../../core/auto-order';
import { buildHoppedHorizontalPath, routeSignalWires, type BoxObstacle, type PinAnchor } from '../../core/wire-router';
import type { BusId } from '../../core/types';
import { studioStore, type StudioDerivedState } from '../../core/store';
import { getPcbPinLabel, getLegalBusesForTerminal, type AnalogUaPin } from '../../hardware/hardware-map';
import { DEVICE_DND_MIME } from '../InventorySidebar';
import { getBusLineHex, getRowFromBus } from '../symbols/busColors';
import { BusPopover, type PopoverTarget } from './BusPopover';

interface SwimlanesViewProps {
  state: StudioDerivedState;
}

const COL_W = 232;
const RAIL_TOP_Y = 56;
const RAIL_BOT_Y = 432;
const SVG_H = 478;

/** Crisp inline SVG dot-PMOS / no-dot-NMOS transistor centered at (cx, cy).
 * facing='left' (default): gate exits left (cx - 28), S/D rail at (cx + 8).
 * facing='right' (mirrored): gate exits right (cx + 28), S/D rail at (cx - 8).
 */
function InlineMosfet({
  cx,
  cy,
  polarity,
  facing = 'left',
  topLabel,
  botLabel,
}: {
  cx: number;
  cy: number;
  polarity: 'pmos' | 'nmos';
  facing?: 'left' | 'right';
  topLabel?: string;
  botLabel?: string;
}) {
  const isPmos = polarity === 'pmos';
  const stroke = '#334155';
  const dir = facing === 'right' ? -1 : 1; // +1 = gate left, -1 = gate right
  const sdX = cx + 8 * dir;
  const chX = cx - 4 * dir;
  const gBarX = cx - 10 * dir;
  const bubbleX = cx - 15 * dir;
  const gTipX = cx - 28 * dir;
  const gLabelX = facing === 'right' ? cx + 17 : cx - 24;
  const sdLabelX = facing === 'right' ? cx - 18 : cx + 12;

  return (
    <g>
      {/* Top lead */}
      <line x1={sdX} y1={cy - 26} x2={sdX} y2={cy - 14} stroke={stroke} stroke-width="1.8" />
      <line x1={chX} y1={cy - 14} x2={sdX} y2={cy - 14} stroke={stroke} stroke-width="1.8" />
      {/* Channel bar */}
      <line x1={chX} y1={cy - 16} x2={chX} y2={cy + 16} stroke={stroke} stroke-width="2.2" />
      {/* Bottom lead */}
      <line x1={chX} y1={cy + 14} x2={sdX} y2={cy + 14} stroke={stroke} stroke-width="1.8" />
      <line x1={sdX} y1={cy + 14} x2={sdX} y2={cy + 26} stroke={stroke} stroke-width="1.8" />
      {/* Gate bar */}
      <line x1={gBarX} y1={cy - 13} x2={gBarX} y2={cy + 13} stroke={stroke} stroke-width="2" />
      {/* Gate bubble (PMOS) or direct line (NMOS) */}
      {isPmos ? (
        <>
          <circle cx={bubbleX} cy={cy} r="3.8" fill="#ffffff" stroke={stroke} stroke-width="1.8" />
          <line x1={gTipX} y1={cy} x2={cx - 19 * dir} y2={cy} stroke={stroke} stroke-width="1.8" />
        </>
      ) : (
        <line x1={gTipX} y1={cy} x2={gBarX} y2={cy} stroke={stroke} stroke-width="1.8" />
      )}
      <text x={gLabelX} y={cy - 6} font-size="8.5" font-family="monospace" fill="#475569">
        G
      </text>
      <text x={sdLabelX} y={cy - 14} font-size="8.5" font-family="monospace" fill="#475569">
        {topLabel ?? (isPmos ? 'S' : 'D')}
      </text>
      <text x={sdLabelX} y={cy + 21} font-size="8.5" font-family="monospace" fill="#475569">
        {botLabel ?? (isPmos ? 'D' : 'S')}
      </text>
    </g>
  );
}

/** Compact green width pill with +/- click controls right next to the transistor channel (PDF Fig. 3) */
function InlineWidthBadge({
  x,
  y,
  mult,
  legalMults,
  label,
  onChange,
}: {
  x: number;
  y: number;
  mult: number;
  legalMults: readonly number[];
  label: string;
  onChange: (next: number) => void;
}) {
  const idx = legalMults.indexOf(mult);
  return (
    <foreignObject x={x} y={y - 12} width="78" height="24">
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          background: '#ecfdf5',
          border: '1px solid #86efac',
          borderRadius: '5px',
          fontSize: '10px',
          fontWeight: 700,
          color: '#166534',
          height: '22px',
          overflow: 'hidden',
        }}
      >
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          disabled={idx <= 0}
          onClick={() => idx > 0 && onChange(legalMults[idx - 1]!)}
          style={{
            border: 'none',
            background: 'transparent',
            padding: '0 5px',
            cursor: idx > 0 ? 'pointer' : 'not-allowed',
            color: '#166534',
            fontWeight: 700,
            opacity: idx > 0 ? 1 : 0.35,
          }}
        >
          −
        </button>
        <span style={{ padding: '0 4px', minWidth: '22px', textAlign: 'center', fontFamily: 'var(--font-mono)' }}>
          {mult}×
        </span>
        <button
          type="button"
          aria-label={`Increase ${label}`}
          disabled={idx >= legalMults.length - 1}
          onClick={() => idx < legalMults.length - 1 && onChange(legalMults[idx + 1]!)}
          style={{
            border: 'none',
            background: 'transparent',
            padding: '0 5px',
            cursor: idx < legalMults.length - 1 ? 'pointer' : 'not-allowed',
            color: '#166534',
            fontWeight: 700,
            opacity: idx < legalMults.length - 1 ? 1 : 0.35,
          }}
        >
          +
        </button>
      </div>
    </foreignObject>
  );
}

export function SwimlanesView({ state }: SwimlanesViewProps) {
  const { config, netlist } = state;
  const fets = config.devices.standalone_mosfets;
  const ota = config.devices.ota_5t;

  const activeBlocks = getActiveStageBlocks(config, netlist);
  const blockMap = new Map(activeBlocks.map((b) => [b.id, b]));
  const orderedIds = [
    ...config.studio_ui.stage_order.filter((id) => blockMap.has(id)),
    ...activeBlocks.map((b) => b.id).filter((id) => !config.studio_ui.stage_order.includes(id)),
  ];

  const supplyLabel =
    config.hardware_interface.pdk_target === 'sky130' ? 'VAPWR (+3.3V)' : 'VAPWR (+5.0V)';
  const pdk = config.hardware_interface.pdk_target;
  const pcb = (ua: AnalogUaPin) =>
    config.hardware_interface.analog_pins[ua]?.pcb_pin || getPcbPinLabel(pdk, ua);

  const PILL_H = 20;
  const measurePill = (currentBus: BusId | undefined) => {
    const displayLabel = currentBus ? netlist.busLabels[currentBus] : 'NC';
    const selectW = Math.max(22, displayLabel.length * 6.5 + 8);
    const pillW = Math.ceil(selectW + 14);
    return { displayLabel, selectW, pillW };
  };

  const [isDragOver, setIsDragOver] = useState(false);
  const [popoverTarget, setPopoverTarget] = useState<PopoverTarget | null>(null);

  const PLACEABLE_IDS = new Set([
    'ota_5t',
    'pmos_dp',
    'nmos_dp',
    'pmos_left',
    'pmos_right',
    'nmos_left',
    'nmos_right',
    'mirp_a',
    'mirp_b',
    'mirn_a',
    'mirn_b',
  ]);

  const dropHandlers = {
    onDragOver: (e: DragEvent) => {
      const types = e.dataTransfer?.types;
      if (types && (types.includes(DEVICE_DND_MIME) || types.includes('text/plain'))) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        if (!isDragOver) setIsDragOver(true);
      }
    },
    onDragLeave: (e: DragEvent) => {
      const nextTarget = e.relatedTarget as Node | null;
      const cur = e.currentTarget as HTMLElement | null;
      if (!cur || !nextTarget || !cur.contains(nextTarget)) {
        setIsDragOver(false);
      }
    },
    onDrop: (e: DragEvent) => {
      const deviceId =
        e.dataTransfer?.getData(DEVICE_DND_MIME) || e.dataTransfer?.getData('text/plain') || '';
      setIsDragOver(false);
      if (PLACEABLE_IDS.has(deviceId)) {
        e.preventDefault();
        studioStore.placeDevice(deviceId);
      }
    },
  };

  if (orderedIds.length === 0) {
    return (
      <div
        class="panel-card"
        data-testid="schematic-drop-zone"
        {...dropHandlers}
        style={{
          textAlign: 'center',
          padding: '44px',
          border: isDragOver ? '2px dashed var(--accent-primary)' : undefined,
          background: isDragOver ? '#eff6ff' : undefined,
          transition: 'background 120ms ease, border-color 120ms ease',
        }}
      >
        No active devices placed. Pick a template from <strong>Templates ▾</strong>, or{' '}
        <strong>double-click / drag</strong> silicon from the left Singleton Silicon Inventory.
      </div>
    );
  }

  const hasOffchipRc = orderedIds.includes('offchip_rc');

  // Classify every analog IO pad (ua[1..5]) by actual netlist direction:
  // - Input-only or dual-use (in + out) -> LEFT Off-Chip Breadboard
  // - Output-only (drain / source / current output / rail tie only) -> RIGHT Off-Chip Breadboard
  const ALL_IO_PADS: ReadonlyArray<{ ua: AnalogUaPin; bus: BusId; defaultY: number }> = [
    { ua: 'ua[1]', bus: '1A', defaultY: 174 },
    { ua: 'ua[2]', bus: '3A', defaultY: 228 },
    { ua: 'ua[3]', bus: '5A', defaultY: 282 },
    { ua: 'ua[4]', bus: '2B', defaultY: 252 },
    { ua: 'ua[5]', bus: '4B', defaultY: 330 },
  ];

  const activeInputPads: Array<{ ua: AnalogUaPin; bus: BusId; y: number; dualUse: boolean }> = [];
  const activeOutputPads: Array<{ ua: AnalogUaPin; bus: BusId; y: number }> = [];

  for (const p of ALL_IO_PADS) {
    // When offchip_rc is present, ua[1] and ua[2] are rendered directly inside the RC breadboard block
    if (hasOffchipRc && (p.ua === 'ua[1]' || p.ua === 'ua[2]')) continue;
    const netId = netlist.nodeToNet[`bus:${p.bus}`];
    if (!netId) continue;
    const info = netlist.nets[netId];
    if (!info || info.terminals.length === 0) continue;

    const hasInput = info.terminals.some((t) => t.endsWith('.gate'));
    const hasOutput =
      info.terminals.some((t) => !t.endsWith('.gate')) || info.hasVapwr || info.hasVgnd;

    if (hasInput) {
      activeInputPads.push({ ua: p.ua, bus: p.bus, y: p.defaultY, dualUse: hasOutput });
    } else if (hasOutput) {
      activeOutputPads.push({ ua: p.ua, bus: p.bus, y: p.defaultY });
    }
  }

  const IBIAS_DEVICES = new Set([
    'ota_5t',
    'pmos_dp',
    'nmos_dp',
    'mirp_a',
    'mirp_b',
    'mirn_a',
    'mirn_b',
  ]);
  const usesIbias = orderedIds.some((sid) => IBIAS_DEVICES.has(sid));

  const showLeftInputBreadboard = !hasOffchipRc && (activeInputPads.length > 0 || usesIbias);
  const showRightBreadboard = activeOutputPads.length > 0;
  const leftOffset = showLeftInputBreadboard ? 1 : 0;

  // Stack a PMOS current source (mirp_a / mirp_b) directly above an NMOS (nmos_left / nmos_right)
  // in a single column whenever they share the exact same output/drain bus (classic active load).
  interface StackedActiveLoad {
    mirId: 'mirp_a' | 'mirp_b';
    nmosStageId: 'nmos_left' | 'nmos_right' | 'discharge_nmos';
    fetId: 'nmos_left' | 'nmos_right';
  }
  const stackedPairs = new Map<string, StackedActiveLoad>();
  const absorbedNmosIds = new Set<string>();
  const nmosCandidates: Array<{ stageId: 'nmos_left' | 'nmos_right' | 'discharge_nmos'; fetId: 'nmos_left' | 'nmos_right' }> = [
    { stageId: 'nmos_left', fetId: 'nmos_left' },
    { stageId: 'nmos_right', fetId: 'nmos_right' },
    { stageId: 'discharge_nmos', fetId: 'nmos_right' },
  ];
  for (const mirId of ['mirp_a', 'mirp_b'] as const) {
    if (!orderedIds.includes(mirId)) continue;
    const mirOut = config.devices.current_sources[mirId].output[0];
    if (!mirOut) continue;
    for (const cand of nmosCandidates) {
      if (!orderedIds.includes(cand.stageId) || absorbedNmosIds.has(cand.stageId)) continue;
      const fetDrain = fets[cand.fetId].drain[0];
      if (fetDrain === mirOut) {
        stackedPairs.set(mirId, { mirId, nmosStageId: cand.stageId, fetId: cand.fetId });
        absorbedNmosIds.add(cand.stageId);
        break;
      }
    }
  }
  const renderIds = orderedIds.filter((sid) => !absorbedNmosIds.has(sid));

  const rightColIdx = leftOffset + renderIds.length;
  const totalCols = leftOffset + renderIds.length + (showRightBreadboard ? 1 : 0);

  const svgW = Math.max(940, totalCols * COL_W + 48);
  const anchors: PinAnchor[] = [];
  const boxObstacles: BoxObstacle[] = [];
  const ibiasTargets: Array<{ colIndex: number; x: number; y: number }> = [];

  // Map each stage id to its rendered column index (accounting for optional leftmost Inputs breadboard)
  const stageColMap = new Map<string, number>();
  renderIds.forEach((sid, idx) => {
    const col = idx + leftOffset;
    stageColMap.set(sid, col);
    const pair = stackedPairs.get(sid);
    if (pair) {
      stageColMap.set(pair.nmosStageId, col);
    }
  });

  const fetIdToStageId = (fetId: string): string => {
    if (fetId === 'nmos_right' && stageColMap.has('discharge_nmos')) return 'discharge_nmos';
    if ((fetId === 'pmos_left' || fetId === 'nmos_left') && stageColMap.has('cmos_inverter')) return 'cmos_inverter';
    return fetId;
  };

  // Determine optimal facing ('left' | 'right') for standalone FETs so gates face their connected net partner
  // (checking both peer devices AND leftmost/rightmost Off-Chip Breadboard pads, with drain tie-breaker).
  const standaloneFacing = new Map<string, 'left' | 'right'>();
  const netDirection = (netId: string | undefined, selfDevId: string, colIdx: number) => {
    let hasLeft = false;
    let hasRight = false;
    let sumCol = 0;
    let count = 0;
    if (!netId) return { hasLeft, hasRight, avgCol: colIdx };
    const net = netlist.nets[netId];
    if (!net) return { hasLeft, hasRight, avgCol: colIdx };
    for (const term of net.terminals) {
      const otherDev = term.split('.')[0]!;
      if (otherDev === selfDevId) continue;
      const otherStage = fetIdToStageId(otherDev);
      const otherCol = stageColMap.get(otherStage);
      if (otherCol === undefined || otherCol === colIdx) continue;
      if (otherCol < colIdx) hasLeft = true;
      if (otherCol > colIdx) hasRight = true;
      sumCol += otherCol;
      count++;
    }
    for (const p of activeInputPads) {
      if (netlist.nodeToNet[`bus:${p.bus}`] === netId) {
        hasLeft = true;
        sumCol += 0;
        count++;
      }
    }
    if (hasOffchipRc) {
      const rcCol = stageColMap.get('offchip_rc');
      if (rcCol !== undefined && (netlist.nodeToNet['bus:1A'] === netId || netlist.nodeToNet['bus:3A'] === netId)) {
        if (rcCol < colIdx) hasLeft = true;
        if (rcCol > colIdx) hasRight = true;
        sumCol += rcCol;
        count++;
      }
    }
    for (const p of activeOutputPads) {
      if (netlist.nodeToNet[`bus:${p.bus}`] === netId) {
        hasRight = true;
        sumCol += rightColIdx;
        count++;
      }
    }
    return { hasLeft, hasRight, avgCol: count > 0 ? sumCol / count : colIdx };
  };

  const resolveFetFacing = (fetId: string, colIdx: number): 'left' | 'right' => {
    const gateDir = netDirection(netlist.nodeToNet[`${fetId}.gate`], fetId, colIdx);
    if (gateDir.hasRight && !gateDir.hasLeft) return 'right';
    if (gateDir.hasLeft && !gateDir.hasRight) return 'left';
    // When gate connects to both an input pad on the left and a peer FET on the right (e.g. tt_inv_side_b),
    // keep the gate facing left toward the input signal so the gate wire never crosses the drain output.
    if (gateDir.hasLeft && gateDir.hasRight) return 'left';
    const drainDir = netDirection(netlist.nodeToNet[`${fetId}.drain`], fetId, colIdx);
    if (drainDir.hasRight && !drainDir.hasLeft) return 'right';
    if (drainDir.hasLeft && !drainDir.hasRight) return 'left';
    const srcDir = netDirection(netlist.nodeToNet[`${fetId}.source`], fetId, colIdx);
    if (srcDir.hasRight && !srcDir.hasLeft) return 'right';
    return 'left';
  };

  // Auto-flip multi-FET stages (cmos_inverter & stacked active loads): flip inputs right & output left
  // when signal flow runs cleanly right-to-left.
  const resolveInverterFlipped = (colIdx: number): boolean => {
    const pGate = netDirection(netlist.nodeToNet['pmos_left.gate'], 'pmos_left', colIdx);
    const nGate = netDirection(netlist.nodeToNet['nmos_left.gate'], 'nmos_left', colIdx);
    const outDir = netDirection(netlist.nodeToNet['nmos_left.drain'] ?? netlist.nodeToNet['pmos_left.drain'], 'nmos_left', colIdx);
    const gateRight = (pGate.hasRight || nGate.hasRight) && !pGate.hasLeft && !nGate.hasLeft;
    const outLeft = outDir.hasLeft && !outDir.hasRight;
    return gateRight && (outLeft || (!outDir.hasLeft && !outDir.hasRight));
  };

  const resolveStackedFlipped = (pair: StackedActiveLoad, colIdx: number): boolean => {
    const gateDir = netDirection(netlist.nodeToNet[`${pair.fetId}.gate`], pair.fetId, colIdx);
    const outDir = netDirection(netlist.nodeToNet[`${pair.fetId}.drain`] ?? netlist.nodeToNet[`${pair.mirId}.output`], pair.fetId, colIdx);
    const gateRight = gateDir.hasRight && !gateDir.hasLeft;
    const outLeft = outDir.hasLeft && !outDir.hasRight;
    return gateRight && (outLeft || (!outDir.hasLeft && !outDir.hasRight));
  };

  // Auto-flip differential blocks (ota_5t, pmos_dp, nmos_dp) by swapping left/right halves
  // when swapping strictly reduces horizontal gate/drain wire tension.
  const resolveDiffSwapped = (devId: 'ota_5t' | 'pmos_dp' | 'nmos_dp', colIdx: number): boolean => {
    const lGate = netDirection(netlist.nodeToNet[`${devId}.left.gate`], devId, colIdx);
    const rGate = netDirection(netlist.nodeToNet[`${devId}.right.gate`], devId, colIdx);
    const lDrain = netDirection(netlist.nodeToNet[`${devId}.left.drain`], devId, colIdx);
    const rDrain = netDirection(netlist.nodeToNet[`${devId}.right.drain`], devId, colIdx);
    // Positive score means left pins lean right and right pins lean left -> swap reduces crossings!
    const score =
      (lGate.avgCol - colIdx) - (rGate.avgCol - colIdx) +
      0.5 * ((lDrain.avgCol - colIdx) - (rDrain.avgCol - colIdx));
    return score > 0.25;
  };

  const inverterFlipped = new Map<string, boolean>();
  const stackedFlipped = new Map<string, boolean>();
  const diffSwapped = new Map<string, boolean>();
  const standaloneCy = new Map<string, number>();

  // Vertically stack same-polarity standalone FETs when one device's open-rail source connects
  // to another device's drain (source followers & cascodes) so current flows naturally top-to-bottom:
  // - NMOS with open gnd_tie feeding another NMOS drain -> upper band (cy = 174)
  // - PMOS with open vdd_tie fed by another PMOS drain -> lower band (cy = 326)
  const resolveStandaloneCy = (stageId: string, fetId: 'pmos_left' | 'pmos_right' | 'nmos_left' | 'nmos_right'): number => {
    const fet = fets[fetId];
    const isPmos = fet.type === 'pmos_programmable';
    const srcBus = fet.source[0];
    if (srcBus) {
      const srcNet = netlist.nodeToNet[`${fetId}.source`];
      if (srcNet) {
        const info = netlist.nets[srcNet];
        const railTieClosed = Boolean(isPmos ? fet.vdd_tie?.closed : fet.gnd_tie?.closed);
        if (!railTieClosed && info) {
          const samePolarityPrefix = isPmos ? 'pmos_' : 'nmos_';
          const matchesPeerDrain = info.terminals.some(
            (t) => t !== `${fetId}.drain` && t.startsWith(samePolarityPrefix) && t.endsWith('.drain'),
          );
          if (matchesPeerDrain) {
            const elevated = isPmos ? 326 : 174;
            standaloneCy.set(stageId, elevated);
            return elevated;
          }
        }
      }
    }
    const base = isPmos ? 174 : 326;
    standaloneCy.set(stageId, base);
    return base;
  };

  // Compute outer attachment coordinate for a pill straddling a box edge (1/4 outside, 3/4 inside),
  // tucked 3px underneath the rounded pill capsule so wires never leave sub-pixel gaps.
  const edgeAnchorX = (edgeX: number, edge: 'left' | 'right', bus: BusId | undefined) => {
    const { pillW } = measurePill(bus);
    const out = Math.max(0, Math.round(pillW * 0.25) - 3);
    return edge === 'left' ? edgeX - out : edgeX + out;
  };

  // Register pin anchors right on the outer edge of each box-mounted pill (1/4 out, 3/4 in)
  renderIds.forEach((id, rawIdx) => {
    const colIdx = rawIdx + leftOffset;
    const x0 = 12 + colIdx * COL_W;
    const cx = x0 + COL_W / 2;

    if (id === 'offchip_rc') {
      // Pad anchors (ua[1], ua[2]) are registered after device anchors so they can align horizontally
    } else if (id === 'ota_5t') {
      const boxLeft = x0 + 14;
      const boxRight = x0 + COL_W - 14;
      const swapped = resolveDiffSwapped('ota_5t', colIdx);
      diffSwapped.set('ota_5t', swapped);
      anchors.push({
        id: 'ota_5t.left.gate',
        node: 'ota_5t.left.gate',
        x: edgeAnchorX(swapped ? boxRight : boxLeft, swapped ? 'right' : 'left', ota.left.gate[0]),
        y: 252,
        dir: swapped ? 'right' : 'left',
        bus: ota.left.gate[0] ?? null,
        colIndex: colIdx,
      });
      anchors.push({
        id: 'ota_5t.right.gate',
        node: 'ota_5t.right.gate',
        x: edgeAnchorX(swapped ? boxLeft : boxRight, swapped ? 'left' : 'right', ota.right.gate[0]),
        y: 252,
        dir: swapped ? 'left' : 'right',
        bus: ota.right.gate[0] ?? null,
        colIndex: colIdx,
      });
      anchors.push({
        id: 'ota_5t.right.drain',
        node: 'ota_5t.right.drain',
        x: edgeAnchorX(swapped ? boxLeft : boxRight, swapped ? 'left' : 'right', ota.right.drain[0]),
        y: 204,
        dir: swapped ? 'left' : 'right',
        bus: ota.right.drain[0] ?? null,
        colIndex: colIdx,
      });
      if (ota.left.drain[0]) {
        anchors.push({
          id: 'ota_5t.left.drain',
          node: 'ota_5t.left.drain',
          x: edgeAnchorX(swapped ? boxRight : boxLeft, swapped ? 'right' : 'left', ota.left.drain[0]),
          y: 204,
          dir: swapped ? 'right' : 'left',
          bus: ota.left.drain[0],
          colIndex: colIdx,
        });
      }
    } else if (id === 'cmos_inverter') {
      const boxLeft = x0 + 26;
      const boxRight = x0 + COL_W - 26;
      const flipped = resolveInverterFlipped(colIdx);
      inverterFlipped.set(id, flipped);
      const gateEdge: 'left' | 'right' = flipped ? 'right' : 'left';
      const outEdge: 'left' | 'right' = flipped ? 'left' : 'right';
      const gateEdgeX = flipped ? boxRight : boxLeft;
      const outEdgeX = flipped ? boxLeft : boxRight;
      const sharedDrainBus = fets.nmos_left.drain[0] ?? fets.pmos_left.drain[0];
      anchors.push({
        id: 'pmos_left.gate',
        node: 'pmos_left.gate',
        x: edgeAnchorX(gateEdgeX, gateEdge, fets.pmos_left.gate[0]),
        y: 174,
        dir: gateEdge,
        bus: fets.pmos_left.gate[0] ?? null,
        colIndex: colIdx,
      });
      anchors.push({
        id: 'nmos_left.gate',
        node: 'nmos_left.gate',
        x: edgeAnchorX(gateEdgeX, gateEdge, fets.nmos_left.gate[0]),
        y: 326,
        dir: gateEdge,
        bus: fets.nmos_left.gate[0] ?? null,
        colIndex: colIdx,
      });
      // Register shared inverter drain once on the outer edge of the inverter's pill
      anchors.push({
        id: 'pmos_left.drain',
        node: 'pmos_left.drain',
        x: edgeAnchorX(outEdgeX, outEdge, sharedDrainBus),
        y: 250,
        dir: outEdge,
        bus: fets.pmos_left.drain[0] ?? null,
        colIndex: colIdx,
      });
      anchors.push({
        id: 'nmos_left.drain',
        node: 'nmos_left.drain',
        x: edgeAnchorX(outEdgeX, outEdge, sharedDrainBus),
        y: 250,
        dir: outEdge,
        bus: fets.nmos_left.drain[0] ?? null,
        colIndex: colIdx,
      });
    } else if (id === 'discharge_nmos' || id === 'nmos_right' || id === 'pmos_right' || id === 'pmos_left' || id === 'nmos_left') {
      const fetId = id === 'discharge_nmos' ? 'nmos_right' : id;
      const fet = fets[fetId as keyof typeof fets];
      const isPmos = fet.type === 'pmos_programmable';
      const cy = resolveStandaloneCy(id, fetId as 'pmos_left' | 'pmos_right' | 'nmos_left' | 'nmos_right');
      const facing = resolveFetFacing(fetId, colIdx);
      standaloneFacing.set(id, facing);
      const boxLeft = x0 + 26;
      const boxRight = x0 + COL_W - 26;
      const boxTop = cy - 58;
      const boxBot = cy + 62;
      const sdX = facing === 'right' ? cx - 8 : cx + 8;
      anchors.push({
        id: `${fetId}.gate`,
        node: `${fetId}.gate`,
        x: edgeAnchorX(facing === 'right' ? boxRight : boxLeft, facing, fet.gate[0]),
        y: cy,
        dir: facing,
        bus: fet.gate[0] ?? null,
        colIndex: colIdx,
      });
      anchors.push({
        id: `${fetId}.drain`,
        node: `${fetId}.drain`,
        x: sdX,
        y: isPmos ? boxBot + PILL_H * 0.25 - 2 : boxTop - PILL_H * 0.25 + 2,
        dir: isPmos ? 'bottom' : 'top',
        bus: fet.drain[0] ?? null,
        colIndex: colIdx,
      });
      const railTieClosed = Boolean(isPmos ? fet.vdd_tie?.closed : fet.gnd_tie?.closed);
      if (!railTieClosed) {
        anchors.push({
          id: `${fetId}.source`,
          node: `${fetId}.source`,
          x: sdX,
          y: isPmos ? boxTop - PILL_H * 0.25 + 2 : boxBot + PILL_H * 0.25 - 2,
          dir: isPmos ? 'top' : 'bottom',
          bus: fet.source[0] ?? null,
          colIndex: colIdx,
        });
      }
    } else if (id === 'pmos_dp' || id === 'nmos_dp') {
      const dp = config.devices.diff_pairs[id];
      const isPmos = id === 'pmos_dp';
      const boxLeft = x0 + 14;
      const boxRight = x0 + COL_W - 14;
      const inY = isPmos ? 248 : 232;
      const drainY = isPmos ? 314 : 166;
      const swapped = resolveDiffSwapped(id, colIdx);
      diffSwapped.set(id, swapped);
      anchors.push({
        id: `${id}.left.gate`,
        node: `${id}.left.gate`,
        x: edgeAnchorX(swapped ? boxRight : boxLeft, swapped ? 'right' : 'left', dp.left.gate[0]),
        y: inY,
        dir: swapped ? 'right' : 'left',
        bus: dp.left.gate[0] ?? null,
        colIndex: colIdx,
      });
      anchors.push({
        id: `${id}.right.gate`,
        node: `${id}.right.gate`,
        x: edgeAnchorX(swapped ? boxLeft : boxRight, swapped ? 'left' : 'right', dp.right.gate[0]),
        y: inY,
        dir: swapped ? 'left' : 'right',
        bus: dp.right.gate[0] ?? null,
        colIndex: colIdx,
      });
      anchors.push({
        id: `${id}.left.drain`,
        node: `${id}.left.drain`,
        x: edgeAnchorX(swapped ? boxRight : boxLeft, swapped ? 'right' : 'left', dp.left.drain[0]),
        y: drainY,
        dir: swapped ? 'right' : 'left',
        bus: dp.left.drain[0] ?? null,
        colIndex: colIdx,
      });
      anchors.push({
        id: `${id}.right.drain`,
        node: `${id}.right.drain`,
        x: edgeAnchorX(swapped ? boxLeft : boxRight, swapped ? 'left' : 'right', dp.right.drain[0]),
        y: drainY,
        dir: swapped ? 'left' : 'right',
        bus: dp.right.drain[0] ?? null,
        colIndex: colIdx,
      });
      boxObstacles.push({ colIndex: colIdx, x1: boxLeft, x2: boxRight, y1: 96, y2: 380 });
    } else if (id === 'mirp_a' || id === 'mirp_b' || id === 'mirn_a' || id === 'mirn_b') {
      const pair = stackedPairs.get(id);
      if (pair) {
        const mir = config.devices.current_sources[pair.mirId];
        const fet = fets[pair.fetId];
        const boxLeft = x0 + 26;
        const boxRight = x0 + COL_W - 26;
        const flipped = resolveStackedFlipped(pair, colIdx);
        stackedFlipped.set(id, flipped);
        const gateEdge: 'left' | 'right' = flipped ? 'right' : 'left';
        const outEdge: 'left' | 'right' = flipped ? 'left' : 'right';
        const sharedBus = fet.drain[0] ?? mir.output[0];
        anchors.push({
          id: `${pair.fetId}.gate`,
          node: `${pair.fetId}.gate`,
          x: edgeAnchorX(flipped ? boxRight : boxLeft, gateEdge, fet.gate[0]),
          y: 326,
          dir: gateEdge,
          bus: fet.gate[0] ?? null,
          colIndex: colIdx,
        });
        anchors.push({
          id: `${pair.mirId}.output`,
          node: `${pair.mirId}.output`,
          x: edgeAnchorX(flipped ? boxLeft : boxRight, outEdge, sharedBus),
          y: 250,
          dir: outEdge,
          bus: mir.output[0] ?? null,
          colIndex: colIdx,
        });
        anchors.push({
          id: `${pair.fetId}.drain`,
          node: `${pair.fetId}.drain`,
          x: edgeAnchorX(flipped ? boxLeft : boxRight, outEdge, sharedBus),
          y: 250,
          dir: outEdge,
          bus: fet.drain[0] ?? null,
          colIndex: colIdx,
        });
        if (!fet.gnd_tie?.closed) {
          anchors.push({
            id: `${pair.fetId}.source`,
            node: `${pair.fetId}.source`,
            x: cx,
            y: 388 + PILL_H * 0.25 - 2,
            dir: 'bottom',
            bus: fet.source[0] ?? null,
            colIndex: colIdx,
          });
        }
        boxObstacles.push({ colIndex: colIdx, x1: boxLeft, x2: boxRight, y1: 114, y2: 388 });
        ibiasTargets.push({ colIndex: colIdx, x: boxLeft, y: 174 });
      } else {
        const mir = config.devices.current_sources[id];
        const isPmos = id === 'mirp_a' || id === 'mirp_b';
        const boxLeft = x0 + 26;
        const boxRight = x0 + COL_W - 26;
        const boxTop = isPmos ? 116 : 268;
        const boxBot = isPmos ? 236 : 388;
        anchors.push({
          id: `${id}.output`,
          node: `${id}.output`,
          x: cx,
          y: isPmos ? boxBot + PILL_H * 0.25 - 2 : boxTop - PILL_H * 0.25 + 2,
          dir: isPmos ? 'bottom' : 'top',
          bus: mir.output[0] ?? null,
          colIndex: colIdx,
        });
        boxObstacles.push({ colIndex: colIdx, x1: boxLeft, x2: boxRight, y1: boxTop, y2: boxBot });
        ibiasTargets.push({ colIndex: colIdx, x: boxLeft, y: isPmos ? 174 : 326 });
      }
    }

    if (id === 'ota_5t') {
      boxObstacles.push({ colIndex: colIdx, x1: x0 + 14, x2: x0 + COL_W - 14, y1: 96, y2: 380 });
      ibiasTargets.push({ colIndex: colIdx, x: x0 + 14, y: 334 });
    } else if (id === 'pmos_dp' || id === 'nmos_dp') {
      ibiasTargets.push({ colIndex: colIdx, x: x0 + 14, y: id === 'pmos_dp' ? 154 : 334 });
    } else if (id === 'cmos_inverter') {
      boxObstacles.push({ colIndex: colIdx, x1: x0 + 26, x2: x0 + COL_W - 26, y1: 114, y2: 388 });
    } else if (id === 'discharge_nmos' || id === 'nmos_right' || id === 'pmos_right' || id === 'pmos_left' || id === 'nmos_left') {
      const fetId = id === 'discharge_nmos' ? 'nmos_right' : id;
      const isPmos = fets[fetId as keyof typeof fets].type === 'pmos_programmable';
      const cy = standaloneCy.get(id) ?? (isPmos ? 174 : 326);
      boxObstacles.push({ colIndex: colIdx, x1: x0 + 26, x2: x0 + COL_W - 26, y1: cy - 58, y2: cy + 62 });
    }
  });

  // Helper to align a breadboard pad vertically with its nearest connected device anchor
  const BREADBOARD_TOP = 108;
  const BREADBOARD_BOT = 412; // Leaves 20px above VGND (432) and encloses pad square + 2-line label + margin
  const PAD_MIN_Y = 168;
  const PAD_MAX_Y = 372;
  const PAD_MIN_GAP = 54;
  const clampPadY = (y: number, min = PAD_MIN_Y, max = PAD_MAX_Y) =>
    Math.max(min, Math.min(max, Math.round(y)));

  const suggestPadY = (bus: BusId, fallbackY: number, padColIdx: number): number => {
    const netId = netlist.nodeToNet[`bus:${bus}`];
    if (!netId) return fallbackY;
    const matched = anchors.filter(
      (a) => netlist.nodeToNet[a.node] === netId && a.node !== `bus:${bus}`,
    );
    if (matched.length === 0) return fallbackY;
    // Check if this net spans non-adjacent columns (routed via top or bottom channel track).
    // Placing top-track pads high and bottom-track pads low avoids crossing adjacent horizontal wires.
    const cols = [...matched.map((a) => a.colIndex), padColIdx];
    const isNonAdjacent = Math.max(...cols) - Math.min(...cols) > 1;
    const isRightToRight =
      padColIdx < Math.min(...matched.map((a) => a.colIndex)) &&
      matched.some((a) => a.dir === 'right') &&
      !matched.some((a) => a.dir === 'left');
    const isTopTrack =
      isNonAdjacent &&
      matched.some((a) => a.dir === 'top') &&
      !matched.some((a) => a.dir === 'bottom');
    const isBottomTrack = (isNonAdjacent && !isTopTrack) || isRightToRight;
    let candidate: number;
    if (isTopTrack) {
      candidate = PAD_MIN_Y;
    } else if (isBottomTrack) {
      candidate = PAD_MAX_Y;
    } else {
      const sum = matched.reduce((acc, a) => acc + a.y, 0);
      candidate = clampPadY(sum / matched.length);
    }
    // Avoid landing on the exact Y of an unrelated net's anchor (prevents collinear overlap)
    const foreignYs = anchors
      .filter((a) => netlist.nodeToNet[a.node] && netlist.nodeToNet[a.node] !== netId)
      .map((a) => a.y);
    if (foreignYs.some((fy) => Math.abs(fy - candidate) < 10)) {
      const deltas = isTopTrack
        ? [16, 28, 40, 56]
        : isBottomTrack
          ? [-16, -28, -40, -56]
          : [-24, 24, -40, 40, -56, 56];
      for (const delta of deltas) {
        const next = clampPadY(candidate + delta);
        if (!foreignYs.some((fy) => Math.abs(fy - next) < 10)) {
          candidate = next;
          break;
        }
      }
    }
    return candidate;
  };

  // Resolve a sorted list of pads with at least PAD_MIN_GAP between adjacent pads
  const spacePads = <T extends { y: number }>(pads: T[]): T[] => {
    const sorted = [...pads].sort((a, b) => a.y - b.y);
    // Forward pass (push down if too close)
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i]!.y - sorted[i - 1]!.y < PAD_MIN_GAP) {
        sorted[i]!.y = Math.min(PAD_MAX_Y, sorted[i - 1]!.y + PAD_MIN_GAP);
      }
    }
    // Backward pass (push up if clamped at PAD_MAX_Y)
    for (let i = sorted.length - 2; i >= 0; i--) {
      if (sorted[i + 1]!.y - sorted[i]!.y < PAD_MIN_GAP) {
        sorted[i]!.y = Math.max(PAD_MIN_Y, sorted[i + 1]!.y - PAD_MIN_GAP);
      }
    }
    return sorted;
  };

  // Resolve input pad Y positions (leftmost Off-Chip Breadboard)
  let ua1Y = 252;
  let ua2Y = 356;
  const offchipRcColIdx = orderedIds.indexOf('offchip_rc');
  if (offchipRcColIdx >= 0) {
    const x0 = 12 + offchipRcColIdx * COL_W;
    const ua2Max = usesIbias ? 340 : PAD_MAX_Y;
    // Keep V_C / ua[1] between R_ext (156..200) and C_ext (316..324) so the RC leg stays clean
    ua1Y = clampPadY(suggestPadY('1A', 252, offchipRcColIdx), 210, 290);
    ua2Y = clampPadY(suggestPadY('3A', 330, offchipRcColIdx), PAD_MIN_Y, ua2Max);
    if (Math.abs(ua2Y - ua1Y) < PAD_MIN_GAP) {
      ua2Y = ua1Y + PAD_MIN_GAP <= ua2Max ? ua1Y + PAD_MIN_GAP : Math.max(PAD_MIN_Y, ua1Y - PAD_MIN_GAP);
    }
    anchors.push({
      id: 'pad.ua1',
      node: 'bus:1A',
      x: x0 + 159,
      y: ua1Y,
      dir: 'right',
      bus: '1A',
      colIndex: offchipRcColIdx,
    });
    anchors.push({
      id: 'pad.ua2',
      node: 'bus:3A',
      x: x0 + 159,
      y: ua2Y,
      dir: 'right',
      bus: '3A',
      colIndex: offchipRcColIdx,
    });
  }

  // Resolve input / dual-use pad Y positions JOINTLY with fixed ua[0] (IBIAS) pad
  // so ua[0] aligns cleanly opposite its bias entry while lower-track nets (e.g. 2B) sit below it.
  const resolvedInputPads: Array<{ ua: AnalogUaPin; bus: BusId; y: number; dualUse: boolean }> = [];
  const showUa0Pad = usesIbias && (showLeftInputBreadboard || offchipRcColIdx >= 0);
  let ua0PadX = 12 + 189;
  let ua0Y = 334;
  if (showLeftInputBreadboard) {
    const x0 = 12; // col 0
    ua0PadX = x0 + 189; // 6px overhanging right border (184+6=190), tucked 1px onto pad stroke
    const firstIbiasY = ibiasTargets.length > 0 ? Math.min(...ibiasTargets.map((t) => t.y)) : 334;
    const combined: Array<
      | { kind: 'bus'; ua: AnalogUaPin; bus: BusId; y: number; dualUse: boolean }
      | { kind: 'ibias'; y: number }
    > = activeInputPads.map((p) => ({
      kind: 'bus' as const,
      ua: p.ua,
      bus: p.bus,
      dualUse: p.dualUse,
      y: suggestPadY(p.bus, p.y, 0),
    }));
    if (usesIbias) {
      combined.push({ kind: 'ibias' as const, y: clampPadY(firstIbiasY) });
    }
    const spaced = spacePads(combined);
    for (const item of spaced) {
      if (item.kind === 'ibias') {
        ua0Y = item.y;
      } else {
        resolvedInputPads.push({ ua: item.ua, bus: item.bus, y: item.y, dualUse: item.dualUse });
        anchors.push({
          id: `pad.${item.ua.replace(/[\[\]]/g, '')}`,
          node: `bus:${item.bus}`,
          x: x0 + 189,
          y: item.y,
          dir: 'right',
          bus: item.bus,
          colIndex: 0,
        });
      }
    }
  } else if (offchipRcColIdx >= 0) {
    ua0PadX = 12 + offchipRcColIdx * COL_W + 159;
    // Jointly order ua[1], ua[2], and fixed ua[0] (IBIAS) inside offchip_rc:
    // align ua[0] straight opposite its bias target (e.g. y=334 on 5T-OTA) so a lower-track ua[2]
    // (e.g. 3AB wrapping beneath OTA at y=398) sits BELOW ua[0] with zero crossings!
    const firstIbiasY = ibiasTargets.length > 0 ? Math.min(...ibiasTargets.map((t) => t.y)) : 334;
    const ua2Suggested = suggestPadY('3A', 380, offchipRcColIdx);
    const ua2Anchor = anchors.find((a) => a.id === 'pad.ua2');
    const isUa2Low = ua2Suggested >= 350;
    if (ibiasTargets.length === 1 && firstIbiasY > ua1Y + 40 && isUa2Low) {
      ua0Y = clampPadY(firstIbiasY, ua1Y + 44, 344);
      ua2Y = Math.max(ua2Y, Math.min(386, ua0Y + 46));
      if (ua2Anchor) ua2Anchor.y = ua2Y;
    } else if (ibiasTargets.length > 1 || firstIbiasY >= Math.min(ua1Y, ua2Y) + 30) {
      ua0Y = Math.min(390, Math.max(ua1Y, ua2Y) + 46);
    } else {
      ua0Y = Math.max(146, Math.min(ua1Y, ua2Y) - 50);
    }
  }

  // Resolve output pad Y positions (rightmost Off-Chip Breadboard) and enforce minimum vertical separation
  const resolvedOutputPads: Array<{ ua: AnalogUaPin; bus: BusId; y: number }> = [];
  if (showRightBreadboard) {
    const x0 = 12 + rightColIdx * COL_W;
    resolvedOutputPads.push(
      ...spacePads(activeOutputPads.map((p) => ({ ...p, y: suggestPadY(p.bus, p.y, rightColIdx) }))),
    );
    for (const p of resolvedOutputPads) {
      anchors.push({
        id: `pad.${p.ua.replace(/[\[\]]/g, '')}`,
        node: `bus:${p.bus}`,
        x: x0 + 43, // 6px overhanging left border (48-6=42), tucked 1px onto pad stroke
        y: p.y,
        dir: 'left',
        bus: p.bus,
        colIndex: rightColIdx,
      });
    }
  }

  const leftBoxBottom = Math.max(
    BREADBOARD_BOT,
    ua1Y + 40,
    ua2Y + 40,
    ...(showUa0Pad ? [ua0Y + 28] : []),
    ...resolvedInputPads.map((p) => p.y + 40),
  );
  const rightBoxBottom = resolvedOutputPads.reduce((acc, p) => Math.max(acc, p.y + 40), BREADBOARD_BOT);
  const breadboardHeight = Math.max(leftBoxBottom, rightBoxBottom) - BREADBOARD_TOP;

  // Full-height "blocking border" for left and right Off-Chip Breadboard boxes spanning all stage elements
  const stageTopY =
    boxObstacles.length > 0 ? Math.min(...boxObstacles.map((o) => o.y1)) : BREADBOARD_TOP;
  const stageBotY =
    boxObstacles.length > 0 ? Math.max(...boxObstacles.map((o) => o.y2)) : 388;
  const minPadTop = Math.min(
    BREADBOARD_TOP,
    ...resolvedInputPads.map((p) => p.y - 62),
    ...resolvedOutputPads.map((p) => p.y - 62),
    ...(showUa0Pad ? [ua0Y - 62] : []),
  );
  const maxPadBot = Math.max(
    ...resolvedInputPads.map((p) => p.y + 34),
    ...resolvedOutputPads.map((p) => p.y + 34),
    ...(showUa0Pad ? [ua0Y + 34] : []),
  );
  const fullBoardTop = Math.max(RAIL_TOP_Y + 26, Math.min(stageTopY, minPadTop));
  const fullBoardBot = Math.min(RAIL_BOT_Y - 14, Math.max(stageBotY, maxPadBot));
  const fullBoardH = Math.max(96, fullBoardBot - fullBoardTop);

  // Determine how IBIAS wires route (direct horizontal, direct inter-column step, or lower rail)
  const ibiasOnly = showUa0Pad && ibiasTargets.length === 1 ? ibiasTargets[0]! : null;
  const ibiasBlocked =
    ibiasOnly !== null &&
    boxObstacles.some((o) => {
      if (o.colIndex >= ibiasOnly.colIndex) return false;
      const oLeft = o.x1 ?? 12 + o.colIndex * COL_W + 14;
      const oRight = o.x2 ?? 12 + (o.colIndex + 1) * COL_W - 14;
      const loY = Math.min(ua0Y, ibiasOnly.y);
      const hiY = Math.max(ua0Y, ibiasOnly.y);
      return oRight > ua0PadX + 4 && oLeft < ibiasOnly.x - 4 && hiY >= o.y1 && loY <= o.y2;
    });
  const ibiasDirectHoriz = ibiasOnly !== null && !ibiasBlocked && Math.abs(ibiasOnly.y - ua0Y) <= 2;
  const ibiasDirectStep = ibiasOnly !== null && !ibiasBlocked && !ibiasDirectHoriz;
  const ibiasUsesLowerRail =
    showUa0Pad && ibiasTargets.length > 0 && !ibiasDirectHoriz && !ibiasDirectStep;
  const ibiasRailY = 424; // 8px above VGND (432), leaving 392..416 for signal tracks

  // Collect visual power-tie drops for bus terminals tied via cfg_bus_pwr (e.g. 4A_VAPWR, 1B_VAPWR, 6A_VGND)
  const busPowerDrops: Array<{ x: number; y1: number; y2: number; rail: 'vapwr' | 'vgnd'; railY: number }> = [];
  for (const a of anchors) {
    if (!a.bus || (a.dir !== 'top' && a.dir !== 'bottom')) continue;
    const netId = netlist.nodeToNet[a.node];
    if (!netId) continue;
    const info = netlist.nets[netId];
    if (!info) continue;
    if (a.dir === 'top' && info.hasVapwr) {
      busPowerDrops.push({ x: a.x, y1: RAIL_TOP_Y, y2: a.y, rail: 'vapwr', railY: RAIL_TOP_Y });
    } else if (a.dir === 'bottom' && info.hasVgnd) {
      busPowerDrops.push({ x: a.x, y1: a.y, y2: RAIL_BOT_Y, rail: 'vgnd', railY: RAIL_BOT_Y });
    }
  }

  // Collect static vertical drops (VGND ties + IBIAS verticals) so signal wires emit hop arcs over them
  const staticVerticals: Array<{ x: number; y1: number; y2: number }> = [];
  const vgndVerticals: Array<{ x: number; y1: number; y2: number }> = [];
  renderIds.forEach((id, rawIdx) => {
    const colIdx = rawIdx + leftOffset;
    const x0 = 12 + colIdx * COL_W;
    const cx = x0 + COL_W / 2;
    if (id === 'offchip_rc') {
      vgndVerticals.push({ x: x0 + 78, y1: 324, y2: RAIL_BOT_Y });
    } else if (id === 'ota_5t') {
      vgndVerticals.push({ x: cx, y1: 360, y2: RAIL_BOT_Y });
    } else if (id === 'cmos_inverter' && fets.nmos_left.gnd_tie?.closed) {
      const sdX = inverterFlipped.get(id) ? cx - 8 : cx + 8;
      vgndVerticals.push({ x: sdX, y1: 352, y2: RAIL_BOT_Y });
    } else if (id === 'nmos_left' || id === 'nmos_right' || id === 'discharge_nmos') {
      const fetId = id === 'discharge_nmos' ? 'nmos_right' : id;
      const fet = fets[fetId];
      if (fet.gnd_tie?.closed) {
        const facing = standaloneFacing.get(id) ?? 'left';
        const sdX = facing === 'right' ? cx - 8 : cx + 8;
        vgndVerticals.push({ x: sdX, y1: 352, y2: RAIL_BOT_Y });
      }
    } else if (id === 'nmos_dp') {
      vgndVerticals.push({ x: cx, y1: 360, y2: RAIL_BOT_Y });
    } else if (id === 'mirn_a' || id === 'mirn_b') {
      vgndVerticals.push({ x: cx, y1: 344, y2: RAIL_BOT_Y });
    } else if (stackedPairs.has(id)) {
      const pair = stackedPairs.get(id)!;
      if (fets[pair.fetId].gnd_tie?.closed) {
        vgndVerticals.push({ x: cx, y1: 352, y2: RAIL_BOT_Y });
      }
    }
  });
  for (const d of busPowerDrops) {
    if (d.rail === 'vgnd') {
      vgndVerticals.push({ x: d.x, y1: d.y1, y2: d.y2 });
    }
  }
  staticVerticals.push(...vgndVerticals);
  if (showUa0Pad && ibiasTargets.length > 0 && !ibiasDirectHoriz) {
    if (ibiasDirectStep && ibiasOnly) {
      const midX =
        ibiasOnly.colIndex > 1
          ? Math.round(ibiasOnly.x - 16)
          : Math.round((ua0PadX + ibiasOnly.x) / 2);
      staticVerticals.push({ x: midX, y1: Math.min(ua0Y, ibiasOnly.y), y2: Math.max(ua0Y, ibiasOnly.y) });
    } else {
      const srcLeadX = ua0PadX + 10;
      staticVerticals.push({ x: srcLeadX, y1: Math.min(ua0Y, ibiasRailY), y2: Math.max(ua0Y, ibiasRailY) });
      for (const t of ibiasTargets) {
        staticVerticals.push({ x: t.x - 10, y1: Math.min(t.y, ibiasRailY), y2: Math.max(t.y, ibiasRailY) });
      }
    }
  }

  const routed = routeSignalWires(anchors, config, netlist, 392, boxObstacles, staticVerticals, {
    minX: 10,
    maxX: svgW - 10,
    minY: RAIL_TOP_Y + 8,
    maxY: ibiasUsesLowerRail ? 416 : 423,
  });

  // Collect vertical signal & VGND lines so horizontal gray IBIAS segments also render clean hop arcs
  const ibiasCrossingsFor = (x1: number, x2: number, y: number): number[] => {
    const loX = Math.min(x1, x2);
    const hiX = Math.max(x1, x2);
    const hits: number[] = [];
    for (const v of vgndVerticals) {
      if (v.x > loX + 2 && v.x < hiX - 2 && y > Math.min(v.y1, v.y2) + 2 && y < Math.max(v.y1, v.y2) - 2) {
        hits.push(v.x);
      }
    }
    for (const w of routed.wires) {
      for (const s of w.segments) {
        if (Math.abs(s.x1 - s.x2) >= 0.5) continue;
        const sx = s.x1;
        if (sx > loX + 2 && sx < hiX - 2 && y > Math.min(s.y1, s.y2) + 2 && y < Math.max(s.y1, s.y2) - 2) {
          hits.push(sx);
        }
      }
    }
    return hits;
  };

  /**
   * Compact inline port dropdown pill straddling a module box border:
   * - edge='left'   -> 1/4 left (outside), 3/4 right (inside)
   * - edge='right'  -> 3/4 left (inside), 1/4 right (outside)
   * - edge='top'    -> 1/4 above (outside), 3/4 below (inside)
   * - edge='bottom' -> 3/4 above (inside), 1/4 below (outside)
   */
  const renderWirePillDropdown = (opts: {
    x: number;
    y: number;
    deviceId: string;
    terminal: string;
    terminalNode: string;
    currentBus: BusId | undefined;
    ariaLabel: string;
    edge: 'left' | 'right' | 'top' | 'bottom';
  }) => {
    const legal = getLegalBusesForTerminal(opts.deviceId, opts.terminal);
    const { displayLabel, selectW, pillW } = measurePill(opts.currentBus);
    const row = opts.currentBus ? getRowFromBus(opts.currentBus) : 1;
    const aaPillColors: Record<number, string> = {
      1: '#0369a1',
      2: '#b45309',
      3: '#6d28d9',
      4: '#0f766e',
      5: '#c2410c',
      6: '#334155',
    };
    const bg = opts.currentBus ? (aaPillColors[row] ?? '#0369a1') : '#475569';
    const lockKey = `${opts.deviceId}.${opts.terminal}`;

    const foX =
      opts.edge === 'left'
        ? opts.x - pillW * 0.25
        : opts.edge === 'right'
          ? opts.x - pillW * 0.75
          : opts.x - pillW / 2;

    const foY =
      opts.edge === 'top'
        ? opts.y - PILL_H * 0.25
        : opts.edge === 'bottom'
          ? opts.y - PILL_H * 0.75
          : opts.y - PILL_H / 2;

    // Legal rows that can be bridged
    const legalRows = [...new Set(legal.map((b) => getRowFromBus(b)))];

    const isLocked = Boolean(config.studio_ui.pin_locks[lockKey]);

    return (
      <foreignObject
        key={lockKey}
        x={foX}
        y={foY - 1}
        width={pillW + 4}
        height={PILL_H + 2}
        style={{ overflow: 'visible' }}
      >
        <div
          data-wire-dropdown={lockKey}
          data-pin-locked={isLocked ? 'true' : undefined}
          title="Right-click for Bus Inspector (Bridge A-B, R_on hops, Pin Lock, Auto-Route)"
          onContextMenu={(e) => {
            e.preventDefault();
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            setPopoverTarget({
              deviceId: opts.deviceId,
              terminal: opts.terminal,
              terminalNode: opts.terminalNode,
              currentBus: opts.currentBus ?? null,
              anchorRect: {
                top: rect.top,
                left: rect.left,
                bottom: rect.bottom,
                right: rect.right,
              },
            });
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: bg,
            borderRadius: '999px',
            padding: '0 6px 0 5px',
            height: `${PILL_H}px`,
            width: `${pillW}px`,
            boxShadow: isLocked
              ? '0 0 0 1.5px #fbbf24, 0 1px 2px rgba(15, 23, 42, 0.24)'
              : '0 1px 2px rgba(15, 23, 42, 0.24)',
          }}
        >
          <select
            aria-label={opts.ariaLabel}
            value={opts.currentBus ?? ''}
            onChange={(e) => {
              const val = (e.currentTarget as HTMLSelectElement).value;
              if (val === 'RAIL_TIE') {
                const isPmos = opts.deviceId.startsWith('pmos_');
                const swId = isPmos ? `${opts.deviceId}.vdd_tie` : `${opts.deviceId}.gnd_tie`;
                studioStore.setPinBusSingle(opts.deviceId, opts.terminal, null);
                studioStore.toggleSwitch(swId);
              } else if (val === '') {
                studioStore.setPinBusSingle(opts.deviceId, opts.terminal, null);
              } else if (val.startsWith('BRIDGE:')) {
                const r = Number(val.slice('BRIDGE:'.length));
                studioStore.assignAndBridgePin(opts.deviceId, opts.terminal, r);
              } else {
                studioStore.setPinBusSingle(opts.deviceId, opts.terminal, val as BusId);
              }
            }}
            style={{
              appearance: 'none',
              WebkitAppearance: 'none',
              background: 'transparent',
              color: '#ffffff',
              border: 'none',
              outline: 'none',
              fontFamily: 'var(--font-mono)',
              fontWeight: 700,
              fontSize: '9.5px',
              lineHeight: `${PILL_H}px`,
              padding: '0 1px',
              margin: 0,
              cursor: 'pointer',
              width: `${selectW}px`,
              textAlign: 'center',
            }}
          >
            <option value="" style={{ background: '#fff', color: '#0f172a' }}>
              NC
            </option>
            {opts.terminal === 'source' && (
              <option value="RAIL_TIE" style={{ background: '#fff', color: '#0f172a' }}>
                {opts.deviceId.startsWith('pmos_') ? 'VAPWR (Tie)' : 'VGND (Tie)'}
              </option>
            )}
            {legal.map((b) => (
              <option key={b} value={b} style={{ background: '#fff', color: '#0f172a' }}>
                {netlist.busLabels[b]}
              </option>
            ))}
            <optgroup label="Auto-Bridge A↔B" style={{ background: '#fff', color: '#0f172a' }}>
              {legalRows.map((r) => (
                <option key={`br-${r}`} value={`BRIDGE:${r}`} style={{ background: '#fff', color: '#0f172a' }}>
                  {r}AB (Bridge)
                </option>
              ))}
            </optgroup>
          </select>
          <span
            aria-hidden="true"
            style={{ color: 'rgba(255,255,255,0.85)', fontSize: '8px', pointerEvents: 'none', marginLeft: '-3px' }}
          >
            ▾
          </span>
        </div>
      </foreignObject>
    );
  };

  // Collect port dropdown pills so they always render on the very top layer above wires
  const pillNodes: JSX.Element[] = [];

  const hasOffchip = orderedIds.includes('offchip_rc');

  return (
    <div
      class="panel-card"
      data-testid="schematic-drop-zone"
      {...dropHandlers}
      style={{
        padding: '10px',
        overflowX: 'auto',
        marginBottom: 0,
        background: isDragOver ? '#eff6ff' : '#ffffff',
        outline: isDragOver ? '2px dashed var(--accent-primary)' : undefined,
        outlineOffset: '-2px',
        transition: 'background 120ms ease',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
        <strong style={{ fontSize: '12px' }}>
          Schematic Editor — Current-Flow Swimlanes Mode
        </strong>
        <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
          Right-click pill: Bridge · R_on · Lock · Auto-Route &nbsp;|&nbsp; Dot-PMOS (○—|) · No-Dot-NMOS (—|)
        </span>
      </div>

      <svg
        width="100%"
        viewBox={`0 0 ${svgW} ${SVG_H}`}
        style={{ display: 'block', height: 'auto', maxHeight: 'calc(100vh - 180px)' }}
        aria-label="Current-Flow Swimlanes Schematic"
      >
        {/* 1. Swimlane dashed column dividers & headers */}
        {showLeftInputBreadboard && (
          <g data-stage-id="offchip_in">
            <rect
              x={12 + 3}
              y={8}
              width={COL_W - 6}
              height={SVG_H - 16}
              rx="8"
              fill="none"
              stroke="#e2e8f0"
              stroke-width="1.2"
              stroke-dasharray="4 4"
            />
            <text
              x={12 + COL_W / 2}
              y={26}
              text-anchor="middle"
              font-size="11"
              font-weight="700"
              fill="#334155"
            >
              1. Off-Chip Inputs
            </text>
          </g>
        )}
        {renderIds.map((id, rawIdx) => {
          const idx = rawIdx + leftOffset;
          const x0 = 12 + idx * COL_W;
          const b = blockMap.get(id)!;
          const pair = stackedPairs.get(id);
          const headerLabel = pair ? `Active Load (${pair.mirId} / ${pair.fetId})` : b.label;
          return (
            <g key={id} data-stage-id={id}>
              <rect
                x={x0 + 3}
                y={8}
                width={COL_W - 6}
                height={SVG_H - 16}
                rx="8"
                fill="none"
                stroke="#e2e8f0"
                stroke-width="1.2"
                stroke-dasharray="4 4"
              />
              <text
                x={x0 + COL_W / 2}
                y={26}
                text-anchor="middle"
                font-size="11"
                font-weight="700"
                fill="#334155"
              >
                ⋮⋮ {idx + 1}. {headerLabel}
              </text>
            </g>
          );
        })}

        {/* 2. Continuous Top VAPWR (+3.3V) & Bottom VGND (0.0V) Power Rails */}
        <line x1="28" y1={RAIL_TOP_Y} x2={svgW - 28} y2={RAIL_TOP_Y} stroke="#dc2626" stroke-width="2.6" />
        <text
          x={svgW / 2}
          y={RAIL_TOP_Y - 7}
          text-anchor="middle"
          font-size="11"
          font-weight="700"
          font-family="monospace"
          fill="#dc2626"
        >
          {supplyLabel}
        </text>

        <line x1="28" y1={RAIL_BOT_Y} x2={svgW - 28} y2={RAIL_BOT_Y} stroke="#1e293b" stroke-width="2.6" />
        {/* Ground symbol (facing down) */}
        <line x1={svgW / 2} y1={RAIL_BOT_Y} x2={svgW / 2} y2={RAIL_BOT_Y + 8} stroke="#1e293b" stroke-width="2" />
        <line x1={svgW / 2 - 12} y1={RAIL_BOT_Y + 8} x2={svgW / 2 + 12} y2={RAIL_BOT_Y + 8} stroke="#1e293b" stroke-width="2" />
        <line x1={svgW / 2 - 7} y1={RAIL_BOT_Y + 12} x2={svgW / 2 + 7} y2={RAIL_BOT_Y + 12} stroke="#1e293b" stroke-width="1.8" />
        <line x1={svgW / 2 - 3} y1={RAIL_BOT_Y + 16} x2={svgW / 2 + 3} y2={RAIL_BOT_Y + 16} stroke="#1e293b" stroke-width="1.6" />
        <text
          x={svgW / 2 + 20}
          y={RAIL_BOT_Y + 14}
          text-anchor="start"
          font-size="11"
          font-weight="700"
          font-family="monospace"
          fill="#1e293b"
        >
          VGND (0.0V)
        </text>

        {/* Rightmost Off-Chip Output Breadboard column header */}
        {showRightBreadboard && (() => {
          const x0 = 12 + rightColIdx * COL_W;
          return (
            <g data-stage-id="offchip_out">
              <rect
                x={x0 + 3}
                y={8}
                width={COL_W - 6}
                height={SVG_H - 16}
                rx="8"
                fill="none"
                stroke="#e2e8f0"
                stroke-width="1.2"
                stroke-dasharray="4 4"
              />
              <text
                x={x0 + COL_W / 2}
                y={26}
                text-anchor="middle"
                font-size="11"
                font-weight="700"
                fill="#334155"
              >
                {rightColIdx + 1}. Off-Chip Outputs
              </text>
            </g>
          );
        })()}

        {/* External feedback loop line under VGND (PDF Fig. 3) */}
        {hasOffchip && resolvedOutputPads.some((p) => p.ua === 'ua[5]') && (() => {
          const ua5 = resolvedOutputPads.find((p) => p.ua === 'ua[5]')!;
          const outPadRightX = 12 + rightColIdx * COL_W + 64;
          const outEdgeX = 12 + rightColIdx * COL_W + COL_W - 14;
          return (
            <g>
              <path
                d={`M ${outPadRightX} ${ua5.y} L ${outEdgeX} ${ua5.y} L ${outEdgeX} 464 L ${
                  12 + orderedIds.indexOf('offchip_rc') * COL_W + 78
                } 464 L ${12 + orderedIds.indexOf('offchip_rc') * COL_W + 78} 438`}
                fill="none"
                stroke="#94a3b8"
                stroke-width="1.4"
                stroke-dasharray="4 3"
              />
              <text x={svgW * 0.3} y={461} font-size="9" font-family="monospace" fill="#64748b">
                External feedback loop to V_C (ua[5]/{pcb('ua[5]')} → ua[1]/{pcb('ua[1]')})
              </text>
            </g>
          );
        })()}

        {/* 3. Stage Symbols & Vertical Rail Drops (drawn before wires so wires are never hidden behind white card fills) */}
        {showLeftInputBreadboard && (() => {
          const x0 = 12; // col 0
          const boxTop = fullBoardTop;
          const boxH = fullBoardH;
          return (
            <g>
              <rect
                x={x0 + 30}
                y={boxTop}
                width={154}
                height={boxH}
                rx="8"
                fill="#f8fafc"
                stroke="#94a3b8"
                stroke-width="1.3"
                stroke-dasharray="4 3"
              />
              <text x={x0 + 107} y={boxTop + 20} text-anchor="middle" font-size="10" font-weight="700" fill="#334155">
                Off-Chip Breadboard
              </text>
              <text x={x0 + 107} y={boxTop + 33} text-anchor="middle" font-size="8.2" fill="#64748b">
                Inputs & Dual-Use
              </text>
              {resolvedInputPads.map((p) => {
                const row = getRowFromBus(p.bus);
                const padColor = getBusLineHex(row, p.bus.endsWith('A') ? 'A' : 'B', false);
                return (
                  <g key={p.ua}>
                    <rect
                      x={x0 + 174}
                      y={p.y - 8}
                      width="16"
                      height="16"
                      rx="2"
                      fill="#ffffff"
                      stroke={padColor}
                      stroke-width="1.8"
                    />
                    <text
                      x={x0 + 166}
                      y={p.y - 2}
                      text-anchor="end"
                      font-size="9"
                      font-family="monospace"
                      font-weight="700"
                      fill="#0f172a"
                    >
                      {p.ua} · Pin {pcb(p.ua)}
                    </text>
                    <text
                      x={x0 + 166}
                      y={p.y + 9}
                      text-anchor="end"
                      font-size="8"
                      font-family="monospace"
                      fill="#64748b"
                    >
                      Bus {netlist.busLabels[p.bus]}{p.dualUse ? ' (in/out)' : ''}
                    </text>
                  </g>
                );
              })}
              {showUa0Pad && (
                <g data-testid="pad-ua0-ibias">
                  <rect
                    x={x0 + 174}
                    y={ua0Y - 8}
                    width="16"
                    height="16"
                    rx="2"
                    fill="#f1f5f9"
                    stroke="#475569"
                    stroke-width="1.8"
                  />
                  <text
                    x={x0 + 166}
                    y={ua0Y - 2}
                    text-anchor="end"
                    font-size="9"
                    font-family="monospace"
                    font-weight="700"
                    fill="#0f172a"
                  >
                    ua[0] · Pin {pcb('ua[0]')}
                  </text>
                  <text
                    x={x0 + 166}
                    y={ua0Y + 9}
                    text-anchor="end"
                    font-size="8"
                    font-family="monospace"
                    fill="#64748b"
                  >
                    IBIAS (fixed)
                  </text>
                </g>
              )}
            </g>
          );
        })()}
        {renderIds.map((id, rawIdx) => {
          const idx = rawIdx + leftOffset;
          const x0 = 12 + idx * COL_W;
          const cx = x0 + COL_W / 2;

          if (id === 'offchip_rc') {
            return (
              <g key={id}>
                <rect
                  x={x0 + 18}
                  y={BREADBOARD_TOP}
                  width={136}
                  height={breadboardHeight}
                  rx="8"
                  fill="#f8fafc"
                  stroke="#94a3b8"
                  stroke-width="1.3"
                  stroke-dasharray="4 3"
                />
                {/* R_ext from VAPWR down to V_C (drawn before title mask) */}
                <line x1={x0 + 78} y1={RAIL_TOP_Y} x2={x0 + 78} y2={156} stroke="#dc2626" stroke-width="2" />
                <rect x={x0 + 28} y={BREADBOARD_TOP + 8} width="116" height="17" rx="4" fill="#f8fafc" />
                <text x={x0 + 86} y={BREADBOARD_TOP + 20} text-anchor="middle" font-size="10" font-weight="700" fill="#334155">
                  Off-Chip Breadboard
                </text>
                <polyline
                  points={`${x0 + 78},156 ${x0 + 72},162 ${x0 + 84},170 ${x0 + 72},178 ${x0 + 84},186 ${x0 + 72},194 ${x0 + 78},200`}
                  fill="none"
                  stroke="#334155"
                  stroke-width="1.8"
                />
                <text x={x0 + 92} y={178} font-size="10" font-weight="700" fill="#334155">
                  R_ext
                </text>
                <text x={x0 + 92} y={190} font-size="9" fill="#64748b">
                  (100kΩ)
                </text>
                <line x1={x0 + 78} y1={200} x2={x0 + 78} y2={316} stroke="#334155" stroke-width="1.8" />
                {/* V_C node dot + ua[1] pad */}
                <circle cx={x0 + 78} cy={ua1Y} r="3.5" fill="#0284c7" />
                <text x={x0 + 36} y={ua1Y - 4} font-size="10" font-weight="700" fill="#0f172a">
                  V_C
                </text>
                <text x={x0 + 26} y={ua1Y + 8} font-size="8" fill="#64748b">
                  RC Timing
                </text>
                <line x1={x0 + 78} y1={ua1Y} x2={x0 + 160} y2={ua1Y} stroke="#0284c7" stroke-width="2" />
                <rect x={x0 + 144} y={ua1Y - 8} width="16" height="16" rx="2" fill="#fff" stroke="#334155" stroke-width="1.5" />
                <text x={x0 + 152} y={ua1Y + 19} text-anchor="middle" font-size="8.5" font-family="monospace" font-weight="700" fill="#334155">
                  ua[1]
                </text>
                <text x={x0 + 152} y={ua1Y + 29} text-anchor="middle" font-size="8" font-family="monospace" fill="#64748b">
                  Pin {pcb('ua[1]')}
                </text>

                {/* C_ext from V_C down to VGND */}
                <line x1={x0 + 66} y1={316} x2={x0 + 90} y2={316} stroke="#334155" stroke-width="2.2" />
                <line x1={x0 + 66} y1={324} x2={x0 + 90} y2={324} stroke="#334155" stroke-width="2.2" />
                <text x={x0 + 60} y={319} text-anchor="end" font-size="9.5" font-weight="700" fill="#334155">
                  C_ext
                </text>
                <text x={x0 + 60} y={331} text-anchor="end" font-size="8.5" fill="#64748b">
                  (10nF)
                </text>
                <line x1={x0 + 78} y1={324} x2={x0 + 78} y2={RAIL_BOT_Y} stroke="#1e293b" stroke-width="2" />

                {/* ua[2] threshold pad */}
                <rect x={x0 + 144} y={ua2Y - 8} width="16" height="16" rx="2" fill="#fff" stroke="#334155" stroke-width="1.5" />
                <rect x={x0 + 86} y={ua2Y - 10} width="54" height="20" rx="2" fill="#f8fafc" />
                <text x={x0 + 139} y={ua2Y - 2} text-anchor="end" font-size="8" font-family="monospace" font-weight="700" fill="#334155">
                  ua[2] · {pcb('ua[2]')}
                </text>
                <text x={x0 + 139} y={ua2Y + 7} text-anchor="end" font-size="7" font-family="monospace" fill="#64748b">
                  Bus 3A
                </text>

                {/* Fixed ua[0] (IBIAS) reference pad when any IBIAS-biased device is active */}
                {showUa0Pad && (
                  <g data-testid="pad-ua0-ibias-rc">
                    <rect x={x0 + 144} y={ua0Y - 8} width="16" height="16" rx="2" fill="#f1f5f9" stroke="#475569" stroke-width="1.8" />
                    <rect x={x0 + 86} y={ua0Y - 10} width="54" height="20" rx="2" fill="#f8fafc" />
                    <text x={x0 + 139} y={ua0Y - 2} text-anchor="end" font-size="7.5" font-family="monospace" font-weight="700" fill="#334155">
                      ua[0] · {pcb('ua[0]')}
                    </text>
                    <text x={x0 + 139} y={ua0Y + 7} text-anchor="end" font-size="7" font-family="monospace" fill="#64748b">
                      IBIAS
                    </text>
                  </g>
                )}
              </g>
            );
          }

          if (id === 'ota_5t') {
            const leftTie = ota.pmos_active_load.left_diode_tie.closed;
            const rightTie = ota.pmos_active_load.right_diode_tie.closed;
            const floating = !leftTie && !rightTie;

            return (
              <g key={id}>
                <rect
                  x={x0 + 14}
                  y={96}
                  width={COL_W - 28}
                  height={284}
                  rx="8"
                  fill="none"
                  stroke="#cbd5e1"
                  stroke-width="1.3"
                />

                {/* VAPWR vertical feeds to PMOS active load (drawn behind title mask) */}
                <line x1={cx - 46} y1={RAIL_TOP_Y} x2={cx - 46} y2={132} stroke="#dc2626" stroke-width="2" />
                <line x1={cx + 46} y1={RAIL_TOP_Y} x2={cx + 46} y2={132} stroke="#dc2626" stroke-width="2" />

                {/* White mask behind stage title so rail lines never strike through text */}
                <rect x={cx - 72} y={102} width="144" height="17" rx="4" fill="#ffffff" />
                <text x={cx} y={114} text-anchor="middle" font-size="10" font-weight="700" fill="#334155">
                  Stage: 5T-OTA Comparator
                </text>
                <foreignObject x={x0 + COL_W - 38} y={98} width="20" height="20">
                  <button
                    type="button"
                    aria-label="Remove 5T-OTA from schematic"
                    title="Remove 5T-OTA"
                    onClick={() => studioStore.removeDevice('ota_5t')}
                    style={{
                      width: '18px',
                      height: '18px',
                      borderRadius: '999px',
                      border: '1px solid #fca5a5',
                      background: '#fef2f2',
                      color: '#991b1b',
                      fontSize: '11px',
                      lineHeight: '16px',
                      fontWeight: 700,
                      padding: 0,
                      cursor: 'pointer',
                    }}
                  >
                    ×
                  </button>
                </foreignObject>

                {/* Active load PMOS pair: gates face INWARD (M1 facing right, M2 facing left) */}
                <InlineMosfet cx={cx - 38} cy={158} polarity="pmos" facing="right" />
                <InlineMosfet cx={cx + 38} cy={158} polarity="pmos" facing="left" />

                {/* Permanently joined PMOS mirror gate strictly BETWEEN M1 and M2 (zero overlap!) */}
                <line
                  x1={cx - 10}
                  y1={158}
                  x2={cx + 10}
                  y2={158}
                  stroke={floating ? '#d97706' : '#334155'}
                  stroke-width="1.8"
                  stroke-dasharray={floating ? '3 2' : undefined}
                />
                {/* Clickable Left Diode Tie (ctrl[190]) dropping cleanly below M1 */}
                <line
                  x1={cx}
                  y1={158}
                  x2={cx}
                  y2={198}
                  stroke={leftTie ? '#16a34a' : '#cbd5e1'}
                  stroke-width="1.8"
                />
                <line
                  x1={cx - 46}
                  y1={198}
                  x2={cx}
                  y2={198}
                  stroke={leftTie ? '#16a34a' : '#cbd5e1'}
                  stroke-width="1.8"
                />
                <circle
                  cx={cx - 22}
                  cy={198}
                  r="4.5"
                  fill={leftTie ? '#16a34a' : '#fff'}
                  stroke="#0f172a"
                  stroke-width="1.4"
                  style={{ cursor: 'pointer' }}
                  tabIndex={0}
                  role="switch"
                  aria-checked={leftTie}
                  aria-label={`5T-OTA Left Diode Tie ctrl[190] ${leftTie ? 'Closed' : 'Open'}`}
                  onClick={() => studioStore.toggleSwitch('ota.left_diode_tie')}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      studioStore.toggleSwitch('ota.left_diode_tie');
                    }
                  }}
                >
                  <title>Toggle 5T-OTA Left Diode Tie (ctrl[190])</title>
                </circle>

                {/* Drain-to-drain links between PMOS load and NMOS diff pair */}
                <line x1={cx - 46} y1={184} x2={cx - 46} y2={226} stroke="#334155" stroke-width="1.8" />
                <line x1={cx + 46} y1={184} x2={cx + 46} y2={226} stroke="#334155" stroke-width="1.8" />

                {/* Output D- wire stub to active output box edge */}
                {(() => {
                  const swapped = Boolean(diffSwapped.get('ota_5t'));
                  const outNodeX = swapped ? cx - 46 : cx + 46;
                  const outEdgeX = swapped ? x0 + 14 : x0 + COL_W - 14;
                  return (
                    <>
                      <circle cx={outNodeX} cy={204} r="3.2" fill="#b45309" />
                      <line x1={outNodeX} y1={204} x2={outEdgeX} y2={204} stroke="#b45309" stroke-width="2" />
                    </>
                  );
                })()}

                {/* NMOS diff pair inputs (4x fixed): gates face OUTWARD */}
                <InlineMosfet cx={cx - 54} cy={252} polarity="nmos" facing="left" />
                <InlineMosfet cx={cx + 54} cy={252} polarity="nmos" facing="right" />
                {/* Internal gate stubs extending seamlessly to box borders */}
                <line x1={x0 + 14} y1={252} x2={cx - 82} y2={252} stroke="#334155" stroke-width="1.8" />
                <line x1={cx + 82} y1={252} x2={x0 + COL_W - 14} y2={252} stroke="#334155" stroke-width="1.8" />

                {/* Common source tail node */}
                <line x1={cx - 46} y1={278} x2={cx - 46} y2={292} stroke="#334155" stroke-width="1.8" />
                <line x1={cx + 46} y1={278} x2={cx + 46} y2={292} stroke="#334155" stroke-width="1.8" />
                <line x1={cx - 46} y1={292} x2={cx + 46} y2={292} stroke="#334155" stroke-width="1.8" />
                <line x1={cx} y1={292} x2={cx} y2={308} stroke="#334155" stroke-width="1.8" />

                {/* Tail NMOS hardwired to ua[0] (NO dropdown!) */}
                <InlineMosfet cx={cx - 8} cy={334} polarity="nmos" facing="left" />
                <line x1={cx} y1={360} x2={cx} y2={RAIL_BOT_Y} stroke="#1e293b" stroke-width="2" />
                <g data-testid="ota-tail-hardwired">
                  <line x1={x0 + 14} y1={334} x2={cx - 36} y2={334} stroke="#64748b" stroke-width="1.6" stroke-dasharray="4 3" />
                  <circle cx={x0 + 14} cy={334} r="2.8" fill="#475569" />
                  <text x={cx - 98} y={328} font-size="8" font-family="monospace" font-weight="700" fill="#334155">
                    IBIAS
                  </text>
                  <text x={cx - 98} y={345} font-size="7.2" font-family="monospace" fill="#64748b">
                    ua[0] · {pcb('ua[0]')}
                  </text>
                </g>
                <InlineWidthBadge
                  x={cx + 24}
                  y={334}
                  mult={ota.tail_current_source.mult}
                  legalMults={[2, 4, 6, 8]}
                  label="Tail"
                  onChange={(m) => studioStore.setDeviceMult('ota_5t', m)}
                />

                {/* Port dropdowns straddling box edges (1/4 outside, 3/4 inside) */}
                {(() => {
                  const boxLeft = x0 + 14;
                  const boxRight = x0 + COL_W - 14;
                  const swapped = Boolean(diffSwapped.get('ota_5t'));
                  pillNodes.push(
                    renderWirePillDropdown({
                      x: swapped ? boxRight : boxLeft,
                      y: 252,
                      deviceId: 'ota_5t',
                      terminal: 'left.gate',
                      terminalNode: 'ota_5t.left.gate',
                      currentBus: ota.left.gate[0],
                      ariaLabel: 'OTA Left Gate Bus',
                      edge: swapped ? 'right' : 'left',
                    }),
                    renderWirePillDropdown({
                      x: swapped ? boxLeft : boxRight,
                      y: 252,
                      deviceId: 'ota_5t',
                      terminal: 'right.gate',
                      terminalNode: 'ota_5t.right.gate',
                      currentBus: ota.right.gate[0],
                      ariaLabel: 'OTA Right Gate Bus',
                      edge: swapped ? 'left' : 'right',
                    }),
                    renderWirePillDropdown({
                      x: swapped ? boxLeft : boxRight,
                      y: 204,
                      deviceId: 'ota_5t',
                      terminal: 'right.drain',
                      terminalNode: 'ota_5t.right.drain',
                      currentBus: ota.right.drain[0],
                      ariaLabel: 'OTA Right Drain Bus',
                      edge: swapped ? 'left' : 'right',
                    }),
                  );
                  return null;
                })()}
              </g>
            );
          }

          if (id === 'cmos_inverter') {
            const pl = fets.pmos_left;
            const nl = fets.nmos_left;
            const boxLeft = x0 + 26;
            const boxRight = x0 + COL_W - 26;
            const flipped = Boolean(inverterFlipped.get(id));
            const facing: 'left' | 'right' = flipped ? 'right' : 'left';
            const outEdge: 'left' | 'right' = flipped ? 'left' : 'right';
            const sdX = flipped ? cx - 8 : cx + 8;
            const gateEdgeX = flipped ? boxRight : boxLeft;
            const outEdgeX = flipped ? boxLeft : boxRight;
            const badgeX = flipped ? cx - 88 : cx + 28;
            const sharedDrainBus = nl.drain[0] ?? pl.drain[0];
            const sharedDrainColor = sharedDrainBus
              ? getBusLineHex(
                  getRowFromBus(sharedDrainBus),
                  sharedDrainBus.endsWith('A') ? 'A' : 'B',
                  true,
                )
              : '#64748b';
            return (
              <g key={id} data-flipped={flipped ? 'true' : 'false'}>
                {/* Subtle outer CMOS Inverter module frame so output pill straddles its edge */}
                <rect
                  x={boxLeft}
                  y={114}
                  width={COL_W - 52}
                  height={274}
                  rx="9"
                  fill="#ffffff"
                  stroke="#cbd5e1"
                  stroke-width="1.3"
                />
                {/* PMOS Pull-Up inner box */}
                <rect x={boxLeft + 4} y={118} width={COL_W - 60} height={112} rx="6" fill="#fff" stroke="#e2e8f0" stroke-width="1.1" />
                {pl.vdd_tie?.closed && (
                  <line x1={sdX} y1={RAIL_TOP_Y} x2={sdX} y2={148} stroke="#dc2626" stroke-width="2" />
                )}
                <rect x={boxLeft + 8} y={124} width={COL_W - 88} height="15" rx="3" fill="#ffffff" />
                <text x={boxLeft + 10} y={135} text-anchor="start" font-size="9.2" font-weight="700" fill="#334155">
                  PMOS Pull-Up [pmos_left]
                </text>
                <foreignObject x={x0 + COL_W - 52} y={121} width="20" height="20">
                  <button
                    type="button"
                    aria-label="Remove pmos_left from schematic"
                    title="Remove pmos_left"
                    onClick={() => studioStore.removeDevice('pmos_left')}
                    style={{
                      width: '17px',
                      height: '17px',
                      borderRadius: '999px',
                      border: '1px solid #fca5a5',
                      background: '#fef2f2',
                      color: '#991b1b',
                      fontSize: '10px',
                      lineHeight: '15px',
                      fontWeight: 700,
                      padding: 0,
                      cursor: 'pointer',
                    }}
                  >
                    ×
                  </button>
                </foreignObject>
                <InlineMosfet cx={cx} cy={174} polarity="pmos" facing={facing} />
                <line x1={gateEdgeX} y1={174} x2={flipped ? cx + 28 : cx - 28} y2={174} stroke="#334155" stroke-width="1.8" />
                <InlineWidthBadge
                  x={badgeX}
                  y={174}
                  mult={pl.mult}
                  legalMults={[1, 2, 3, 4]}
                  label="PMOS Left"
                  onChange={(m) => studioStore.setDeviceMult('pmos_left', m)}
                />

                {/* Shared Drain center vertical wire + single color-matched stub to box border */}
                <line x1={sdX} y1={200} x2={sdX} y2={300} stroke="#334155" stroke-width="2" />
                <circle cx={sdX} cy={250} r="3.5" fill={sharedDrainColor} />
                <line x1={sdX} y1={250} x2={outEdgeX} y2={250} stroke={sharedDrainColor} stroke-width="2.2" />

                {/* NMOS Pull-Down inner box */}
                <rect x={boxLeft + 4} y={272} width={COL_W - 60} height={112} rx="6" fill="#fff" stroke="#e2e8f0" stroke-width="1.1" />
                <rect x={boxLeft + 8} y={278} width={COL_W - 88} height="15" rx="3" fill="#ffffff" />
                <text x={boxLeft + 10} y={289} text-anchor="start" font-size="9.2" font-weight="700" fill="#334155">
                  NMOS Pull-Down [nmos_left]
                </text>
                <foreignObject x={x0 + COL_W - 52} y={275} width="20" height="20">
                  <button
                    type="button"
                    aria-label="Remove nmos_left from schematic"
                    title="Remove nmos_left"
                    onClick={() => studioStore.removeDevice('nmos_left')}
                    style={{
                      width: '17px',
                      height: '17px',
                      borderRadius: '999px',
                      border: '1px solid #fca5a5',
                      background: '#fef2f2',
                      color: '#991b1b',
                      fontSize: '10px',
                      lineHeight: '15px',
                      fontWeight: 700,
                      padding: 0,
                      cursor: 'pointer',
                    }}
                  >
                    ×
                  </button>
                </foreignObject>
                <InlineMosfet cx={cx} cy={326} polarity="nmos" facing={facing} />
                <line x1={gateEdgeX} y1={326} x2={flipped ? cx + 28 : cx - 28} y2={326} stroke="#334155" stroke-width="1.8" />
                {nl.gnd_tie?.closed && (
                  <line x1={sdX} y1={352} x2={sdX} y2={RAIL_BOT_Y} stroke="#1e293b" stroke-width="2" />
                )}
                <InlineWidthBadge
                  x={badgeX}
                  y={326}
                  mult={nl.mult}
                  legalMults={[1, 2, 3, 4]}
                  label="NMOS Left"
                  onChange={(m) => studioStore.setDeviceMult('nmos_left', m)}
                />

                {/* Port dropdowns straddling outer inverter box edges (1/4 outside, 3/4 inside) */}
                {(() => {
                  pillNodes.push(
                    renderWirePillDropdown({
                      x: gateEdgeX,
                      y: 174,
                      deviceId: 'pmos_left',
                      terminal: 'gate',
                      terminalNode: 'pmos_left.gate',
                      currentBus: pl.gate[0],
                      ariaLabel: 'PMOS Left Gate Bus',
                      edge: facing,
                    }),
                    renderWirePillDropdown({
                      x: gateEdgeX,
                      y: 326,
                      deviceId: 'nmos_left',
                      terminal: 'gate',
                      terminalNode: 'nmos_left.gate',
                      currentBus: nl.gate[0],
                      ariaLabel: 'NMOS Left Gate Bus',
                      edge: facing,
                    }),
                    renderWirePillDropdown({
                      x: outEdgeX,
                      y: 250,
                      deviceId: 'nmos_left',
                      terminal: 'drain',
                      terminalNode: 'nmos_left.drain',
                      currentBus: sharedDrainBus,
                      ariaLabel: 'NMOS Left Drain Bus',
                      edge: outEdge,
                    }),
                  );
                  return null;
                })()}
              </g>
            );
          }

          if (id === 'discharge_nmos' || id === 'nmos_right' || id === 'pmos_right' || id === 'pmos_left' || id === 'nmos_left') {
            const fetId = id === 'discharge_nmos' ? 'nmos_right' : id;
            const fet = fets[fetId as keyof typeof fets];
            const isPmos = fet.type === 'pmos_programmable';
            const cy = standaloneCy.get(id) ?? (isPmos ? 174 : 326);
            const facing = standaloneFacing.get(id) ?? 'left';
            const sdX = facing === 'right' ? cx - 8 : cx + 8;
            const boxLeft = x0 + 26;
            const boxRight = x0 + COL_W - 26;
            const boxTop = cy - 58;
            const boxBot = cy + 62;
            const titleText = id === 'discharge_nmos' ? 'NMOS Discharge [M_DISCH]' : fetId;
            const widthBadgeX = facing === 'right' ? cx - 88 : cx + 22;

            return (
              <g key={id}>
                {id === 'discharge_nmos' && cy > 250 && !config.studio_ui.placed_devices.pmos_right && (
                  <g>
                    <rect
                      x={x0 + 28}
                      y={118}
                      width={COL_W - 56}
                      height={108}
                      rx="8"
                      fill="#f8fafc"
                      stroke="#cbd5e1"
                      stroke-width="1.4"
                      stroke-dasharray="4 4"
                    />
                    <text x={cx} y={168} text-anchor="middle" font-size="10" fill="#94a3b8">
                      Drop PMOS here
                    </text>
                    <text x={cx} y={182} text-anchor="middle" font-size="9" fill="#94a3b8">
                      — optional pull-up
                    </text>
                  </g>
                )}

                <rect
                  x={boxLeft}
                  y={boxTop}
                  width={COL_W - 52}
                  height={boxBot - boxTop}
                  rx="8"
                  fill="#fff"
                  stroke="#cbd5e1"
                  stroke-width="1.2"
                />

                {isPmos && fet.vdd_tie?.closed && (
                  <line x1={sdX} y1={RAIL_TOP_Y} x2={sdX} y2={cy - 26} stroke="#dc2626" stroke-width="2" />
                )}
                {!isPmos && fet.gnd_tie?.closed && (
                  <line x1={sdX} y1={cy + 26} x2={sdX} y2={RAIL_BOT_Y} stroke="#1e293b" stroke-width="2" />
                )}
                {isPmos && !fet.vdd_tie?.closed && (
                  <line x1={sdX} y1={boxTop} x2={sdX} y2={cy - 26} stroke="#334155" stroke-width="1.8" />
                )}
                {!isPmos && !fet.gnd_tie?.closed && (
                  <line x1={sdX} y1={cy + 26} x2={sdX} y2={boxBot} stroke="#334155" stroke-width="1.8" />
                )}

                {/* Title placed clearly below any top-edge pill with a white mask behind vertical S/D stubs */}
                {(() => {
                  const railTieClosed = Boolean(isPmos ? fet.vdd_tie?.closed : fet.gnd_tie?.closed);
                  const titleY = isPmos && railTieClosed ? boxTop + 15 : cy - 31;
                  return (
                    <>
                      <rect
                        x={boxLeft + 6}
                        y={titleY - 10}
                        width={Math.max(36, Math.round(titleText.length * 5.6 + 6))}
                        height="13"
                        rx="2"
                        fill="#ffffff"
                      />
                      <text
                        x={boxLeft + 8}
                        y={titleY}
                        text-anchor="start"
                        font-size="9.5"
                        font-weight="700"
                        fill="#334155"
                      >
                        {titleText}
                      </text>
                    </>
                  );
                })()}
                <foreignObject x={x0 + COL_W - 48} y={boxTop + 4} width="20" height="20">
                  <button
                    type="button"
                    aria-label={`Remove ${fetId} from schematic`}
                    title={`Remove ${fetId}`}
                    onClick={() => studioStore.removeDevice(fetId)}
                    style={{
                      width: '17px',
                      height: '17px',
                      borderRadius: '999px',
                      border: '1px solid #fca5a5',
                      background: '#fef2f2',
                      color: '#991b1b',
                      fontSize: '10px',
                      lineHeight: '15px',
                      fontWeight: 700,
                      padding: 0,
                      cursor: 'pointer',
                    }}
                  >
                    ×
                  </button>
                </foreignObject>

                <InlineMosfet cx={cx} cy={cy} polarity={isPmos ? 'pmos' : 'nmos'} facing={facing} />
                {/* Internal gate stub extending seamlessly to the box border */}
                {facing === 'right' ? (
                  <line x1={cx + 28} y1={cy} x2={boxRight} y2={cy} stroke="#334155" stroke-width="1.8" />
                ) : (
                  <line x1={boxLeft} y1={cy} x2={cx - 28} y2={cy} stroke="#334155" stroke-width="1.8" />
                )}
                {/* Internal drain stub extending cleanly to top/bottom box border */}
                {isPmos ? (
                  <line x1={sdX} y1={cy + 26} x2={sdX} y2={boxBot} stroke="#334155" stroke-width="1.8" />
                ) : (
                  <line x1={sdX} y1={boxTop} x2={sdX} y2={cy - 26} stroke="#334155" stroke-width="2" />
                )}

                <InlineWidthBadge
                  x={widthBadgeX}
                  y={cy}
                  mult={fet.mult}
                  legalMults={[1, 2, 3, 4]}
                  label={fetId}
                  onChange={(m) => studioStore.setDeviceMult(fetId, m)}
                />

                {(() => {
                  const railTieClosed = Boolean(isPmos ? fet.vdd_tie?.closed : fet.gnd_tie?.closed);
                  pillNodes.push(
                    renderWirePillDropdown({
                      x: facing === 'right' ? boxRight : boxLeft,
                      y: cy,
                      deviceId: fetId,
                      terminal: 'gate',
                      terminalNode: `${fetId}.gate`,
                      currentBus: fet.gate[0],
                      ariaLabel: `${fetId} Gate Bus`,
                      edge: facing,
                    }),
                    renderWirePillDropdown({
                      x: sdX,
                      y: isPmos ? boxBot : boxTop,
                      deviceId: fetId,
                      terminal: 'drain',
                      terminalNode: `${fetId}.drain`,
                      currentBus: fet.drain[0],
                      ariaLabel: `${fetId} Drain Bus`,
                      edge: isPmos ? 'bottom' : 'top',
                    }),
                  );
                  if (!railTieClosed) {
                    pillNodes.push(
                      renderWirePillDropdown({
                        x: sdX,
                        y: isPmos ? boxTop : boxBot,
                        deviceId: fetId,
                        terminal: 'source',
                        terminalNode: `${fetId}.source`,
                        currentBus: fet.source[0],
                        ariaLabel: `${fetId} Source Bus`,
                        edge: isPmos ? 'top' : 'bottom',
                      }),
                    );
                  }
                  return null;
                })()}
              </g>
            );
          }

          if (id === 'pmos_dp' || id === 'nmos_dp') {
            const dp = config.devices.diff_pairs[id];
            const isPmos = id === 'pmos_dp';
            const railY = isPmos ? RAIL_TOP_Y : RAIL_BOT_Y;
            const railColor = isPmos ? '#dc2626' : '#1e293b';
            const railName = isPmos ? 'VAPWR' : 'VGND';
            const bypassSwitchId = isPmos ? 'dpp.rail_bypass' : 'dpn.rail_bypass';
            const bypassClosed = dp.rail_bypass.closed;
            const tailCy = isPmos ? 154 : 334;
            const commonY = isPmos ? 196 : 292;
            const inY = isPmos ? 248 : 232;
            const drainY = isPmos ? 314 : 166;
            const drainEndY = isPmos ? 274 : 206;

            return (
              <g key={id} data-diffpair-widget={id}>
                <rect
                  x={x0 + 14}
                  y={96}
                  width={COL_W - 28}
                  height={284}
                  rx="8"
                  fill="none"
                  stroke="#c4b5fd"
                  stroke-width="1.4"
                />

                {/* Tail current source connected to supply rail (drawn behind title mask) */}
                <line
                  x1={cx}
                  y1={isPmos ? railY : tailCy + 26}
                  x2={cx}
                  y2={isPmos ? tailCy - 26 : railY}
                  stroke={railColor}
                  stroke-width="2"
                />

                {/* White mask behind title so VAPWR/VGND drop never strikes through text */}
                <rect x={cx - 72} y={100} width="144" height="17" rx="4" fill="#ffffff" />
                <text x={cx} y={112} text-anchor="middle" font-size="10" font-weight="700" fill="#4c1d95">
                  {isPmos ? 'PMOS Diff Pair (4×)' : 'NMOS Diff Pair (4×)'}
                </text>
                <foreignObject x={x0 + COL_W - 38} y={98} width="20" height="20">
                  <button
                    type="button"
                    aria-label={`Remove ${id} from schematic`}
                    title={`Remove ${id}`}
                    onClick={() => studioStore.removeDevice(id)}
                    style={{
                      width: '18px',
                      height: '18px',
                      borderRadius: '999px',
                      border: '1px solid #fca5a5',
                      background: '#fef2f2',
                      color: '#991b1b',
                      fontSize: '11px',
                      lineHeight: '16px',
                      fontWeight: 700,
                      padding: 0,
                      cursor: 'pointer',
                    }}
                  >
                    ×
                  </button>
                </foreignObject>

                <InlineMosfet cx={cx - 8} cy={tailCy} polarity={isPmos ? 'pmos' : 'nmos'} facing="left" />
                <g data-testid={`${id}-tail-ibias`}>
                  <line x1={x0 + 14} y1={tailCy} x2={cx - 36} y2={tailCy} stroke="#64748b" stroke-width="1.6" stroke-dasharray="4 3" />
                  <circle cx={x0 + 14} cy={tailCy} r="2.8" fill="#475569" />
                  <text x={cx - 98} y={tailCy - 5} font-size="8" font-family="monospace" font-weight="700" fill="#334155">
                    IBIAS
                  </text>
                  <text x={cx - 98} y={tailCy + 11} font-size="7.2" font-family="monospace" fill="#64748b">
                    ua[0] · {pcb('ua[0]')}
                  </text>
                </g>
                <InlineWidthBadge
                  x={cx + 22}
                  y={tailCy}
                  mult={dp.tail_mult}
                  legalMults={[2, 4, 6, 8]}
                  label={`${id} Tail`}
                  onChange={(m) => studioStore.setDeviceMult(id, m)}
                />

                {/* Clickable Tail Rail Bypass Switch (ctrl[171] / ctrl[175]) */}
                <circle
                  cx={cx}
                  cy={isPmos ? tailCy - 28 : tailCy + 28}
                  r="4.5"
                  fill={bypassClosed ? '#16a34a' : '#fff'}
                  stroke="#0f172a"
                  stroke-width="1.4"
                  style={{ cursor: 'pointer' }}
                  tabIndex={0}
                  role="switch"
                  aria-checked={bypassClosed}
                  aria-label={`${id} tail bypass to ${railName} ${bypassClosed ? 'Closed' : 'Open'}`}
                  onClick={() => studioStore.toggleSwitch(bypassSwitchId)}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      studioStore.toggleSwitch(bypassSwitchId);
                    }
                  }}
                >
                  <title>{`Toggle ${id} rail bypass to ${railName}`}</title>
                </circle>

                {/* Common tail node -> differential pair sources */}
                <line
                  x1={cx}
                  y1={isPmos ? tailCy + 26 : commonY}
                  x2={cx}
                  y2={isPmos ? commonY : tailCy - 26}
                  stroke="#334155"
                  stroke-width="1.8"
                />
                <line x1={cx - 34} y1={commonY} x2={cx + 34} y2={commonY} stroke="#334155" stroke-width="1.8" />
                <line
                  x1={cx - 34}
                  y1={isPmos ? commonY : inY + 26}
                  x2={cx - 34}
                  y2={isPmos ? inY - 26 : commonY}
                  stroke="#334155"
                  stroke-width="1.8"
                />
                <line
                  x1={cx + 34}
                  y1={isPmos ? commonY : inY + 26}
                  x2={cx + 34}
                  y2={isPmos ? inY - 26 : commonY}
                  stroke="#334155"
                  stroke-width="1.8"
                />

                {/* Matched 4x differential input FETs: gates face OUTWARD */}
                <InlineMosfet cx={cx - 42} cy={inY} polarity={isPmos ? 'pmos' : 'nmos'} facing="left" />
                <InlineMosfet cx={cx + 42} cy={inY} polarity={isPmos ? 'pmos' : 'nmos'} facing="right" />
                <text x={cx - 18} y={inY + (isPmos ? 36 : -30)} text-anchor="middle" font-size="8" font-family="monospace" fill="#475569">
                  +4×
                </text>
                <text x={cx + 18} y={inY + (isPmos ? 36 : -30)} text-anchor="middle" font-size="8" font-family="monospace" fill="#475569">
                  −4×
                </text>

                {/* Internal gate stubs extending seamlessly to box borders */}
                <line x1={x0 + 14} y1={inY} x2={cx - 70} y2={inY} stroke="#334155" stroke-width="1.8" />
                <line x1={cx + 70} y1={inY} x2={x0 + COL_W - 14} y2={inY} stroke="#334155" stroke-width="1.8" />

                {/* Drain stubs pointing outward to box borders */}
                <path
                  d={`M ${cx - 34} ${drainEndY} L ${cx - 34} ${drainY} L ${x0 + 14} ${drainY}`}
                  fill="none"
                  stroke="#334155"
                  stroke-width="1.8"
                />
                <path
                  d={`M ${cx + 34} ${drainEndY} L ${cx + 34} ${drainY} L ${x0 + COL_W - 14} ${drainY}`}
                  fill="none"
                  stroke="#334155"
                  stroke-width="1.8"
                />

                {/* Port dropdowns straddling box edges (1/4 outside, 3/4 inside) */}
                {(() => {
                  const boxLeft = x0 + 14;
                  const boxRight = x0 + COL_W - 14;
                  const swapped = Boolean(diffSwapped.get(id));
                  pillNodes.push(
                    renderWirePillDropdown({
                      x: swapped ? boxRight : boxLeft,
                      y: inY,
                      deviceId: id,
                      terminal: 'left.gate',
                      terminalNode: `${id}.left.gate`,
                      currentBus: dp.left.gate[0],
                      ariaLabel: `${id} Left Gate Bus`,
                      edge: swapped ? 'right' : 'left',
                    }),
                    renderWirePillDropdown({
                      x: swapped ? boxLeft : boxRight,
                      y: inY,
                      deviceId: id,
                      terminal: 'right.gate',
                      terminalNode: `${id}.right.gate`,
                      currentBus: dp.right.gate[0],
                      ariaLabel: `${id} Right Gate Bus`,
                      edge: swapped ? 'left' : 'right',
                    }),
                    renderWirePillDropdown({
                      x: swapped ? boxRight : boxLeft,
                      y: drainY,
                      deviceId: id,
                      terminal: 'left.drain',
                      terminalNode: `${id}.left.drain`,
                      currentBus: dp.left.drain[0],
                      ariaLabel: `${id} Left Drain Bus`,
                      edge: swapped ? 'right' : 'left',
                    }),
                    renderWirePillDropdown({
                      x: swapped ? boxLeft : boxRight,
                      y: drainY,
                      deviceId: id,
                      terminal: 'right.drain',
                      terminalNode: `${id}.right.drain`,
                      currentBus: dp.right.drain[0],
                      ariaLabel: `${id} Right Drain Bus`,
                      edge: swapped ? 'left' : 'right',
                    }),
                  );
                  return null;
                })()}
              </g>
            );
          }

          if (id === 'mirp_a' || id === 'mirp_b' || id === 'mirn_a' || id === 'mirn_b') {
            const pair = stackedPairs.get(id);
            if (pair) {
              const mir = config.devices.current_sources[pair.mirId];
              const fet = fets[pair.fetId];
              const boxLeft = x0 + 26;
              const boxRight = x0 + COL_W - 26;
              const sharedBus = fet.drain[0] ?? mir.output[0];
              const sharedColor = sharedBus
                ? getBusLineHex(
                    getRowFromBus(sharedBus),
                    sharedBus.endsWith('A') ? 'A' : 'B',
                    true,
                  )
                : '#64748b';
              return (
                <g key={id} data-current-source={pair.mirId} data-active-load={`${pair.mirId}+${pair.fetId}`}>
                  {/* Outer Active-Load module frame (same footprint as CMOS Inverter) */}
                  <rect
                    x={boxLeft}
                    y={114}
                    width={COL_W - 52}
                    height={274}
                    rx="9"
                    fill="#ffffff"
                    stroke="#cbd5e1"
                    stroke-width="1.3"
                  />

                  {/* Top inner box: PMOS Current Source */}
                  <rect x={boxLeft + 4} y={118} width={COL_W - 60} height={112} rx="6" fill="#fff" stroke="#fecaca" stroke-width="1.1" />
                  <line x1={cx} y1={RAIL_TOP_Y} x2={cx} y2={156} stroke="#dc2626" stroke-width="2" />
                  <rect x={cx - 60} y={123} width="120" height="16" rx="4" fill="#ffffff" />
                  <text x={cx} y={135} text-anchor="middle" font-size="9.5" font-weight="700" fill="#334155">
                    I_SRC P [{pair.mirId}]
                  </text>
                  <foreignObject x={x0 + COL_W - 52} y={121} width="20" height="20">
                    <button
                      type="button"
                      aria-label={`Remove ${pair.mirId} from schematic`}
                      title={`Remove ${pair.mirId}`}
                      onClick={() => studioStore.removeDevice(pair.mirId)}
                      style={{
                        width: '17px',
                        height: '17px',
                        borderRadius: '999px',
                        border: '1px solid #fca5a5',
                        background: '#fef2f2',
                        color: '#991b1b',
                        fontSize: '10px',
                        lineHeight: '15px',
                        fontWeight: 700,
                        padding: 0,
                        cursor: 'pointer',
                      }}
                    >
                      ×
                    </button>
                  </foreignObject>
                  <circle cx={cx} cy={174} r="16" fill="#fef2f2" stroke="#334155" stroke-width="2" />
                  <line x1={cx} y1={165} x2={cx} y2={181} stroke="#334155" stroke-width="1.8" />
                  <polyline
                    points={`${cx - 5},176 ${cx},182 ${cx + 5},176`}
                    fill="none"
                    stroke="#334155"
                    stroke-width="1.8"
                    stroke-linejoin="round"
                  />
                  {/* Hardwired IBIAS stub flush to outer boxLeft */}
                  <line x1={boxLeft} y1={174} x2={cx - 16} y2={174} stroke="#64748b" stroke-width="1.6" stroke-dasharray="4 3" />
                  <circle cx={boxLeft} cy={174} r="2.8" fill="#475569" />
                  <text x={cx - 82} y={169} font-size="8" font-family="monospace" font-weight="700" fill="#334155">
                    IBIAS
                  </text>
                  <text x={cx - 82} y={185} font-size="7.2" font-family="monospace" fill="#64748b">
                    ua[0] · {pcb('ua[0]')}
                  </text>
                  <InlineWidthBadge
                    x={cx + 22}
                    y={174}
                    mult={mir.mult}
                    legalMults={[1, 2, 3, 4]}
                    label={pair.mirId}
                    onChange={(m) => studioStore.setDeviceMult(pair.mirId, m)}
                  />

                  {/* Shared center vertical current path (I_SRC -> dot -> NMOS drain) */}
                  {(() => {
                    const flipped = Boolean(stackedFlipped.get(id));
                    const outEdgeX = flipped ? boxLeft : boxRight;
                    return (
                      <>
                        <line x1={cx} y1={190} x2={cx} y2={300} stroke="#334155" stroke-width="2" />
                        <circle cx={cx} cy={250} r="3.5" fill={sharedColor} />
                        <line x1={cx} y1={250} x2={outEdgeX} y2={250} stroke={sharedColor} stroke-width="2.2" />
                      </>
                    );
                  })()}

                  {/* Bottom inner box: NMOS (centered so its D/S rail aligns straight at cx) */}
                  <rect x={boxLeft + 4} y={272} width={COL_W - 60} height={112} rx="6" fill="#fff" stroke="#e2e8f0" stroke-width="1.1" />
                  <text x={cx} y={289} text-anchor="middle" font-size="9.5" font-weight="700" fill="#334155">
                    NMOS [{pair.fetId}]
                  </text>
                  <foreignObject x={x0 + COL_W - 52} y={275} width="20" height="20">
                    <button
                      type="button"
                      aria-label={`Remove ${pair.fetId} from schematic`}
                      title={`Remove ${pair.fetId}`}
                      onClick={() => studioStore.removeDevice(pair.fetId)}
                      style={{
                        width: '17px',
                        height: '17px',
                        borderRadius: '999px',
                        border: '1px solid #fca5a5',
                        background: '#fef2f2',
                        color: '#991b1b',
                        fontSize: '10px',
                        lineHeight: '15px',
                        fontWeight: 700,
                        padding: 0,
                        cursor: 'pointer',
                      }}
                    >
                      ×
                    </button>
                  </foreignObject>
                  {(() => {
                    const flipped = Boolean(stackedFlipped.get(id));
                    const facing: 'left' | 'right' = flipped ? 'right' : 'left';
                    const outEdge: 'left' | 'right' = flipped ? 'left' : 'right';
                    const gateEdgeX = flipped ? boxRight : boxLeft;
                    const outEdgeX = flipped ? boxLeft : boxRight;
                    return (
                      <>
                        <InlineMosfet cx={flipped ? cx + 8 : cx - 8} cy={326} polarity="nmos" facing={facing} />
                        <line x1={gateEdgeX} y1={326} x2={flipped ? cx + 36 : cx - 36} y2={326} stroke="#334155" stroke-width="1.8" />
                        {fet.gnd_tie?.closed ? (
                          <line x1={cx} y1={352} x2={cx} y2={RAIL_BOT_Y} stroke="#1e293b" stroke-width="2" />
                        ) : (
                          <line x1={cx} y1={352} x2={cx} y2={388} stroke="#334155" stroke-width="1.8" />
                        )}
                        <InlineWidthBadge
                          x={flipped ? cx - 88 : cx + 22}
                          y={326}
                          mult={fet.mult}
                          legalMults={[1, 2, 3, 4]}
                          label={pair.fetId}
                          onChange={(m) => studioStore.setDeviceMult(pair.fetId, m)}
                        />
                        {(() => {
                          pillNodes.push(
                            renderWirePillDropdown({
                              x: gateEdgeX,
                              y: 326,
                              deviceId: pair.fetId,
                              terminal: 'gate',
                              terminalNode: `${pair.fetId}.gate`,
                              currentBus: fet.gate[0],
                              ariaLabel: `${pair.fetId} Gate Bus`,
                              edge: facing,
                            }),
                            renderWirePillDropdown({
                              x: outEdgeX,
                              y: 250,
                              deviceId: pair.fetId,
                              terminal: 'drain',
                              terminalNode: `${pair.fetId}.drain`,
                              currentBus: sharedBus,
                              ariaLabel: `${pair.fetId} Drain Bus`,
                              edge: outEdge,
                            }),
                          );
                          if (!fet.gnd_tie?.closed) {
                            pillNodes.push(
                              renderWirePillDropdown({
                                x: cx,
                                y: 388,
                                deviceId: pair.fetId,
                                terminal: 'source',
                                terminalNode: `${pair.fetId}.source`,
                                currentBus: fet.source[0],
                                ariaLabel: `${pair.fetId} Source Bus`,
                                edge: 'bottom',
                              }),
                            );
                          }
                          return null;
                        })()}
                      </>
                    );
                  })()}
                </g>
              );
            }

            const mir = config.devices.current_sources[id];
            const isPmos = id === 'mirp_a' || id === 'mirp_b';
            const cy = isPmos ? 174 : 326;
            const boxLeft = x0 + 26;
            const boxTop = isPmos ? 116 : 268;
            const boxBot = isPmos ? 236 : 388;
            const railY = isPmos ? RAIL_TOP_Y : RAIL_BOT_Y;
            const railColor = isPmos ? '#dc2626' : '#1e293b';
            const titleText = isPmos
              ? `I_SRC P [${id}]`
              : `I_SRC N [${id}]`;

            return (
              <g key={id} data-current-source={id}>
                {/* Stage box */}
                <rect
                  x={boxLeft}
                  y={boxTop}
                  width={COL_W - 52}
                  height={boxBot - boxTop}
                  rx="8"
                  fill="#fff"
                  stroke={isPmos ? '#fca5a5' : '#bae6fd'}
                  stroke-width="1.3"
                />

                {/* Hardwired supply rail tie */}
                {isPmos ? (
                  <line x1={cx} y1={railY} x2={cx} y2={cy - 18} stroke={railColor} stroke-width="2" />
                ) : (
                  <line x1={cx} y1={cy + 18} x2={cx} y2={railY} stroke={railColor} stroke-width="2" />
                )}

                {/* Title */}
                <text
                  x={boxLeft + 8}
                  y={isPmos ? boxTop + 15 : cy - 31}
                  text-anchor="start"
                  font-size="9.5"
                  font-weight="700"
                  fill="#334155"
                >
                  {titleText}
                </text>

                {/* Remove button */}
                <foreignObject x={x0 + COL_W - 48} y={boxTop + 4} width="20" height="20">
                  <button
                    type="button"
                    aria-label={`Remove ${id} from schematic`}
                    title={`Remove ${id}`}
                    onClick={() => studioStore.removeDevice(id)}
                    style={{
                      width: '17px',
                      height: '17px',
                      borderRadius: '999px',
                      border: '1px solid #fca5a5',
                      background: '#fef2f2',
                      color: '#991b1b',
                      fontSize: '10px',
                      lineHeight: '15px',
                      fontWeight: 700,
                      padding: 0,
                      cursor: 'pointer',
                    }}
                  >
                    ×
                  </button>
                </foreignObject>

                {/* Current source circle with downward arrow */}
                <circle cx={cx} cy={cy} r="16" fill={isPmos ? '#fef2f2' : '#f0f9ff'} stroke="#334155" stroke-width="2" />
                <line x1={cx} y1={cy - 9} x2={cx} y2={cy + 7} stroke="#334155" stroke-width="1.8" />
                <polyline
                  points={`${cx - 5},${cy + 2} ${cx},${cy + 8} ${cx + 5},${cy + 2}`}
                  fill="none"
                  stroke="#334155"
                  stroke-width="1.8"
                  stroke-linejoin="round"
                />

                {/* Output stub to top/bottom box border */}
                {isPmos ? (
                  <line x1={cx} y1={cy + 16} x2={cx} y2={boxBot} stroke="#334155" stroke-width="1.8" />
                ) : (
                  <line x1={cx} y1={boxTop} x2={cx} y2={cy - 16} stroke="#334155" stroke-width="1.8" />
                )}

                {/* Hardwired IBIAS label */}
                <line x1={boxLeft} y1={cy} x2={cx - 16} y2={cy} stroke="#64748b" stroke-width="1.6" stroke-dasharray="4 3" />
                <circle cx={boxLeft} cy={cy} r="2.8" fill="#475569" />
                <text x={cx - 82} y={cy - 5} font-size="8" font-family="monospace" font-weight="700" fill="#334155">
                  IBIAS
                </text>
                <text x={cx - 82} y={cy + 11} font-size="7.2" font-family="monospace" fill="#64748b">
                  ua[0] · {pcb('ua[0]')}
                </text>

                {/* Multiplier badge (1x..4x) */}
                <InlineWidthBadge
                  x={cx + 22}
                  y={cy}
                  mult={mir.mult}
                  legalMults={[1, 2, 3, 4]}
                  label={id}
                  onChange={(m) => studioStore.setDeviceMult(id, m)}
                />

                {/* Output dropdown pill straddling box edge (1/4 out, 3/4 in) */}
                {(() => {
                  pillNodes.push(
                    renderWirePillDropdown({
                      x: cx,
                      y: isPmos ? boxBot : boxTop,
                      deviceId: id,
                      terminal: 'output',
                      terminalNode: `${id}.output`,
                      currentBus: mir.output[0],
                      ariaLabel: `${id} Output Bus`,
                      edge: isPmos ? 'bottom' : 'top',
                    }),
                  );
                  return null;
                })()}
              </g>
            );
          }

          return null;
        })}

        {/* Rightmost Off-Chip Breadboard (Outputs) box for active ua[3..5] pads */}
        {showRightBreadboard && (() => {
          const x0 = 12 + rightColIdx * COL_W;
          const boxTop = fullBoardTop;
          const boxH = fullBoardH;
          return (
            <g>
              <rect
                x={x0 + 48}
                y={boxTop}
                width={154}
                height={boxH}
                rx="8"
                fill="#f8fafc"
                stroke="#94a3b8"
                stroke-width="1.3"
                stroke-dasharray="4 3"
              />
              <text x={x0 + 125} y={boxTop + 20} text-anchor="middle" font-size="10" font-weight="700" fill="#334155">
                Off-Chip Breadboard
              </text>
              <text x={x0 + 125} y={boxTop + 33} text-anchor="middle" font-size="8.5" fill="#64748b">
                Outputs
              </text>
              {resolvedOutputPads.map((p) => {
                const row = getRowFromBus(p.bus);
                const padColor = getBusLineHex(row, p.bus.endsWith('A') ? 'A' : 'B', false);
                return (
                  <g key={p.ua}>
                    <rect
                      x={x0 + 42}
                      y={p.y - 8}
                      width="16"
                      height="16"
                      rx="2"
                      fill="#ffffff"
                      stroke={padColor}
                      stroke-width="1.8"
                    />
                    <text
                      x={x0 + 64}
                      y={p.y - 2}
                      font-size="9"
                      font-family="monospace"
                      font-weight="700"
                      fill="#0f172a"
                    >
                      {p.ua} · Pin {pcb(p.ua)}
                    </text>
                    <text
                      x={x0 + 64}
                      y={p.y + 9}
                      font-size="8"
                      font-family="monospace"
                      fill="#64748b"
                    >
                      Bus {netlist.busLabels[p.bus]}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })()}

        {/* Dedicated hardwired IBIAS (ua[0]) wire from leftmost breadboard pad to all bias tails/current sources */}
        {showUa0Pad && ibiasTargets.length > 0 && (() => {
          if (ibiasDirectHoriz && ibiasOnly) {
            const hops = ibiasCrossingsFor(ua0PadX, ibiasOnly.x, ua0Y);
            return (
              <g data-testid="ibias-wires-layer" pointer-events="none">
                <path
                  d={buildHoppedHorizontalPath(ua0PadX, ibiasOnly.x, ua0Y, hops, 5)}
                  fill="none"
                  stroke="#64748b"
                  stroke-width="1.5"
                  stroke-dasharray="5 3"
                  stroke-linecap="round"
                  data-ibias-hops={hops.length}
                />
              </g>
            );
          }
          if (ibiasDirectStep && ibiasOnly) {
            const midX =
              ibiasOnly.colIndex > 1
                ? Math.round(ibiasOnly.x - 16)
                : Math.round((ua0PadX + ibiasOnly.x) / 2);
            const h1 = ibiasCrossingsFor(ua0PadX, midX, ua0Y);
            const h2 = ibiasCrossingsFor(midX, ibiasOnly.x, ibiasOnly.y);
            const d = [
              buildHoppedHorizontalPath(ua0PadX, midX, ua0Y, h1, 5),
              `M ${midX} ${ua0Y} L ${midX} ${ibiasOnly.y}`,
              buildHoppedHorizontalPath(midX, ibiasOnly.x, ibiasOnly.y, h2, 5),
            ].join(' ');
            return (
              <g data-testid="ibias-wires-layer" pointer-events="none">
                <path
                  d={d}
                  fill="none"
                  stroke="#64748b"
                  stroke-width="1.5"
                  stroke-dasharray="5 3"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  data-ibias-hops={h1.length + h2.length}
                />
              </g>
            );
          }
          const railY = ibiasRailY; // 424: 8px above VGND (432) and below signal tracks (392..416)
          const srcLeadX = ua0PadX + 10;
          const taps = ibiasTargets.map((t) => ({ tx: t.x - 10, x: t.x, y: t.y }));
          const maxTapX = Math.max(srcLeadX, ...taps.map((t) => t.tx));
          const railHops = ibiasCrossingsFor(srcLeadX, maxTapX, railY);
          const railD = [
            `M ${ua0PadX} ${ua0Y} L ${srcLeadX} ${ua0Y} L ${srcLeadX} ${railY}`,
            buildHoppedHorizontalPath(srcLeadX, maxTapX, railY, railHops, 5),
          ].join(' ');
          return (
            <g data-testid="ibias-wires-layer" pointer-events="none">
              {/* Pad exit down to IBIAS rail with hop arcs over vertical signal/VGND drops */}
              <path
                d={railD}
                fill="none"
                stroke="#64748b"
                stroke-width="1.5"
                stroke-dasharray="5 3"
                stroke-linecap="round"
                stroke-linejoin="round"
                data-ibias-hops={railHops.length}
              />
              {taps.map((t, ti) => (
                <g key={ti}>
                  <path
                    d={`M ${t.tx} ${railY} L ${t.tx} ${t.y} L ${t.x} ${t.y}`}
                    fill="none"
                    stroke="#64748b"
                    stroke-width="1.5"
                    stroke-dasharray="5 3"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                  {t.tx < maxTapX - 1 && <circle cx={t.tx} cy={railY} r="2.8" fill="#475569" />}
                </g>
              ))}
            </g>
          );
        })()}

        {/* 3b. Visual cfg_bus_pwr rail drops (e.g. 4A_VAPWR, 1B_VAPWR, 6A_VGND) */}
        {busPowerDrops.length > 0 && (
          <g data-testid="bus-power-ties-layer" pointer-events="none">
            {busPowerDrops.map((d, di) => {
              const color = d.rail === 'vapwr' ? '#dc2626' : '#1e293b';
              return (
                <g key={di}>
                  <line x1={d.x} y1={d.y1} x2={d.x} y2={d.y2} stroke={color} stroke-width="2" />
                  <circle cx={d.x} cy={d.railY} r="3" fill={color} />
                </g>
              );
            })}
          </g>
        )}

        {/* 4. Dynamic Autorouted Orthogonal Signal Wires (rendered ABOVE boxes so lines are never interrupted;
               crossings render as smooth semicircular hop/bump arcs in wire.pathD) */}
        <g data-testid="routed-wires-layer">
          {routed.wires.map((w) => (
            <g key={w.netId}>
              <path
                d={w.pathD}
                fill="none"
                stroke={w.color}
                stroke-width={w.strokeWidth}
                stroke-linecap="round"
                stroke-linejoin="round"
                data-wire-net={w.netId}
                data-wire-bus={w.label}
              />
              {w.junctions.map((j, ji) => (
                <circle key={ji} cx={j.x} cy={j.y} r="3.5" fill={w.color} />
              ))}
            </g>
          ))}
          {routed.crossings.map((c, ci) => (
            <g key={ci} data-wire-crossing="true">
              <title>{`Uncoupled crossing (bridge hop): ${c.netA} / ${c.netB}`}</title>
            </g>
          ))}
        </g>

        {/* 5. Topmost Layer: Box-Edge Port Dropdown Pills (1/4 outside, 3/4 inside) */}
        <g data-testid="port-pills-layer">{pillNodes}</g>
      </svg>

      {popoverTarget && (
        <BusPopover
          target={popoverTarget}
          state={state}
          onClose={() => setPopoverTarget(null)}
        />
      )}
    </div>
  );
}
