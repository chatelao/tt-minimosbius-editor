# Mini-MOSbius Studio — Detailed Implementation Plan

> **Document Status:** `PLAN ONLY — NO IMPLEMENTATION` (Cross-checked against silicon RTL & `mosbius.html`)
> **Target Silicon:** `tt_um_tnt_mosbius` (SKY130 `ttsky-mini-mosbius` & GF180mcu `ttgf-mini-mosbius`, `3x2` Tiny Tapeout tile)
> **Shift Register Budget:** `192 bits` (`48` hex characters) — `active_high`, `ctrl[0]` = LSB, `ctrl[191]` = MSB
> **Power Rails:** `VDPWR` (`1.8 V` digital shift register) + `VAPWR` (`3.3 V` SKY130 / `5.0 V` GF180mcu analog core & switches)
> **Data Standard:** `YAML 1.2.2` Core Schema / JSON Schema Draft 2020-12
> **Primary Sources Cross-Checked:**
> 1. `Mini-MOSbius Studio — Architectural Concept & Design Specification (1).pdf` (12 pages, local workspace)
> 2. `https://github.com/smunaut/ttsky-mini-mosbius` (`src/project.v`, `src/ctrl_top.v`, `src/ctrl_block.v`, `info.yaml`, `xschem/*.sch`)
> 3. `https://github.com/smunaut/ttgf-mini-mosbius` (`src/project.v`, `info.yaml` — verified 100% identical 192-bit map)
> 4. `https://people.osmocom.org/tnt/stuff/tt/mosbius.html` (Sylvain "tnt" Munaut's baseline controller)
>
> **Target Deliverable (once approved):** Single-file interactive web application (`dist/index.html`) built from a modular, strictly typed, tested TypeScript codebase.

---

## 1. Executive Summary & Architectural Principles

**Mini-MOSbius Studio** replaces the raw, horizontal, ungrouped crossbar of `mosbius.html` with a **hardware-honest, reactive, multi-view analog configurator** for Sylvain "tnt" Munaut's `tt_um_tnt_mosbius` chip.

### Core Architectural Principles

1. **Single-Source-of-Truth (MVP):** One canonical reactive state store drives *all* views (**Top-Down Schematic Canvas**, **Current-Flow Swimlanes**, **Interactive Bus Assignment & Pin Inspector**, **Grouped Crossbar**, **Live DRC Dashboard**, and **YAML 1.2.2 / 192-bit Hex Export**). There is **no manual `Build bitstream` button**; every view and the 48-char hex readout are pure derived projections, eliminating the 2-bit TOCTOU staleness bug observed in baseline testing (`21` red dots vs. Hamming weight `19`).
2. **Fail-Closed Hardware Safety:** Bitstream generation and hardware flashing (`Flash Chip [ui_in]`) are **hard-blocked** whenever:
   - `schema.bit_mapping_complete === false`, or *any* switch/sizing entry in the active hardware descriptor has `bit_index: null`
   - Any hard-blocking DRC `ERROR` exists (`VAPWR–VGND` crowbar short, Side-A/Side-B bus violation, diff-pair/OTA gate on buses `4–6`, schema validation failure)
   - YAML 1.2.2 validation against JSON Schema Draft 2020-12 fails
   **Never guess or sequentially invent `bit_index` values.**
3. **Hardware Honesty Over EDA Illusion:** The UI enforces the real silicon topology verified from `project.v` and `xschem/*.sch`:
   - Real die inventory (`1×` 5T-OTA, `2×` differential pairs, `4×` standalone MOSFETs, `4×` current mirror outputs, `6` analog pads `ua[0..5]`, `0` on-chip resistors/capacitors)
   - Strict **Side-A vs. Side-B physical isolation** (every device terminal connects only to its wired bus side unless bridged via `cfg_bus_short`)
   - Exact **linear binary-weighted multipliers** (`1×, 2×, 3×, 4×` for FETs & current mirrors; `2×, 4×, 6×, 8×` for diff-pair & OTA tails)
   - Diff-pair/OTA gates restricted strictly to buses `1–3` on their wired side (`1A–3A` for `+`, `1B–3B` for `−`)
   - 5T-OTA tail current-source gate hardwired to `ua[0]` (`ibias`) with no bus dropdown
   - External `R`/`C` passives strictly isolated inside an **Off-Chip Breadboard** region outside `ua[1..5]`
4. **Zero-Friction, Reversible Editing:** Spatial layout never silently shuffles mid-edit. Auto-ordering runs **only** on explicit trigger (`Auto-Order: Minimal Tension`) with smooth FLIP animation, `Lock Order` support, and full `Undo` / `Redo` history.

---

## 2. Source-Verified Hardware Audit (PDF vs. Real Silicon RTL)

Cross-checking the 12-page specification PDF against `smunaut/ttsky-mini-mosbius`, `smunaut/ttgf-mini-mosbius`, and `mosbius.html` resolved **every open hardware question** and uncovered **6 critical PDF-vs-silicon discrepancies** that must be corrected in implementation:

| # | Area | PDF Spec / Mockup Assumption | Verified Real Silicon Truth (`project.v` / `xschem` / `mosbius.html`) | Severity | Plan Action |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **V1** | **Programmable FET Multipliers** (PDF p. 12) | Appendix B defines `mult: enum: [1, 2, 4, 8]`. | **Linear additive parallel fingers:** `1+1+2` → **`[1, 2, 3, 4]`** for the 4 standalone FETs & 4 current mirrors; `2+2+4` → **`[2, 4, 6, 8]`** for the 2 diff-pair tails & 1 5T-OTA tail. Moreover, bit `[0]` is the *higher* `ctrl` index on standalone FETs (`157, 161, 189, 185`) and the *lower* index on mirrors/tails (`166, 164, 178, 176, 162, 180, 182`). | **Critical** | Split schema into `mult_1_4` (`[1,2,3,4]`) and `mult_2_8` (`[2,4,6,8]`); encode exact per-device bit tables from `mosbius.html`/`project.v`. |
| **V2** | **Side-A vs. Side-B Physical Isolation** (PDF p. 10, 12) | Appendix A routes `ota_5t.right.gate` to `3A` and `right.drain` to `2A` with all bridges open; Appendix B allows any FET pin on `bus_a` OR `bus_b`. | **Every device pin is wired to ONLY ONE bus side:** `pfeta/nfeta/mir*_a/dp*_p/otan_p` connect **strictly to `bus_A` (`1A..6A`)**; `pfetb/nfetb/mir*_b/dp*_m/otan_m` connect **strictly to `bus_B` (`1B..6B`)**. Crossing sides requires closing a center bridge (`cfg_bus_short`). | **Critical** | Enforce Side-A / Side-B enums in schema, UI dropdowns, and DRC (`SIDE_MISMATCH`). Provide a **verified silicon-legal Mini-555 preset** (§3.4). |
| **V3** | **5T-OTA Active-Load Switches** (PDF p. 2, 7, 10) | Assumes `left_diode_connected: true` (hardwired) + `mirror_gate_bridge` + `right_diode_tie`. | In `xschem/ota_n.sch`, M1 & M2 gates are **permanently tied together** on node `gate`. The 2 switches are `ctrl[190]` (**`left_diode_tie`**: `outp ↔ gate`) and `ctrl[191]` (**`right_diode_tie`**: `outm ↔ gate`). Leaving both open floats the shared mirror gate; closing both shorts `outp` to `outm`. | **Critical** | Model `left_diode_tie` (`ctrl[190]`) and `right_diode_tie` (`ctrl[191]`) truthfully; DRC flags both-open (`OTA_LOAD_FLOATING`, Click-to-Fix closes `left_diode_tie`) and both-closed (`OTA_LOAD_SHORTED`). |
| **V4** | **8 Center Switches & 6 Power Ties** (PDF p. 2, 10) | Page 2 cites `71 Side-A + 8 Center + 71 Side-B = 150`; Appendix A only lists 6 `center_bridges`. | Exact breakdown verified: **`8` center switches** = `6` interleaved `cfg_bus_short` bridges (`ctrl[0,2,4,1,3,5]` for rows `1..6`) + `2` diff-pair tail-rail bypass switches (`ctrl_dpp_source = ctrl[171]`, `ctrl_dpn_source = ctrl[175]`). **`6` power-bus switches (`cfg_bus_pwr`)** tie only specific buses: `4A, 1B, 6B ↔ VAPWR` and `2A, 6A, 5B ↔ VGND`. | **High** | Include all 150 main switches (`cfg_bus_short`, `cfg_bus_pwr`, `ctrl_*_source`, `ctrl_dp*_source`, plus all terminal switches) in hardware map and schema. |
| **V5** | **Analog Supply Rail Voltage** (PDF Figs. 2–7) | Mockups label top rail `VDD (+1.8V)`. | `info.yaml` (`uses_vapwr: true`) & `project.v`: `VDPWR = 1.8 V` powers only the digital shift register; **`VAPWR`** (`3.3 V` SKY130 / `5.0 V` GF180mcu) powers the analog core and transmission gates (`tt_asw_3v3` / `asw_5v0`). | Medium | Label analog top rail `VAPWR (+3.3V · SKY130)` (with PDK target selector `SKY130 3.3V` / `GF180mcu 5.0V`). |
| **V6** | **Bit Ordering, Hex Case & Shift Protocol** (PDF p. 2, 9) | Bit endianness and serial shift direction unspecified; Appendix B regex `^[0-9A-F]{48}$` uppercase-only. | `mosbius.html`: `bitmask \|= (1n << BigInt(bit))`, `ctrl[0]` = LSB, `ctrl[191]` = MSB, formatted as 48-char lowercase hex (`padStart(48, '0')`). `ctrl_top.v` shifts `ui_in[0]` into `ctrl[0]→ctrl[191]` (so **MSB `ctrl[191]` shifts in first**), gated by `ui_in[1]` (`enable`) AND-mask to prevent transient shorts during shifting. | **High** | Match `mosbius.html` bitmath 100%; accept case-insensitive `^[0-9a-fA-F]{48}$` on import; document safe shift sequence (`enable=0` during shift, `enable=1` after). |
| **V7** | **PDF Appendix A & B Truncations** (PDF p. 10, 12) | Appendix A stops after `pmos_left.vdd_tie`; Appendix B stops after `studio_ui`. | Complete device/bus structure now known from `project.v` and `mosbius.html`. | High | Complete JSON Schema Draft 2020-12 (§7.2) and Mini-555 preset (§3.4) with zero unverified fields. |
| **V8** | **5T-OTA Tail Gate Mockup Bug** (PDF Fig. 4) | Figure 4 shows a bus dropdown on tail gate, contradicted by its own caption. | Confirmed in `ota_n.sch` & `mosbius.sch`: tail gate (`vbias`) is hardwired to `ibias` (`ua[0]`). | Medium | Hardwire in model, schema, UI (zero dropdown rendered), and DRC. |
| **V9** | **SKY130 & GF180mcu Bit Parity** | PDF targets both `SKY130 / GF180mcu` without confirming map identity. | `diff` of `ttsky-mini-mosbius/src/project.v` and `ttgf-mini-mosbius/src/project.v` confirms **100% bit-for-bit identical 192-bit mapping**. | Info | Single hardware map supports both shuttles; PDK toggle adjusts only rail voltage display (`3.3 V` vs `5.0 V`) and metadata. |
| **V10** | **Serial Flashing Transport** (PDF Fig. 6) | Toolbar includes `Flash Chip [ui_in]`, but transport protocol is unspecified. | `tt_um_tnt_mosbius` uses `clk`, `rst_n`, `ui_in[0]` (`data_in`), `ui_in[1]` (`enable`), `uo_out[0]` (`data_out`). | Medium | Ship fail-closed **Copy 48-Char Hex**, **Import Hex (`mosbius.html` compatible)**, and **Download YAML** in v1; isolate `Flash Chip` behind a pluggable transport adapter interface. |

---

## 3. Verified Silicon Architecture & Complete 192-Bit Map

### 3.1 Complete `ctrl[0..191]` Allocation (`smunaut/ttsky-mini-mosbius/src/project.v` & `mosbius.html`)

Every single bit `0..191` is uniquely assigned with **zero gaps and zero overlaps** (`170` toggle switches + `11 × 2 = 22` sizing bits = **`192` bits**):

| Bit Range | Count | RTL Signal | Side / Scope | Exact Bit Ordering (Index `1..N` or `[1:0]`) |
| :---: | :---: | :--- | :---: | :--- |
| `0..5` | `6` | `cfg_bus_short[6:1]` | Center | `1A_1B=0`, `2A_2B=2`, `3A_3B=4`, `4A_4B=1`, `5A_5B=3`, `6A_6B=5` |
| `6..11` | `6` | `cfga_otan_outp[6:1]` | Side A (OTA `D_L`) | `1A=6, 2A=8, 3A=10, 4A=7, 5A=9, 6A=11` |
| `12..17` | `6` | `cfgb_otan_outm[6:1]` | Side B (OTA `D_R`) | `1B=12, 2B=14, 3B=16, 4B=13, 5B=15, 6B=17` |
| `18, 20, 22` | `3` | `cfga_otan_inp[3:1]` | Side A (OTA `G_L`, `1–3` only) | `1A=18, 2A=20, 3A=22` |
| `19, 21, 23` | `3` | `cfgb_otan_inm[3:1]` | Side B (OTA `G_R`, `1–3` only) | `1B=19, 2B=21, 3B=23` |
| `24..29` | `6` | `cfga_nfeta_s[6:1]` | Side A (`nmos_left.S`) | `1A=24, 2A=26, 3A=28, 4A=25, 5A=27, 6A=29` |
| `30..35` | `6` | `cfga_nfeta_d[6:1]` | Side A (`nmos_left.D`) | `1A=30, 2A=32, 3A=34, 4A=31, 5A=33, 6A=35` |
| `36..41` | `6` | `cfgb_nfetb_s[6:1]` | Side B (`nmos_right.S`) | `1B=36, 2B=38, 3B=40, 4B=37, 5B=39, 6B=41` |
| `42..47` | `6` | `cfgb_nfetb_d[6:1]` | Side B (`nmos_right.D`) | `1B=42, 2B=44, 3B=46, 4B=43, 5B=45, 6B=47` |
| `48..53` | `6` | `cfgb_nfetb_g[6:1]` | Side B (`nmos_right.G`) | `1B=48, 2B=50, 3B=52, 4B=49, 5B=51, 6B=53` |
| `54..59` | `6` | `cfga_nfeta_g[6:1]` | Side A (`nmos_left.G`) | `1A=54, 2A=56, 3A=58, 4A=55, 5A=57, 6A=59` |
| `60..65` | `6` | `cfga_mirn_a[6:1]` | Side A (`mirn_a` out) | `1A=60, 2A=62, 3A=64, 4A=61, 5A=63, 6A=65` |
| `66..71` | `6` | `cfgb_mirn_b[6:1]` | Side B (`mirn_b` out) | `1B=66, 2B=68, 3B=70, 4B=67, 5B=69, 6B=71` |
| `72, 74, 76` | `3` | `cfga_dpn_inp[3:1]` | Side A (`dpn.G_L`, `1–3` only) | `1A=72, 2A=74, 3A=76` |
| `73, 75, 77` | `3` | `cfgb_dpn_inm[3:1]` | Side B (`dpn.G_R`, `1–3` only) | `1B=73, 2B=75, 3B=77` |
| `78..83` | `6` | `cfga_dpn_outp[6:1]` | Side A (`dpn.D_L`) | `1A=78, 2A=80, 3A=82, 4A=79, 5A=81, 6A=83` |
| `84..89` | `6` | `cfgb_dpn_outm[6:1]` | Side B (`dpn.D_R`) | `1B=84, 2B=86, 3B=88, 4B=85, 5B=87, 6B=89` |
| `90, 92, 94` | `3` | `cfga_dpp_inp[3:1]` | Side A (`dpp.G_L`, `1–3` only) | `1A=90, 2A=92, 3A=94` |
| `91, 93, 95` | `3` | `cfgb_dpp_inm[3:1]` | Side B (`dpp.G_R`, `1–3` only) | `1B=91, 2B=93, 3B=95` |
| `96..101` | `6` | `cfga_dpp_outp[6:1]` | Side A (`dpp.D_L`) | `1A=96, 2A=98, 3A=100, 4A=97, 5A=99, 6A=101` |
| `102..107` | `6` | `cfgb_dpp_outm[6:1]` | Side B (`dpp.D_R`) | `1B=102, 2B=104, 3B=106, 4B=103, 5B=105, 6B=107` |
| `108..113` | `6` | `cfga_mirp_a[6:1]` | Side A (`mirp_a` out) | `1A=108, 2A=110, 3A=112, 4A=109, 5A=111, 6A=113` |
| `114..119` | `6` | `cfgb_mirp_b[6:1]` | Side B (`mirp_b` out) | `1B=114, 2B=116, 3B=118, 4B=115, 5B=117, 6B=119` |
| `120..125` | `6` | `cfga_pfeta_g[6:1]` | Side A (`pmos_left.G`) | `1A=120, 2A=122, 3A=124, 4A=121, 5A=123, 6A=125` |
| `126..131` | `6` | `cfgb_pfetb_g[6:1]` | Side B (`pmos_right.G`) | `1B=126, 2B=128, 3B=130, 4B=127, 5B=129, 6B=131` |
| `132..137` | `6` | `cfgb_pfetb_d[6:1]` | Side B (`pmos_right.D`) | `1B=132, 2B=134, 3B=136, 4B=133, 5B=135, 6B=137` |
| `138..143` | `6` | `cfgb_pfetb_s[6:1]` | Side B (`pmos_right.S`) | `1B=138, 2B=140, 3B=142, 4B=139, 5B=141, 6B=143` |
| `144..149` | `6` | `cfga_pfeta_d[6:1]` | Side A (`pmos_left.D`) | `1A=144, 2A=146, 3A=148, 4A=145, 5A=147, 6A=149` |
| `150..155` | `6` | `cfga_pfeta_s[6:1]` | Side A (`pmos_left.S`) | `1A=150, 2A=152, 3A=154, 4A=151, 5A=153, 6A=155` |
| `156..157` | `2` | `ctrl_pfeta_width[1:0]` | `pmos_left` (`1..4×`) | `1×=[]`, `2×=[157]`, `3×=[156]`, `4×=[157,156]` |
| `158` | `1` | `ctrl_pfeta_source` | `pmos_left` `VAPWR` tie | `158` (`S ↔ VAPWR`) |
| `159` | `1` | `ctrl_pfetb_source` | `pmos_right` `VAPWR` tie | `159` (`S ↔ VAPWR`) |
| `160..161` | `2` | `ctrl_pfetb_width[1:0]` | `pmos_right` (`1..4×`) | `1×=[]`, `2×=[161]`, `3×=[160]`, `4×=[161,160]` |
| `162..163` | `2` | `ctrl_dpp_tail[1:0]` | `dpp` tail (`2..8×`) | `2×=[]`, `4×=[162]`, `6×=[163]`, `8×=[162,163]` |
| `164..165` | `2` | `ctrl_mirp_b[1:0]` | `mirp_b` (`1..4×`) | `1×=[]`, `2×=[164]`, `3×=[165]`, `4×=[164,165]` |
| `166..167` | `2` | `ctrl_mirp_a[1:0]` | `mirp_a` (`1..4×`) | `1×=[]`, `2×=[166]`, `3×=[167]`, `4×=[166,167]` |
| `168..170` | `3` | `cfg_bus_pwr[4..6]` | `VAPWR` bus ties | `1B=168`, `4A=169`, `6B=170` |
| `171` | `1` | `ctrl_dpp_source` | Center (`dpp` bypass) | `171` (`dpp.itail ↔ VAPWR`) |
| `172..174` | `3` | `cfg_bus_pwr[1..3]` | `VGND` bus ties | `2A=172`, `5B=173`, `6A=174` |
| `175` | `1` | `ctrl_dpn_source` | Center (`dpn` bypass) | `175` (`dpn.itail ↔ VGND`) |
| `176..177` | `2` | `ctrl_mirn_b[1:0]` | `mirn_b` (`1..4×`) | `1×=[]`, `2×=[176]`, `3×=[177]`, `4×=[176,177]` |
| `178..179` | `2` | `ctrl_mirn_a[1:0]` | `mirn_a` (`1..4×`) | `1×=[]`, `2×=[178]`, `3×=[179]`, `4×=[178,179]` |
| `180..181` | `2` | `ctrl_dpn_tail[1:0]` | `dpn` tail (`2..8×`) | `2×=[]`, `4×=[180]`, `6×=[181]`, `8×=[180,181]` |
| `182..183` | `2` | `ctrl_otan_tail[1:0]` | `ota_5t` tail (`2..8×`) | `2×=[]`, `4×=[182]`, `6×=[183]`, `8×=[182,183]` |
| `184..185` | `2` | `ctrl_nfetb_width[1:0]` | `nmos_right` (`1..4×`) | `1×=[]`, `2×=[185]`, `3×=[184]`, `4×=[185,184]` |
| `186` | `1` | `ctrl_nfetb_source` | `nmos_right` `VGND` tie | `186` (`S ↔ VGND`) |
| `187` | `1` | `ctrl_nfeta_source` | `nmos_left` `VGND` tie | `187` (`S ↔ VGND`) |
| `188..189` | `2` | `ctrl_nfeta_width[1:0]` | `nmos_left` (`1..4×`) | `1×=[]`, `2×=[189]`, `3×=[188]`, `4×=[189,188]` |
| `190..191` | `2` | `ctrl_otan_mode[1:0]` | 5T-OTA active load | `left_diode_tie=190` (`outp↔gate`), `right_diode_tie=191` (`outm↔gate`) |

### 3.2 Analog Pinout (`ua[0..5]`) & Serial Shift Interface

| Pad / Pin | PCB Pin | Hardwired Target | Function |
| :--- | :---: | :---: | :--- |
| `ua[0]` | `K` | `ibias` | Global reference bias (hardwired to 5T-OTA & current-mirror bias rail) |
| `ua[1]` | `C` | `1A` | Analog bus I/O (`bus_A[1]`) |
| `ua[2]` | `J` | `3A` | Analog bus I/O (`bus_A[3]`) |
| `ua[3]` | `D` | `5A` | Analog bus I/O (`bus_A[5]`) |
| `ua[4]` | `G` | `2B` | Analog bus I/O (`bus_B[2]`) |
| `ua[5]` | `F` | `4B` | Analog bus I/O (`bus_B[4]`) |
| `clk`, `rst_n` | — | Shift register | Rising-edge shift clock; active-low async reset (`ctrl[191:0] = 0`) |
| `ui_in[0]` | — | `data_in` | Serial bit input (`ctrl[191]` shifted first → `ctrl[0]` shifted last) |
| `ui_in[1]` | — | `enable` | Active-high output AND-mask (**must be `0` while shifting** to prevent transient shorts) |
| `uo_out[0]` | — | `data_out` | Serial daisy-chain / readback output (`shift[191]`) |

### 3.3 Physical Sizing Summary (SKY130 `xschem/*.sch`)

- **Fixed `4×` Diff-Pair Inputs (`0` sizing bits):** `dpn` & `ota_5t` NMOS (`W=40 µm, L=0.5 µm`), `dpp` PMOS (`W=120 µm, L=0.5 µm`).
- **Programmable Standalone FETs (`1×..4×`, `2` bits each):** `nfet` base `W=10 µm` (`10 / 20 / 30 / 40 µm`, `L=0.5 µm`); `pfet` base `W=30 µm` (`30 / 60 / 90 / 120 µm`, `L=0.5 µm`).
- **Programmable Current Mirrors (`1×..4×`, `2` bits each):** `mirn` base `W=10 µm` (`L=1 µm`); `mirp` base `W=30 µm` (`L=1 µm`).
- **Programmable Tail Current Sources (`2×..8×`, `2` bits each):** `dpn_tail` & `otan_tail` base `W=20 µm` (`20 / 40 / 60 / 80 µm`, `L=1 µm`); `dpp_tail` base `W=60 µm` (`60 / 120 / 180 / 240 µm`, `L=1 µm`).

### 3.4 Verified Silicon-Legal "Mini-555" Relaxation Oscillator Preset

Because `ota_5t.right` (`otan_inm`, `otan_outm`) and `nmos_right` (`nfetb`) connect **strictly to `bus_B`**, whereas `ua[1]` (`1A`), `ua[2]` (`3A`), `pmos_left`, and `nmos_left` connect **strictly to `bus_A`**, the PDF Appendix A routing (`right.gate: ["3A"]`, `right.drain: ["2A"]`, bridges all open) cannot compile on real silicon. Below is the **100% silicon-legal Mini-555 routing** (`1/1` 5T-OTA, `3/4` standalone FETs, `0` DRC errors, `ua[3]` free):

- **Stage 1 — Off-Chip RC & Pads:** `R_ext` (`100 kΩ`) + `C_ext` (`10 nF`) on `V_C` → `ua[1]` (`1A`); external reference/hysteresis threshold → `ua[2]` (`3A`); external discharge feedback `ua[5]` (`4B`) → `V_C`.
- **Stage 2 — 5T-OTA Comparator (`ota_5t`):**
  - `tail_current_source.mult = 2` (bits `182, 183 = 0, 0`), hardwired to `ua[0]` (`ibias`)
  - `left_diode_tie = true` (`ctrl[190] = 1`), `right_diode_tie = false` (`ctrl[191] = 0`)
  - `left.gate` (`otan_inp`) = `1A` (`ctrl[18] = 1`) → senses `V_C` (`ua[1]`)
  - `right.gate` (`otan_inm`) = `3B` (`ctrl[23] = 1`) + center bridge **`3A_3B`** (`ctrl[4] = 1`) → senses threshold on `ua[2]` (`3AB`)
  - `right.drain` (`otan_outm`) = `2B` (`ctrl[14] = 1`) + center bridge **`2A_2B`** (`ctrl[2] = 1`) → drives `2AB` (`ua[4]` available as high-Z comparator test point)
- **Stage 3 — CMOS Inverter (`pmos_left` + `nmos_left`, Side A):**
  - `pmos_left`: `mult = 4` (`ctrl[156]=1, ctrl[157]=1`), `vdd_tie = true` (`ctrl[158]=1`), `gate = 2A` (`ctrl[122]=1`), `drain = 6A` (`ctrl[149]=1`)
  - `nmos_left`: `mult = 1` (`ctrl[188]=0, ctrl[189]=0`), `gnd_tie = true` (`ctrl[187]=1`), `gate = 2A` (`ctrl[56]=1`), `drain = 6A` (`ctrl[35]=1`)
  - Center bridge **`6A_6B`** (`ctrl[5] = 1`) carries inverter output (`6AB`) to Side B (keeping `4B` isolated for discharge and `ua[3]`/`5A` free!)
- **Stage 4 — Open-Drain Discharge NMOS (`nmos_right`, Side B):**
  - `nmos_right`: `mult = 4` (`ctrl[184]=1, ctrl[185]=1`), `gnd_tie = true` (`ctrl[186]=1`), `gate = 6B` (`ctrl[53]=1`), `drain = 4B` (`ctrl[43]=1`) → directly drives `ua[5]`!

**Active Bits (`20` bits set — `16` switches + `4` sizing bits for two `4×` FETs; Hamming weight = `20`):**
`{2, 4, 5, 14, 18, 23, 35, 43, 53, 56, 122, 149, 156, 157, 158, 184, 185, 186, 187, 190}` → `48`-char hex (`mosbius.html` compatible): `4f0000007020000004000000000000000120080800844034`

---

## 4. Chosen vs. Discarded Decisions & Explicit Non-Goals

Per Section 4 of the specification, the implementation **must adopt** the chosen patterns and **must not regress into** discarded alternatives:

### Adopted Architectural Choices
- **Top-Down Polarity Lock (`VAPWR → VGND`):** PMOS `S↑ / D↓`, NMOS `D↑ / S↓`.
- **Simple Dot / No-Dot CMOS Notation:** PMOS = `○—|` (gate bubble), NMOS = `—|` (no bubble) in Swimlanes and compact views.
- **Inline Block Pin Bus Dropdowns:** Hardware-filtered discrete bus selection strictly respecting **both** Side-A/Side-B physical wiring AND the `1–3` gate restriction on diff-pairs/OTA.
- **Minimal-Tension Auto-Order (Explicit Trigger + Lock):** Exact branch-and-bound solver for `N ≤ 9` active blocks (`< 1 ms`), triggered explicitly with FLIP animation, `Undo`, and `Lock Order`.
- **Grouped Crossbar Visual Grammar:** Pastel bands (`< 8%` opacity) for `PWR`, `I_SRC`, `PMOS`, `NMOS`, `DIFF`; terminal line strokes/arrows (`G` dashed, `D` solid `↓`, `S` bold `↓`, `I_SRC` solid `↓↓`); horizontal split luminance (light `xA` / dark `xB` → unified bold `xAB`).
- **Singleton Silicon Inventory + Off-Chip Breadboard:** Live stock depletion at real die limits and clear visual isolation of external `R`/`C` passives outside `ua[1..5]`.
- **Reactive Single-Source-of-Truth + Fail-Closed DRC:** Auto-syncing state with hard-blocked hex flashing on fatal errors or incomplete bitmaps.

### Explicit Non-Goals (Discarded Alternatives — Do Not Build)
- **No** opaque text boxes (`S G D ↓ ↓ ↓`) or abstract colored inventory dots in place of recognizable symbols.
- **No** full 25-FET dual-comparator NE555 on-chip preset.
- **No** manual `Build bitstream` button or decoupled draft/compiled switch buffer.
- **No** unconstrained free-hand orthogonal EDA wire drawing across the 6-bus array.
- **No** 4-terminal segmented bulk-arrow MOSFET symbols in Swimlanes mode.
- **No** continuous live auto-shuffling on every click/dropdown change.
- **No** monochrome uniform crossbar grids or rendering unpopulated switch crossings.
- **No** hardcoded/guessed shift-register `bit_index` tables (always generated/verified from `project.v` + `mosbius.html` with fail-closed `null` support for unverified targets).

---

## 5. Proposed Technical Architecture & Tech Stack

### 5.1 Development vs. Single-File Delivery Strategy
- **Source Toolchain:** TypeScript (`strict: true`), Vite, `vite-plugin-singlefile` → produces a single self-contained `dist/index.html` with all JS/CSS/SVG inlined and **zero external network/CDN calls** at runtime (safe for offline lab benches).
- **UI Framework:** **Preact + TypeScript** (recommended for `< 150 KB` gzipped single-file bundle) or **React 19 + TypeScript** (decision item in §14).
- **YAML & Schema Validation:**
  - `yaml` (`eemeli/yaml`) configured strictly for **YAML 1.2.2 Core Schema** (`schema: 'core'`, `strict: true`, `uniqueKeys: true`).
  - **AJV 2020** (`ajv/dist/2020`) **precompiled at build time** into a static standalone JS validator module (zero `eval`/`new Function`, strict CSP compatible, tiny bundle footprint).
- **Rendering:** Declarative **inline SVG** for Schematic Canvas, Swimlanes symbols, and Grouped Crossbars (`150 + 20` switches = `< 250` interactive SVG nodes total → crisp zoom, exact hit testing, native ARIA/keyboard focus).
- **Testing:** `Vitest` (unit + property-based via `fast-check` + solver optimality/perf benchmarks + `mosbius.html` golden vectors) + `Playwright` (E2E across views, visual regression, a11y, offline smoke test).

### 5.2 Reactive Data-Flow Pipeline

```mermaid
flowchart TD
    UI["User Action<br/>(Dropdown, Bridge Toggle, Width Stepper,<br/>Canvas Move, YAML/Hex Import, Click-to-Fix)"]
    STORE["Canonical State Store<br/>(MiniMosbiusConfig + UIState + Undo/Redo Stack)"]
    HW["Authoritative Hardware Map<br/>(150 Main + 20 OTA + 11x2 Sizing Bits)<br/>Verified from project.v & mosbius.html"]
    GRAPH["Netlist / Graph Extractor<br/>(Union-Find, Merged xAB Buses, Series R_on Hops)"]
    DRC["Live DRC Engine<br/>(Crowbar, Side Mismatch, Floating Gate,<br/>Contention, Illegal Bus, Click-to-Fix)"]
    COMP["Bitstream Compiler & Hex Codec<br/>(192-bit Uint8Array + 48-char hex + Hamming)<br/>Fail-closed null on ERROR or null bit_index"]
    YAML["YAML 1.2.2 Codec + Precompiled AJV 2020"]

    V1["View 1: Top-Down Schematic Canvas<br/>+ Singleton Inventory + Breadboard"]
    V2["View 2: Swimlanes<br/>+ Dot/No-Dot + Dropdowns + Auto-Order Solver"]
    V3["View 3: Bus Assignment Popover<br/>+ Bridge Toggle + Pin Lock + Width Steppers"]
    V4["View 4: Grouped Crossbar<br/>(150 Main + 20 OTA) + DRC Dashboard"]
    EXP["Synced Inspector:<br/>YAML 1.2.2 / 48-Char Hex / Flash Gate"]

    UI -->|"Atomic Command"| STORE
    STORE --> GRAPH
    HW --> GRAPH
    HW --> COMP
    STORE --> COMP
    GRAPH --> DRC
    STORE --> DRC
    STORE --> YAML

    STORE --> V1 & V2 & V3 & V4 & EXP
    GRAPH --> V1 & V2 & V3 & V4
    DRC --> V1 & V2 & V4 & EXP
    COMP --> EXP
    YAML --> EXP
```

### 5.3 Proposed Repository Structure

```text
tt-minimosbius-editor/
├── Mini-MOSbius Studio — Architectural Concept & Design Specification (1).pdf
├── IMPLEMENTATION_PLAN.md
├── package.json
├── tsconfig.json
├── vite.config.ts                                # vite-plugin-singlefile -> dist/index.html
├── scripts/
│   ├── verify-hardware-map.ts                    # Cross-checks hardware-map.json against project.v & mosbius.html
│   └── compile-schema.ts                         # Precompiles AJV 2020 standalone validator
├── src/
│   ├── schema/
│   │   ├── minimosbius-config-0.5.schema.json    # Draft 2020-12 authoritative schema
│   │   ├── minimosbius-config-0.5.schema.yaml    # Human-readable YAML mirror
│   │   └── validator.ts                          # Precompiled AJV 2020 wrapper
│   ├── hardware/
│   │   ├── hardware-map.ts                       # Typed 150+20 switches, 11x2 sizing bits, side/bus masks
│   │   ├── hardware-map.json                     # Verified 0..191 map (bijective, audited in Phase 0)
│   │   └── presets.ts                            # Silicon-legal Mini-555, CMOS Inverter, DRC Warning Demo, Blank
│   ├── core/
│   │   ├── types.ts                              # Strict TS interfaces for state, graph, DRC, commands
│   │   ├── store.ts                              # Single-source-of-truth store + Undo/Redo command stack
│   │   ├── netlist.ts                            # Union-Find, merged xAB identity, series R_on hop counter
│   │   ├── drc.ts                                # All DRC rules + preview/apply Click-to-Fix engine
│   │   ├── bitstream.ts                          # Fail-closed 192-bit compiler, hex parse/build, Hamming weight
│   │   ├── auto-order.ts                         # Exact branch-and-bound minimal-tension solver (N <= 9)
│   │   └── yaml-codec.ts                         # YAML 1.2.2 Core Schema import/export + round-trip check
│   ├── components/
│   │   ├── AppShell.tsx                          # Toolbar, view switcher, DRC/sync badge, PDK selector, Undo/Redo
│   │   ├── InventorySidebar.tsx                  # Singleton stock counters + Off-Chip Breadboard palette
│   │   ├── RightInspector.tsx                    # Tabbed: Crossbar mini / Budget & DRC / YAML & Hex
│   │   ├── views/
│   │   │   ├── CanvasView.tsx                    # View 1: Top-Down Schematic Canvas (VAPWR -> VGND)
│   │   │   ├── SwimlanesView.tsx                 # View 2: Swimlanes + FLIP animation + optional pull-up slot
│   │   │   ├── BusPopover.tsx                    # View 3: Non-overlapping Bus Assignment & Pin Inspector
│   │   │   └── CrossbarView.tsx                  # View 4: Grouped 150+20 Crossbar + Live DRC Dashboard
│   │   └── symbols/
│   │       ├── MosfetSvg.tsx                     # Standard schematic & dot/no-dot CMOS variants
│   │       ├── OtaSvg.tsx                        # 5T-OTA block (hardwired ua[0] tail + left/right diode ties)
│   │       └── PassiveSvg.tsx                    # Off-chip R_ext, C_ext, ua[1..5] pad symbols
│   ├── styles/
│   │   └── tokens.css                            # Colorblind-safe bus palette, pastel bands (<8% opacity)
│   └── main.tsx
└── tests/
    ├── unit/
    │   ├── hardware-map.test.ts                  # Bijection 0..191, zero gaps/dups, side/bus masks
    │   ├── bitstream.test.ts                     # Linear sizing bits, fail-closed null, hex round-trip
    │   ├── drc.test.ts                           # Crowbar, side mismatch, OTA load ties, valid inverter
    │   ├── netlist.test.ts                       # Union-Find, xAB merging, exact R_on hop counts
    │   ├── auto-order.test.ts                    # Optimality vs brute force + <1ms perf benchmark
    │   └── yaml-codec.test.ts                    # Draft 2020-12 rejection tests + deterministic round-trip
    ├── golden/
    │   └── mosbius-vectors.test.ts               # Bit-for-bit parity with mosbius.html reference outputs
    └── e2e/
        ├── mini555.spec.ts
        ├── crossbar-grammar.spec.ts
        └── click-to-fix.spec.ts
```

---

## 6. Canonical State Store & Hardware Descriptor

### 6.1 State Store Rules (`store.ts`)
- **Normalized canonical model:** Only user-editable configuration (`MiniMosbiusConfig`) and UI state (`studio_ui`) live in the store. Derived values (`netlist`, `drcReport`, `bitstreamResult`, `resourceUsage`, `yamlOutput`) are **memoized pure selectors** — never stored as mutable copies.
- **Atomic Undo/Redo:** All edits dispatch typed commands (`SET_PIN_BUSES`, `TOGGLE_BRIDGE`, `TOGGLE_POWER_TIE`, `TOGGLE_RAIL_TIE`, `TOGGLE_OTA_DIODE_TIE`, `SET_DEVICE_MULT`, `SET_PIN_LOCK`, `APPLY_STAGE_ORDER`, `TOGGLE_ORDER_LOCK`, `APPLY_DRC_FIX`, `IMPORT_YAML`, `IMPORT_HEX`, `CLEAR_MATRIX`, `LOAD_PRESET`). Cap at `100` snapshots; shortcuts `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `Ctrl/Cmd+Y`.
- **Single-source view continuity:** Switching between `Canvas`, `Swimlanes`, and `Crossbar` preserves selection, undo history, and dirty state.
- **Sticky net pinning:** `studio_ui.pin_locks: Record<TerminalId, boolean>` prevents any auto-routing or suggestion helper from modifying locked terminals.
- **Singleton stock accounting:** Devices are marked `in_use` when placed on Canvas/Swimlanes OR when any of their matrix/source switches are closed (guaranteeing importing a raw 48-char hex bitstream automatically marks the used devices in inventory!).

### 6.2 Authoritative Hardware Descriptor (`hardware-map.ts`)
- `MainSwitchEntry`: `{ id, columnIndex, columnGroup: 'PWR'|'I_SRC'|'PMOS'|'NMOS'|'DIFF'|'CENTER', terminalType: 'VAPWR'|'VGND'|'I_SRC'|'G'|'D'|'S'|'BRIDGE'|'SOURCE_TIE'|'TAIL_BYPASS', side: 'A'|'B'|'CENTER', bus: BusId | BridgeId | null, deviceId, bit_index: number | null }`
- `OtaSwitchEntry`: `{ id, terminal: 'G_L'|'G_R'|'D_L'|'D_R'|'left_diode_tie'|'right_diode_tie', side: 'A'|'B'|'LOAD', bus: BusId | null, bit_index: number | null }`
- `SizingFieldEntry`: `{ deviceId, label, kind: 'linear_1_4'|'linear_2_8', defaultMult: 1|2, legalMults: [1,2,3,4]|[2,4,6,8], bit_indices: [number, number] | null, encoding: Record<number, number[]> }`

**Runtime Integrity Check (`isBitMapComplete`):** Dynamically verifies (never blindly trusts YAML `bit_mapping_complete`) that:
1. All `150` main switches + `20` OTA switches + `11 × 2` sizing bits have non-null integer indices in `[0, 191]`.
2. The union of all bit indices equals `{0, 1, ..., 191}` with **zero duplicates and zero gaps**.

---

## 7. Data Schemas (YAML 1.2.2 & JSON Schema Draft 2020-12)

### 7.1 Hardware-Truthful Schema Updates Over PDF Appendix B
1. **Linear multipliers:** `mult_1_4` (`[1, 2, 3, 4]`) for standalone FETs & current mirrors; `mult_2_8` (`[2, 4, 6, 8]`) for diff-pair tails & 5T-OTA tail (correcting PDF's `[1, 2, 4, 8]`).
2. **Side-locked bus enums:** `standalone_fet_a` allows only `bus_a`, `standalone_fet_b` allows only `bus_b`; `ota_5t.left` / `diff_pairs.*.left` allow only `bus_a_1_3` (gate) & `bus_a` (drain); `right` allows only `bus_b_1_3` (gate) & `bus_b` (drain).
3. **Real 5T-OTA active-load switches:** `left_diode_tie` (`ctrl[190]`) and `right_diode_tie` (`ctrl[191]`), with `gates_permanently_joined: true`.
4. **Complete 170-switch coverage:** Adds `buses.power_ties` (`cfg_bus_pwr[6:1]`) and `diff_pairs.*.rail_bypass` (`ctrl_dpp_source`, `ctrl_dpn_source`).
5. **Case-insensitive 48-char hex:** `^[0-9a-fA-F]{48}$` (exporting lowercase to match `mosbius.html`).
6. **Strict cross-field fail-closed invariants:** Enforced via root `allOf` (`bit_mapping_complete: false` ⇒ `flashable: false`, `hex_48: null`, `hamming_weight: null`).

### 7.2 Complete JSON Schema Draft 2020-12 (`minimosbius-config-0.5.schema.yaml`)

```yaml
%YAML 1.2
---
$schema: "https://json-schema.org/draft/2020-12/schema"
$id: "https://minimosbius.studio/schemas/minimosbius-config-0.5.schema.yaml"
title: "Mini-MOSbius Studio Configuration Schema"
type: "object"
required: ["schema", "hardware_interface", "buses", "devices", "bitstream"]
additionalProperties: false

$defs:
  bus_a: { type: "string", enum: ["1A", "2A", "3A", "4A", "5A", "6A"] }
  bus_b: { type: "string", enum: ["1B", "2B", "3B", "4B", "5B", "6B"] }
  bus_any: { oneOf: [{ $ref: "#/$defs/bus_a" }, { $ref: "#/$defs/bus_b" }] }
  bus_a_1_3: { type: "string", enum: ["1A", "2A", "3A"] }
  bus_b_1_3: { type: "string", enum: ["1B", "2B", "3B"] }
  mult_1_4: { type: "integer", enum: [1, 2, 3, 4] }
  mult_2_8: { type: "integer", enum: [2, 4, 6, 8] }
  switch_state:
    type: "object"
    required: ["closed", "bit_index"]
    additionalProperties: false
    properties:
      closed: { type: "boolean" }
      bit_index: { type: ["integer", "null"], minimum: 0, maximum: 191 }
  standalone_fet_a:
    type: "object"
    required: ["type", "mult", "gate", "drain", "source"]
    additionalProperties: false
    properties:
      type: { type: "string", enum: ["pmos_programmable", "nmos_programmable"] }
      mult: { $ref: "#/$defs/mult_1_4" }
      gate: { type: "array", items: { $ref: "#/$defs/bus_a" }, uniqueItems: true }
      drain: { type: "array", items: { $ref: "#/$defs/bus_a" }, uniqueItems: true }
      source: { type: "array", items: { $ref: "#/$defs/bus_a" }, uniqueItems: true }
      vdd_tie: { $ref: "#/$defs/switch_state" }
      gnd_tie: { $ref: "#/$defs/switch_state" }
  standalone_fet_b:
    type: "object"
    required: ["type", "mult", "gate", "drain", "source"]
    additionalProperties: false
    properties:
      type: { type: "string", enum: ["pmos_programmable", "nmos_programmable"] }
      mult: { $ref: "#/$defs/mult_1_4" }
      gate: { type: "array", items: { $ref: "#/$defs/bus_b" }, uniqueItems: true }
      drain: { type: "array", items: { $ref: "#/$defs/bus_b" }, uniqueItems: true }
      source: { type: "array", items: { $ref: "#/$defs/bus_b" }, uniqueItems: true }
      vdd_tie: { $ref: "#/$defs/switch_state" }
      gnd_tie: { $ref: "#/$defs/switch_state" }
  diff_pair_device:
    type: "object"
    required: ["type", "tail_mult", "rail_bypass", "left", "right"]
    additionalProperties: false
    properties:
      type: { type: "string", enum: ["pmos_diff_pair", "nmos_diff_pair"] }
      tail_mult: { $ref: "#/$defs/mult_2_8" }
      rail_bypass: { $ref: "#/$defs/switch_state" }
      left:
        type: "object"
        required: ["fixed_mult", "gate", "drain"]
        additionalProperties: false
        properties:
          fixed_mult: { const: 4 }
          gate: { type: "array", items: { $ref: "#/$defs/bus_a_1_3" }, uniqueItems: true }
          drain: { type: "array", items: { $ref: "#/$defs/bus_a" }, uniqueItems: true }
      right:
        type: "object"
        required: ["fixed_mult", "gate", "drain"]
        additionalProperties: false
        properties:
          fixed_mult: { const: 4 }
          gate: { type: "array", items: { $ref: "#/$defs/bus_b_1_3" }, uniqueItems: true }
          drain: { type: "array", items: { $ref: "#/$defs/bus_b" }, uniqueItems: true }
  current_source_a:
    type: "object"
    required: ["type", "mult", "output", "bias_rail"]
    additionalProperties: false
    properties:
      type: { type: "string", enum: ["pmos_current_source", "nmos_current_source"] }
      mult: { $ref: "#/$defs/mult_1_4" }
      output: { type: "array", items: { $ref: "#/$defs/bus_a" }, uniqueItems: true }
      bias_rail: { type: "string", enum: ["pmos_global_bias", "nmos_global_bias"] }
  current_source_b:
    type: "object"
    required: ["type", "mult", "output", "bias_rail"]
    additionalProperties: false
    properties:
      type: { type: "string", enum: ["pmos_current_source", "nmos_current_source"] }
      mult: { $ref: "#/$defs/mult_1_4" }
      output: { type: "array", items: { $ref: "#/$defs/bus_b" }, uniqueItems: true }
      bias_rail: { type: "string", enum: ["pmos_global_bias", "nmos_global_bias"] }

properties:
  schema:
    type: "object"
    required: ["name", "version", "standard", "bit_mapping_complete"]
    additionalProperties: false
    properties:
      name: { type: "string" }
      version: { type: "string" }
      standard: { const: "YAML 1.2.2" }
      bit_mapping_complete: { type: "boolean" }
  hardware_interface:
    type: "object"
    required: ["top_module", "shift_register", "analog_pins"]
    additionalProperties: false
    properties:
      top_module: { const: "tt_um_tnt_mosbius" }
      pdk_target: { type: "string", enum: ["sky130", "gf180mcu"] }
      tile_footprint: { const: "3x2" }
      analog_supply_v: { type: "number", enum: [3.3, 5.0] }
      shift_register:
        type: "object"
        required: ["total_bits", "switch_polarity"]
        additionalProperties: false
        properties:
          clock_pin: { type: "string" }
          reset_pin: { type: "string" }
          data_in_pin: { type: "string" }
          enable_pin: { type: "string" }
          data_out_pin: { type: "string" }
          total_bits: { const: 192 }
          switch_polarity: { const: "active_high" }
          bit_order: { const: "lsb_ctrl0_msb_ctrl191" }
      analog_pins:
        type: "object"
        required: ["ua[0]", "ua[1]", "ua[2]", "ua[3]", "ua[4]", "ua[5]"]
        additionalProperties: false
        patternProperties:
          "^ua\\[[0-5]\\]$":
            type: "object"
            required: ["pcb_pin", "bus", "function"]
            additionalProperties: false
            properties:
              pcb_pin: { type: "string" }
              bus: { oneOf: [{ $ref: "#/$defs/bus_any" }, { type: "null" }] }
              function: { type: "string", enum: ["reference_bias", "bus_io"] }
  studio_ui:
    type: "object"
    additionalProperties: false
    properties:
      active_view: { type: "string", enum: ["canvas", "swimlanes", "crossbar"] }
      mosfet_notation: { type: "string", enum: ["dot_nodot", "standard_schematic"] }
      auto_order_mode: { type: "string", enum: ["minimal_tension", "manual"] }
      order_locked: { type: "boolean" }
      stage_order: { type: "array", items: { type: "string" }, uniqueItems: true }
      pin_locks:
        type: "object"
        additionalProperties: { type: "boolean" }
  buses:
    type: "object"
    required: ["center_bridges", "power_ties"]
    additionalProperties: false
    properties:
      center_bridges:
        type: "object"
        required: ["1A_1B", "2A_2B", "3A_3B", "4A_4B", "5A_5B", "6A_6B"]
        additionalProperties: false
        properties:
          "1A_1B": { $ref: "#/$defs/switch_state" }
          "2A_2B": { $ref: "#/$defs/switch_state" }
          "3A_3B": { $ref: "#/$defs/switch_state" }
          "4A_4B": { $ref: "#/$defs/switch_state" }
          "5A_5B": { $ref: "#/$defs/switch_state" }
          "6A_6B": { $ref: "#/$defs/switch_state" }
      power_ties:
        type: "object"
        required: ["1B_VAPWR", "4A_VAPWR", "6B_VAPWR", "2A_VGND", "5B_VGND", "6A_VGND"]
        additionalProperties: false
        properties:
          "1B_VAPWR": { $ref: "#/$defs/switch_state" }
          "4A_VAPWR": { $ref: "#/$defs/switch_state" }
          "6B_VAPWR": { $ref: "#/$defs/switch_state" }
          "2A_VGND":  { $ref: "#/$defs/switch_state" }
          "5B_VGND":  { $ref: "#/$defs/switch_state" }
          "6A_VGND":  { $ref: "#/$defs/switch_state" }
  devices:
    type: "object"
    required: ["ota_5t", "standalone_mosfets", "diff_pairs", "current_sources"]
    additionalProperties: false
    properties:
      ota_5t:
        type: "object"
        required: ["type", "tail_current_source", "pmos_active_load", "left", "right"]
        additionalProperties: false
        properties:
          type: { const: "nmos_input_5t_ota" }
          tail_current_source:
            type: "object"
            required: ["programmable", "mult", "bias_rail"]
            additionalProperties: false
            properties:
              programmable: { const: true }
              mult: { $ref: "#/$defs/mult_2_8" }
              bias_rail: { const: "nmos_global_bias" }
          pmos_active_load:
            type: "object"
            required: ["gates_permanently_joined", "left_diode_tie", "right_diode_tie"]
            additionalProperties: false
            properties:
              gates_permanently_joined: { const: true }
              left_diode_tie: { $ref: "#/$defs/switch_state" }
              right_diode_tie: { $ref: "#/$defs/switch_state" }
          left:
            type: "object"
            required: ["fixed_mult", "gate", "drain"]
            additionalProperties: false
            properties:
              fixed_mult: { const: 4 }
              gate: { type: "array", items: { $ref: "#/$defs/bus_a_1_3" }, uniqueItems: true }
              drain: { type: "array", items: { $ref: "#/$defs/bus_a" }, uniqueItems: true }
          right:
            type: "object"
            required: ["fixed_mult", "gate", "drain"]
            additionalProperties: false
            properties:
              fixed_mult: { const: 4 }
              gate: { type: "array", items: { $ref: "#/$defs/bus_b_1_3" }, uniqueItems: true }
              drain: { type: "array", items: { $ref: "#/$defs/bus_b" }, uniqueItems: true }
      standalone_mosfets:
        type: "object"
        required: ["pmos_left", "pmos_right", "nmos_left", "nmos_right"]
        additionalProperties: false
        properties:
          pmos_left:  { $ref: "#/$defs/standalone_fet_a" }
          pmos_right: { $ref: "#/$defs/standalone_fet_b" }
          nmos_left:  { $ref: "#/$defs/standalone_fet_a" }
          nmos_right: { $ref: "#/$defs/standalone_fet_b" }
      diff_pairs:
        type: "object"
        required: ["pmos_dp", "nmos_dp"]
        additionalProperties: false
        properties:
          pmos_dp: { $ref: "#/$defs/diff_pair_device" }
          nmos_dp: { $ref: "#/$defs/diff_pair_device" }
      current_sources:
        type: "object"
        required: ["mirp_a", "mirp_b", "mirn_a", "mirn_b"]
        additionalProperties: false
        properties:
          mirp_a: { $ref: "#/$defs/current_source_a" }
          mirp_b: { $ref: "#/$defs/current_source_b" }
          mirn_a: { $ref: "#/$defs/current_source_a" }
          mirn_b: { $ref: "#/$defs/current_source_b" }
  offchip_breadboard:
    type: "object"
    additionalProperties: false
    properties:
      components:
        type: "array"
        items:
          type: "object"
          required: ["id", "kind", "value", "nodes"]
          additionalProperties: false
          properties:
            id: { type: "string" }
            kind: { type: "string", enum: ["resistor", "capacitor", "external_wire"] }
            value: { type: "string" }
            nodes: { type: "array", items: { type: "string" }, minItems: 2 }
  bitstream:
    type: "object"
    required: ["status", "hex_48", "hamming_weight", "flashable"]
    additionalProperties: false
    properties:
      status: { type: "string", enum: ["incomplete_bit_map", "blocked_by_drc", "ready"] }
      hex_48:
        oneOf:
          - { type: "string", pattern: "^[0-9a-fA-F]{48}$" }
          - { type: "null" }
      hamming_weight: { type: ["integer", "null"], minimum: 0, maximum: 192 }
      flashable: { type: "boolean" }
    allOf:
      - if: { properties: { flashable: { const: true } } }
        then:
          properties:
            status: { const: "ready" }
            hex_48: { type: "string", pattern: "^[0-9a-fA-F]{48}$" }
            hamming_weight: { type: "integer", minimum: 0, maximum: 192 }
      - if: { properties: { status: { const: "ready" } } }
        then:
          properties:
            flashable: { const: true }

allOf:
  - if:
      properties:
        schema:
          properties:
            bit_mapping_complete: { const: false }
    then:
      properties:
        bitstream:
          properties:
            status: { const: "incomplete_bit_map" }
            flashable: { const: false }
            hex_48: { type: "null" }
            hamming_weight: { type: "null" }
```

---

## 8. Detailed Design of Core Engines

### 8.1 Netlist & Graph Extraction (`netlist.ts`)
Deterministic **Disjoint-Set (Union-Find)** + weighted adjacency graph over:
- Fixed rails: `VAPWR`, `VGND`, `IBIAS` (`ua[0]`)
- Bus segments: `1A..6A`, `1B..6B` (with hardwired pad tags `ua[1..5]`)
- Device terminals: `<deviceId>.gate`, `.drain`, `.source`, `ota_5t.mirror_gate`, `dp*.itail`, etc.
- Closed switches create edges with weight `1` (`1× R_on` transmission gate).
- **Merged bus identity:** When center bridge `kA_kB` is closed, `kA` and `kB` union into canonical label **`kAB`** (`unified/locked`).
- **Exact Series `R_on` Hop-Count:** BFS shortest switch path between any two endpoints in the same net:
  - Terminal ↔ same-side pad (`ua[1..5]`): **`1× R_on`** (1 matrix switch)
  - Terminal ↔ opposite-side pad via closed `xAB`: **`2× R_on`** (1 matrix switch + 1 center bridge)
  - Terminal ↔ same-side terminal on shared bus: **`2× R_on`** (2 matrix switches)
  - Terminal ↔ opposite-side terminal via closed `xAB`: **`3× R_on`** (2 matrix switches + 1 center bridge)
  Exposed in View 3 popover and optional `R_on Heatmap` toolbar overlay.

### 8.2 Live DRC Engine & Click-to-Fix (`drc.ts`)
Runs synchronously on every state transition (`< 1 ms` budget for 170 switches).

| Rule ID | Severity | Hard-Block Flash? | Detection Logic | Click-to-Fix Support |
| :--- | :---: | :---: | :--- | :--- |
| `BITMAP_INCOMPLETE` | `ERROR` | **Yes** | `!isBitMapComplete(hardwareMap)` or any `bit_index === null` | No |
| `VAPWR_VGND_SHORT` | `ERROR` | **Yes** | `find('VAPWR') === find('VGND')` via closed switches (including `cfg_bus_pwr`, `ctrl_*_source`, `ctrl_dp*_source`, `cfg_bus_short`, and multi-bus terminal shorts; ignores MOSFET channels) | Yes — highlights shortest offending switch path & offers **Open Offending Switch** preview |
| `SIDE_MISMATCH` | `ERROR` | **Yes** | Any Side-A device pin assigned to `bus_B`, or Side-B pin assigned to `bus_A` | Yes — reassign to legal same-side bus or auto-propose bridge |
| `ILLEGAL_BUS_ROUTING` | `ERROR` | **Yes** | Diff-pair or 5T-OTA gate connected to row `4–6`, or 5T-OTA tail gate not on `ua[0]` | Yes — disconnect illegal switch |
| `OTA_LOAD_FLOATING` | `WARNING` | Configurable (default: **Yes** in strict mode) | 5T-OTA is active (`any pin connected`) AND `left_diode_tie === false && right_diode_tie === false` (shared PMOS mirror gate floats) | Yes — **Preview & Close Left Diode Tie (`ctrl[190]`)** |
| `OTA_LOAD_SHORTED` | `WARNING` | No | `left_diode_tie === true && right_diode_tie === true` (shorts `outp` and `outm` via mirror gate) | Yes — **Open Right Diode Tie (`ctrl[191]`)** |
| `FLOATING_GATE` | `WARNING` | Configurable | Active FET/diff-pair/OTA gate on a net with no driver (`D`/`S`/`I_SRC` output, `ua[1..5]` pad, or rail tie) | Contextual suggestion when bridgeable |
| `BUS_CONTENTION` | `ERROR` / `WARNING` | **Yes** for hard rail contention | Multiple low-Z rail ties (`VAPWR`/`VGND`) or conflicting external pads bridged on the same net. Explicitly **allows** valid complementary CMOS push-pull drains (`PMOS.D + NMOS.D`) and diode-connected FETs (`G + D` on same net)! | Yes — offer to open conflicting bridge/tie |
| `PIN_MULTI_BUS_SHORT` | `INFO` / `WARNING` | No | Single device terminal has `≥ 2` bus switches closed simultaneously (shorts those buses via `2× R_on`) | Yes — disconnect redundant bus switch |
| `SHORTED_FET_CHANNEL` | `WARNING` | No | Same FET's drain and source connected to the exact same net (zero-`V_DS` bypass) | Yes — disconnect conflicting switch |

**Click-to-Fix Contract:** Every fix offers **Preview** (dry-run verifying the fix introduces **zero new `ERROR`s**) and **Apply** (dispatches one atomic Undoable command).

### 8.3 Fail-Closed 192-Bit Bitstream Compiler & Hex Codec (`bitstream.ts`)
- **Compile (`state → BitstreamResult`):**
  - Checks `isBitMapComplete(hardwareMap)` and `!hasHardBlockDrcError(drcReport)`. If either fails, returns `{ status, bits: null, hex_48: null, hamming_weight: null, flashable: false, blockingReasons }`.
  - Otherwise allocates `Uint8Array(192)` initialized to `0`, sets `1` at `bit_index` for every closed switch and every active sizing bit in `encoding[mult]`.
  - Computes `bitmask = Σ (BigInt(bits[i]) << BigInt(i))`, formats `hex_48 = bitmask.toString(16).padStart(48, '0')` (matching `mosbius.html` verbatim), and `hamming_weight = Σ bits[i]` from the **same `Uint8Array(192)`**.
- **Parse (`48-char hex → MiniMosbiusConfig`):**
  - Validates `^[0-9a-fA-F]{48}$`, unpacks `BigInt("0x" + hex)`, maps all `170` switch bits and `11 × 2` sizing bits back into canonical state, marks active devices `in_use`, and runs DRC immediately. Guarantees full interoperability with existing `mosbius.html` bitstreams!
- **Serial Shift-Out Helper (for future transport adapter):** Emits bits in hardware shift order **`ctrl[191]` down to `ctrl[0]`** with `enable = 0` during shift and `enable = 1` latched after bit `0`.

### 8.4 Minimal-Tension Auto-Reordering Solver (`auto-order.ts`)
- **Composite stage grouping:** In Swimlanes, paired complementary stages (e.g., `pmos_left + nmos_left` sharing gate & drain nets) group into a single column block, keeping active block count `N ≤ 9` (typically `3–7`).
- **Objective function** for permutation `π` placing block `u` at column `x_π(u) ∈ {0, ..., N-1}`:
  $$J(\pi) = \sum_{(u,v) \in E} w_{uv}\,(x_{\pi(u)} - x_{\pi(v)})^2 + \lambda \cdot \text{crossings}(\pi) + \varepsilon \cdot \text{ioBias}(\pi)$$
  - `w_uv`: count of shared nets between blocks `u` and `v`.
  - `crossings(π)`: exact count of pairwise intersections between horizontal net-span intervals `[min_{u ∈ net} x_π(u), max_{u ∈ net} x_π(u)]` assigned to fixed vertical bus tracks (`1..6`) AND vertical terminal drop-lines crossing active bus tracks.
  - `ioBias(π)`: tiny tie-breaker (`ε = 1e-3`) preferring off-chip RC/input stages (`ua[1], ua[2]`) on the left and output/discharge stages (`ua[4], ua[5]`) on the right.
- **Algorithm:** Exact **branch-and-bound** placing blocks left-to-right (`0 → N-1`), pruning whenever partial quadratic tension + realized crossings exceeds `bestScore`. Deterministic lexicographic tie-breaking.
- **Guardrails:** Runs **only** on explicit `Auto-Order: Minimal Tension` click; disabled when `Lock Order` is active; pushes one Undo entry; animates via CSS **FLIP** (`prefers-reduced-motion: reduce` snaps instantly).

### 8.5 YAML 1.2.2 Codec (`yaml-codec.ts`)
- Parses via `yaml` (`schema: 'core'`, `strict: true`, `uniqueKeys: true`), validates via precompiled AJV 2020 standalone function, and reports line/column-annotated errors inline.
- Deterministic canonical key ordering on export so `export → import → export` is byte-for-byte identical.

---

## 9. Detailed UI/UX & View Specifications

### 9.1 Global App Shell (`AppShell.tsx`)
- Header toolbar: Project name, target chip badge (`tt_um_tnt_mosbius`), PDK rail selector (`SKY130 3.3V` | `GF180mcu 5.0V`), View tabs (`Canvas` | `Swimlanes` | `Crossbar`), contextual Swimlanes controls (`Auto-Order: Minimal Tension`, `Lock Order`, live `Tension / Crossings` pill), `Undo` / `Redo`, `Templates` (`Mini-555 Oscillator`, `CMOS Inverter`, `Mini-555 DRC Warning Demo`, `Blank`), `Import YAML / Hex`, `Export YAML`, `Clear Matrix` (confirmed), Zoom (`+/-`), `Settings`.
- Live Status Pill: Green `Auto-Sync 192-bit · DRC OK` | Amber `DRC Warning (N)` | Red `DRC Blocked` | Slate `Bit Map Pending`.
- `Flash Chip [ui_in]`: disabled with explanatory tooltip whenever `bitstream.flashable === false` (or no hardware transport connected).

### 9.2 View 1 — Top-Down Schematic Canvas (`CanvasView.tsx`) *(Superseded)*
> **Status:** *Superseded by Current-Flow Swimlanes (`SwimlanesView.tsx`).* The shipped workspace uses the unified 3-tab shell (`Swimlanes` | `Crossbar` | `Simulation`), eliminating the duplicate canvas view.

- `VAPWR (+3.3V)` top rail, `VGND (0.0V)` bottom rail; PMOS `S↑ / D↓`, NMOS `D↑ / S↓`.
- **Left Singleton Silicon Inventory:** Live remaining stock (`5T-OTA (0/1)`, `Diff Pairs (2/2)`, `Standalone PMOS (1/2)`, `Standalone NMOS (0/2)`, `Current Sources (4/4)`), using recognizable schematic symbols (never abstract dots). Depleted items visually disabled.
- **Off-Chip Breadboard Margin:** Dashed boundary box isolating `R_ext`, `C_ext`, and `ua[1..5]` pads from on-die silicon.
- **Right Tabbed Inspector:** `Crossbar` (compact live mini-matrix) | `Budget & DRC` (progress bars + Click-to-Fix cards) | `YAML / Hex` (live projection + `Copy YAML`, `Download .yaml`, `Copy 48-Char Hex`, `Connect Board`, `Flash Chip [ui_in]`).

### 9.3 View 2 — Current-Flow Swimlanes (`SwimlanesView.tsx`)
- Vertical stage columns with **dot/no-dot CMOS notation** (PMOS = `○—|`, NMOS = `—|`).
- Inline color-coded pin bus dropdowns filtered strictly to **physically wired buses** for that terminal (e.g., `pmos_left` sees `1A..6A` + active `xAB`; `ota_5t.left.gate` sees only `1A..3A` + active `1AB..3AB`; `ota_5t.right.gate` sees only `1B..3B` + active `1AB..3AB`).
- **5T-OTA tail gate** renders hardwired to `ua[0]` (`ibias`) with **no dropdown**.
- Optional empty dashed **PMOS pull-up drop slot** above the open-drain discharge NMOS.

### 9.4 View 3 — Interactive Bus Assignment & Pin Inspector (`BusPopover.tsx`)
- Opens on clicking any net pill; viewport-aware collision avoidance so it never covers the selected symbol.
- Controls: **Bridge A-B (Row k)** toggle (merges `kA`/`kB` into locked **`kAB`**), live **Series Path `R_on` hop-count**, side-validated bus grid, **`Pin Net (Locked)` / `Release`**, and inline green **`Width: [ − | 4x | + ]`** steppers (stepping `[1, 2, 3, 4]` for FETs/mirrors or `[2, 4, 6, 8]` for tails).

### 9.5 View 4 — Grouped Crossbar & Live DRC Dashboard (`CrossbarView.tsx`)
3-pane layout: **Live Schematic Monitor** (left) | **Physical Switch Matrix (`150` Main + `20` 5T-OTA)** (center) | **DRC, Budget & YAML Cards** (right).
Four orthogonal pre-attentive channels:
1. **Vertical Component Grouping:** Pastel bands (`< 8%` opacity) + top brackets (`PWR`, `I_SRC`, `PMOS`, `NMOS`, `DIFF` mirrored across Side-A and Side-B, separated by `Center Split Bridges`).
2. **Vertical Terminal Stroke & Polarity:** Gate (`G`) dashed; Drain (`D`) solid `↓`; Source (`S`) bold `↓`; Current Source (`I_SRC`) solid `↓↓`.
3. **Horizontal Split vs. Un-Splitted Luminance:** Open bridge (`○`) → light `xA` / dark `xB`; closed bridge (`●`) → unified bold continuous `xAB`.
4. **Strict Physical Fidelity:** Unpopulated crossings (diff-pair/OTA gates on rows `4–6`, unpopulated `cfg_bus_pwr` rows) are **omitted completely**. Only closed switches render filled dots; open legal crossings render hollow circles.

### 9.6 Accessibility & Colorblind-Safe Redundant Encoding
- Every bus color pairs hue with a **text label** (`1A`, `2AB`, etc.) and luminance/dash pattern.
- Bus palette (from PDF legend): Row 1 Sky/Navy, Row 2 Amber, Row 3 Lavender/Purple, Row 4 Teal, Row 5 Peach/Orange, Row 6 Gray — verified WCAG AA contrast on badges.
- Full keyboard navigation + ARIA labels (`"Row 2A, PMOS Left Drain, Closed, ctrl bit 146"`) + `prefers-reduced-motion: reduce`.

---

## 10. Security & Safety Guardrails

1. **Verified, reproducible hardware map + fail-closed `null` gate:** Every `bit_index` verified by automated script against `smunaut/ttsky-mini-mosbius/src/project.v` and `mosbius.html`; any missing/null index hard-blocks flashing.
2. **Zero `eval` / dynamic code execution:** Safe YAML 1.2.2 Core Schema + build-time precompiled AJV 2020 validator.
3. **Sanitized import rendering:** All imported text rendered via framework text nodes (no `dangerouslySetInnerHTML`).
4. **Zero runtime network calls:** Offline-ready single-file HTML bundle (`dist/index.html`).
5. **Five Automated Invariants (enforced in CI):**
   - Rendered crossbar switch circles === `150 + 20` exact physical coordinates.
   - `ota_5t.tail_current_source.gate` hardwired to `ua[0]` with zero dropdowns.
   - Side-A/Side-B physical isolation enforced in schema, dropdowns, and DRC.
   - Graph-cut DRC runs on every state transition; hard-blocks `VAPWR–VGND` shorts and illegal routing.
   - Every imported/exported YAML validates strictly against JSON Schema Draft 2020-12.

---

## 11. Phased Implementation Roadmap

| Phase | Name | Key Deliverables | Depends On | Exit Criteria |
| :---: | :--- | :--- | :---: | :--- |
| **0** | **Hardware Map Lock-In & Golden Vectors** | Commit `src/hardware/hardware-map.json` from verified `project.v` (`ttsky`/`ttgf`) & `mosbius.html`; write `scripts/verify-hardware-map.ts` + golden hex vectors (Blank, CMOS Inverter, 5T-OTA, Silicon-Legal Mini-555). | Plan approval | Bijective `0..191` check passes; golden vectors match `mosbius.html` bit-for-bit. |
| **1** | **Scaffolding, Store & Schema** | Vite + TS + `vite-plugin-singlefile`; `minimosbius-config-0.5.schema.json` + precompiled AJV 2020; `yaml-codec.ts`; `store.ts` + Undo/Redo; presets. | Phase 0 | Schema & YAML round-trip tests pass; single-file build compiles cleanly. |
| **2** | **Netlist, DRC & Bitstream Engines** | Union-Find `netlist.ts` (`xAB`, exact `R_on` hops); `drc.ts` (all rules + Preview/Apply fixes); fail-closed `bitstream.ts` (compile + `mosbius.html` hex parse). | Phase 1 | 100% pass on DRC, crowbar, side-mismatch, Hamming invariant, and golden vector tests. |
| **3** | **Grouped Crossbar View & Inspector** | `CrossbarView.tsx` (`150` Main + `20` OTA), pastel bands, dash/arrow strokes, split/unified luminance, omitted unpopulated crossings, `RightInspector.tsx`. | Phase 2 | Exact `150 + 20` SVG switch count test passes; zero TOCTOU drift with hex/YAML. |
| **4** | **Schematic Canvas & Inventory** | `CanvasView.tsx` (`VAPWR→VGND`, `S↑/D↓` vs `D↑/S↓`), `InventorySidebar.tsx` (singleton depletion), dashed Off-Chip Breadboard margin. | Phase 2 | Placing/removing devices updates stock live; hex import syncs inventory; cannot double-place singletons. |
| **5** | **Swimlanes & Minimal-Tension Solver** | `auto-order.ts` exact branch-and-bound (`N ≤ 9`), `SwimlanesView.tsx` (dot/no-dot CMOS, side/bus-filtered dropdowns, hardwired `ua[0]` tail, optional pull-up slot, FLIP + `Lock Order`). | Phase 2 | Solver matches brute-force optimum on all randomized `N ≤ 9` cases in `< 1 ms`. |
| **6** | **Bus Popover, Pinning & Click-to-Fix** | `BusPopover.tsx` (viewport-aware, Bridge A-B toggle, `R_on` hops, `Pin Net (Locked)`), inline green linear width steppers (`1–4×` / `2–8×`), Click-to-Fix UI. | Phases 3–5 | Popover never overlaps anchor; bridge toggle updates all views atomically; Click-to-Fix preview/apply/undo verified. |
| **7** | **QA, A11y, Perf & Single-File Packaging** | Playwright E2E suite, keyboard/ARIA audit, `prefers-reduced-motion`, offline single-file smoke test (`dist/index.html`). | Phases 0–6 | All unit, property, golden, and E2E tests pass; offline bundle loads with 0 console errors. |
| **8 (Batch 1)** | **Swimlanes Rendering v2.1 & Split Current Sources** | Split P-/N-Current Source inventory tiles + `CurrentSourceSvg`, overhanging breadboard pin boxes, zero-gap pill tucking, hopped gray `IBIAS` paths, span-ordered tracks, extended stage auto-flip (`f240089`). | Phase 7 | **Completed (`f240089`)** — 71 unit tests + 9 Playwright E2E tests green; 0 crossings on Mini-555. |
| **9 (Batch 2)** | **Interactive Websimulation (`Kennkurven` & `Signalgeneratoren`)** | Native TypeScript all-region EKV v2.6 MNA analog engine (`CMOS5L 5.0V`, `SKY130 3.3V`, `GF180mcu 5.0V`), per-pad SMU/waveform generators (`ua[0..5]`), family-of-curves DC sweeps, transient oscilloscope, `.spice`/`.csv` export (**§16**). | Batch 1 | **Completed (`8eead14`)** — EKV v2.6 physics tests + E2E green; offline `file://` single-file `dist/index.html` green. |
| **10 (Batch 3)** | **Hardware WebSerial `Flash to Board` & `BusPopover` Wiring** | Real WebSerial RP2040 Tiny Tapeout bridge transport in `flash-transport.ts` (`ctrl[191]` MSB-first shift, readback verify) + `Connect Board` / progress UI in `RightInspector.tsx`; `BusPopover.tsx` wired to right-click on Swimlanes pills. | Batch 2 | **Completed** — Fail-closed `flashable` gate preserved; WebSerial & `BusPopover` unit + E2E tests green. |

---

## 12. Verification & Testing Strategy

1. **Unit & Hardware-Truth Tests (`Vitest`):**
   - `hardware-map.test.ts`: Exact `150 + 20` switches + `11 × 2` sizing bits = bijective `0..191`; verifies asymmetric bit order on standalone FETs vs. mirrors/tails.
   - `bitstream.test.ts`: Linear `[1,2,3,4]` and `[2,4,6,8]` encodings, fail-closed `null` when any `bit_index: null` or `ERROR` DRC exists, `compile → parse → compile` round-trip, `hamming_weight === popcount(bits)`.
   - `netlist.test.ts`: Union-Find transitive closure, `kA`/`kB` split vs `kAB` merged naming, exact `R_on` hop counts (`1×`, `2×`, `3×`).
   - `drc.test.ts`: `VAPWR–VGND` crowbar (direct, via `cfg_bus_pwr`, and via bridged terminals), `SIDE_MISMATCH`, `OTA_LOAD_FLOATING` + Click-to-Fix (`ctrl[190]`), `OTA_LOAD_SHORTED`, valid CMOS push-pull inverter & diode-connected FET NOT falsely flagged.
   - `yaml-codec.test.ts`: Strict Draft 2020-12 rejection of `[1,2,4,8]` invalid multiplier (`8` on standalone FET), Side-A device on `bus_B`, diff-pair gate on `4A`, unknown keys; byte-for-byte deterministic round-trip.
   - `auto-order.test.ts`: Exact optimality vs. brute-force `N!` (`N = 2..8` + targeted `N = 9`), worst-case `N = 9` benchmark (`< 1 ms`), `Lock Order` immutability.
2. **Property-Based & Invariant Tests (`fast-check`):**
   - Random 500-step edit sequences assert `renderedClosedDots === activeSwitchCount` and `hammingWeight === popcount(bits)` after *every* edit (zero TOCTOU drift).
3. **Golden-Vector Tests (`mosbius-vectors.test.ts`):**
   - Bit-for-bit hex comparison against `mosbius.html` for Blank (`000...000`), baseline CMOS inverter (PDF Fig. 1), 5T-OTA comparator, and Silicon-Legal Mini-555.
4. **End-to-End Tests (`Playwright`):**
   - Silicon-legal Mini-555 preset renders synchronized across `Canvas`, `Swimlanes`, and `Crossbar` with `DRC OK`.
   - `Mini-555 DRC Warning Demo` (`ctrl[190]=0, ctrl[191]=0`) → `Preview & Close Left Diode Tie` → `Apply` → `DRC OK` → `Undo` restores warning.
   - Bus Popover on `2A` → toggle `Bridge A-B` → unified `2AB` label and updated `R_on` across all views.
   - Assert 5T-OTA tail gate has **zero** `<select>`/dropdown elements; assert `pmos_left` dropdown contains **zero** `B`-side options.
   - Offline test: block all network requests in Playwright and verify `dist/index.html` runs with 0 errors.

---

## 13. Risk Register & Mitigations

| Risk | Likelihood | Impact | Mitigation |
| :--- | :---: | :---: | :--- |
| **Upstream RTL update in future shuttles** | Low | Medium | Pin `ttsky-mini-mosbius` / `ttgf-mini-mosbius` commit SHA in `hardware-map.json` metadata; keep `scripts/verify-hardware-map.ts` to re-verify against any new shuttle RTL. |
| **User confusion over Side-A / Side-B isolation** | Medium | Medium | When a user tries to connect a Side-A pin to a Side-B net, show an inline tooltip explaining the physical split and offer a 1-click **"Bridge Row `kA↔kB`"** helper. |
| **False-positive multi-driver DRC on analog stages** | Medium | High | Distinguish hard rail/pad shorts (`ERROR`) from valid complementary MOS drain summation (CMOS inverter) and diode-connected FETs (explicitly allowed). |
| **Branch-and-bound latency on dense `N = 9` graphs** | Low | Medium | Incremental lower-bound pruning; composite stage grouping keeps typical `N = 3..7`; CI benchmark guards `< 1 ms`. |
| **Single-file HTML bundle bloat** | Low | Low | Preact + precompiled AJV standalone validator + `yaml`; target `< 200 KB` gzipped. |

---

## 14. Open Questions & Review Sign-Off Checklist *(All Resolved)*

All four product/engineering choices have been resolved and implemented:

1. **Schema Version & Hardware Corrections (§2, §7):** ✅ Adopted silicon-truthful **`0.5.0-studio`** schema (`mult_1_4` `[1,2,3,4]` + `mult_2_8` `[2,4,6,8]`, strict Side-A/Side-B bus enums, `left_diode_tie` / `right_diode_tie`, `power_ties`, and `rail_bypass`).
2. **UI Framework Choice:** ✅ Shipped with **Preact + TypeScript** (`vite-plugin-singlefile`).
3. **Flashing Transport (`Flash Chip [ui_in]`):** ✅ Implemented real **WebSerial RP2040 Tiny Tapeout bridge transport** (`src/core/flash-transport.ts`, `MOSBIUS_LOAD <hex48> <bits192>` MSB-first with readback verification and progress bar in `RightInspector.tsx`), alongside **Copy 48-Char Hex**, **Import Hex**, and **Download YAML**.
4. **Floating-Gate Severity:** ✅ Configurable via **`strict_drc`** in Settings (default: non-blocking `WARNING`s; blocks flashing when strict mode is enabled).

---

## 15. Post-v0.5.0 Concept Fixes & Visual/Autorouting Restoration (Brief for Helium)

> **Context:** Live verification of v0.5.0 on GitHub Pages (`https://chatelao.github.io/tt-minimosbius-editor/`) revealed that while the 192-bit RTL engine, DRC, YAML 1.2.2 codec, and Crossbar work accurately, two core UX features from PDF Figures 2–5 were lost in the initial UI pass:
> 1. **Orthogonal signal & rail autorouting wires** between Swimlane/Canvas blocks (currently cards float disconnected with no visible wires).
> 2. **Inline connection dropdowns mounted directly ON the terminal wires** (currently rendered as detached form lists next to/below symbols, with duplicate `[1A ▾] [1A]` badges on the 5T-OTA) and the **`Auto-Route`** button in `BusPopover`.

Helium should implement the following 5 targeted upgrades without breaking any existing 192-bit RTL invariants or passing tests:

### 15.1 Orthogonal Wire Autorouting Layer (`src/core/wire-router.ts`)
- **Unified SVG Wire Overlay:** Both `SwimlanesView.tsx` and `CanvasView.tsx` must render a full-workspace `<svg class="wire-overlay">` layer behind/aligned with the stage columns and schematic symbols.
- **Deterministic Pin Anchor Registry:** Every symbol terminal (`G`, `D`, `S`, `G+`, `G−`, `D+`, `D−`, `ua[1..5]`) exposes an exact anchor coordinate `(x, y, side: 'left' | 'right' | 'top' | 'bottom')` (computed via deterministic layout geometry or `ResizeObserver` against `data-pin-anchor="<deviceId>.<terminal>"`).
- **Rail Wires (`VAPWR` & `VGND`):** Whenever `vdd_tie.closed` (PMOS `S↑`) or `gnd_tie.closed` (NMOS `S↓`) or 5T-OTA rails are active, draw crisp vertical power/ground wires directly from the transistor source stub to the top `VAPWR` rail banner or bottom `VGND` rail banner.
- **Signal Net Channel Router:**
  - Group connected terminals by `netlist.nodeToNet[node]`.
  - For every net connecting `≥ 2` terminals (or a terminal + off-chip pad), route **orthogonal Manhattan polylines** (`M x1 y1 H xm V yTrack H x2 ...`) using dedicated horizontal track lanes (`yTrack` keyed by bus row `1..6` + sub-track offset) and inter-column vertical gutters so parallel nets never visually collide.
  - Color each wire with `getBusLineHex(row, side, isBridged)`, using a **bold continuous stroke** (`3 px`) when `xAB` bridged and normal stroke (`2 px`) when split.
  - Render filled **junction dots** (`r=3.5`) at T-junctions and small **crossing hops / red `×` crossing markers** when two orthogonal wires intersect (matching PDF Figure 4 Before → After so clicking `⚡ Auto-Order: Minimal Tension` visibly untangles wires from `N crossings → 0 crossings`).
  - Expose `data-wire-net="<netId>"` and `data-wire-bus="<label>"` on each routed `<path>` for automated E2E verification.

### 15.2 Inline Connection Dropdowns Directly ON the Wires (`PinWireDropdown.tsx`)
- **Remove detached form lists & duplicate badges:** Eliminate the stacked `G: [4A ▾] / D: [2A ▾]` form rows and the redundant `[1A ▾] [1A]` double pills on the 5T-OTA.
- **Wire-Mounted Interactive Pill (`[ 1A ▾ ]`):**
  - Extend a horizontal wire stub directly from each Gate (left side of symbol) and Drain (right side of symbol), and mount a single compact color-coded pill **inline on the wire stub itself** (matching PDF Figures 3 & 4).
  - Left portion of the pill shows the active net label (e.g. `2AB`, with `🔒` if pinned) and **clicking it opens `BusPopover`** (`Assign Bus Node`).
  - Right caret (`▾`) opens the **hardware-filtered bus dropdown** directly on the wire:
    - Lists all physically legal same-side buses (`1A..6A` / `1B..6B`, or `1–3` only for diff-pair/OTA gates).
    - Includes a **"Bridge & Connect"** section showing opposite-side active nets on rows `1..6` (e.g., `2AB (Auto-Bridge 2A↔2B)`): selecting it atomically assigns the terminal to its same-side bus (`2A` or `2B`) AND closes `center_bridges['2A_2B']` in one Undoable command.
    - Includes `NC` (disconnect).
  - **Hardwired Invariant Preserved:** The 5T-OTA tail gate continues to render a fixed stub wire to `ua[0]` (`ibias`) with **zero** dropdown.

### 15.3 Bus Auto-Router Engine (`src/core/bus-autorouter.ts`) & `BusPopover` Integration
- **Restore `Auto-Route` in `BusPopover.tsx` (PDF Fig. 5):** Add the **`Auto-Route`** action button alongside `Pin Net (Locked)` and `Release`.
- **Auto-Route Algorithm:**
  - Respects `studio_ui.pin_locks`: **never** reassigns any terminal marked `Pin Net (Locked)`.
  - Given a selected terminal/net (or global `Auto-Route Unpinned` action):
    1. Identifies all terminals that belong to the same logical net (or are currently floating/unconnected on an active device).
    2. Filters candidate bus rows `1..6` by hardware legality (`1–3` if any member is a diff-pair/OTA gate; Side-A/Side-B availability).
    3. Scores candidate rows to minimize: (a) conflicts with already-occupied buses, (b) unnecessary `center_bridge` closures (prefer same-side routing when possible, auto-close bridge only when net spans Side A & Side B), and (c) accidental pad contention (`ua[1..5]`).
    4. Runs a dry-run `runDrc()` check before committing; rejects any candidate that introduces a `VAPWR_VGND_SHORT` or hard-block `ERROR`.
    5. Commits the chosen bus assignment + required bridge as a single Undoable `StudioStore` transaction.

### 15.4 Live Deployment Polish Fixes (From GitHub Pages Verification)
1. **Crossbar SVG Header Spacing (`CrossbarView.tsx`):**
   - Increase main matrix column width (`colW: 30 → 36`) and shorten verbose column sublabels (`VAPWR / VGND` → `PWR`, `I_SRC P` → `I_P`, `I_SRC N` → `I_N`, `Bridge A-B` → `Br`) so zero column headers overlap.
   - Increase 5T-OTA crossbar top padding (`topPad: 30 → 44`) so `G_L`, `D_L ↓`, `D_R ↓`, `G_R` labels have clear breathing room above row `1A`/`1B` switch circles.
2. **Eliminate `/favicon.ico` 404 (`index.html`):**
   - Add an inline SVG data-URI `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,..." />` to `index.html` so GitHub Pages serves zero console errors.

### 15.5 Acceptance Criteria & Tests Required from Helium
- **Unit Tests (`tests/unit/wire-router.test.ts`, `tests/unit/bus-autorouter.test.ts`):**
  - `wire-router`: verifies every multi-terminal net produces valid orthogonal `<path>` geometry, `VAPWR`/`VGND` rail ties produce vertical rail wires, and distinct bus rows use non-overlapping Y-tracks.
  - `bus-autorouter`: verifies `Pin Net (Locked)` terminals are never mutated, cross-side nets auto-close the required `center_bridge`, diff-pair/OTA gates only ever receive rows `1–3`, and zero `VAPWR_VGND_SHORT` errors are ever introduced.
- **Playwright E2E Additions (`tests/e2e/studio.spec.ts`):**
  - Assert Swimlanes and Canvas render non-empty `<path data-wire-net="...">` orthogonal wires for the Mini-555 preset (`1A`, `2AB`, `3AB`, `6AB`, `4B`).
  - Assert inline wire dropdowns are attached directly to pin stubs with **no** duplicate `[1A ▾] [1A]` sibling pills.
  - Assert clicking `Auto-Route` inside `BusPopover` assigns a legal, DRC-clean bus while leaving `Pin Net (Locked)` terminals untouched.
  - Assert zero console errors (including zero `/favicon.ico` 404s) and zero bounding-box collisions among Crossbar SVG `<text>` header elements.

---

## 16. Batch 2 — Interactive Websimulation: `Kennkurven` & `Signalgeneratoren` (In-Depth Plan & Brief for Helium)

> **Critical-Path Target:** `MINI-MOSBIUS CMOS5L` — Websimulation (*Kennkurven* + *Signalgeneratoren*)
> **Status:** `PLAN REVIEWED & LOCKED FOR HELIUM IMPLEMENTATION` (Batch 1 completed in `f240089`)
> **Non-Regression Rule:** Zero breaking changes to the 192-bit RTL map, golden 48-char hex vectors (`4f0000007020000004000000000000000120080800844034`), `minimosbius-config-0.5.schema.json` required fields, URL `#<hex48>` anchor sync, or the offline `file://` single-file `dist/index.html` invariant.

---

### 16.1 Key Architectural Decision: Native TypeScript EKV/MNA Engine + `.spice` Deck Exporter (Why Not WASM `ngspice`)

An in-depth audit of `vite.config.ts` (`vite-plugin-singlefile`) and `tests/e2e/studio.spec.ts` (`Offline single-file dist/index.html loads with zero network requests` via `file://`) uncovered **three hard deployment blockers** with third-party WebAssembly `ngspice` packages (such as `eecircuit-engine`):
1. **Single-File Bundle Bloat:** Base64-inlining a `4–6 MB` Emscripten `.wasm` binary bloats `dist/index.html` from `447 KB` (`127 KB` gzip) to `> 6.5 MB`, breaking the `< 200 KB` gzipped single-file target (§13).
2. **`file://` Origin & GitHub Pages Restrictions:** `file://` origins in Chromium block `fetch()` of relative WASM assets and relative `new Worker(...)` URLs (`SecurityError` / CORS), and neither `file://` nor GitHub Pages provides `Cross-Origin-Opener-Policy` / `SharedArrayBuffer`.
3. **Tiny Bounded Matrix Size on `tt_um_tnt_mosbius`:** Even with every singleton silicon block, all `12` bus segments, `6` analog pads, internal bias/tail nodes, and off-chip passives active simultaneously, the Modified Nodal Analysis (MNA) system has **at most $N \le 36$ unknowns**!

**Chosen Architecture for Helium:**
1. **Self-Contained TypeScript All-Region EKV v2.6 MNA Solver (`src/core/sim/`):**
   - Zero external runtime npm dependencies; adds `< 30 KB` raw (`< 10 KB` gzip) to `dist/index.html`.
   - Runs 100% identically in Vitest (Node), GitHub Pages (`https://`), and offline `file://` bundles.
   - Solves a `101`-point DC sweep in `< 5 ms` and a `1500`-step adaptive transient waveform in `< 20 ms` directly in `Float64Array` memory (no Web Worker required, while guarding with a `250 ms` wall-clock abort budget).
2. **Standard SPICE Netlist Exporter (`src/core/sim/spice-exporter.ts`):**
   - Generates a human-readable, `ngspice` / `Xyce` / `xschem`-compatible `.spice` (`.cir`) deck reflecting the exact active switch resistances, device $W/L$ & `m=` multipliers, bench Signal Generators, and `.dc` / `.tran` cards for external PDK cross-verification (`CMOS5L`, `SKY130`, `GF180mcu`).

---

### 16.2 Five Silicon-Truth Traps Identified in Review (Helium Must Follow)

| # | Trap / Pitfall | Why Naive Implementations Fail | Mandatory Design in Batch 2 |
| :---: | :--- | :--- | :--- |
| **T1** | **`ua[0]` (`IBIAS`) Polarity & Master Bias Topology** | Wiring `ua[0]` directly as a voltage node to PMOS current-source gates (`mirp_*`, `pmos_dp.tail`) inverts or shuts off PMOS mirrors when `ua[0]` is biased at $+0.75\,\text{V}$, and pulling `I_BIAS` *out* of `ua[0]` drives `ua[0]` negative! | Model the real on-chip bias master (§16.4.2): diode-connected NMOS $M_{\text{ref,N}}$ ($1\times, W=10\,\mu\text{m}, L=1\,\mu\text{m}$, drain=gate=`nmos_global_bias`=`ua[0]`, source=`VGND`) + internal $1:1$ NMOS transfer FET feeding diode-connected PMOS $M_{\text{ref,P}}$ ($1\times, W=30\,\mu\text{m}, L=1\,\mu\text{m}$, drain=gate=`pmos_global_bias`, source=`VAPWR`). External `I_BIAS` on `ua[0]` **injects current into `ua[0]` toward `VGND`** (or via $R_{\text{bias}}$ to `VAPWR`). |
| **T2** | **4-Terminal Bulk Effect ($V_{SB} \neq 0$) & Source-Drain Symmetry** | 3-terminal $V_{GS}$-only Level-1 FET models fail on `Lab 1: NMOS I-V & Body Effect`, Source Followers, Cascodes, Diff Pairs, and bidirectional `tt_transmission_gate` switches (where $V_D$ and $V_S$ swap!). | Every MOSFET must be stamped as a **4-terminal bulk-referenced EKV v2.6 device** ($D, G, S, B$) with **NMOS bulk fixed to `VGND` ($0\,\text{V}$)** and **PMOS bulk fixed to `VAPWR` ($V_{\text{DD}}$)**, inherently symmetric in $V_S \leftrightarrow V_D$ ($I_D = I_F - I_R$) and smooth ($C^\infty$) across subthreshold, moderate, and strong inversion. |
| **T3** | **Crossbar Transmission-Gate $R_{\text{on}}$ & Parasitic Capacitances** | Ideal $0\,\Omega$ switch collapsing creates singular voltage-source loops, hides multi-hop $R_{\text{on}}$ drop, and produces zero-delay algebraic loops that prevent Ring Oscillators (`ex20_ring_vco`) from oscillating. | Stamp every closed crossbar switch (`170` switches) as a finite conductance $G_{\text{sw}} = 1 / R_{\text{on,sw}}$ (with PDK-specific $R_{\text{on,sw}}$), include intrinsic MOSFET capacitances ($C_{gs}, C_{gd}, C_{gb}, C_{sb}, C_{db}$) + realistic bus/pad parasitics ($C_{\text{bus}} = 0.15\,\text{pF}$, $C_{\text{pad}} = 1.5\,\text{pF}$), and add $G_{\min} = 10^{-12}\,\text{S}$ to `VGND` on every non-datum node. |
| **T4** | **Mini-555 Relaxation Oscillator Hysteresis Physics** | With the golden Mini-555 bitstream (`4f00...4034`), `left.gate = 1A (IN+)`, `right.gate = 3AB (IN-)`, `right.drain = 2AB (out+)`, inverter `2A -> 6AB`, discharge `nmos_right` (`gate=6B, drain=4B/ua[5]`). Tying `ua[5]` to `IN+` (`ua[1]`) against a *static* DC threshold on `IN-` (`ua[2]`) has positive DC latch polarity or zero hysteresis, settling to a static DC point instead of oscillating! | **Never mutate `createMini555Preset()`'s golden hex.** Instead, provide two verified Simulation Bench presets for Mini-555 (§16.5.3): **(a) Hysteretic Astable Oscillator Bench** (timing $R_{\text{ext}}=100\,\text{k}\Omega, C_{\text{ext}}=10\,\text{nF}$ + `ua[5]` discharge on inverting pad `ua[2]`, and 3-resistor Schmitt feedback $R_1, R_2, R_H$ from `VAPWR`/`VGND`/`ua[4]` (`2AB`) on non-inverting pad `ua[1]`, producing continuous astable oscillation on the exact golden hex!), and **(b) Comparator + Open-Drain Ramp Test Bench** (triangle ramp on `ua[1]`, DC threshold on `ua[2]`, pull-up load on `ua[5]`). |
| **T5** | **JSON Schema & URL Hash Non-Regression** | Adding new top-level keys to `MiniMosbiusConfig` fails `minimosbius-config-0.5.schema.json` (`additionalProperties: false` at root), breaking `tests/unit/core.test.ts` and `samples-50.ts`. | Keep `MiniMosbiusConfig` root keys untouched! Extend `ViewMode` to `'swimlanes' \| 'crossbar' \| 'simulation'` (`studio_ui` allows arbitrary object properties in the schema) and hold live `SimBenchConfig` + `SimResult` in a dedicated reactive slice on `StudioStore` (optionally mirrored under `studio_ui.sim_bench` if non-intrusive, without affecting 48-char hex URL hashes). |

---

### 16.3 Proposed Module Layout (`src/core/sim/` & `src/components/views/`)

```text
src/
├── core/
│   ├── sim/
│   │   ├── types.ts              # SimProcessDeckId, PadStimulus, OffchipLink, DcSweepSpec, TranSpec, SimTrace, SimResult
│   │   ├── models.ts             # Calibrated CMOS5L (5.0V), SKY130 (3.3V), GF180mcu (5.0V) decks + 4-terminal EKV v2.6 MOSFET evaluator
│   │   ├── circuit-builder.ts    # Compiles MiniMosbiusConfig + SimBenchConfig -> compact MNA StampGraph (active devices, switches, bias master, pads)
│   │   ├── mna-solver.ts         # Float64 LU solver, damped Newton-Raphson + Gmin/source stepping, DC sweep (1D & 2D family), adaptive Trap/BE transient
│   │   ├── presets-bench.ts      # autoConfigureSimBench(config, templateId) -> ready-to-run Signalgeneratoren & Kennkurven setups for all templates/labs
│   │   └── spice-exporter.ts     # Exports standard ngspice/Xyce .spice deck & .csv waveform tables
├── components/
│   └── views/
│       ├── SimulationView.tsx    # View 3: Signalgeneratoren bench + Sweep/Scope controls + KPI readout bar + DRC safety banner
│       └── SimPlotSvg.tsx        # Zero-dependency declarative SVG dual-axis chart (Kennkurven families, transient scope, C1/C2 delta cursors)
└── tests/
    └── unit/
        └── sim.test.ts           # Physics, mirror ratio, VTC, Kennlinienschar, 5T-OTA follower, ring/relaxation oscillator, and SPICE export tests
```

---

### 16.4 Analog Simulation Engine Specification

#### 16.4.1 Three Selectable Process Model Decks (`src/core/sim/models.ts`)

Support three calibrated compact analog decks (`SimProcessDeckId = 'cmos5l_5v0' | 'sky130_3v3' | 'gf180mcu_5v0'`):

| Parameter | `cmos5l_5v0` (CMOS5L · 5.0 V) | `sky130_3v3` (SKY130 · 3.3 V) | `gf180mcu_5v0` (GF180mcu · 5.0 V) | Units / Role |
| :--- | :---: | :---: | :---: | :--- |
| **`vdd`** (`VAPWR`) | `5.0` | `3.3` | `5.0` | Supply rail voltage ($\text{V}$) |
| **`vtoN` / `vtoP`** | `+0.72` / `-0.78` | `+0.68` / `-0.75` | `+0.70` / `-0.76` | Zero-bias threshold voltage ($\text{V}$) |
| **`kpN` / `kpP`** | `145e-6` / `48e-6` | `170e-6` / `56e-6` | `155e-6` / `52e-6` | Transconductance $\mu C_{ox}$ ($\text{A/V}^2$) — note $3:1$ PMOS/NMOS $W$ ratio on die (`30 µm` vs `10 µm`) yields matched $\beta_p \approx \beta_n$! |
| **`n0N` / `n0P`** | `1.32` / `1.36` | `1.35` / `1.38` | `1.33` / `1.36` | Subthreshold slope factor $n$ ($U_T = 25.85\,\text{mV}$ at $300\,\text{K}$) |
| **`gammaN` / `gammaP`** | `0.45` / `0.48` | `0.40` / `0.42` | `0.44` / `0.46` | Body-effect parameter $\gamma$ ($\text{V}^{1/2}$), $2\phi_F = 0.70\,\text{V}$ |
| **`lambdaN` / `lambdaP`** (`@ L=0.5µm`) | `0.045` / `0.055` | `0.060` / `0.075` | `0.048` / `0.058` | Channel-length modulation ($\text{V}^{-1}$), scaled by $0.5\,\mu\text{m} / L_{\mu\text{m}}$ (so $L=1\,\mu\text{m}$ mirrors have $2\times$ higher $r_o$!) |
| **`cox`** | `4.6e-3` | `6.9e-3` | `4.4e-3` | Gate oxide capacitance ($\text{F/m}^2$) for $C_{gs}, C_{gd}, C_{gb}$ |
| **`rOnSwitch`** | `180` | `220` | `160` | Closed transmission-gate switch resistance ($\Omega$) |

- **Default Sync Rule:** Switching the header `PDK Target` to `sky130` selects `sky130_3v3`; switching to `gf180mcu` selects `gf180mcu_5v0`; users can explicitly select **`CMOS5L (5.0V)`** (or override any deck) in the Simulation toolbar without invalidating the YAML `pdk_target` enum.

#### 16.4.2 Continuous All-Region 4-Terminal EKV v2.6 Stamp (`models.ts`)

For an NMOS with terminal voltages $(V_D, V_G, V_S, V_B)$ (for PMOS, negate all voltages relative to $V_B = V_{\text{APWR}}$ and negate terminal currents):
1. **Effective geometry & specific current:**
   $$W_{\text{eff}} = W_{\text{unit}} \cdot \text{mult}, \qquad \beta = K_P \frac{W_{\text{eff}}}{L}, \qquad I_S = 2\,n\,\beta\,U_T^2$$
2. **Pinch-off voltage (including body effect):**
   $$V_{GB} = V_G - V_B, \qquad V_P = \frac{V_{GB} - V_{T0}}{n} - \frac{\gamma}{n}\left(\sqrt{\max(0.1,\, 2\phi_F + V_{SB,\text{eff}})} - \sqrt{2\phi_F}\right)$$
   (Or full bulk-referenced EKV pinch-off $V_P(V_{GB})$ so $I_F$ depends purely on $(V_P - V_{SB})$ and $I_R$ depends purely on $(V_P - V_{DB})$, preserving exact $S \leftrightarrow D$ symmetry!).
3. **Smooth $C^\infty$ inversion function (numerically overflow-safe):**
   $$\mathcal{F}(u) = \left[\ln\left(1 + e^{u/2}\right)\right]^2 = \begin{cases} \left(u/2 + \ln(1 + e^{-u/2})\right)^2 & u > 0 \\ \left[\ln(1 + e^{u/2})\right]^2 & u \le 0 \end{cases}$$
   $$i_f = \mathcal{F}\!\left(\frac{V_P - V_{SB}}{U_T}\right), \qquad i_r = \mathcal{F}\!\left(\frac{V_P - V_{DB}}{U_T}\right)$$
4. **Channel current & smooth effective $V_{DS}$ channel-length modulation:**
   $$V_{DS} = V_D - V_S, \qquad V_{DS,\text{mag}} = \sqrt{V_{DS}^2 + 10^{-6}}, \qquad I_D = I_S\,(i_f - i_r)\,\left(1 + \lambda_{\text{eff}}\,V_{DS,\text{mag}}\right)$$
5. **Exact Analytical Jacobian ($g_m, g_{ds}, g_{mb}$):**
   Compute exact analytical partial derivatives $\frac{\partial I_D}{\partial V_G}, \frac{\partial I_D}{\partial V_D}, \frac{\partial I_D}{\partial V_S}, \frac{\partial I_D}{\partial V_B}$ (verified against finite differences to `< 1e-7` in unit tests!) and stamp the companion linearized Norton current source + $4 \times 4$ conductance matrix into MNA at every Newton-Raphson step.
6. **Intrinsic & Parasitic Capacitances (for Transient MNA):**
   - Total gate oxide cap $C_{ox,\text{tot}} = C_{ox} W_{\text{eff}} L$:
     $$C_{gs} = \frac{2}{3} C_{ox,\text{tot}} \frac{i_f}{i_f + 1} + C_{\text{ov}} W_{\text{eff}}, \qquad C_{gd} = \frac{2}{3} C_{ox,\text{tot}} \frac{i_r}{i_r + 1} + C_{\text{ov}} W_{\text{eff}}$$
   - Junction caps $C_{sb0}, C_{db0} \propto W_{\text{eff}}$, plus `0.15 pF` per active bus segment (`bus:1A..6B`) and `1.5 pF` per connected package pad (`ua[0..5]`).

#### 16.4.3 Physical Silicon Device Table (`circuit-builder.ts`)

| Silicon Block | Internal FETs Stamped | Unit $W / L$ (§3.3 `xschem`) | Active Multiplier | Internal Nodes & Hardwired Ties |
| :--- | :--- | :---: | :---: | :--- |
| **On-Chip Bias Master** | $M_{\text{ref,N}}$ (diode), $M_{\text{xfer,N}}$, $M_{\text{ref,P}}$ (diode) | N: `10µm / 1.0µm`<br/>P: `30µm / 1.0µm` | Fixed `1×` | `ua[0]` = `nmos_global_bias`; internal node `pmos_global_bias` |
| **`ota_5t`** | `M_inL`, `M_inR` (NMOS)<br/>`M_loadL`, `M_loadR` (PMOS)<br/>`M_tail` (NMOS) | In: `10µm / 0.5µm`<br/>Load: `30µm / 0.5µm`<br/>Tail: `10µm / 1.0µm` | In/Load: `4×`<br/>Tail: `2,4,6,8×` | Shared load gate `ota_mirror_gate`; common source `ota_tail`; `left_diode_tie` (`ctrl[190]`) & `right_diode_tie` (`ctrl[191]`) via $R_{\text{on,sw}}$ |
| **`pmos_dp` / `nmos_dp`** | `M_inL`, `M_inR` + `M_tail` | P-In: `30µm / 0.5µm`<br/>N-In: `10µm / 0.5µm`<br/>Tail: `30` or `10µm / 1.0µm` | In: `4×`<br/>Tail: `2,4,6,8×` | Common source `dp_itail`; `rail_bypass` (`ctrl[171]`/`175`) ties `dp_itail` to `VAPWR`/`VGND` via $R_{\text{on,sw}}$ |
| **`pmos_left/right`** | `1×` PMOS each | `30µm / 0.5µm` | `1,2,3,4×` | `vdd_tie` (`ctrl[158]`/`159`) ties `S` to `VAPWR` via $R_{\text{on,sw}}$ |
| **`nmos_left/right`** | `1×` NMOS each | `10µm / 0.5µm` | `1,2,3,4×` | `gnd_tie` (`ctrl[187]`/`186`) ties `S` to `VGND` via $R_{\text{on,sw}}$ |
| **`mirp_a/b`, `mirn_a/b`** | `1×` PMOS or NMOS each | P: `30µm / 1.0µm`<br/>N: `10µm / 1.0µm` | `1,2,3,4×` | Source at `VAPWR`/`VGND`; gate on `pmos_global_bias` / `nmos_global_bias` |

#### 16.4.4 Numerical MNA Solver Guarantees (`mna-solver.ts`)

1. **Voltage-Source Stamp & Pad Current Readout:**
   - Independent voltage sources (`VAPWR`, `SMU-V` / waveform generators with $R_s = 0$, or Norton equivalent when $R_s \ge 1\,\Omega$) expose exact branch current $I(\text{ua}[k])$ (positive = current flowing **into** the chip pin, matching standard semiconductor bench SMU convention: NMOS drain sinks $+I_D > 0$!).
2. **Convergence Safeguards:**
   - Per-iteration MOSFET terminal voltage step limiting (`limitMosStep`: clamp $|\Delta V_{GS}|, |\Delta V_{DS}| \le 0.25\,\text{V}$).
   - Fallback ladder on difficult bias points: Direct NR (`60` iters) $\to$ **Gmin Stepping** ($10^{-6} \to 10^{-12}\,\text{S}$, `5` log steps) $\to$ **Source Stepping** ($\alpha = 0.1 \to 1.0$, `10` steps).
   - Convergence tolerance: $\|\Delta V\|_\infty < 10^{-6}\,\text{V}$ and $\|\Delta I\|_\infty < 10^{-10}\,\text{A}$.
3. **Transient Integration:**
   - Step `0`: DC operating point (or `.ic` initial capacitor voltages, e.g. $V_{C,\text{init}} = 0\,\text{V}$ so RC oscillators start charging cleanly from $t = 0$!).
   - Step `1`: Backward Euler (damps initial discontinuity); Steps `2..K`: Trapezoidal rule with adaptive $\Delta t$ (shrink $\times 0.5$ if NR $> 18$ iterations or $|\Delta V_{\text{node}}| > 0.35\,\text{V}$; grow $\times 1.5$ if NR $\le 5$ iterations).

---

### 16.5 `Signalgeneratoren` & `Kennkurven` Feature Specification

#### 16.5.1 Signalgeneratoren (Per-Pad Bench Instruments on `ua[0..5]`)

- **`ua[0]` (`IBIAS` Reference Bias Unit):**
  - `Current Inject (I_BIAS → ua[0])`: `0.1 µA .. 250 µA` (default **`10 µA`**)
  - `Bias Resistor to VAPWR (R_bias)`: `10 kΩ .. 2 MΩ` (default **`220 kΩ`**)
  - `Direct Voltage (V_BIAS)`: `0.0 V .. VAPWR`
- **`ua[1..5]` (`1A`, `3A`, `5A`, `2B`, `4B` Multi-Mode Pad Channels):**
  - **`Hi-Z / Probe`:** Measures $V(\text{ua}[k])$, with optional passive load (`Open`, `R_load → VGND`, `R_load → VAPWR`, `C_load → VGND`, `R || C`).
  - **`DC Voltage (SMU-V)`:** Constant $V_{\text{DC}}$ (`0 .. VAPWR`), series resistance $R_s$ (default `1 Ω`), live current ammeter $I(\text{ua}[k])$.
  - **`DC Current (SMU-I)`:** Constant current source/sink (`-500 µA .. +500 µA`).
  - **`Sine`:** $V_{\text{offset}}$, $V_{\text{amp}}$, frequency $f$ (`10 Hz .. 5 MHz`), phase $\phi$, $R_s$.
  - **`Square / Clock`:** $V_{\text{low}}$, $V_{\text{high}}$, frequency $f$, duty cycle (`5% .. 95%`), rise/fall time $t_r$.
  - **`Triangle / Ramp`:** $V_{\text{low}}$, $V_{\text{high}}$, frequency $f$, symmetry (`0%..100%` — `100%` = sawtooth ramp).
  - **`Pulse / Step`:** $V_1 \to V_2$, delay $t_d$, rise time $t_r$, pulse width $t_w$.
- **Virtual Off-Chip Breadboard Passives (`OffchipLink[]`):**
  - Editable list of external passives (`R`, `C`, or `Wire`) connected between any pair of `{VAPWR, VGND, ua[1], ua[2], ua[3], ua[4], ua[5]}` (auto-hydrated from `config.offchip_breadboard.components`, with `+ Add R / C / Jumper` and initial capacitor voltage $V_{C0}$).

#### 16.5.2 Kennkurven (DC Sweep & Family-of-Curves Analyzer)

- **Primary X-Axis Sweep (`SweepSource`):**
  - Sweep any pad voltage `V(ua[1..5])`, pad current `I(ua[1..5])`, bias `I_BIAS (ua[0])`, or **Differential Input `V_id`** (sweeps `ua[p] = V_cm + V_id/2` and `ua[n] = V_cm - V_id/2` symmetrically around $V_{\text{CM}}$!).
  - Configurable `Start`, `Stop`, `Points` (`21 .. 251`, default `101`), and optional **`Bidirectional (Hysteresis ⇄)`** toggle (sweeps `Start → Stop` dashed/solid + `Stop → Start` to visualize Schmitt hysteresis loops!).
- **Secondary Parameter Step (*Kennlinienschar* — Family of Curves):**
  - Optional stepped parameter (`Off` or `2..6` steps) over a second pad's `V_DC` / `I_DC`, `I_BIAS (ua[0])`, or active device `mult` — renders a labeled family of curves (e.g. $I_D(V_{DS})$ for $V_{GS} = 1.0, 1.5, 2.0, 2.5, 3.0\,\text{V}$, or $I_D(V_{GS})$ for $V_{SB} = 0, 0.5, 1.0, 1.5\,\text{V}$!).
- **Derived Small-Signal Overlay Traces:**
  - 1-click checkboxes for **Derivative / Gain (`dY/dX` = $A_v$, $g_m$, or $g_{ds}$)** and **Supply Current $I(\text{VAPWR})$** plotted on the secondary right Y-axis.

#### 16.5.3 Smart Auto-Bench Presets (`src/core/sim/presets-bench.ts`)

Opening the `Simulation` tab (or clicking **`Auto-Setup Bench from Circuit`**) inspects active devices/nets (and selected template ID) so **every preset renders a textbook curve immediately**:
1. **Single Standalone FET (`lab1_nmos_iv` or single placed FET):** *Kennkurven* — $I_D(V_{DS})$ family across 4 stepped $V_{GS}$ values (plus 1-click pill for $I_D(V_{GS})$ & $g_m$).
2. **CMOS Inverters & Single-Stage Amplifiers (`cmos_inverter`, `tt_inv_*`, `lab5b_cs_active`, `tt_sf_*`, `tt_cascode_*`):** *Kennkurven* — VTC $V_{\text{out}}(V_{\text{in}})$ + gain $A_v$ + $I_{\text{DD}}$ (plus 1-click pill for *Transient* `10 kHz` Sine/Square response).
3. **Current Mirrors (`tt_*_mirror_*`, `lab2_nmos_mirror`, `pmos_mirror_1_4`):** *Kennkurven* — $I_{\text{out}}(V_{\text{out}})$ output compliance & $I_{\text{out}}(I_{\text{ref}})$ transfer ratio.
4. **Diff-Pairs & OTAs (`ota_5t`, `pmos_dp`, `nmos_dp`, `lab3`, `lab4`, `lab5a`, `lab6`, `ex9_11_gm_c`):** Differential DC sweep around $V_{\text{CM}} = V_{\text{DD}}/2$ (or transient `1 kHz` sine follower for unity-gain `ex9_11_gm_c`).
5. **Oscillators (`mini555`, `ex20_ring_vco`):** *Transient Oscilloscope* — for `mini555`, defaults to the **Hysteretic Astable Relaxation Bench** ($R_{\text{ext}}=100\,\text{k}\Omega, C_{\text{ext}}=10\,\text{nF}, V_{C0}=0\,\text{V}$ + `ua[5]` discharge on `ua[2]`, Schmitt divider $R_1=100\,\text{k}\Omega, R_2=100\,\text{k}\Omega, R_H=220\,\text{k}\Omega$ from `VAPWR`/`VGND`/`ua[4]` on `ua[1]`, `I_BIAS = 20 µA`, `T_stop = 4 ms`) with a 1-click switcher to **Comparator Ramp Test Bench**.

---

### 16.6 UI/UX Integration Specification (`AppShell.tsx`, `SimulationView.tsx`, `SimPlotSvg.tsx`)

1. **Workspace View Tabs (`AppShell.tsx`):**
   - Extend `Workspace Views` tablist to: **`Swimlanes`** | **`Crossbar`** | **`Simulation`**.
   - When `activeView === 'simulation'`, render contextual toolbar controls:
     - Mode segmented toggle: **`Kennkurven (DC)`** | **`Oscilloscope (Tran)`**
     - Process Deck selector (`aria-label="Simulation Process Deck"`): **`CMOS5L (5.0V)`** | **`SKY130 (3.3V)`** | **`GF180mcu (5.0V)`**
     - Bench Preset selector (`aria-label="Simulation Bench Preset"`): quick presets matching §16.5.3
     - **`▶ Run`** button + **`Auto`** live-recompute toggle (`120 ms` debounce) + **`Export .spice`** / **`Export .csv`**.
2. **Simulation Workspace (`SimulationView.tsx`):**
   - **DRC Crowbar Guard:** If `state.drc.hasHardBlock` is true, render a prominent red `DRC Hard-Block` card explaining the short/violation with a button to switch to the DRC Inspector; if soft warnings exist (`OTA_LOAD_FLOATING`), render a non-blocking amber notice strip above the plot.
   - **Left Column (`320 px`, scrollable) — `Signalgeneratoren & Breadboard`:**
     - `ua[0] · Pin K/A (IBIAS)` card + cards for `ua[1..5]` (highlighting connected buses in their `busColors.ts` hue and dimming unconnected pads under a collapsible `"Unconnected Pads"` section so the UI stays clean and uncluttered!).
     - `Off-Chip Breadboard Passives` card (`R_ext`, `C_ext`, jumpers, initial $V_{C0}$).
     - `Sweep / Timebase Settings` card (Primary sweep, Secondary family step, or Transient `T_stop`).
   - **Main Panel — `SimPlotSvg.tsx` & KPI Strip:**
     - Crisp responsive inline `<svg data-testid="sim-plot-svg">` (`viewBox="0 0 820 430"`) with gridlines, SI-prefixed axis ticks (`nA`, `µA`, `mA`, `mV`, `V`, `µs`, `ms`), left Voltage axis & optional right Current/Gain axis, legend with toggleable probe pills, and interactive hover/click **C1 / C2 Delta Cursors** (`X1, Y1`, `X2, Y2`, `ΔX`, `ΔY`, `1/ΔX` frequency or `ΔY/ΔX` slope).
     - Automated **KPI Readout Bar** (`data-testid="sim-kpi-bar"`):
       - *Kennkurven mode:* `V_M` (switching threshold), `Peak |Gain|`, `I_DD (max)`, `Solve time (ms)`.
       - *Transient mode:* `Freq (Hz/kHz)`, `V_pp`, `Duty (%)`, `DC Mean`, `Solve time (ms)`.

---

### 16.7 Acceptance Criteria & Verification Suite Required from Helium

1. **Unit & Physics Tests (`tests/unit/sim.test.ts` — minimum 10 tests):**
   - **EKV v2.6 continuity & derivatives:** Numerical finite-difference check of analytical $(g_m, g_{ds}, g_{mb})$ across subthreshold ($V_{GS} = 0.3\,\text{V}$), moderate ($0.7\,\text{V}$), and strong inversion ($2.5\,\text{V}$), plus $S \leftrightarrow D$ reversal symmetry and $V_{SB} > 0$ body-effect threshold shift.
   - **Process decks (`cmos5l_5v0`, `sky130_3v3`, `gf180mcu_5v0`):** Validated supply rails (`5.0 V` vs `3.3 V`) and expected current scaling with `mult` (`1×..4×` and `2×..8×`).
   - **`ua[0]` (`IBIAS`) mirror accuracy:** Injecting `10 µA` into `ua[0]` yields expected mirrored currents (`1×..4×` within finite-$r_o$ tolerance) on both `mirn_a` (NMOS sink) and `mirp_a` (PMOS source!).
   - **CMOS Inverter VTC (`createCmosInverterPreset`):** $V_{\text{out}}(0) > 0.98\,V_{\text{DD}}$, $V_{\text{out}}(V_{\text{DD}}) < 0.02\,V_{\text{DD}}$, steep transition near $V_{\text{DD}}/2$ with peak $|A_v| > 8$.
   - **Lab 1 Kennlinienschar (`lab1_nmos_iv`):** Family of 4 $I_D(V_{DS})$ curves across stepped $V_{GS}$ shows clear triode-to-saturation knee and strictly monotonic $I_D$ increase with $V_{GS}$.
   - **5T-OTA Unity-Gain Follower (`ex9_11_gm_c`):** Transient `1 kHz` sine input (`1.65 V ± 0.4 V` on `sky130_3v3`) tracked at `ua[4]` within `< 60 mV` error.
   - **Oscillator Transient Verification:** Both `ex20_ring_vco` and the Mini-555 Hysteretic Relaxation Bench produce sustained multi-cycle oscillations ($\ge 3$ periods, $V_{\text{pp}} > 1.0\,\text{V}$) in `< 100 ms` solve time, while `createMini555Preset()`'s golden 48-char hex remains `4f0000007020000004000000000000000120080800844034`.
   - **DRC Safety & Floating-Node Resilience:** Crowbar short (`VAPWR_VGND_SHORT`) returns `blockedByDrc: true` without running NR; floating-gate warning demo (`createMini555WarningDemoPreset`) converges with zero `NaN` values.
   - **`.spice` & `.csv` Exporters:** Valid SPICE deck output containing active `M*` devices, `R_sw*` transmission gates, sources, and `.dc`/`.tran` cards.
2. **Playwright E2E Additions (`tests/e2e/studio.spec.ts`):**
   - Switch to `Simulation` tab on Mini-555 & CMOS Inverter templates, verify `<svg data-testid="sim-plot-svg">` renders non-empty `<path data-sim-trace="...">` curves, switch Process Deck to `CMOS5L (5.0V)` (verifying `5.0V` sweep range), toggle between `Kennkurven (DC)` and `Oscilloscope (Tran)`, edit a Signal Generator parameter, and confirm `Offline single-file dist/index.html loads with zero network requests` still passes with `0` console/page errors and `dist/index.html < 550 KB`.

---

## 17. Signed-Off Template Audit Remediation Plan — Implementation Brief for Gemini Hydrogen

> **Audit Scope:** All **41** entries in the `Load Template` dropdown (`1` Blank + `4` Core & Utility + `21` TT06 Silicon Labs & Circuit Cookbook + `15` Two-Transistor Building Blocks), audited via automated Playwright full-DOM geometry + visual screenshot inspection at `1440 × 860`.
> **Review Status:** **`REVIEWED, CORRECTED (C1–C6) & SIGNED OFF FOR GEMINI HYDROGEN IMPLEMENTATION`**
> **Strict Non-Regression Invariants:**
> - **NEVER** modify `createMini555Preset()` (`4f0000007020000004000000000000000120080800844034`), `createCmosInverterPreset()`, `createMini555WarningDemoPreset()`, `BITSTREAM_EXAMPLES` (`src/hardware/bitstream-examples.ts`), `HARDWARE_MAP` (`170` switches + `22` sizing bits = `192` bits), or `minimosbius-config-0.5.schema.json`.
> - Offline single-file bundle `dist/index.html` must continue loading over `file://` with zero network requests and `< 550 KB` total size.

---

### 17.1 Six Critical Review Corrections Applied Before Sign-Off (C1–C6)

During technical review of the initial draft plan against all 41 screenshots and the codebase, six omissions/root-cause refinements were identified and folded into this signed-off specification:

1. **C1 — Missing `.source` Terminals & `cfg_bus_pwr` Rail Drops Affect 12/41 Templates (Not Just 2):**
   - **Standalone FET `.source`:** Missing in `05_hex_lab1_nmos_iv` (`5A`), `11_hex_nmos_source_follower` (`3AB`), `12_hex_nmos_cascode` (`3B`), `23_hex_ex15_superdiode` (`2B`), `24_hex_ex16_sample_hold` (`3A`), `25_hex_ex17_vi_converter` (`2B`), `33_tt_sf_nmos` (`3AB`), `34_tt_sf_pmos` (`3AB`), `39_tt_transmission_gate` (`5A`), `40_tt_cascode_nmos` (`3B`), and `41_tt_cascode_pmos` (`3B`).
   - **Stacked Active-Load NMOS `.source`:** Missing in `10_hex_ex4_common_gate`, where `mirp_a` + `nmos_left` collapse into `Active Load (mirp_a / nmos_left)` and `nmos_left.source = ['5A']` (`gnd_tie = false`) left `ua[3]` (`5A`) completely disconnected!
   - **Bus Power Ties (`cfg_bus_pwr`):** In `11_hex_nmos_source_follower` (`4A_VAPWR`), `23_hex_ex15_superdiode` (`1B_VAPWR`), `33_tt_sf_nmos` (`4A_VAPWR`), and `34_tt_sf_pmos` (`VGND` tie), power-tied drain pills floated with no visual rail wire to `VAPWR` (`y = 56`) or `VGND` (`y = 432`).
   - **PMOS Top-Edge `.source` Pill vs. Card Title:** In `SwimlanesView.tsx:1935`, standalone PMOS titles sit at `y = boxTop + 15` (`131`), which overlaps a top-edge `.source` pill (`boxTop + 16.5 = 132.5`). Whenever a standalone PMOS renders a top-edge `.source` pill, its title `y` must shift to `cy - 31` (`143`) with a white `<rect>` background mask (matching NMOS).
2. **C2 — `presets.ts` Open Question Resolved (`tt_transmission_gate` & `tt_sf_pmos` Approved for Fix):**
   - Verified against `tests/unit/presets.test.ts` and `tests/e2e/samples-50.ts`: neither file pins hex strings for `TWO_TRANSISTOR_PRESETS`, and `samples-50.ts` does not reference `createTwoTransistorPreset` at all.
   - Both presets are signed off for DRC cleanup (§17.5), and `presets.test.ts` will additionally assert `expect(drc.warningCount).toBe(0)` across all 15 `TWO_TRANSISTOR_PRESETS`.
3. **C3 — Exact Right-Edge SVG Overflow Mechanism on `18_hex_ex14_diff_pga` (`svgW` Right Gutter + `RouteBounds`):**
   - On `ex14_diff_pga`, the last column is `NMOS Diff Pair` (`boxRight = x0 + 218`, no `offchip_out` column), with `svgW = totalCols * 232 + 24`. Both `4B` (`right.drain`) and `2B` (`right.gate`) exit right to `lx = x0 + 241`, leaving `-3 px` to `svgW` before `separateParallelSegments` even runs—and `separateParallelSegments` then shifts `2B` by `+12 px` (`origX + step * SEP_STEP`) outside the SVG viewBox!
   - Fix requires **both** increasing right SVG margin to `svgW = Math.max(940, totalCols * COL_W + 48)` in `SwimlanesView.tsx:331` **and** enforcing `RouteBounds` (`minX`, `maxX`, `minY`, `maxY`) inside `wire-router.ts`.
4. **C4 — `tt_transmission_gate` Decomposition Out of `cmos_inverter`:**
   - In `auto-order.ts:89-97`, `plUsed`/`nlUsed` must include `pl.source.length > 0` / `nl.source.length > 0`, and `cmos_inverter` grouping must require `pl.source.length === 0 && nl.source.length === 0`. When either FET uses a bus-routed `.source`, `pmos_left` and `nmos_left` render as two clean standalone FET columns (requiring zero bespoke composite card geometry).
5. **C5 — Exact `BoxObstacle` Horizontal Span (`x1`, `x2`) & `ibiasTargets.colIndex`:**
   - Fixes self-blocking `IBIAS` detours in `08_hex_lab5b_cs_active` and `10_hex_ex4_common_gate` where `oLeft = x0 + 14` falsely overlapped `ibiasOnly.x = x0 + 26`.
6. **C6 — Verified `48 px` Left-of-Capacitor Clearance for `C_ext` & Left-Aligned `cmos_inverter` Sub-Headers:**
   - In `offchip_rc`, moving `C_ext` / `(10nF)` to `x = x0 + 60` (`text-anchor="end"`) leaves `12–14 px` inside the `x0 + 18` dashed border and `26 px` clear of `ua[0]`'s label mask (`x0 + 86`).
   - In `cmos_inverter`, left-aligning `PMOS Pull-Up [pmos_left]` and `NMOS Pull-Down [nmos_left]` at `x = boxLeft + 10` (`font-size="9.2"`) with a compact white mask clears the `×` remove buttons (`x = x0 + 180..197`) by `> 16 px`.

---

### 17.2 Issue 1 — Lower/Right Wire Channel Bounds & Track Packing (`src/core/wire-router.ts`, `src/components/views/SwimlanesView.tsx`)

**Affected Templates (10):** `14_hex_ex6_instrumentation_amp`, `16_hex_ex9_11_gm_c`, `17_hex_ex13_schmitt_trigger`, `18_hex_ex14_diff_pga`, `19_hex_ex20_ring_vco`, `21_hex_ex7_folded_cascode`, `22_hex_ex8_current_amp`, `23_hex_ex15_superdiode`, `25_hex_ex17_vi_converter`, `26_hex_ex18_current_conveyor`.

1. **Extend `RouteBounds` in [`src/core/wire-router.ts`](src/core/wire-router.ts):**
   ```ts
   export interface RouteBounds {
     minX: number;
     maxX: number;
     minY: number;
     maxY: number;
   }
   ```
   Add optional `bounds?: RouteBounds` parameter to `routeSignalWires(..., bounds?: RouteBounds)`.
2. **Compact Lower-Channel Track Allocation (`wire-router.ts` lines 166, 206):**
   - Replace `(trackSlot % 5) * 14` (which spanned `56 px` and overflowed `VGND = 432`) with a `9 px` stride across `4` slots (`const LOWER_STRIDE = 9; const LOWER_SLOTS = 4;`), clamped to `bounds?.maxY`:
     ```ts
     const rawY = baseTrackY + (trackSlot % LOWER_SLOTS) * LOWER_STRIDE;
     const yTrack = bounds ? Math.min(rawY, bounds.maxY) : rawY;
     ```
   - In [`SwimlanesView.tsx`](src/components/views/SwimlanesView.tsx):
     - Increase `svgW` right gutter (`line 331`): `const svgW = Math.max(940, totalCols * COL_W + 48);`
     - When `ibiasUsesLowerRail` (`showUa0Pad && ibiasTargets.length > 0 && !ibiasDirectHoriz && !ibiasDirectStep`), place the `IBIAS` lower rail at `railY = 424` (`8 px` above `VGND = 432`), set `baseTrackY = 392`, and pass:
       ```ts
       bounds = {
         minX: 10,
         maxX: svgW - 10,
         minY: RAIL_TOP_Y + 8, // 64
         maxY: ibiasUsesLowerRail ? 416 : 423,
       }
       ```
       (Four lower tracks sit at `392, 401, 410, 416/419`, strictly above `IBIAS = 424` and `VGND = 432`!)
3. **Bounds-Aware `separateParallelSegments` (`wire-router.ts` lines 375–470):**
   - Reduce `SEP_TOL = 7` and `SEP_STEP = 8` so separated tracks fit cleanly inside the `28–35 px` lower corridor without colliding.
   - Inside horizontal `collides(y)`: immediately return `true` if `bounds && (y < bounds.minY || y > bounds.maxY)`. For lower-channel segments (`origY >= baseTrackY - 4`), try **upward** offsets (`origY - step * SEP_STEP`, down to `389`) before downward offsets, and if all bounded lower slots collide, promote `chosenY` to a free upper-highway lane in `[66, 86]`!
   - Inside vertical `collides(x)`: immediately return `true` if `bounds && (x < bounds.minX || x > bounds.maxX)`. When `origX > (bounds.minX + bounds.maxX) / 2` (right half of schematic, e.g. `ex14_diff_pga`), test **inward** (`origX - step * SEP_STEP`) before outward (`origX + step * SEP_STEP`) when clear of card borders, and never exceed `bounds.maxX` (`svgW - 10`).

---

### 17.3 Issue 2 — Standalone & Active-Load `.source` Terminals, `tt_transmission_gate` Split & `cfg_bus_pwr` Rail Drops (`src/core/auto-order.ts`, `src/components/views/SwimlanesView.tsx`)

**Affected Templates (12):** `05`, `10`, `11`, `12`, `23`, `24`, `25`, `33`, `34`, `39`, `40`, `41`.

1. **Stage Discovery & Composite Guard ([`src/core/auto-order.ts`](src/core/auto-order.ts) lines 87–148):**
   - Include `.source.length > 0` in device activity flags:
     - `plUsed`: add `|| pl.source.length > 0`
     - `nlUsed`: add `|| nl.source.length > 0`
     - `pmos_right` (`line 126`): add `|| pr.source.length > 0`
     - `nmos_right` (`line 134`): add `|| nr.source.length > 0`
   - Guard `cmos_inverter` composite grouping (`line 92`):
     ```ts
     const hasExplicitSourceBus = pl.source.length > 0 || nl.source.length > 0;
     const shareGateOrDrain =
       plUsed &&
       nlUsed &&
       !hasExplicitSourceBus &&
       (pl.gate.some((b) => nl.gate.includes(b)) || pl.drain.some((b) => nl.drain.includes(b)));
     ```
     This keeps true CMOS inverters (`03`, `27`, `28`, `29`, `mini555`) grouped as `cmos_inverter`, while automatically decomposing `tt_transmission_gate` (`39`) into clean `pmos_left` + `nmos_left` columns with visible `G`, `D`, and `S` ports!
2. **Standalone FET `.source` Anchor, Stub & Pill ([`src/components/views/SwimlanesView.tsx`](src/components/views/SwimlanesView.tsx) lines 560–583 & 1925–2015):**
   - Let `railTieClosed = Boolean(isPmos ? fet.vdd_tie?.closed : fet.gnd_tie?.closed)`.
   - When `!railTieClosed`:
     - Register `PinAnchor` `${fetId}.source` at:
       - `x: sdX`
       - `y: isPmos ? boxTop - PILL_H * 0.25 + 2 : boxBot + PILL_H * 0.25 - 2`
       - `dir: isPmos ? 'top' : 'bottom'`
       - `bus: fet.source[0] ?? null`
       - `colIndex: colIdx`
     - Draw internal source stub `<line x1={sdX} y1={isPmos ? boxTop : cy + 26} x2={sdX} y2={isPmos ? cy - 26 : boxBot} stroke="#334155" stroke-width="1.8" />`.
     - Shift standalone title `y` to `cy - 31` for **both** NMOS and open-`vdd_tie` PMOS (`y={isPmos && railTieClosed ? boxTop + 15 : cy - 31}`), with a white `<rect x={boxLeft + 6} y={(isPmos && railTieClosed ? boxTop + 15 : cy - 31) - 10} width={COL_W - 84} height="13" rx="2" fill="#ffffff" />` mask drawn **after** vertical internal stubs so `sdX` never strikes through `titleText`!
     - Push `renderWirePillDropdown` for `terminal: 'source'` (`terminalNode: '${fetId}.source'`, `currentBus: fet.source[0]`, `ariaLabel: '${fetId} Source Bus'`, `x: sdX`, `y: isPmos ? boxTop : boxBot`, `edge: isPmos ? 'top' : 'bottom'`).
     - In `renderWirePillDropdown`, when `opts.terminal === 'source'`, include `<option value="RAIL_TIE">{isPmos ? 'VAPWR (Tie)' : 'VGND (Tie)'}</option>` so users editing from `Blank Matrix` can also close `vdd_tie`/`gnd_tie` directly from the source pill!
   - Also update `resolveFetFacing` (`SwimlanesView.tsx` lines 385–415): include `fet.source[0]` alongside `fet.drain[0]` in the tie-breaker when `gate` has no directional preference.
3. **Stacked Active-Load NMOS `.source` Anchor, Stub & Pill (`SwimlanesView.tsx` lines 631–668 & 2370–2412):**
   - In `stackedPairs` (`Active Load (mirp_a / nmos_left)` — e.g. `10_hex_ex4_common_gate`):
     - When `!fet.gnd_tie?.closed`:
       - Register `PinAnchor` `${pair.fetId}.source` at `x: cx`, `y: 388 + PILL_H * 0.25 - 2`, `dir: 'bottom'`, `bus: fet.source[0] ?? null`, `colIndex: colIdx`.
       - Draw vertical source stub `<line x1={cx} y1={352} x2={cx} y2={388} stroke="#334155" stroke-width="1.8" />`.
       - Push `renderWirePillDropdown` at `x: cx`, `y: 388`, `deviceId: pair.fetId`, `terminal: 'source'`, `terminalNode: '${pair.fetId}.source'`, `currentBus: fet.source[0]`, `ariaLabel: '${pair.fetId} Source Bus'`, `edge: 'bottom'`.
4. **Visual `cfg_bus_pwr` Power-Tie Rail Drops (`1B_VAPWR`, `4A_VAPWR`, `6B_VAPWR`, `2A_VGND`, `5B_VGND`, `6A_VGND`):**
   - For any `top`-directed `PinAnchor` whose net has `netlist.nets[netId]?.hasVapwr` (e.g. `4A` on `nmos_left.drain` in `11_hex_nmos_source_follower` & `33_tt_sf_nmos`; `1B` on `nmos_right.drain` in `23_hex_ex15_superdiode`), draw a `#dc2626` vertical power drop from `RAIL_TOP_Y` (`56`) down to the pill's top outer edge (`anchor.y`) with a `r="3"` `#dc2626` tie dot on `RAIL_TOP_Y`!
   - For any `bottom`-directed `PinAnchor` whose net has `netlist.nets[netId]?.hasVgnd` (e.g. `6A` on `pmos_left.drain` in `34_tt_sf_pmos`), draw a `#1e293b` vertical ground drop from the pill's bottom outer edge (`anchor.y`) down to `RAIL_BOT_Y` (`432`) with a `r="3"` `#1e293b` tie dot on `RAIL_BOT_Y` (and register its segment in `vgndVerticals` so any lower-channel horizontal wire hops cleanly over it!).

---

### 17.4 Issue 3 — Single-Target `IBIAS` Self-Blocking Bug (`src/components/views/SwimlanesView.tsx`, `src/core/wire-router.ts`)

**Affected Templates:** `08_hex_lab5b_cs_active`, `10_hex_ex4_common_gate` (and any narrow card in column 1 receiving `IBIAS`).

1. Extend `BoxObstacle` in [`src/core/wire-router.ts`](src/core/wire-router.ts) with optional exact X bounds:
   ```ts
   export interface BoxObstacle {
     colIndex: number;
     x1?: number;
     x2?: number;
     y1: number;
     y2: number;
   }
   ```
2. Populate `x1` and `x2` on every `boxObstacles.push(...)` in [`SwimlanesView.tsx`](src/components/views/SwimlanesView.tsx) (`x0 + 14 .. x0 + COL_W - 14` for wide OTA/DiffPair cards; `x0 + 26 .. x0 + COL_W - 26` for standalone FETs, current sources, `cmos_inverter`, and stacked Active Loads), and store `colIndex` on each `ibiasTargets` entry (`{ colIndex: colIdx, x, y }`).
3. Fix `ibiasBlocked` (`SwimlanesView.tsx` lines 926–934):
   ```ts
   const ibiasBlocked =
     ibiasOnly !== null &&
     boxObstacles.some((o) => {
       if (o.colIndex >= ibiasOnly.colIndex) return false;
       const oLeft = o.x1 ?? 12 + o.colIndex * COL_W + 14;
       const oRight = o.x2 ?? 12 + (o.colIndex + 1) * COL_W - 14;
       const loY = Math.min(ua0Y, ibiasOnly.y);
       const hiY = Math.max(ua0Y, ibiasOnly.y);
       return oRight > ua0PadX + 4 && oLeft < ibiasOnly.x - 4 && hiY >= o.y1 && loY <= o.y2;
     });
   ```
   And when `ibiasDirectStep` routes across empty columns, place its vertical step in the inter-column gutter right before the target column (`const midX = Math.round(ibiasOnly.x - 16)` when `ibiasOnly.colIndex > 1`, else `Math.round((ua0PadX + ibiasOnly.x) / 2)`).

---

### 17.5 Issue 4 — SVG Text Label Overlap Cleanup (`src/components/views/SwimlanesView.tsx`)

1. **`offchip_rc` `C_ext (10nF)` vs. `ua[0] · K / IBIAS` (`01_mini555`, `02_mini555_warning`, lines 1478–1483):**
   - Move `C_ext` and `(10nF)` to the **left** of the capacitor plates (`x1 = x0 + 66..90`), right-aligned at `x = x0 + 60`, `text-anchor="end"`, `font-size="9.5"` / `"8.5"` (`x0 + 30 .. x0 + 60`, giving `12 px` padding inside the `x0 + 18` breadboard border and `26 px` separation from `ua[0]`'s label box at `x0 + 86`).
2. **`cmos_inverter` Sub-Card Titles vs. `×` Remove Buttons (`01`, `02`, `03`, `27`, `28`, `29`, lines 1751–1754 & 1796–1798):**
   - Change `PMOS Pull-Up [pmos_left]` and `NMOS Pull-Down [nmos_left]` from centered `x={cx}` (`font-size="10"`, which extended to `x0 + 189` under the `×` button at `x0 + 180`) to left-aligned `x={boxLeft + 10}`, `text-anchor="start"`, `font-size="9.2"`, with white mask `<rect x={boxLeft + 8} y={124} width={COL_W - 88} height="15" rx="3" fill="#ffffff" />` (and matching mask at `y={278}` for NMOS), leaving `> 16 px` clear before the `×` button!

---

### 17.6 Issue 5 — Signed-Off Preset Fixes in `src/hardware/presets.ts` (`tt_transmission_gate` & `tt_sf_pmos`)

1. **`tt_transmission_gate` ([`src/hardware/presets.ts`](src/hardware/presets.ts) lines 471–482):**
   - Update `cfg.studio_ui.stage_order = ['pmos_left', 'nmos_left'];`
   - Add `cfg.buses.center_bridges['2A_2B'].closed = true;` so `pmos_left.gate` (`2A` → `2AB`) is driven from `ua[4]` (`2B`, `CLK_bar`), while `nmos_left.gate` (`3A`) is driven from `ua[2]` (`3A`, `CLK`), `drain = 1A` (`ua[1]`), and `source = 5A` (`ua[3]`). Result: **`DRC OK` (`0` errors, `0` warnings)**.
2. **`tt_sf_pmos` ([`src/hardware/presets.ts`](src/hardware/presets.ts) lines 399–413):**
   - Change `f.pmos_left.drain = ['6A'];` (instead of `['5A']`).
   - Replace `cfg.buses.power_ties['5B_VGND'].closed = true;` + `cfg.buses.center_bridges['5A_5B'].closed = true;` with **`cfg.buses.power_ties['6A_VGND'].closed = true;`** (`ctrl[174]`).
   - Because `6A` has a direct hardware `VGND` switch (`ctrl[174]`) and **no** external `ua` pad (unlike `5A` = `ua[3]`), `pmos_left`'s common-drain node ties cleanly to `VGND` in `1× R_on` hop without shorting an external pad to ground! Result: **`DRC OK` (`0` errors, `0` warnings)**.

---

### 17.7 Mandatory Acceptance Gates & Verification Suite for Gemini Hydrogen

1. **Unit Tests (`npm test` — Vitest):**
   - Update/add tests in [`tests/unit/routing.test.ts`](tests/unit/routing.test.ts):
     - Assert 5+ concurrent lower-channel nets with `RouteBounds` (`maxY: 416`, `maxX: 960`) produce **zero** segments with `y > 416` or `x > 960`, and zero un-hopped parallel overlaps.
     - Assert `getActiveStageBlocks` decomposes `tt_transmission_gate` into `['pmos_left', 'nmos_left']` while keeping `createCmosInverterPreset()` grouped as `['cmos_inverter']`.
   - Strengthen [`tests/unit/presets.test.ts`](tests/unit/presets.test.ts):
     - Assert `expect(drc.errorCount).toBe(0)` **and** `expect(drc.warningCount).toBe(0)` across all **15** `TWO_TRANSISTOR_PRESETS`.
   - Sync [`ROUTING.md`](ROUTING.md) sections 1, 4, 5, and 6 with the new `RouteBounds`, compact lower-channel stride, `.source` ports, and `cfg_bus_pwr` rail ties.
2. **End-to-End & Full 41-Template Visual/Geometry Audit (`npm run build && npm run test:e2e`):**
   - Add an E2E test in [`tests/e2e/studio.spec.ts`](tests/e2e/studio.spec.ts) verifying `tt_transmission_gate`, `tt_cascode_nmos`, and `hex:ex14_diff_pga` render `.source` dropdowns (`[data-wire-dropdown$=".source"]`), `DRC OK` status pills, and routed wires strictly inside the SVG `viewBox`.
   - Re-run the 41-template Playwright screenshot + DOM geometry verifier across every option in `Load Template` and confirm:
     - **`0 / 41`** console or page errors
     - **`0 / 41`** SVG elements overflowing `viewBox` (`x < 0`, `x > svgW`, `y < 0`, `y > SVG_H`)
     - **`0 / 41`** signal wires encroaching on `VGND` (`y > 424` excluding intentional `VGND` drops / Mini-555 `y = 464` dashed feedback loop)
     - **`0 / 41`** SVG text-to-text or text-to-button bounding-box collisions
     - **`40 / 41`** templates `DRC OK` (`1 / 41` intentional `mini555_warning` demo).
