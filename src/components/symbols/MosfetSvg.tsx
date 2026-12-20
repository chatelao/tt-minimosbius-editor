import type { MosfetNotation } from '../../core/types';

interface WidthStepperProps {
  mult: number;
  legalMults: readonly number[];
  onChange: (next: number) => void;
  label?: string;
}

export function WidthStepper({ mult, legalMults, onChange, label = 'Width' }: WidthStepperProps) {
  const idx = legalMults.indexOf(mult);
  const canDec = idx > 0;
  const canInc = idx >= 0 && idx < legalMults.length - 1;

  return (
    <span class="width-stepper" title={`${label}: ${mult}×`}>
      <span style={{ padding: '2px 5px', borderRight: '1px solid #86efac' }}>{label}:</span>
      <button
        type="button"
        aria-label={`Decrease ${label}`}
        disabled={!canDec}
        onClick={(e) => {
          e.stopPropagation();
          if (canDec) onChange(legalMults[idx - 1]!);
        }}
      >
        −
      </button>
      <span style={{ padding: '2px 6px', minWidth: '28px', textAlign: 'center' }}>{mult}×</span>
      <button
        type="button"
        aria-label={`Increase ${label}`}
        disabled={!canInc}
        onClick={(e) => {
          e.stopPropagation();
          if (canInc) onChange(legalMults[idx + 1]!);
        }}
      >
        +
      </button>
    </span>
  );
}

interface MosfetSvgProps {
  polarity: 'pmos' | 'nmos';
  notation: MosfetNotation;
  width?: number;
  height?: number;
  label?: string;
}

export function MosfetSvg({
  polarity,
  notation,
  width = 76,
  height = 72,
  label,
}: MosfetSvgProps) {
  const isPmos = polarity === 'pmos';
  const stroke = isPmos ? '#be123c' : '#0369a1';

  if (notation === 'dot_nodot') {
    return (
      <svg width={width} height={height} viewBox="0 0 80 72" aria-label={label ?? `${polarity} dot-nodot`}>
        {/* Top rail terminal (S for PMOS, D for NMOS) */}
        <line x1="48" y1="4" x2="48" y2="20" stroke={stroke} stroke-width="2" />
        <line x1="36" y1="20" x2="48" y2="20" stroke={stroke} stroke-width="2" />
        {/* Channel vertical bar */}
        <line x1="36" y1="18" x2="36" y2="54" stroke={stroke} stroke-width="2.5" />
        {/* Bottom rail terminal (D for PMOS, S for NMOS) */}
        <line x1="36" y1="52" x2="48" y2="52" stroke={stroke} stroke-width="2" />
        <line x1="48" y1="52" x2="48" y2="68" stroke={stroke} stroke-width="2" />
        {/* Gate bar */}
        <line x1="29" y1="22" x2="29" y2="50" stroke={stroke} stroke-width="2.5" />
        {/* Gate bubble for PMOS, direct line for NMOS */}
        {isPmos ? (
          <>
            <circle cx="23" cy="36" r="4.5" fill="#fff" stroke={stroke} stroke-width="2" />
            <line x1="4" y1="36" x2="18.5" y2="36" stroke={stroke} stroke-width="2" />
          </>
        ) : (
          <line x1="4" y1="36" x2="29" y2="36" stroke={stroke} stroke-width="2" />
        )}
        <text x="53" y="16" font-size="9" font-family="monospace" fill="#475569">
          {isPmos ? 'S↑' : 'D↑'}
        </text>
        <text x="53" y="64" font-size="9" font-family="monospace" fill="#475569">
          {isPmos ? 'D↓' : 'S↓'}
        </text>
      </svg>
    );
  }

  return (
    <svg width={width} height={height} viewBox="0 0 80 72" aria-label={label ?? `${polarity} schematic`}>
      {/* Standard schematic MOSFET with top-down S/D polarity */}
      <line x1="48" y1="4" x2="48" y2="20" stroke={stroke} stroke-width="2" />
      <line x1="36" y1="20" x2="48" y2="20" stroke={stroke} stroke-width="2" />
      <line x1="36" y1="18" x2="36" y2="27" stroke={stroke} stroke-width="2.5" />
      <line x1="36" y1="32" x2="36" y2="40" stroke={stroke} stroke-width="2.5" />
      <line x1="36" y1="45" x2="36" y2="54" stroke={stroke} stroke-width="2.5" />
      <line x1="36" y1="52" x2="48" y2="52" stroke={stroke} stroke-width="2" />
      <line x1="48" y1="52" x2="48" y2="68" stroke={stroke} stroke-width="2" />
      {/* Bulk arrow */}
      <line x1="36" y1="36" x2="48" y2="36" stroke={stroke} stroke-width="1.5" />
      <line x1="48" y1="36" x2="48" y2="20" stroke={stroke} stroke-width="1.5" />
      <line x1="29" y1="20" x2="29" y2="52" stroke={stroke} stroke-width="2.5" />
      {isPmos ? (
        <>
          <circle cx="23" cy="36" r="4" fill="#fff" stroke={stroke} stroke-width="2" />
          <line x1="4" y1="36" x2="19" y2="36" stroke={stroke} stroke-width="2" />
        </>
      ) : (
        <line x1="4" y1="36" x2="29" y2="36" stroke={stroke} stroke-width="2" />
      )}
      <text x="53" y="16" font-size="9" font-family="monospace" fill="#475569">
        {isPmos ? 'S↑' : 'D↑'}
      </text>
      <text x="53" y="64" font-size="9" font-family="monospace" fill="#475569">
        {isPmos ? 'D↓' : 'S↓'}
      </text>
    </svg>
  );
}
