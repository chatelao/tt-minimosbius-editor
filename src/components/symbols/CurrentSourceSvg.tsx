interface CurrentSourceSvgProps {
  polarity: 'pmos' | 'nmos';
  width?: number;
  height?: number;
  label?: string;
}

/**
 * Constant current source (Konstantstromquelle) schematic symbol.
 * PMOS sources current downward from VAPWR; NMOS sinks current downward to VGND.
 */
export function CurrentSourceSvg({
  polarity,
  width = 36,
  height = 36,
  label,
}: CurrentSourceSvgProps) {
  const isPmos = polarity === 'pmos';
  const stroke = isPmos ? '#be123c' : '#0369a1';
  const fill = isPmos ? '#fff1f2' : '#f0f9ff';

  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 40 44"
      aria-label={label ?? `${polarity} constant current source`}
    >
      {/* Rail tick (VAPWR on top for PMOS, VGND on bottom for NMOS) */}
      {isPmos ? (
        <line x1="12" y1="3" x2="28" y2="3" stroke="#dc2626" stroke-width="2.2" stroke-linecap="round" />
      ) : (
        <line x1="12" y1="41" x2="28" y2="41" stroke="#1e293b" stroke-width="2.2" stroke-linecap="round" />
      )}
      {/* Top & bottom leads */}
      <line x1="20" y1="3" x2="20" y2="11" stroke={stroke} stroke-width="1.8" />
      <line x1="20" y1="33" x2="20" y2="41" stroke={stroke} stroke-width="1.8" />
      {/* Standard constant-current-source circle with downward current arrow */}
      <circle cx="20" cy="22" r="11" fill={fill} stroke={stroke} stroke-width="1.9" />
      <line x1="20" y1="15.5" x2="20" y2="27.5" stroke={stroke} stroke-width="1.9" stroke-linecap="round" />
      <polyline
        points="16.2,24 20,28.2 23.8,24"
        fill="none"
        stroke={stroke}
        stroke-width="1.9"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      {/* Bias stub on the left */}
      <line x1="3" y1="22" x2="9" y2="22" stroke="#64748b" stroke-width="1.4" stroke-dasharray="2.5 2" />
    </svg>
  );
}
