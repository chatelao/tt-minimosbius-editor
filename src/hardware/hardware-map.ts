import type {
  BridgeId,
  BusA,
  BusA13,
  BusB,
  BusB13,
  BusId,
  ColumnGroup,
  HardwareMap,
  MainSwitchEntry,
  OtaSwitchEntry,
  PdkTarget,
  PowerTieId,
  SizingFieldEntry,
  TerminalKind,
} from '../core/types';

export const BUS_A_LIST: readonly BusA[] = ['1A', '2A', '3A', '4A', '5A', '6A'];
export const BUS_B_LIST: readonly BusB[] = ['1B', '2B', '3B', '4B', '5B', '6B'];
export const BUS_A_1_3: readonly BusA13[] = ['1A', '2A', '3A'];
export const BUS_B_1_3: readonly BusB13[] = ['1B', '2B', '3B'];

export const BRIDGE_IDS: readonly BridgeId[] = [
  '1A_1B',
  '2A_2B',
  '3A_3B',
  '4A_4B',
  '5A_5B',
  '6A_6B',
];

export const POWER_TIE_DEFS: ReadonlyArray<{
  id: PowerTieId;
  bus: BusId;
  rail: 'VAPWR' | 'VGND';
  side: 'A' | 'B';
  row: number;
  bit_index: number;
}> = [
  { id: '1B_VAPWR', bus: '1B', rail: 'VAPWR', side: 'B', row: 1, bit_index: 168 },
  { id: '4A_VAPWR', bus: '4A', rail: 'VAPWR', side: 'A', row: 4, bit_index: 169 },
  { id: '6B_VAPWR', bus: '6B', rail: 'VAPWR', side: 'B', row: 6, bit_index: 170 },
  { id: '2A_VGND', bus: '2A', rail: 'VGND', side: 'A', row: 2, bit_index: 172 },
  { id: '5B_VGND', bus: '5B', rail: 'VGND', side: 'B', row: 5, bit_index: 173 },
  { id: '6A_VGND', bus: '6A', rail: 'VGND', side: 'A', row: 6, bit_index: 174 },
];

/**
 * Helper to construct a 6-row bus column from project.v bit ordering:
 * Note: In project.v, vectors are packed as {b6, b5, b4, b3, b2, b1} where
 * row 1..3 are even-or-odd interleaved with row 4..6!
 */
function makeBusColumn(opts: {
  columnIndex: number;
  columnId: string;
  columnLabel: string;
  columnGroup: ColumnGroup;
  terminalType: TerminalKind;
  side: 'A' | 'B';
  deviceId: string;
  terminalKey: string;
  /** Exact bit indices for rows 1..6 (or 1..3 for diff-pair gates) */
  bitsByRow: ReadonlyArray<{ row: number; bit_index: number }>;
}): MainSwitchEntry[] {
  return opts.bitsByRow.map(({ row, bit_index }) => {
    const bus = `${row}${opts.side}` as BusId;
    return {
      id: `${opts.columnId}.${bus}`,
      matrix: 'main',
      columnIndex: opts.columnIndex,
      columnId: opts.columnId,
      columnLabel: opts.columnLabel,
      columnGroup: opts.columnGroup,
      terminalType: opts.terminalType,
      side: opts.side,
      row,
      bus,
      deviceId: opts.deviceId,
      terminalKey: opts.terminalKey,
      bit_index,
    };
  });
}

function rows6(
  b1: number,
  b2: number,
  b3: number,
  b4: number,
  b5: number,
  b6: number,
): Array<{ row: number; bit_index: number }> {
  return [
    { row: 1, bit_index: b1 },
    { row: 2, bit_index: b2 },
    { row: 3, bit_index: b3 },
    { row: 4, bit_index: b4 },
    { row: 5, bit_index: b5 },
    { row: 6, bit_index: b6 },
  ];
}

function rows3(b1: number, b2: number, b3: number): Array<{ row: number; bit_index: number }> {
  return [
    { row: 1, bit_index: b1 },
    { row: 2, bit_index: b2 },
    { row: 3, bit_index: b3 },
  ];
}

/**
 * Complete 150-switch Main Matrix + 20-switch 5T-OTA Matrix + 11x2 Sizing Bits
 * Verified 1:1 against smunaut/ttsky-mini-mosbius/src/project.v,
 * smunaut/ttgf-mini-mosbius/src/project.v, and mosbius.html.
 */
