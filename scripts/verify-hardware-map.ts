import { HARDWARE_MAP, isBitMapComplete } from '../src/hardware/hardware-map';

function main() {
  const complete = isBitMapComplete(HARDWARE_MAP);
  const sideA = HARDWARE_MAP.mainSwitches.filter((s) => s.side === 'A').length;
  const center = HARDWARE_MAP.mainSwitches.filter((s) => s.side === 'CENTER').length;
  const sideB = HARDWARE_MAP.mainSwitches.filter((s) => s.side === 'B').length;

  console.log(`Main switches: ${HARDWARE_MAP.mainSwitches.length} (A=${sideA}, Center=${center}, B=${sideB})`);
  console.log(`OTA switches: ${HARDWARE_MAP.otaSwitches.length}`);
  console.log(`Sizing fields: ${HARDWARE_MAP.sizingFields.length} (${HARDWARE_MAP.sizingFields.length * 2} bits)`);
  console.log(`Bijective 0..191 complete: ${complete}`);

  if (!complete || sideA !== 71 || center !== 8 || sideB !== 71) {
    console.error('HARDWARE MAP VERIFICATION FAILED');
    process.exit(1);
  }
  console.log('HARDWARE MAP VERIFICATION PASSED');
}

main();
