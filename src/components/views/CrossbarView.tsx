import { useState } from 'preact/hooks';
import { isSwitchClosed } from '../../core/bitstream';
import { studioStore, type StudioDerivedState } from '../../core/store';
import type { BridgeId, ColumnGroup } from '../../core/types';
import { BRIDGE_IDS, HARDWARE_MAP } from '../../hardware/hardware-map';
import { getBusLineHex } from '../symbols/busColors';

interface CrossbarViewProps {
  state: StudioDerivedState;
}

const BAND_FILL: Record<ColumnGroup, string> = {
  PWR: 'var(--band-pwr)',
  I_SRC: 'var(--band-isrc)',
  PMOS: 'var(--band-pmos)',
  NMOS: 'var(--band-nmos)',
  DIFF: 'var(--band-diff)',
  CENTER: 'var(--band-center)',
};

const COL_GROUPS_HEADER = [
  { label: 'PWR_L', start: 0, end: 0, group: 'PWR' as ColumnGroup },
  { label: 'I_SRC_L', start: 1, end: 2, group: 'I_SRC' as ColumnGroup },
  { label: 'PMOS_L', start: 3, end: 5, group: 'PMOS' as ColumnGroup },
  { label: 'NMOS_L', start: 6, end: 8, group: 'NMOS' as ColumnGroup },
  { label: 'DIFF_L', start: 9, end: 12, group: 'DIFF' as ColumnGroup },
  { label: 'Bridge', start: 13, end: 13, group: 'CENTER' as ColumnGroup },
  { label: 'DIFF_R', start: 14, end: 17, group: 'DIFF' as ColumnGroup },
  { label: 'NMOS_R', start: 18, end: 20, group: 'NMOS' as ColumnGroup },
  { label: 'PMOS_R', start: 21, end: 23, group: 'PMOS' as ColumnGroup },
  { label: 'I_SRC_R', start: 24, end: 25, group: 'I_SRC' as ColumnGroup },
  { label: 'PWR_R', start: 26, end: 26, group: 'PWR' as ColumnGroup },
];