export const HARDWARE_MAP: HardwareMap = {
  version: '0.5.0-rtl-verified',
  sources: [
    'smunaut/ttsky-mini-mosbius/src/project.v',
    'smunaut/ttgf-mini-mosbius/src/project.v',
    'https://people.osmocom.org/tnt/stuff/tt/mosbius.html',
  ],
  mainSwitches: [
    // --- SIDE A (Left-to-Right: PWR_L -> I_SRC_L -> PMOS_L -> NMOS_L -> DIFF_L) = 71 switches ---
    // Col 0: PWR_L (3 switches: 4A->VAPWR, 2A->VGND, 6A->VGND)
    {
      id: 'pwr_a.2A_VGND',
      matrix: 'main',
      columnIndex: 0,
      columnId: 'pwr_a',
      columnLabel: 'VAPWR / VGND',
      columnGroup: 'PWR',
      terminalType: 'VGND',
      side: 'A',
      row: 2,
      bus: '2A',
      deviceId: 'pwr_a',
      terminalKey: 'buses.power_ties.2A_VGND',
      bit_index: 172,
    },
    {
      id: 'pwr_a.4A_VAPWR',
      matrix: 'main',
      columnIndex: 0,
      columnId: 'pwr_a',
      columnLabel: 'VAPWR / VGND',
      columnGroup: 'PWR',
      terminalType: 'VAPWR',
      side: 'A',
      row: 4,
      bus: '4A',
      deviceId: 'pwr_a',
      terminalKey: 'buses.power_ties.4A_VAPWR',
      bit_index: 169,
    },
    {
      id: 'pwr_a.6A_VGND',
      matrix: 'main',
      columnIndex: 0,
      columnId: 'pwr_a',
      columnLabel: 'VAPWR / VGND',
      columnGroup: 'PWR',
      terminalType: 'VGND',
      side: 'A',
      row: 6,
      bus: '6A',
      deviceId: 'pwr_a',
      terminalKey: 'buses.power_ties.6A_VGND',
      bit_index: 174,
    },

    // Col 1: I_SRC_L PMOS mirror (mirp_a, 6 switches)
    ...makeBusColumn({
      columnIndex: 1,
      columnId: 'mirp_a',
      columnLabel: 'I_SRC P',
      columnGroup: 'I_SRC',
      terminalType: 'I_SRC',
      side: 'A',
      deviceId: 'mirp_a',
      terminalKey: 'devices.current_sources.mirp_a.output',
      bitsByRow: rows6(108, 110, 112, 109, 111, 113),
    }),

    // Col 2: I_SRC_L NMOS mirror (mirn_a, 6 switches)
    ...makeBusColumn({
      columnIndex: 2,
      columnId: 'mirn_a',
      columnLabel: 'I_SRC N',
      columnGroup: 'I_SRC',
      terminalType: 'I_SRC',
      side: 'A',
      deviceId: 'mirn_a',
      terminalKey: 'devices.current_sources.mirn_a.output',
      bitsByRow: rows6(60, 62, 64, 61, 63, 65),
    }),

    // Col 3..5: PMOS_L (pmos_left G, D, S + source->VAPWR tie = 19 switches; S column holds 6 bus + 1 rail tie)
    ...makeBusColumn({
      columnIndex: 3,
      columnId: 'pfeta_g',
      columnLabel: 'G',
      columnGroup: 'PMOS',
      terminalType: 'G',
      side: 'A',
      deviceId: 'pmos_left',
      terminalKey: 'devices.standalone_mosfets.pmos_left.gate',
      bitsByRow: rows6(120, 122, 124, 121, 123, 125),
    }),
    ...makeBusColumn({
      columnIndex: 4,
      columnId: 'pfeta_d',
      columnLabel: 'D',
      columnGroup: 'PMOS',
      terminalType: 'D',
      side: 'A',
      deviceId: 'pmos_left',
      terminalKey: 'devices.standalone_mosfets.pmos_left.drain',
      bitsByRow: rows6(144, 146, 148, 145, 147, 149),
    }),
    ...makeBusColumn({
      columnIndex: 5,
      columnId: 'pfeta_s',
      columnLabel: 'S',
      columnGroup: 'PMOS',
      terminalType: 'S',
      side: 'A',
      deviceId: 'pmos_left',
      terminalKey: 'devices.standalone_mosfets.pmos_left.source',
      bitsByRow: rows6(150, 152, 154, 151, 153, 155),
    }),
    {
      id: 'pfeta_s.VAPWR',
      matrix: 'main',
      columnIndex: 5,
      columnId: 'pfeta_s',
      columnLabel: 'S',
      columnGroup: 'PMOS',
      terminalType: 'SOURCE_TIE',
      side: 'A',
      row: 0,
      bus: null,
      deviceId: 'pmos_left',
      terminalKey: 'devices.standalone_mosfets.pmos_left.vdd_tie',
      bit_index: 158,
    },

    // Col 6..8: NMOS_L (nmos_left G, D, S + source->VGND tie = 19 switches)
    ...makeBusColumn({
      columnIndex: 6,
      columnId: 'nfeta_g',
      columnLabel: 'G',
      columnGroup: 'NMOS',
      terminalType: 'G',
      side: 'A',
      deviceId: 'nmos_left',
      terminalKey: 'devices.standalone_mosfets.nmos_left.gate',
      bitsByRow: rows6(54, 56, 58, 55, 57, 59),
    }),
    ...makeBusColumn({
      columnIndex: 7,
      columnId: 'nfeta_d',
      columnLabel: 'D',
      columnGroup: 'NMOS',
      terminalType: 'D',
      side: 'A',
      deviceId: 'nmos_left',
      terminalKey: 'devices.standalone_mosfets.nmos_left.drain',
      bitsByRow: rows6(30, 32, 34, 31, 33, 35),
    }),
    ...makeBusColumn({
      columnIndex: 8,
      columnId: 'nfeta_s',
      columnLabel: 'S',
      columnGroup: 'NMOS',
      terminalType: 'S',
      side: 'A',
      deviceId: 'nmos_left',
      terminalKey: 'devices.standalone_mosfets.nmos_left.source',
      bitsByRow: rows6(24, 26, 28, 25, 27, 29),
    }),
    {
      id: 'nfeta_s.VGND',
      matrix: 'main',
      columnIndex: 8,
      columnId: 'nfeta_s',
      columnLabel: 'S',
      columnGroup: 'NMOS',
      terminalType: 'SOURCE_TIE',
      side: 'A',
      row: 0,
      bus: null,
      deviceId: 'nmos_left',
      terminalKey: 'devices.standalone_mosfets.nmos_left.gnd_tie',
      bit_index: 187,
    },

    // Col 9..12: DIFF_L (pmos_dp.left G(3)+D(6), nmos_dp.left G(3)+D(6) = 18 switches)
    ...makeBusColumn({
      columnIndex: 9,
      columnId: 'dpp_inp',
      columnLabel: 'P G1',
      columnGroup: 'DIFF',
      terminalType: 'G',
      side: 'A',
      deviceId: 'pmos_dp',
      terminalKey: 'devices.diff_pairs.pmos_dp.left.gate',
      bitsByRow: rows3(90, 92, 94),
    }),
    ...makeBusColumn({
      columnIndex: 10,
      columnId: 'dpp_outp',
      columnLabel: 'P D1',
      columnGroup: 'DIFF',
      terminalType: 'D',
      side: 'A',
      deviceId: 'pmos_dp',
      terminalKey: 'devices.diff_pairs.pmos_dp.left.drain',
      bitsByRow: rows6(96, 98, 100, 97, 99, 101),
    }),
    ...makeBusColumn({
      columnIndex: 11,
      columnId: 'dpn_inp',
      columnLabel: 'N G1',
      columnGroup: 'DIFF',
      terminalType: 'G',
      side: 'A',
      deviceId: 'nmos_dp',
      terminalKey: 'devices.diff_pairs.nmos_dp.left.gate',
      bitsByRow: rows3(72, 74, 76),
    }),
    ...makeBusColumn({
      columnIndex: 12,
      columnId: 'dpn_outp',
      columnLabel: 'N D1',
      columnGroup: 'DIFF',
      terminalType: 'D',
      side: 'A',
      deviceId: 'nmos_dp',
      terminalKey: 'devices.diff_pairs.nmos_dp.left.drain',
      bitsByRow: rows6(78, 80, 82, 79, 81, 83),
    }),

    // --- CENTER (6 split bridges + 2 diff-pair tail-rail bypass switches = 8 switches) ---
    {
      id: 'bridge.1A_1B',
      matrix: 'main',
      columnIndex: 13,
      columnId: 'center_bridges',
      columnLabel: 'Bridge A-B',
      columnGroup: 'CENTER',
      terminalType: 'BRIDGE',
      side: 'CENTER',
      row: 1,
      bus: '1A_1B',
      deviceId: 'center_bridges',
      terminalKey: 'buses.center_bridges.1A_1B',
      bit_index: 0,
    },
    {
      id: 'bridge.2A_2B',
      matrix: 'main',
      columnIndex: 13,
      columnId: 'center_bridges',
      columnLabel: 'Bridge A-B',
      columnGroup: 'CENTER',
      terminalType: 'BRIDGE',
      side: 'CENTER',
      row: 2,
      bus: '2A_2B',
      deviceId: 'center_bridges',
      terminalKey: 'buses.center_bridges.2A_2B',
      bit_index: 2,
    },
    {
      id: 'bridge.3A_3B',
      matrix: 'main',
      columnIndex: 13,
      columnId: 'center_bridges',
      columnLabel: 'Bridge A-B',
      columnGroup: 'CENTER',
      terminalType: 'BRIDGE',
      side: 'CENTER',
      row: 3,
      bus: '3A_3B',
      deviceId: 'center_bridges',
      terminalKey: 'buses.center_bridges.3A_3B',
      bit_index: 4,
    },
    {
      id: 'bridge.4A_4B',
      matrix: 'main',
      columnIndex: 13,
      columnId: 'center_bridges',
      columnLabel: 'Bridge A-B',
      columnGroup: 'CENTER',
      terminalType: 'BRIDGE',
      side: 'CENTER',
      row: 4,
      bus: '4A_4B',
      deviceId: 'center_bridges',
      terminalKey: 'buses.center_bridges.4A_4B',
      bit_index: 1,
    },
    {
      id: 'bridge.5A_5B',
      matrix: 'main',
      columnIndex: 13,
      columnId: 'center_bridges',
      columnLabel: 'Bridge A-B',
      columnGroup: 'CENTER',
      terminalType: 'BRIDGE',
      side: 'CENTER',
      row: 5,
      bus: '5A_5B',
      deviceId: 'center_bridges',
      terminalKey: 'buses.center_bridges.5A_5B',
      bit_index: 3,
    },
    {
      id: 'bridge.6A_6B',
      matrix: 'main',
      columnIndex: 13,
      columnId: 'center_bridges',
      columnLabel: 'Bridge A-B',
      columnGroup: 'CENTER',
      terminalType: 'BRIDGE',
      side: 'CENTER',
      row: 6,
      bus: '6A_6B',
      deviceId: 'center_bridges',
      terminalKey: 'buses.center_bridges.6A_6B',
      bit_index: 5,
    },
    {
      id: 'dpp.rail_bypass',
      matrix: 'main',
      columnIndex: 13,
      columnId: 'center_bridges',
      columnLabel: 'Tail Bypass',
      columnGroup: 'CENTER',
      terminalType: 'TAIL_BYPASS',
      side: 'CENTER',
      row: 0,
      bus: null,
      deviceId: 'pmos_dp',
      terminalKey: 'devices.diff_pairs.pmos_dp.rail_bypass',
      bit_index: 171,
    },
    {
      id: 'dpn.rail_bypass',
      matrix: 'main',
      columnIndex: 13,
      columnId: 'center_bridges',
      columnLabel: 'Tail Bypass',
      columnGroup: 'CENTER',
      terminalType: 'TAIL_BYPASS',
      side: 'CENTER',
      row: 0,
      bus: null,
      deviceId: 'nmos_dp',
      terminalKey: 'devices.diff_pairs.nmos_dp.rail_bypass',
      bit_index: 175,
    },

    // --- SIDE B (Left-to-Right: DIFF_R -> NMOS_R -> PMOS_R -> I_SRC_R -> PWR_R) = 71 switches ---
    // Col 14..17: DIFF_R (pmos_dp.right G(3)+D(6), nmos_dp.right G(3)+D(6) = 18 switches)
    ...makeBusColumn({
      columnIndex: 14,
      columnId: 'dpp_inm',
      columnLabel: 'P G2',
      columnGroup: 'DIFF',
      terminalType: 'G',
      side: 'B',
      deviceId: 'pmos_dp',
      terminalKey: 'devices.diff_pairs.pmos_dp.right.gate',
      bitsByRow: rows3(91, 93, 95),
    }),
    ...makeBusColumn({
      columnIndex: 15,
      columnId: 'dpp_outm',
      columnLabel: 'P D2',
      columnGroup: 'DIFF',
      terminalType: 'D',
      side: 'B',
      deviceId: 'pmos_dp',
      terminalKey: 'devices.diff_pairs.pmos_dp.right.drain',
      bitsByRow: rows6(102, 104, 106, 103, 105, 107),
    }),
    ...makeBusColumn({
      columnIndex: 16,
      columnId: 'dpn_inm',
      columnLabel: 'N G2',
      columnGroup: 'DIFF',
      terminalType: 'G',
      side: 'B',
      deviceId: 'nmos_dp',
      terminalKey: 'devices.diff_pairs.nmos_dp.right.gate',
      bitsByRow: rows3(73, 75, 77),
    }),
    ...makeBusColumn({
      columnIndex: 17,
      columnId: 'dpn_outm',
      columnLabel: 'N D2',
      columnGroup: 'DIFF',
      terminalType: 'D',
      side: 'B',
      deviceId: 'nmos_dp',
      terminalKey: 'devices.diff_pairs.nmos_dp.right.drain',
      bitsByRow: rows6(84, 86, 88, 85, 87, 89),
    }),

    // Col 18..20: NMOS_R (nmos_right G, D, S + source->VGND tie = 19 switches)
    ...makeBusColumn({
      columnIndex: 18,
      columnId: 'nfetb_g',
      columnLabel: 'G',
      columnGroup: 'NMOS',
      terminalType: 'G',
      side: 'B',
      deviceId: 'nmos_right',
      terminalKey: 'devices.standalone_mosfets.nmos_right.gate',
      bitsByRow: rows6(48, 50, 52, 49, 51, 53),
    }),
    ...makeBusColumn({
      columnIndex: 19,
      columnId: 'nfetb_d',
      columnLabel: 'D',
      columnGroup: 'NMOS',
      terminalType: 'D',
      side: 'B',
      deviceId: 'nmos_right',
      terminalKey: 'devices.standalone_mosfets.nmos_right.drain',
      bitsByRow: rows6(42, 44, 46, 43, 45, 47),
    }),
    ...makeBusColumn({
      columnIndex: 20,
      columnId: 'nfetb_s',
      columnLabel: 'S',
      columnGroup: 'NMOS',
      terminalType: 'S',
      side: 'B',
      deviceId: 'nmos_right',
      terminalKey: 'devices.standalone_mosfets.nmos_right.source',
      bitsByRow: rows6(36, 38, 40, 37, 39, 41),
    }),
    {
      id: 'nfetb_s.VGND',
      matrix: 'main',
      columnIndex: 20,
      columnId: 'nfetb_s',
      columnLabel: 'S',
      columnGroup: 'NMOS',
      terminalType: 'SOURCE_TIE',
      side: 'B',
      row: 0,
      bus: null,
      deviceId: 'nmos_right',
      terminalKey: 'devices.standalone_mosfets.nmos_right.gnd_tie',
      bit_index: 186,
    },

    // Col 21..23: PMOS_R (pmos_right G, D, S + source->VAPWR tie = 19 switches)
    ...makeBusColumn({
      columnIndex: 21,
      columnId: 'pfetb_g',
      columnLabel: 'G',
      columnGroup: 'PMOS',
      terminalType: 'G',
      side: 'B',
      deviceId: 'pmos_right',
      terminalKey: 'devices.standalone_mosfets.pmos_right.gate',
      bitsByRow: rows6(126, 128, 130, 127, 129, 131),
    }),
    ...makeBusColumn({
      columnIndex: 22,
      columnId: 'pfetb_d',
      columnLabel: 'D',
      columnGroup: 'PMOS',
      terminalType: 'D',
      side: 'B',
      deviceId: 'pmos_right',
      terminalKey: 'devices.standalone_mosfets.pmos_right.drain',
      bitsByRow: rows6(132, 134, 136, 133, 135, 137),
    }),
    ...makeBusColumn({
      columnIndex: 23,
      columnId: 'pfetb_s',
      columnLabel: 'S',
      columnGroup: 'PMOS',
      terminalType: 'S',
      side: 'B',
      deviceId: 'pmos_right',
      terminalKey: 'devices.standalone_mosfets.pmos_right.source',
      bitsByRow: rows6(138, 140, 142, 139, 141, 143),
    }),
    {
      id: 'pfetb_s.VAPWR',
      matrix: 'main',
      columnIndex: 23,
      columnId: 'pfetb_s',
      columnLabel: 'S',
      columnGroup: 'PMOS',
      terminalType: 'SOURCE_TIE',
      side: 'B',
      row: 0,
      bus: null,
      deviceId: 'pmos_right',
      terminalKey: 'devices.standalone_mosfets.pmos_right.vdd_tie',
      bit_index: 159,
    },

    // Col 24: I_SRC_R NMOS mirror (mirn_b, 6 switches)
    ...makeBusColumn({
      columnIndex: 24,
      columnId: 'mirn_b',
      columnLabel: 'I_SRC N',
      columnGroup: 'I_SRC',
      terminalType: 'I_SRC',
      side: 'B',
      deviceId: 'mirn_b',
      terminalKey: 'devices.current_sources.mirn_b.output',
      bitsByRow: rows6(66, 68, 70, 67, 69, 71),
    }),

    // Col 25: I_SRC_R PMOS mirror (mirp_b, 6 switches)
    ...makeBusColumn({
      columnIndex: 25,
      columnId: 'mirp_b',
      columnLabel: 'I_SRC P',
      columnGroup: 'I_SRC',
      terminalType: 'I_SRC',
      side: 'B',
      deviceId: 'mirp_b',
      terminalKey: 'devices.current_sources.mirp_b.output',
      bitsByRow: rows6(114, 116, 118, 115, 117, 119),
    }),

    // Col 26: PWR_R (3 switches: 1B->VAPWR, 5B->VGND, 6B->VAPWR)
    {
      id: 'pwr_b.1B_VAPWR',
      matrix: 'main',
      columnIndex: 26,
      columnId: 'pwr_b',
      columnLabel: 'VAPWR / VGND',
      columnGroup: 'PWR',
      terminalType: 'VAPWR',
      side: 'B',
      row: 1,
      bus: '1B',
      deviceId: 'pwr_b',
      terminalKey: 'buses.power_ties.1B_VAPWR',
      bit_index: 168,
    },
    {
      id: 'pwr_b.5B_VGND',
      matrix: 'main',
      columnIndex: 26,
      columnId: 'pwr_b',
      columnLabel: 'VAPWR / VGND',
      columnGroup: 'PWR',
      terminalType: 'VGND',
      side: 'B',
      row: 5,
      bus: '5B',
      deviceId: 'pwr_b',
      terminalKey: 'buses.power_ties.5B_VGND',
      bit_index: 173,
    },
    {
      id: 'pwr_b.6B_VAPWR',
      matrix: 'main',
      columnIndex: 26,
      columnId: 'pwr_b',
      columnLabel: 'VAPWR / VGND',
      columnGroup: 'PWR',
      terminalType: 'VAPWR',
      side: 'B',
      row: 6,
      bus: '6B',
      deviceId: 'pwr_b',
      terminalKey: 'buses.power_ties.6B_VAPWR',
      bit_index: 170,
    },
  ],

  otaSwitches: [
    // G_L (rows 1..3 on Side A)
    ...rows3(18, 20, 22).map(
      ({ row, bit_index }): OtaSwitchEntry => ({
        id: `ota.G_L.${row}A`,
        matrix: 'ota',
        terminal: 'G_L',
        side: 'A',
        row,
        bus: `${row}A` as BusA,
        deviceId: 'ota_5t',
        bit_index,
      }),
    ),
    // D_L (rows 1..6 on Side A)
    ...rows6(6, 8, 10, 7, 9, 11).map(
      ({ row, bit_index }): OtaSwitchEntry => ({
        id: `ota.D_L.${row}A`,
        matrix: 'ota',
        terminal: 'D_L',
        side: 'A',
        row,
        bus: `${row}A` as BusA,
        deviceId: 'ota_5t',
        bit_index,
      }),
    ),
    // D_R (rows 1..6 on Side B)
    ...rows6(12, 14, 16, 13, 15, 17).map(
      ({ row, bit_index }): OtaSwitchEntry => ({
        id: `ota.D_R.${row}B`,
        matrix: 'ota',
        terminal: 'D_R',
        side: 'B',
        row,
        bus: `${row}B` as BusB,
        deviceId: 'ota_5t',
        bit_index,
      }),
    ),
    // G_R (rows 1..3 on Side B)
    ...rows3(19, 21, 23).map(
      ({ row, bit_index }): OtaSwitchEntry => ({
        id: `ota.G_R.${row}B`,
        matrix: 'ota',
        terminal: 'G_R',
        side: 'B',
        row,
        bus: `${row}B` as BusB,
        deviceId: 'ota_5t',
        bit_index,
      }),
    ),
    // Active load diode ties (ctrl[190], ctrl[191])
    {
      id: 'ota.left_diode_tie',
      matrix: 'ota',
      terminal: 'left_diode_tie',
      side: 'LOAD',
      row: 0,
      bus: null,
      deviceId: 'ota_5t',
      bit_index: 190,
    },
    {
      id: 'ota.right_diode_tie',
      matrix: 'ota',
      terminal: 'right_diode_tie',
      side: 'LOAD',
      row: 0,
      bus: null,
      deviceId: 'ota_5t',
      bit_index: 191,
    },
  ],

  sizingFields: [
    // Standalone FETs (1..4x): note bit[0] is higher ctrl index!
    {
      deviceId: 'pmos_left',
      label: 'PMOS Left (W=30–120 µm)',
      kind: 'linear_1_4',
      defaultMult: 1,
      legalMults: [1, 2, 3, 4],
      bit_indices: [157, 156],
      activeBitsByMult: { 1: [], 2: [157], 3: [156], 4: [157, 156] },
    },
    {
      deviceId: 'pmos_right',
      label: 'PMOS Right (W=30–120 µm)',
      kind: 'linear_1_4',
      defaultMult: 1,
      legalMults: [1, 2, 3, 4],
      bit_indices: [161, 160],
      activeBitsByMult: { 1: [], 2: [161], 3: [160], 4: [161, 160] },
    },
    {
      deviceId: 'nmos_left',
      label: 'NMOS Left (W=10–40 µm)',
      kind: 'linear_1_4',
      defaultMult: 1,
      legalMults: [1, 2, 3, 4],
      bit_indices: [189, 188],
      activeBitsByMult: { 1: [], 2: [189], 3: [188], 4: [189, 188] },
    },
    {
      deviceId: 'nmos_right',
      label: 'NMOS Right (W=10–40 µm)',
      kind: 'linear_1_4',
      defaultMult: 1,
      legalMults: [1, 2, 3, 4],
      bit_indices: [185, 184],
      activeBitsByMult: { 1: [], 2: [185], 3: [184], 4: [185, 184] },
    },
    // Current Mirrors (1..4x): bit[0] is lower ctrl index
    {
      deviceId: 'mirp_a',
      label: 'PMOS Mirror A (W=30–120 µm)',
      kind: 'linear_1_4',
      defaultMult: 1,
      legalMults: [1, 2, 3, 4],
      bit_indices: [166, 167],
      activeBitsByMult: { 1: [], 2: [166], 3: [167], 4: [166, 167] },
    },
    {
      deviceId: 'mirp_b',
      label: 'PMOS Mirror B (W=30–120 µm)',
      kind: 'linear_1_4',
      defaultMult: 1,
      legalMults: [1, 2, 3, 4],
      bit_indices: [164, 165],
      activeBitsByMult: { 1: [], 2: [164], 3: [165], 4: [164, 165] },
    },
    {
      deviceId: 'mirn_a',
      label: 'NMOS Mirror A (W=10–40 µm)',
      kind: 'linear_1_4',
      defaultMult: 1,
      legalMults: [1, 2, 3, 4],
      bit_indices: [178, 179],
      activeBitsByMult: { 1: [], 2: [178], 3: [179], 4: [178, 179] },
    },
    {
      deviceId: 'mirn_b',
      label: 'NMOS Mirror B (W=10–40 µm)',
      kind: 'linear_1_4',
      defaultMult: 1,
      legalMults: [1, 2, 3, 4],
      bit_indices: [176, 177],
      activeBitsByMult: { 1: [], 2: [176], 3: [177], 4: [176, 177] },
    },
    // Tail Current Sources (2..8x): bit[0] is lower ctrl index
    {
      deviceId: 'pmos_dp',
      label: 'PMOS Diff-Pair Tail (W=60–240 µm)',
      kind: 'linear_2_8',
      defaultMult: 2,
      legalMults: [2, 4, 6, 8],
      bit_indices: [162, 163],
      activeBitsByMult: { 2: [], 4: [162], 6: [163], 8: [162, 163] },
    },
    {
      deviceId: 'nmos_dp',
      label: 'NMOS Diff-Pair Tail (W=20–80 µm)',
      kind: 'linear_2_8',
      defaultMult: 2,
      legalMults: [2, 4, 6, 8],
      bit_indices: [180, 181],
      activeBitsByMult: { 2: [], 4: [180], 6: [181], 8: [180, 181] },
    },
    {
      deviceId: 'ota_5t',
      label: '5T-OTA Tail (W=20–80 µm)',
      kind: 'linear_2_8',
      defaultMult: 2,
      legalMults: [2, 4, 6, 8],
      bit_indices: [182, 183],
      activeBitsByMult: { 2: [], 4: [182], 6: [183], 8: [182, 183] },
    },
  ],
};

