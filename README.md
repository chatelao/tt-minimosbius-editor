# Mini-MOSbius Studio

[![CI & Deploy to GitHub Pages](https://github.com/chatelao/tt-minimosbius-editor/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/chatelao/tt-minimosbius-editor/actions/workflows/deploy-pages.yml)

Interactive web studio for configuring, routing, simulating, and flashing the **Mini-MOSbius** analog switch-matrix ASIC (`tt_um_tnt_mosbius`) on Tiny Tapeout (SKY130 3.3V / GF180mcu 5.0V / IHP CMOS5L).

**Live App:** https://chatelao.github.io/tt-minimosbius-editor/

## Features

- **Swimlanes Schematic View** — Auto-ordered stages, orthogonal wire routing, inline bus assignment pills, and right-click `BusPopover` with $R_{\text{on}}$ readout and net locking.
- **Crossbar Matrix View** — Direct 170-switch + 22-bit sizing editor with live 192-bit bitstream synchronization.
- **Analog Web Simulation** — Built-in EKV v2.6 MNA DC/transient simulator (Kennkurven & Oscilloscope) plus SPICE netlist export.
- **DRC & Bitstream Codec** — Real-time design rule checks with one-click fixes, YAML 1.2.2 import/export, 48-character hex bitstream encoding, and URL-hash permalinks.
- **Hardware Flashing & Print** — WebSerial board flasher, one-page landscape print/PDF sheet, and single-file offline HTML bundle (`dist/index.html`).

## Development

```bash
npm ci
npm run dev
```

## Verification & Build

```bash
npm run verify:hw   # Verify bijective 0..191 hardware bit mapping
npm run typecheck   # TypeScript strict type-checking
npm test            # Unit & golden-vector tests (Vitest)
npm run build       # Type-check & build single-file dist/index.html
npm run test:e2e    # Playwright end-to-end tests against dist/index.html
```

## DevKit firmware emulation

WebSerial flashing speaks the MicroPython raw REPL used by `tt-micropython-firmware`. Tests run the generated
script against the real firmware's Python classes plus a cycle-accurate 192-bit chain model
(`tests/emulator/`). Run `./scripts/fetch-tt-firmware.sh` once, then `npm test`
(set `TT_REQUIRE_FIRMWARE=1` to fail instead of skip). Upstream change requests: [docs/FIRMWARE_REQUESTS.md](docs/FIRMWARE_REQUESTS.md).

## Documentation

- [BITSTREAM_EXAMPLES.md](BITSTREAM_EXAMPLES.md) — Curated lab circuits and verified 48-character hex bitstreams
- [ROUTING.md](ROUTING.md) — Swimlanes orthogonal wire routing architecture and rules
- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) — Architectural design and milestone log
