export function ResistorSvg() {
  return (
    <svg width="46" height="24" viewBox="0 0 46 24" aria-label="Resistor">
      <polyline
        points="2,12 9,12 12,5 17,19 22,5 27,19 32,5 35,12 44,12"
        fill="none"
        stroke="#334155"
        stroke-width="2"
        stroke-linejoin="round"
      />
    </svg>
  );
}

export function CapacitorSvg() {
  return (
    <svg width="46" height="24" viewBox="0 0 46 24" aria-label="Capacitor">
      <line x1="2" y1="12" x2="19" y2="12" stroke="#334155" stroke-width="2" />
      <line x1="19" y1="4" x2="19" y2="20" stroke="#334155" stroke-width="2.5" />
      <line x1="27" y1="4" x2="27" y2="20" stroke="#334155" stroke-width="2.5" />
      <line x1="27" y1="12" x2="44" y2="12" stroke="#334155" stroke-width="2" />
    </svg>
  );
}