export function isBitMapComplete(map: HardwareMap = HARDWARE_MAP): boolean {
  if (map.mainSwitches.length !== 150) return false;
  if (map.otaSwitches.length !== 20) return false;
  if (map.sizingFields.length !== 11) return false;

  const seen = new Set<number>();
  for (const sw of map.mainSwitches) {
    if (sw.bit_index === null || !Number.isInteger(sw.bit_index) || sw.bit_index < 0 || sw.bit_index > 191) {
      return false;
    }
    if (seen.has(sw.bit_index)) return false;
    seen.add(sw.bit_index);
  }
  for (const sw of map.otaSwitches) {
    if (sw.bit_index === null || !Number.isInteger(sw.bit_index) || sw.bit_index < 0 || sw.bit_index > 191) {
      return false;
    }
    if (seen.has(sw.bit_index)) return false;
    seen.add(sw.bit_index);
  }
  for (const sz of map.sizingFields) {
    if (!sz.bit_indices || sz.bit_indices.length !== 2) return false;
    for (const b of sz.bit_indices) {
      if (!Number.isInteger(b) || b < 0 || b > 191) return false;
      if (seen.has(b)) return false;
      seen.add(b);
    }
  }
  return seen.size === 192;
}

export function getSizingField(deviceId: string): SizingFieldEntry | undefined {
  return HARDWARE_MAP.sizingFields.find((s) => s.deviceId === deviceId);
}

