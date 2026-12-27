import { describe, expect, it } from 'vitest';
import {
  createBlankConfig,
  createCmosInverterPreset,
  createMini555Preset,
  createTwoTransistorPreset,
} from '../../src/hardware/presets';
import { getActiveStageBlocks } from '../../src/core/auto-order';
import { extractNetlist } from '../../src/core/netlist';
import { buildHoppedHorizontalPath, routeSignalWires, type PinAnchor } from '../../src/core/wire-router';
import { assignAndBridgeTerminal, autoRouteTerminal } from '../../src/core/bus-autorouter';

describe('Orthogonal Signal Wire Router', () => {
  it('routes all shared Mini-555 nets as orthogonal polylines with junctions', () => {
    const cfg = createMini555Preset();
    const net = extractNetlist(cfg);
    const anchors: PinAnchor[] = [
      { id: 'pad.ua1', node: 'bus:1A', x: 180, y: 252, dir: 'right', bus: '1A', colIndex: 0 },
      { id: 'ota_5t.left.gate', node: 'ota_5t.left.gate', x: 310, y: 252, dir: 'left', bus: '1A', colIndex: 1 },
      { id: 'ota_5t.right.drain', node: 'ota_5t.right.drain', x: 460, y: 204, dir: 'right', bus: '2B', colIndex: 1 },
      { id: 'pmos_left.gate', node: 'pmos_left.gate', x: 580, y: 174, dir: 'left', bus: '2A', colIndex: 2 },
      { id: 'nmos_left.gate', node: 'nmos_left.gate', x: 580, y: 326, dir: 'left', bus: '2A', colIndex: 2 },
    ];
    const res = routeSignalWires(anchors, cfg, net);
    expect(res.wires.length).toBe(2); // 1A net and 2AB net
    const net2ab = res.wires.find((w) => w.label === '2AB');
    expect(net2ab).toBeDefined();
    expect(net2ab?.bridged).toBe(true);
    expect(net2ab?.junctions.length).toBeGreaterThanOrEqual(1);
  });
});

describe('Bus Auto-Router & Atomic Cross-Side Bridging', () => {
  it('auto-routes an unconnected terminal to a DRC-clean legal bus', () => {
    const cfg = createBlankConfig();
    const res = autoRouteTerminal(cfg, 'ota_5t', 'left.gate');
    expect(res.ok).toBe(true);
    expect(['1A', '2A', '3A']).toContain(res.bus);
  });

  it('strictly refuses to mutate a Pin Net (Locked) terminal', () => {
    const cfg = createMini555Preset();
    cfg.studio_ui.pin_locks['pmos_left.gate'] = true;
    const res = autoRouteTerminal(cfg, 'pmos_left', 'gate');
    expect(res.ok).toBe(false);
    expect(res.reason).toContain('pinned');
  });

  it('assigns same-side bus and closes center bridge atomically', () => {
    const cfg = createBlankConfig();
    const next = assignAndBridgeTerminal(cfg, 'pmos_left', 'gate', 3);
    expect(next.devices.standalone_mosfets.pmos_left.gate).toEqual(['3A']);
    expect(next.buses.center_bridges['3A_3B'].closed).toBe(true);
  });
});

