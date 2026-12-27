# Swimlanes Wire Routing & Layout Rules (`ROUTING.md`)

This document describes how **tt-minimosbius-studio** lays out columns, places breadboard pads, routes orthogonal signal wires, separates parallel wires, and draws crossings in the Swimlanes view.

Primary source files:
- [`src/core/auto-order.ts`](src/core/auto-order.ts) — Stage discovery & minimal-tension column ordering
- [`src/core/wire-router.ts`](src/core/wire-router.ts) — Orthogonal Manhattan channel router, parallel separation & crossing bump arcs
- [`src/components/views/SwimlanesView.tsx`](src/components/views/SwimlanesView.tsx) — Pad classification, vertical pad spacing, stacked active loads, `IBIAS` layer & full-height breadboard borders

---

## 1. Column & Stage Ordering

1. **Left/Right Breadboard Columns**
   - **`offchip_in` (col 0, optional):** Shown when `offchip_rc` is not present and there is at least one input/dual-use pad (`ua[1..5]`) or an active block requiring hardwired `IBIAS` (`ua[0]`).
   - **`offchip_out` (last col, optional):** Shown when there is at least one output-only pad (`ua[1..5]`).
   - **Breadboard Height:** Both left and right `Off-Chip Breadboard` dashed frames share the same full vertical span (`fullBoardTop` .. `fullBoardBot`) covering all rendered stage cards (`boxObstacles`) and pad margins, clamped inside the supply rails (`RAIL_TOP_Y + 26` .. `RAIL_BOT_Y - 14`).

2. **Default Stage Priority (`getActiveStageBlocks`)**
   - `offchip_rc` (`ioBias = -1`)
   - `ota_5t` (`ioBias = 0`)
   - Current sources: `mirp_a`, `mirn_a` (`ioBias = -1`), `mirp_b`, `mirn_b` (`ioBias = +1`) — placed **before** standalone MOSFETs so left-side sources sit left of NMOS devices by default.
   - `cmos_inverter` (when `pmos_left` + `nmos_left` share a gate or drain bus) or standalone `pmos_left`, `nmos_left`, `pmos_right`, `nmos_right` / `discharge_nmos`.
   - Diff pairs: `pmos_dp`, `nmos_dp` (`ioBias = 0`).

3. **Stacked Active-Load Pairing (`SwimlanesView.tsx`)**
   - When a PMOS current source (`mirp_a` / `mirp_b`) and an NMOS (`nmos_left` / `nmos_right` / `discharge_nmos`) share the exact same output/drain bus, they are collapsed into one column (`Active Load (mirId / fetId)`):
     - `I_SRC P` on top (`y = 118..230`, tied to `VAPWR`, `IBIAS` entry at `y = 174` on the left edge).
     - `NMOS` on bottom (`y = 272..384`, centered at `cx - 8` so its drain/source rail aligns vertically at `cx`).
     - Shared node dot at `(cx, 250)` with a single horizontal stub and dropdown pill on the right edge.

4. **Minimal-Tension Auto-Order (`solveMinimalTensionOrder`)**
   - For `N <= 9` stage blocks, branch-and-bound minimizes:
     `J(π) = Σ w_uv · (x_u - x_v)² + λ · crossings + ε · ioBias`
     with defaults `λ = 4.0`, `ε = 0.01`.

5. **Standalone FET Facing (`resolveFetFacing`)**
   - Checks both peer devices and breadboard pads sharing the gate net:
     - If connected partners exist only to the **right**, the transistor flips to `facing = 'right'` (gate pill on the right box edge).
     - Otherwise defaults to `facing = 'left'`.

---

## 2. Breadboard Pad Classification & Vertical Placement

1. **Left vs. Right Classification (`ua[1..5]`)**
   - Any analog pad connected to at least one `.gate` terminal (input-only or dual-use input+output) is placed in the **left** `Off-Chip Breadboard`.
   - Any pad connected only to non-gate terminals (drain/source/output/rail) is placed in the **right** `Off-Chip Breadboard`.