export function getLegalBusesForTerminal(deviceId: string, terminal: string): BusId[] {
  if (deviceId === 'pmos_left' || deviceId === 'nmos_left' || deviceId === 'mirp_a' || deviceId === 'mirn_a') {
    return [...BUS_A_LIST];
  }
  if (deviceId === 'pmos_right' || deviceId === 'nmos_right' || deviceId === 'mirp_b' || deviceId === 'mirn_b') {
    return [...BUS_B_LIST];
  }
  if (deviceId === 'ota_5t' || deviceId === 'pmos_dp' || deviceId === 'nmos_dp') {
    if (terminal === 'left.gate') return [...BUS_A_1_3];
    if (terminal === 'right.gate') return [...BUS_B_1_3];
    if (terminal === 'left.drain') return [...BUS_A_LIST];
    if (terminal === 'right.drain') return [...BUS_B_LIST];
  }
  return [];
}

export type AnalogUaPin = 'ua[0]' | 'ua[1]' | 'ua[2]' | 'ua[3]' | 'ua[4]' | 'ua[5]';

/**
 * Latest Tiny Tapeout DevBoard A-Z PCB header pin letters for each board type:
 * - SKY130: ttsky26c/tt_um_tnt_mosbius (slot 239)
 * - GF180mcu: ttboat26/tt_um_tnt_mosbius (slot 454)
 */
export const ANALOG_PIN_MAPS: Record<
  PdkTarget,
  { boardRef: string; pins: Record<AnalogUaPin, string> }
> = {
  sky130: {
    boardRef: 'ttsky26c',
    pins: {
      'ua[0]': 'K',
      'ua[1]': 'C',
      'ua[2]': 'J',
      'ua[3]': 'D',
      'ua[4]': 'G',
      'ua[5]': 'F',
    },
  },
  gf180mcu: {
    boardRef: 'ttboat26',
    pins: {
      'ua[0]': 'A',
      'ua[1]': 'B',
      'ua[2]': 'C',
      'ua[3]': 'D',
      'ua[4]': 'E',
      'ua[5]': 'F',
    },
  },
};

export function getPcbPinLabel(pdk: PdkTarget, ua: AnalogUaPin): string {
  return ANALOG_PIN_MAPS[pdk].pins[ua];
}