export function CrossbarView({ state }: CrossbarViewProps) {
  const { config, drc } = state;
  const [hoverInfo, setHoverInfo] = useState<string>('Hover or focus any switch node to inspect ctrl bit');

  const colCount = 27;
  const colW = 36;
  const leftPad = 52;
  const topPad = 60;
  const rowH = 30;
  const svgW = leftPad + colCount * colW + 52;
  const svgH = topPad + 6 * rowH + 64;

  const colX = (colIdx: number) => leftPad + colIdx * colW + colW / 2;
  const rowY = (row: number) => topPad + (row - 1) * rowH + 16;

  const shortColLabel = (raw: string): string => {
    if (raw === 'VAPWR / VGND') return 'PWR';
    if (raw === 'I_SRC P') return 'I_P';
    if (raw === 'I_SRC N') return 'I_N';
    if (raw === 'Bridge A-B') return 'Br';
    return raw;
  };

  // Group main switches by columnIndex for column line rendering
  const colsMeta = Array.from({ length: colCount }, (_, idx) => {
    const sws = HARDWARE_MAP.mainSwitches.filter((s) => s.columnIndex === idx);
    const first = sws[0]!;
    return {
      colIdx: idx,
      group: first.columnGroup,
      label: shortColLabel(first.columnLabel),
      terminalType: first.terminalType,
      side: first.side,
      switches: sws,
    };
  });

  const otaBusCols = [
    { key: 'G_L', label: 'G_L', side: 'A' as const, x: 96, dashed: true, arrow: '' },
    { key: 'D_L', label: 'D_L', side: 'A' as const, x: 146, dashed: false, arrow: '↓' },
    { key: 'D_R', label: 'D_R', side: 'B' as const, x: 354, dashed: false, arrow: '↓' },
    { key: 'G_R', label: 'G_R', side: 'B' as const, x: 404, dashed: true, arrow: '' },
  ];

  const renderSwitchCircle = (opts: {
    id: string;
    cx: number;
    cy: number;
    closed: boolean;
    color: string;
    ariaLabel: string;
    bitIndex: number | null;
    testId?: string;
  }) => (
    <circle
      key={opts.id}
      cx={opts.cx}
      cy={opts.cy}
      r={opts.closed ? 6 : 5}
      fill={opts.closed ? opts.color : '#ffffff'}
      stroke={opts.closed ? '#0f172a' : '#64748b'}
      stroke-width={opts.closed ? 1.8 : 1.2}
      style={{ cursor: 'pointer' }}
      tabIndex={0}
      role="switch"
      aria-checked={opts.closed}
      aria-label={opts.ariaLabel}
      data-testid={opts.testId ?? `sw-${opts.id}`}
      data-switch-node="true"
      onMouseEnter={() => setHoverInfo(`${opts.ariaLabel} · ctrl[${opts.bitIndex ?? '?'}]`)}
      onFocus={() => setHoverInfo(`${opts.ariaLabel} · ctrl[${opts.bitIndex ?? '?'}]`)}
      onClick={() => studioStore.toggleSwitch(opts.id)}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          studioStore.toggleSwitch(opts.id);
        }
      }}
    />
  );

  const offendingSet = new Set(drc.issues.flatMap((i) => i.affectedSwitches));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div class="panel-card" style={{ marginBottom: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <div>
            <div class="panel-title" style={{ marginBottom: '2px' }}>
              Main Physical Switch Matrix (150 Switches: 71 Side-A + 8 Center + 71 Side-B)
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
              {hoverInfo}
            </div>
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
            Unpopulated crossings omitted · Open ○ / Closed ●
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <svg
            width={svgW}
            height={svgH}
            viewBox={`0 0 ${svgW} ${svgH}`}
            style={{ display: 'block', minWidth: `${svgW}px` }}
            aria-label="Grouped 150-Switch Main Matrix"
          >
            {/* 1. Pastel vertical functional bands (< 8% opacity) */}
            {COL_GROUPS_HEADER.map((g) => {
              const x0 = leftPad + g.start * colW + 2;
              const w = (g.end - g.start + 1) * colW - 4;
              return (
                <g key={g.label}>
                  <rect x={x0} y={22} width={w} height={svgH - 36} rx="6" fill={BAND_FILL[g.group]} />
                  <text
                    x={x0 + w / 2}
                    y={15}
                    text-anchor="middle"
                    font-size="10"
                    font-weight="700"
                    fill="#334155"
                  >
                    {g.label}
                  </text>
                  <line x1={x0 + 4} y1={20} x2={x0 + w - 4} y2={20} stroke="#94a3b8" stroke-width="1" />
                </g>
              );
            })}

            {/* 2. Horizontal split vs. unified bus lines */}
            {[1, 2, 3, 4, 5, 6].map((row) => {
              const brId = BRIDGE_IDS[row - 1]!;
              const bridged = config.buses.center_bridges[brId].closed;
              const y = rowY(row);
              const centerX = colX(13);
              const leftEnd = leftPad + colW * 13;
              const rightStart = leftPad + colW * 14;

              return (
                <g key={row}>
                  <text x="10" y={y + 4} font-size="11" font-weight="700" font-family="monospace" fill="#0f172a">
                    {bridged ? `${row}AB` : `${row}A`}
                  </text>
                  {/* Side A horizontal line */}
                  <line
                    x1={leftPad - 6}
                    y1={y}
                    x2={bridged ? rightStart : centerX - 6}
                    y2={y}
                    stroke={getBusLineHex(row, 'A', bridged)}
                    stroke-width={bridged ? 3.2 : 1.4}
                  />
                  {/* Side B horizontal line */}
                  <line
                    x1={bridged ? centerX + 6 : centerX + 6}
                    y1={y}
                    x2={svgW - 42}
                    y2={y}
                    stroke={getBusLineHex(row, 'B', bridged)}
                    stroke-width={bridged ? 3.2 : 2.6}
                  />
                  <text
                    x={svgW - 34}
                    y={y + 4}
                    font-size="11"
                    font-weight="700"
                    font-family="monospace"
                    fill="#0f172a"
                  >
                    {bridged ? `${row}AB` : `${row}B`}
                  </text>
                </g>
              );
            })}

            {/* 3. Vertical terminal lines with stroke & polarity encoding */}
            {colsMeta.map((col) => {
              const x = colX(col.colIdx);
              const maxRow = Math.max(...col.switches.map((s) => (s.row >= 1 ? s.row : 6)));
              const yBottom = rowY(maxRow) + 12;
              const isGate = col.terminalType === 'G';
              const isSource = col.terminalType === 'S';
              const isISrc = col.terminalType === 'I_SRC';
              const polarityArrow =
                col.terminalType === 'D' || isSource ? '↓' : isISrc ? '↓↓' : '';

              return (
                <g key={col.colIdx}>
                  <text x={x} y={36} text-anchor="middle" font-size="9" font-weight="600" fill="#475569">
                    {col.label}
                  </text>
                  {polarityArrow && (
                    <text x={x} y={47} text-anchor="middle" font-size="9" font-weight="700" fill="#334155">
                      {polarityArrow}
                    </text>
                  )}
                  <line
                    x1={x}
                    y1={topPad - 4}
                    x2={x}
                    y2={yBottom}
                    stroke="#64748b"
                    stroke-width={isSource ? 2.4 : 1.4}
                    stroke-dasharray={isGate ? '4 3' : undefined}
                  />
                </g>
              );
            })}

            {/* 4. Exact 150 populated switch circles ONLY */}
            {HARDWARE_MAP.mainSwitches.map((sw) => {
              const cx = colX(sw.columnIndex);
              let cy: number;
              if (sw.row >= 1 && sw.row <= 6) {
                cy = rowY(sw.row);
              } else if (sw.terminalType === 'SOURCE_TIE') {
                cy = rowY(6) + 28;
              } else {
                // Center tail_bypass switches (dpp = row 6 + 28, dpn = row 6 + 46)
                cy = sw.deviceId === 'pmos_dp' ? rowY(6) + 28 : rowY(6) + 46;
              }
              const closed = isSwitchClosed(config, sw.id);
              const bridged =
                sw.row >= 1 && sw.row <= 6
                  ? config.buses.center_bridges[BRIDGE_IDS[sw.row - 1]!].closed
                  : false;
              const color = offendingSet.has(sw.id)
                ? '#dc2626'
                : sw.row >= 1
                  ? getBusLineHex(sw.row, sw.side, bridged)
                  : '#0f766e';

              return (
                <g key={sw.id}>
                  {(sw.terminalType === 'SOURCE_TIE' || sw.terminalType === 'TAIL_BYPASS') && (
                    <text x={cx} y={cy + 14} text-anchor="middle" font-size="8" font-family="monospace" fill="#475569">
                      {sw.id.includes('VAPWR') || sw.deviceId === 'pmos_dp' ? 'VAPWR' : 'VGND'}
                    </text>
                  )}
                  {renderSwitchCircle({
                    id: sw.id,
                    cx,
                    cy,
                    closed,
                    color,
                    ariaLabel: `${sw.id} (${sw.bus ?? sw.terminalType}) ${closed ? 'Closed' : 'Open'}`,
                    bitIndex: sw.bit_index,
                  })}
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* 20-Switch 5T-OTA Crossbar */}
      <div class="panel-card" style={{ marginBottom: 0 }}>
        <div class="panel-title">Enhanced 5T-OTA Crossbar (20 Switches: 18 Bus + 2 Active-Load Ties)</div>
        <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap', alignItems: 'center' }}>
          <svg width="500" height="228" viewBox="0 0 500 228" aria-label="20-Switch 5T-OTA Crossbar">
            <rect x="65" y="18" width="110" height="198" rx="6" fill="var(--band-nmos)" />
            <rect x="195" y="18" width="110" height="198" rx="6" fill="var(--band-center)" />
            <rect x="325" y="18" width="110" height="198" rx="6" fill="var(--band-nmos)" />

            <text x="120" y="14" text-anchor="middle" font-size="10" font-weight="700" fill="#334155">
              Side A (5T-OTA +)
            </text>
            <text x="250" y="14" text-anchor="middle" font-size="10" font-weight="700" fill="#334155">
              Active-Load Ties
            </text>
            <text x="380" y="14" text-anchor="middle" font-size="10" font-weight="700" fill="#334155">
              Side B (5T-OTA −)
            </text>

            {/* Horizontal bus lines */}
            {[1, 2, 3, 4, 5, 6].map((row) => {
              const brId = BRIDGE_IDS[row - 1]!;
              const bridged = config.buses.center_bridges[brId].closed;
              const y = 48 + (row - 1) * 28;
              return (
                <g key={row}>
                  <text x="16" y={y + 4} font-size="10" font-weight="700" font-family="monospace" fill="#0f172a">
                    {bridged ? `${row}AB` : `${row}A`}
                  </text>
                  <line
                    x1="46"
                    y1={y}
                    x2="180"
                    y2={y}
                    stroke={getBusLineHex(row, 'A', bridged)}
                    stroke-width={bridged ? 3 : 1.4}
                  />
                  <line
                    x1="320"
                    y1={y}
                    x2="454"
                    y2={y}
                    stroke={getBusLineHex(row, 'B', bridged)}
                    stroke-width={bridged ? 3 : 2.6}
                  />
                  <text x="462" y={y + 4} font-size="10" font-weight="700" font-family="monospace" fill="#0f172a">
                    {bridged ? `${row}AB` : `${row}B`}
                  </text>
                </g>
              );
            })}

            {/* Vertical OTA lines */}
            {otaBusCols.map((c) => (
              <g key={c.key}>
                <text x={c.x} y={32} text-anchor="middle" font-size="9" font-weight="700" fill="#475569">
                  {c.label} {c.arrow}
                </text>
                <line
                  x1={c.x}
                  y1={38}
                  x2={c.x}
                  y2={c.dashed ? 110 : 194}
                  stroke="#64748b"
                  stroke-width="1.6"
                  stroke-dasharray={c.dashed ? '4 3' : undefined}
                />
              </g>
            ))}

            {/* 20 OTA switch circles ONLY */}
            {HARDWARE_MAP.otaSwitches.map((sw) => {
              if (sw.terminal === 'left_diode_tie' || sw.terminal === 'right_diode_tie') {
                const cx = 250;
                const cy = sw.terminal === 'left_diode_tie' ? 92 : 140;
                const closed = isSwitchClosed(config, sw.id);
                return (
                  <g key={sw.id}>
                    <text x={cx} y={cy - 10} text-anchor="middle" font-size="9" font-family="monospace" fill="#334155">
                      {sw.terminal}
                    </text>
                    {renderSwitchCircle({
                      id: sw.id,
                      cx,
                      cy,
                      closed,
                      color: '#16a34a',
                      ariaLabel: `OTA ${sw.terminal} ${closed ? 'Closed' : 'Open'}`,
                      bitIndex: sw.bit_index,
                    })}
                  </g>
                );
              }
              const col = otaBusCols.find((c) => c.key === sw.terminal)!;
              const cy = 48 + (sw.row - 1) * 28;
              const closed = isSwitchClosed(config, sw.id);
              const bridged = config.buses.center_bridges[BRIDGE_IDS[sw.row - 1]!].closed;
              return renderSwitchCircle({
                id: sw.id,
                cx: col.x,
                cy,
                closed,
                color: getBusLineHex(sw.row, sw.side === 'A' ? 'A' : 'B', bridged),
                ariaLabel: `OTA ${sw.terminal} ${sw.bus} ${closed ? 'Closed' : 'Open'}`,
                bitIndex: sw.bit_index,
              });
            })}
          </svg>

          <div style={{ flex: 1, minWidth: '220px', fontSize: '11px', color: 'var(--text-secondary)' }}>
            <div style={{ fontWeight: 700, marginBottom: '6px', color: 'var(--text-primary)' }}>
              Visual Grammar Legend
            </div>
            <div>• <strong>Gate (G):</strong> Dashed vertical line (high-Z), diff-pair/OTA restricted to rows 1–3.</div>
            <div>• <strong>Drain (D):</strong> Solid line with ↓ · <strong>Source (S):</strong> Bold line with ↓.</div>
            <div>• <strong>Current Source (I_SRC):</strong> Solid line with ↓↓.</div>
            <div>• <strong>Split vs. Unified:</strong> Open bridge ○ = Slim light xA / Thick dark xB; Closed ● = Bold xAB.</div>
          </div>
        </div>
      </div>
    </div>
  );
}