2. **Fixed `ua[0]` (`IBIAS`) Pad — Jointly Ordered with Input Pads**
   - Shown without a dropdown inside the leftmost breadboard (`offchip_in` or `offchip_rc`) whenever an `IBIAS_DEVICES` block (`ota_5t`, `pmos_dp`, `nmos_dp`, `mirp_*`, `mirn_*`) is active.
   - Inside `offchip_in`, `ua[0]` is placed **jointly** with `activeInputPads` in a single `spacePads(...)` pass using its target Y (`Math.min(...ibiasTargets.map(t => t.y))`).
   - Because right-to-right adjacent nets (e.g. `ua[4]`/`2B` → far right gate of `ota_5t`) suggest `PAD_MAX_Y = 372`, `ua[0]` sits **above** them (opposite `IBIAS`) and the lower-track net drops cleanly underneath without crossing `IBIAS`.

3. **Suggested Pad Y (`suggestPadY`) & Minimum Separation (`spacePads`)**
   - Adjacent-column nets: pad Y averages the Y coordinates of connected anchors, clamped to `[PAD_MIN_Y=168, PAD_MAX_Y=372]`.
   - Right-to-right adjacent nets (`padColIdx < minMatchedCol`, target exits `right` only): pushed **low** (`PAD_MAX_Y = 372`) so they drop directly beneath the next module box.
   - Non-adjacent nets (`maxCol - minCol > 1`):
     - Nets with a `top`-exiting pin and no `bottom`-exiting pin are pushed **high** (`PAD_MIN_Y = 168`).
     - All other non-adjacent nets are pushed **low** (`PAD_MAX_Y = 372`).
   - Avoids landing within 10 px of an unrelated net's anchor Y.
   - `spacePads` sorts pads by Y and enforces `PAD_MIN_GAP = 54 px` with a forward and backward pass.

---

## 3. Port Pills (Dropdowns)

- Every module-edge pill straddles the box border **1/4 outside, 3/4 inside** (`edgeAnchorX`).
- Signal wires attach to the **outer** edge of the pill so lines never cross through dropdown text.

---

## 4. Orthogonal Signal Wire Routing (`routeSignalWires`)

All anchors sharing a netlist connected component (excluding co-located duplicates within 1 px) are routed as one net:

### A. Same or Adjacent Columns (`maxCol - minCol <= 1`)
1. **Mixed vertical + horizontal pins** (e.g. diode-connected FET feedback):
   - Vertical pins exit straight by `VERT_PAD = 14 px` outside the box before turning.
   - The vertical trunk is placed in the **external gap** between boxes (`EXT_OFFSET = 14 px` from horizontal pin edge, or midpoint between opposing horizontal pins).
   - Junction dots are placed wherever `degree >= 3` on the trunk.
2. **Vertical-to-vertical pins only:** Single straight horizontal line at the vertical midpoint `midY`.
3. **Same-column vertical net:** Single straight vertical segment.
4. **Single right-to-right pair** (e.g. left breadboard pad `dir='right'` → far-side `dir='right'` port on the next column, such as `ua[4]` → `OTA 2B`):
   - Leads out horizontally by `PIN_CLEARANCE = 16 px` on both sides.
   - Drops cleanly **below** the module box along compact tracks (`baseTrackY = 392`, `LOWER_SLOTS = 4`, `LOWER_STRIDE = 9 px`), clamped to `bounds.maxY`.
5. **Single straight horizontal pair** (`|src.y - dst.y| < 2`): Direct horizontal line.
6. **General multi-pin adjacent net:** Vertical trunk centered in the horizontal gap between `src` and the nearest right-side target; junction dot if `>= 2` right targets.

### B. Non-Adjacent Columns (`maxCol - minCol > 1`)
- **Lead-out clearance:** Every horizontal pin exits straight by `PIN_CLEARANCE = 16 px` before turning.
- **Channel selection:**
  - **Upper channel (`useTopTrack`):** Selected when the net has at least one `top` pin and no `bottom` pin.
    - Preferred Y sits above the highest `top` or `left`/`right` anchor (`>= 82`).
    - **Obstacle avoidance (`hitsIntermediateBox`):** If `preferredY` intersects any intermediate stage's `BoxObstacle` (`obs.colIndex > minCol && obs.colIndex < maxCol`), the track lifts onto the **top highway** at `yTrack = 76 - (topTrackSlot % 2) * 10` to clear tall cards (`ota_5t`, `pmos_dp`, `nmos_dp`).
  - **Lower channel:** All other non-adjacent nets use `yTrack = Math.min(baseTrackY + (trackSlot % 4) * 9, bounds.maxY)` (`baseTrackY = 392`, `bounds.maxY = 416` when the lower `IBIAS` rail is active, otherwise `423`).