describe('Double-Wire Prevention & Crossing Bridge Bumps', () => {
  it('deduplicates co-located shared-drain anchors and puts vertical trunk in column gap', () => {
    const cfg = createMini555Preset();
    const net = extractNetlist(cfg);
    const anchors: PinAnchor[] = [
      { id: 'pmos_left.drain', node: 'pmos_left.drain', x: 600, y: 250, dir: 'right', bus: '6A', colIndex: 2 },
      { id: 'nmos_left.drain', node: 'nmos_left.drain', x: 600, y: 250, dir: 'right', bus: '6A', colIndex: 2 },
      { id: 'nmos_right.gate', node: 'nmos_right.gate', x: 750, y: 326, dir: 'left', bus: '6B', colIndex: 3 },
    ];
    const res = routeSignalWires(anchors, cfg, net);
    const net6ab = res.wires.find((w) => w.label === '6AB');
    expect(net6ab).toBeDefined();
    // Vertical segment must be in the column gap (~675), NOT at x=600
    const verts = net6ab!.segments.filter((s) => Math.abs(s.x1 - s.x2) < 0.5);
    expect(verts.length).toBe(1);
    expect(verts[0]!.x1).toBe(675);
  });

  it('adds a semicircular hop/bump arc to horizontal wire at orthogonal crossing', () => {
    const cfg = createMini555Preset();
    const net = extractNetlist(cfg);
    // Create an explicit crossing between 1A (horizontal) and 6AB (vertical)
    const anchors: PinAnchor[] = [
      { id: 'pad.ua1', node: 'bus:1A', x: 100, y: 250, dir: 'right', bus: '1A', colIndex: 0 },
      { id: 'ota_5t.left.gate', node: 'ota_5t.left.gate', x: 300, y: 250, dir: 'left', bus: '1A', colIndex: 1 },
      { id: 'pmos_left.drain', node: 'pmos_left.drain', x: 150, y: 150, dir: 'right', bus: '6A', colIndex: 0 },
      { id: 'nmos_right.gate', node: 'nmos_right.gate', x: 250, y: 350, dir: 'left', bus: '6B', colIndex: 1 },
    ];
    const res = routeSignalWires(anchors, cfg, net);
    expect(res.crossings.length).toBe(1);
    const w1a = res.wires.find((w) => w.label === '1A')!;
    expect(w1a.pathD).toMatch(/A 6 6 0 0 1/);
  });

  it('gives top/bottom pins vertical clearance and routes diode feedback trunk between boxes', () => {
    const cfg = createMini555Preset();
    cfg.buses.center_bridges['1A_1B'].closed = true;
    cfg.devices.standalone_mosfets.pmos_left.drain = ['1A'];
    cfg.devices.standalone_mosfets.pmos_left.gate = ['1A'];
    cfg.devices.standalone_mosfets.pmos_right.gate = ['1B'];
    const net = extractNetlist(cfg);
    const anchors: PinAnchor[] = [
      { id: 'pmos_left.drain', node: 'pmos_left.drain', x: 120, y: 241, dir: 'bottom', bus: '1A', colIndex: 0 },
      { id: 'pmos_left.gate', node: 'pmos_left.gate', x: 232, y: 174, dir: 'right', bus: '1A', colIndex: 0 },
      { id: 'pmos_right.gate', node: 'pmos_right.gate', x: 280, y: 174, dir: 'left', bus: '1B', colIndex: 1 },
    ];
    const res = routeSignalWires(anchors, cfg, net);
    const w1ab = res.wires.find((w) => w.label === '1AB')!;
    expect(w1ab).toBeDefined();
    // Must drop below y=241 with clearance (y=255), NOT hug y=241
    const bottomHoriz = w1ab.segments.find((s) => Math.abs(s.y1 - s.y2) < 0.5 && s.y1 > 241);
    expect(bottomHoriz).toBeDefined();
    expect(bottomHoriz!.y1).toBe(255);
    // Vertical feedback trunk must sit in the external gap between x=232 and x=280 (trunkX=256)
    const trunk = w1ab.segments.find((s) => Math.abs(s.x1 - s.x2) < 0.5 && s.x1 > 232 && s.x1 < 280);
    expect(trunk).toBeDefined();
    expect(trunk!.x1).toBe(256);
    // Must feed externally into gate pill from the right (junction at (256, 174))
    expect(w1ab.junctions.some((j) => j.x === 256 && j.y === 174)).toBe(true);
  });

  it('routes opposing top/bottom vertical pins via a single straight horizontal midline', () => {
    const cfg = createMini555Preset();
    cfg.devices.standalone_mosfets.nmos_right.drain = ['4B'];
    cfg.devices.standalone_mosfets.pmos_right.drain = ['4B'];
    const net = extractNetlist(cfg);
    const anchors: PinAnchor[] = [
      { id: 'nmos_right.drain', node: 'nmos_right.drain', x: 360, y: 263, dir: 'top', bus: '4B', colIndex: 1 },
      { id: 'pmos_right.drain', node: 'pmos_right.drain', x: 580, y: 241, dir: 'bottom', bus: '4B', colIndex: 2 },
    ];
    const res = routeSignalWires(anchors, cfg, net);
    const w4b = res.wires.find((w) => w.label === '4B')!;
    expect(w4b).toBeDefined();
    const horiz = w4b.segments.filter((s) => Math.abs(s.y1 - s.y2) < 0.5);
    expect(horiz.length).toBe(1);
    expect(horiz[0]!.y1).toBe(252);
    expect(horiz[0]!.x1).toBe(360);
    expect(horiz[0]!.x2).toBe(580);
  });

  it('keeps 16px lead-out clearance from horizontal pins before turning to track on non-adjacent nets', () => {
    const cfg = createMini555Preset();
    cfg.buses.center_bridges['1A_1B'].closed = true;
    cfg.devices.standalone_mosfets.pmos_left.gate = ['1A'];
    cfg.devices.standalone_mosfets.pmos_right.gate = ['1B'];
    const net = extractNetlist(cfg);
    const anchors: PinAnchor[] = [
      { id: 'pad.ua1', node: 'bus:1A', x: 172, y: 252, dir: 'right', bus: '1A', colIndex: 0 },
      { id: 'pmos_left.gate', node: 'pmos_left.gate', x: 440, y: 174, dir: 'right', bus: '1A', colIndex: 1 },
      { id: 'pmos_right.gate', node: 'pmos_right.gate', x: 520, y: 174, dir: 'left', bus: '1B', colIndex: 2 },
    ];
    const res = routeSignalWires(anchors, cfg, net);
    const w1ab = res.wires.find((w) => w.label === '1AB')!;
    expect(w1ab).toBeDefined();
    // Vertical drops must occur at lx = x + 16 (right) and lx = x - 16 (left), never touching the pin/pill edge
    const vertXs = w1ab.segments.filter((s) => Math.abs(s.x1 - s.x2) < 0.5).map((s) => s.x1);
    expect(vertXs).toContain(188); // 172 + 16
    expect(vertXs).toContain(456); // 440 + 16
    expect(vertXs).toContain(504); // 520 - 16
  });

  it('separates collinear overlapping horizontal wires from different nets', () => {
    const cfg = createMini555Preset();
    cfg.buses.center_bridges['2A_2B'].closed = true;
    cfg.buses.center_bridges['4A_4B'].closed = true;
    cfg.devices.standalone_mosfets.pmos_left.gate = ['2A'];
    cfg.devices.standalone_mosfets.nmos_left.drain = ['4A'];
    const net = extractNetlist(cfg);
    const anchors: PinAnchor[] = [
      { id: 'nmos_left.drain', node: 'nmos_left.drain', x: 300, y: 250, dir: 'right', bus: '4A', colIndex: 0 },
      { id: 'pad.ua5', node: 'bus:4B', x: 560, y: 250, dir: 'left', bus: '4B', colIndex: 1 },
      { id: 'pmos_left.gate', node: 'pmos_left.gate', x: 260, y: 250, dir: 'right', bus: '2A', colIndex: 0 },
      { id: 'pad.ua4', node: 'bus:2B', x: 560, y: 250, dir: 'left', bus: '2B', colIndex: 1 },
    ];
    const res = routeSignalWires(anchors, cfg, net);
    const w4 = res.wires.find((w) => w.label === '4AB')!;
    const w2 = res.wires.find((w) => w.label === '2AB')!;
    expect(w4).toBeDefined();
    expect(w2).toBeDefined();
    const h4 = w4.segments.find((s) => Math.abs(s.y1 - s.y2) < 0.5 && Math.abs(s.x2 - s.x1) > 100)!;
    const h2 = w2.segments.find((s) => Math.abs(s.y1 - s.y2) < 0.5 && Math.abs(s.x2 - s.x1) > 100)!;
    expect(Math.abs(h4.y1 - h2.y1)).toBeGreaterThanOrEqual(8);
  });

  it('unifies closeby same-signal vertical drops into a single shared trunk', () => {
    const cfg = createMini555Preset();
    cfg.buses.center_bridges['2A_2B'].closed = true;
    const net = extractNetlist(cfg);
    // Simulate OTA right drain (2B) facing CMOS inverter gates (2A) in the same gap + far output pad
    const anchors: PinAnchor[] = [
      { id: 'ota_5t.right.drain', node: 'ota_5t.right.drain', x: 468, y: 204, dir: 'right', bus: '2B', colIndex: 1 },
      { id: 'pmos_left.gate', node: 'pmos_left.gate', x: 506, y: 174, dir: 'left', bus: '2A', colIndex: 2 },
      { id: 'nmos_left.gate', node: 'nmos_left.gate', x: 506, y: 326, dir: 'left', bus: '2A', colIndex: 2 },
      { id: 'pad.ua4', node: 'bus:2B', x: 760, y: 252, dir: 'left', bus: '2B', colIndex: 3 },
    ];
    const res = routeSignalWires(anchors, cfg, net);
    const w2 = res.wires.find((w) => w.label === '2AB')!;
    expect(w2).toBeDefined();
    // Only TWO vertical trunks total: one unified trunk in the gap (~488) and one for ua[4] (744)
    const longVerts = w2.segments.filter((s) => Math.abs(s.x1 - s.x2) < 0.5 && Math.abs(s.y2 - s.y1) > 20);
    expect(longVerts.length).toBe(2);
    const gapTrunk = longVerts.find((s) => s.x1 < 600)!;
    expect(gapTrunk.x1).toBeGreaterThan(468);
    expect(gapTrunk.x1).toBeLessThan(506);
  });

  it('routes top-exiting non-adjacent nets (3AB / ua[2]) over the top instead of through transistors', () => {
    const cfg = createMini555Preset();
    cfg.buses.center_bridges['3A_3B'].closed = true;
    cfg.devices.standalone_mosfets.nmos_left.drain = ['3A'];
    const net = extractNetlist(cfg);
    const anchors: PinAnchor[] = [
      { id: 'nmos_left.drain', node: 'nmos_left.drain', x: 360, y: 263, dir: 'top', bus: '3A', colIndex: 1 },
      { id: 'pad.ua2', node: 'bus:3A', x: 760, y: 168, dir: 'left', bus: '3A', colIndex: 3 },
    ];
    const res = routeSignalWires(anchors, cfg, net);
    const w3 = res.wires.find((w) => w.label === '3AB')!;
    expect(w3).toBeDefined();
    // Main horizontal track must be at the top (y=168), never below y=263
    const longHoriz = w3.segments.find((s) => Math.abs(s.y1 - s.y2) < 0.5 && Math.abs(s.x2 - s.x1) > 100)!;
    expect(longHoriz.y1).toBe(168);
    expect(w3.segments.every((s) => Math.max(s.y1, s.y2) <= 263)).toBe(true);
  });

  it('routes adjacent right-to-right nets (ua[4] -> OTA right gate) cleanly below the module box', () => {
    const cfg = createMini555Preset();
    cfg.buses.center_bridges['2A_2B'].closed = false;
    cfg.devices.ota_5t.right.gate = ['2B'];
    const net = extractNetlist(cfg);
    const anchors: PinAnchor[] = [
      { id: 'pad.ua4', node: 'bus:2B', x: 196, y: 278, dir: 'right', bus: '2B', colIndex: 0 },
      { id: 'ota_5t.right.gate', node: 'ota_5t.right.gate', x: 472, y: 252, dir: 'right', bus: '2B', colIndex: 1 },
    ];
    const res = routeSignalWires(anchors, cfg, net, 398);
    const w2 = res.wires.find((w) => w.label === '2B')!;
    expect(w2).toBeDefined();
    // Main horizontal segment spanning the box width must travel below the OTA box (y=398), not through it
    const longHoriz = w2.segments.find((s) => Math.abs(s.y1 - s.y2) < 0.5 && Math.abs(s.x2 - s.x1) > 200)!;
    expect(longHoriz.y1).toBe(398);
    // Must exit right with 16px lead-out on both ends (212 and 488)
    const vertXs = w2.segments.filter((s) => Math.abs(s.x1 - s.x2) < 0.5).map((s) => s.x1);
    expect(vertXs).toContain(212);
    expect(vertXs).toContain(488);
  });

  it('lifts upper-channel track above tall intermediate BoxObstacles so wires never cut through diff pairs', () => {
    const cfg = createMini555Preset();
    cfg.buses.center_bridges['6A_6B'].closed = true;
    cfg.devices.standalone_mosfets.nmos_left.drain = ['6A'];
    cfg.devices.standalone_mosfets.nmos_right.drain = ['6B'];
    const net = extractNetlist(cfg);
    const anchors: PinAnchor[] = [
      { id: 'nmos_left.drain', node: 'nmos_left.drain', x: 340, y: 263, dir: 'top', bus: '6A', colIndex: 1 },
      { id: 'nmos_right.drain', node: 'nmos_right.drain', x: 1020, y: 263, dir: 'top', bus: '6B', colIndex: 4 },
    ];
    const obstacles = [
      { colIndex: 2, y1: 96, y2: 380 }, // PMOS Diff Pair
      { colIndex: 3, y1: 96, y2: 380 }, // NMOS Diff Pair
    ];
    const res = routeSignalWires(anchors, cfg, net, 398, obstacles);
    const w6 = res.wires.find((w) => w.label === '6AB')!;
    expect(w6).toBeDefined();
    const longHoriz = w6.segments.find((s) => Math.abs(s.y1 - s.y2) < 0.5 && Math.abs(s.x2 - s.x1) > 200)!;
    // Must clear above y=96 (top highway y <= 86)
    expect(longHoriz.y1).toBeLessThan(92);
    expect(longHoriz.y1).toBeGreaterThan(56);
  });

  it('emits semicircular hop arcs where horizontal signal wires cross static vertical drops', () => {
    const cfg = createMini555Preset();
    cfg.buses.center_bridges['2A_2B'].closed = false;
    cfg.devices.ota_5t.right.gate = ['2B'];
    const net = extractNetlist(cfg);
    const anchors: PinAnchor[] = [
      { id: 'pad.ua4', node: 'bus:2B', x: 196, y: 372, dir: 'right', bus: '2B', colIndex: 0 },
      { id: 'ota_5t.right.gate', node: 'ota_5t.right.gate', x: 472, y: 248, dir: 'right', bus: '2B', colIndex: 1 },
    ];
    // Static vertical VGND drop centered at x=360 running from OTA tail (360) to VGND rail (432)
    const staticVerticals = [{ x: 360, y1: 360, y2: 432 }];
    const res = routeSignalWires(anchors, cfg, net, 398, [], staticVerticals);
    const w2 = res.wires.find((w) => w.label === '2B')!;
    expect(w2).toBeDefined();
    expect(w2.pathD).toContain('A 6 6 0 0 1 366 398');
  });

  it('clamps close bump arcs cleanly without gaps in buildHoppedHorizontalPath', () => {
    const d = buildHoppedHorizontalPath(100, 140, 420, [104, 112, 136], 6);
    expect(d.startsWith('M 100 420')).toBe(true);
    expect(d.endsWith('140 420')).toBe(true);
    expect(d).toContain('A ');
    // Arc near left corner (104) clamps radius <= 5 instead of overflowing left of 100
    expect(d).toContain('A 5 5 0 0 1 110 420');
  });

  it('assigns shorter non-adjacent spans to inner tracks and longer spans to outer tracks', () => {
    const cfg = createMini555Preset();
    cfg.buses.center_bridges['1A_1B'].closed = false;
    cfg.buses.center_bridges['3A_3B'].closed = true;
    cfg.devices.standalone_mosfets.pmos_left.gate = ['1A'];
    cfg.devices.standalone_mosfets.pmos_right.gate = ['3B'];
    // Longer net listed first to verify sorter assigns inner track to shorter net
    const anchors: PinAnchor[] = [
      { id: 'pad.ua2', node: 'bus:3A', x: 100, y: 260, dir: 'right', bus: '3A', colIndex: 0 },
      { id: 'pmos_right.gate', node: 'pmos_right.gate', x: 800, y: 260, dir: 'left', bus: '3B', colIndex: 3 },
      { id: 'pad.ua1', node: 'bus:1A', x: 200, y: 240, dir: 'right', bus: '1A', colIndex: 0 },
      { id: 'pmos_left.gate', node: 'pmos_left.gate', x: 600, y: 240, dir: 'left', bus: '1A', colIndex: 2 },
    ];
    const netBridged = extractNetlist(cfg);
    const res = routeSignalWires(anchors, cfg, netBridged, 398);
    const shortWire = res.wires.find((w) => w.label === '1A')!;
    const longWire = res.wires.find((w) => w.label === '3AB')!;
    const shortTrackY = shortWire.segments.find((s) => Math.abs(s.y1 - s.y2) < 0.5 && s.y1 >= 390)!.y1;
    const longTrackY = longWire.segments.find((s) => Math.abs(s.y1 - s.y2) < 0.5 && s.y1 >= 390)!.y1;
    expect(shortTrackY).toBeLessThan(longTrackY);
  });

  it('clamps 5+ concurrent lower-channel nets strictly inside RouteBounds', () => {
    const cfg = createBlankConfig();
    cfg.buses.center_bridges['1A_1B'].closed = true;
    cfg.buses.center_bridges['2A_2B'].closed = true;
    cfg.buses.center_bridges['3A_3B'].closed = true;
    cfg.buses.center_bridges['4A_4B'].closed = true;
    cfg.buses.center_bridges['5A_5B'].closed = true;
    cfg.devices.ota_5t.left.gate = ['1A'];
    cfg.devices.ota_5t.right.gate = ['2B'];
    cfg.devices.ota_5t.left.drain = ['3A'];
    cfg.devices.ota_5t.right.drain = ['4B'];
    cfg.devices.standalone_mosfets.nmos_left.gate = ['5A'];
    const net = extractNetlist(cfg);
    const bounds = { minX: 10, maxX: 960, minY: 64, maxY: 416 };
    const anchors: PinAnchor[] = [
      { id: 'a1', node: 'bus:1A', x: 180, y: 200, dir: 'right', bus: '1A', colIndex: 0 },
      { id: 'b1', node: 'bus:1B', x: 938, y: 200, dir: 'right', bus: '1B', colIndex: 3 },
      { id: 'a2', node: 'bus:2A', x: 180, y: 230, dir: 'right', bus: '2A', colIndex: 0 },
      { id: 'b2', node: 'bus:2B', x: 938, y: 230, dir: 'right', bus: '2B', colIndex: 3 },
      { id: 'a3', node: 'bus:3A', x: 180, y: 260, dir: 'right', bus: '3A', colIndex: 0 },
      { id: 'b3', node: 'bus:3B', x: 938, y: 260, dir: 'right', bus: '3B', colIndex: 3 },
      { id: 'a4', node: 'bus:4A', x: 180, y: 290, dir: 'right', bus: '4A', colIndex: 0 },
      { id: 'b4', node: 'bus:4B', x: 938, y: 290, dir: 'right', bus: '4B', colIndex: 3 },
      { id: 'a5', node: 'bus:5A', x: 180, y: 320, dir: 'right', bus: '5A', colIndex: 0 },
      { id: 'b5', node: 'bus:5B', x: 938, y: 320, dir: 'right', bus: '5B', colIndex: 3 },
    ];
    const res = routeSignalWires(anchors, cfg, net, 392, [], [], bounds);
    expect(res.wires).toHaveLength(5);
    for (const w of res.wires) {
      for (const s of w.segments) {
        expect(Math.min(s.x1, s.x2)).toBeGreaterThanOrEqual(bounds.minX);
        expect(Math.max(s.x1, s.x2)).toBeLessThanOrEqual(bounds.maxX);
        expect(Math.min(s.y1, s.y2)).toBeGreaterThanOrEqual(bounds.minY);
        expect(Math.max(s.y1, s.y2)).toBeLessThanOrEqual(bounds.maxY);
      }
    }
  });

  it('decomposes tt_transmission_gate into pmos_left + nmos_left while keeping CMOS inverter grouped', () => {
    const tg = createTwoTransistorPreset('tt_transmission_gate');
    const tgBlocks = getActiveStageBlocks(tg, extractNetlist(tg)).map((b) => b.id);
    expect(tgBlocks).toContain('pmos_left');
    expect(tgBlocks).toContain('nmos_left');
    expect(tgBlocks).not.toContain('cmos_inverter');

    const inv = createCmosInverterPreset();
    const invBlocks = getActiveStageBlocks(inv, extractNetlist(inv)).map((b) => b.id);
    expect(invBlocks).toEqual(['cmos_inverter']);
  });
});



