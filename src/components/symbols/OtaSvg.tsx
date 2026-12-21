interface OtaSvgProps {
  leftDiodeTie: boolean;
  rightDiodeTie: boolean;
  tailMult: number;
  pcbPin?: string;
}

export function OtaSvg({ leftDiodeTie, rightDiodeTie, tailMult, pcbPin = 'K' }: OtaSvgProps) {
  const floatingLoad = !leftDiodeTie && !rightDiodeTie;
  return (
    <svg width="168" height="126" viewBox="0 0 180 135" aria-label="5T-OTA Schematic">
      {/* Top VAPWR feed to active load sources */}
      <line x1="45" y1="6" x2="135" y2="6" stroke="#dc2626" stroke-width="2" />
      <line x1="50" y1="6" x2="50" y2="26" stroke="#be123c" stroke-width="2" />
      <line x1="130" y1="6" x2="130" y2="26" stroke="#be123c" stroke-width="2" />

      {/* PMOS Active Load Pair (shared gate!) */}
      <rect x="34" y="18" width="32" height="26" rx="4" fill="#fff1f2" stroke="#be123c" stroke-width="1.5" />
      <text x="50" y="34" text-anchor="middle" font-size="9" font-weight="700" fill="#be123c">
        M1 P
      </text>
      <rect x="114" y="18" width="32" height="26" rx="4" fill="#fff1f2" stroke="#be123c" stroke-width="1.5" />
      <text x="130" y="34" text-anchor="middle" font-size="9" font-weight="700" fill="#be123c">
        M2 P
      </text>

      {/* Permanently joined PMOS mirror gate */}
      <line
        x1="66"
        y1="31"
        x2="114"
        y2="31"
        stroke={floatingLoad ? '#d97706' : '#be123c'}
        stroke-width="2"
        stroke-dasharray={floatingLoad ? '3 2' : undefined}
      />

      {/* Left diode tie (ctrl[190]) */}
      <line x1="50" y1="44" x2="50" y2="68" stroke="#475569" stroke-width="2" />
      <line
        x1="50"
        y1="54"
        x2="90"
        y2="54"
        stroke={leftDiodeTie ? '#16a34a' : '#cbd5e1'}
        stroke-width="2"
        stroke-dasharray={leftDiodeTie ? undefined : '3 2'}
      />
      <line
        x1="90"
        y1="31"
        x2="90"
        y2="54"
        stroke={leftDiodeTie || rightDiodeTie ? '#16a34a' : '#cbd5e1'}
        stroke-width="2"
      />
      <circle cx="70" cy="54" r="3.5" fill={leftDiodeTie ? '#16a34a' : '#fff'} stroke="#475569" stroke-width="1.5" />

      {/* Right diode tie (ctrl[191]) */}
      <line x1="130" y1="44" x2="130" y2="68" stroke="#475569" stroke-width="2" />
      <line
        x1="90"
        y1="54"
        x2="130"
        y2="54"
        stroke={rightDiodeTie ? '#16a34a' : '#cbd5e1'}
        stroke-width="2"
        stroke-dasharray={rightDiodeTie ? undefined : '3 2'}
      />
      <circle cx="110" cy="54" r="3.5" fill={rightDiodeTie ? '#16a34a' : '#fff'} stroke="#475569" stroke-width="1.5" />

      {/* NMOS Differential Pair (4x fixed) */}
      <rect x="34" y="68" width="32" height="24" rx="4" fill="#f0f9ff" stroke="#0369a1" stroke-width="1.5" />
      <text x="50" y="83" text-anchor="middle" font-size="9" font-weight="700" fill="#0369a1">
        IN+ 4×
      </text>
      <rect x="114" y="68" width="32" height="24" rx="4" fill="#f0f9ff" stroke="#0369a1" stroke-width="1.5" />
      <text x="130" y="83" text-anchor="middle" font-size="9" font-weight="700" fill="#0369a1">
        IN− 4×
      </text>

      {/* Common tail node */}
      <line x1="50" y1="92" x2="50" y2="100" stroke="#0369a1" stroke-width="2" />
      <line x1="130" y1="92" x2="130" y2="100" stroke="#0369a1" stroke-width="2" />
      <line x1="50" y1="100" x2="130" y2="100" stroke="#0369a1" stroke-width="2" />
      <line x1="90" y1="100" x2="90" y2="106" stroke="#0369a1" stroke-width="2" />

      {/* Tail Current Source (hardwired to ua[0] ibias) */}
      <rect x="64" y="106" width="52" height="22" rx="5" fill="#ecfdf5" stroke="#16a34a" stroke-width="1.5" />
      <text x="90" y="120" text-anchor="middle" font-size="9" font-weight="700" fill="#166534">
        Tail {tailMult}×
      </text>
      <line x1="36" y1="117" x2="64" y2="117" stroke="#64748b" stroke-width="1.5" />
      <text x="2" y="114" font-size="8.5" font-family="monospace" font-weight="700" fill="#475569">
        ua[0]
      </text>
      <text x="2" y="124" font-size="8" font-family="monospace" fill="#64748b">
        Pin {pcbPin}
      </text>
    </svg>
  );
}