- **Same-net vertical trunk clustering:** Close vertical drops belonging to the same net (`<= CLUSTER_DIST = 36 px`) are merged into a single averaged vertical trunk.
- **Junction dots:** Drawn wherever `degree >= 3` on a trunk, and where intermediate trunks meet `yTrack`.

---

## 5. Parallel Separation & Wire Crossing Hops

1. **Bounded Collinear / Parallel Separation**
   - Across different nets, any horizontal or vertical segments closer than `SEP_TOL = 7 px` that overlap in 1D are pushed apart in steps of `SEP_STEP = 8 px` (up to 8 steps), strictly clamped within `RouteBounds` (`minX..maxX`, `minY..maxY`).
   - If the lower corridor is completely saturated, the horizontal segment promotes to a free upper-highway lane (`y ∈ {76, 68, 84}`).
   - On the right half of the canvas, vertical separation tries **inward** shifts first (when clear of `BoxObstacle` X-extents) so right-edge drops never clip `svgW` (`totalCols * COL_W + 48`).
   - Endpoints are reconnected with short orthogonal jogs to keep every wire continuous.
2. **Crossing Detection & Bump Arcs**
   - True orthogonal crossings (horizontal segment of wire A intersecting vertical segment of wire B strictly inside both extents with a 2 px margin) are recorded.
   - Crossings against **static vertical drops** (`VGND` rail ties, `cfg_bus_pwr` `VGND` drops, and any vertical `IBIAS` segments, passed via `extraVerticals`) are also detected.
   - The horizontal wire receives a smooth **upward semicircular hop arc** (`BUMP_R = 6 px`, SVG `A 6 6 0 0 1`) so neither wire is interrupted.

---

## 6. Separate Fixed Layers & Explicit `.source` / Power-Tie Ports

- **`IBIAS` dashed wire (`data-testid="ibias-wires-layer"`):**
  - **Direct horizontal:** Single unblocked target with `|target.y - ua0Y| <= 2` draws a straight horizontal dashed line.
  - **Direct inter-column step:** Single unblocked target with a vertical offset steps directly in the inter-column gap (`midX = ibiasOnly.x - 16` when `colIndex > 1`, else midpoint) without dropping down to `ibiasRailY = 424`. Obstacles are checked with exact `BoxObstacle` `x1..x2` bounds and ignore `o.colIndex >= ibiasOnly.colIndex` to prevent self-blocking.
  - **Multi-target / blocked lower rail:** Drops from `ua[0]` (`x = ua0PadX + 10`) down to `ibiasRailY = 424` (8 px above `VGND = 432`), runs right, and rises just outside each target box's left edge (`t.x - 10`).
  - Any vertical `IBIAS` segments are passed into `routeSignalWires` via `extraVerticals` so horizontal signal wires hop cleanly over them.
- **Explicit `.source` Ports (Standalone FETs & Stacked Active Loads):**
  - When a FET's rail tie (`vdd_tie` / `gnd_tie`) is open, its opposite vertical edge renders a `.source` stub and dropdown pill (including a `VAPWR (Tie)` / `VGND (Tie)` option). FETs with explicit bus-routed `.source` terminals are excluded from `cmos_inverter` composite grouping so `tt_transmission_gate` decomposes cleanly into `pmos_left` + `nmos_left`.
- **Visual `cfg_bus_pwr` Power-Tie Drops (`data-testid="bus-power-ties-layer"`):**
  - Top/bottom terminal pills whose net has `hasVapwr` or `hasVgnd` render a direct vertical drop to `RAIL_TOP_Y = 56` (`#dc2626`) or `RAIL_BOT_Y = 432` (`#1e293b`, also added to `vgndVerticals` for crossing hop arcs) with a `r="3"` rail tie dot.
- **Power & Ground rail ties:** Vertical `VAPWR` (`y = 56`) and `VGND` (`y = 432`) drops rendered directly inside each device card; `VGND` drops are passed via `extraVerticals` for crossing hop arcs.
- **External off-chip feedback loop:** Dashed line under `VGND` (`y = 464`) when `offchip_rc` and `ua[5]` are both active.
