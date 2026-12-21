export type BitstreamExampleGroup =
  | 'Device Characterization & Current Mirrors'
  | 'Single-Stage Amplifiers & Buffers'
  | 'Differential Stages & OTAs'
  | 'Oscillators, Logic & Timing'
  | 'Analog Signal Processing, Filters & Power';

export interface BitstreamExample {
  id: string;
  group: BitstreamExampleGroup;
  label: string;
  summary: string;
  hex: string;
}

export const BITSTREAM_EXAMPLE_GROUPS: readonly BitstreamExampleGroup[] = [
  'Device Characterization & Current Mirrors',
  'Single-Stage Amplifiers & Buffers',
  'Differential Stages & OTAs',
  'Oscillators, Logic & Timing',
  'Analog Signal Processing, Filters & Power',
];

export const BITSTREAM_EXAMPLES: readonly BitstreamExample[] = [
  // Device Characterization & Current Mirrors
  {
    id: 'lab1_nmos_iv',
    group: 'Device Characterization & Current Mirrors',
    label: 'Lab 1: NMOS I-V & Body Effect',
    summary: 'Single nmos_left (1×) with free G=1A, D=3A, S=5A for I-V & V_SB curves on ua[1..3].',
    hex: '000000000000000000000000000000000040000408000000',
  },
  {
    id: 'lab2_nmos_mirror',
    group: 'Device Characterization & Current Mirrors',
    label: 'Lab 2: NMOS Current Mirror (1:4)',
    summary: 'nmos_left (1× diode on 1A) mirroring via 1A_1B to nmos_right (4×, D=4B); I_ref=ua[1], I_out=ua[5].',
    hex: '0f0000000000000000000000000000000041080040000001',
  },
  {
    id: 'pmos_mirror_1_4',
    group: 'Device Characterization & Current Mirrors',
    label: 'PMOS Current Mirror (1:4)',
    summary: 'pmos_left (1× diode on 1A) mirroring via 1A_1B to pmos_right (4×, D=4B); I_ref=ua[1], I_out=ua[5].',
    hex: '00000003c001002041000000000000000000000000000001',
  },

  // Single-Stage Amplifiers & Buffers
  {
    id: 'lab5b_cs_active',
    group: 'Single-Stage Amplifiers & Buffers',
    label: 'Lab 5b: Common-Source (Active Load)',
    summary: 'nmos_left (4×, gnd_tie) against mirp_a (1×) on 3A; high small-signal gain (ua[1] → ua[2]).',
    hex: '380000000000000000010000000000000040000400000000',
  },
  {
    id: 'cs_diode_load',
    group: 'Single-Stage Amplifiers & Buffers',
    label: 'CS Amplifier (Diode Load)',
    summary: 'nmos_left (4×) against diode-connected pmos_left (1×) on 3A (IN=ua[1], OUT=ua[2]).',
    hex: '380000004010000010000000000000000040000400000000',
  },
  {
    id: 'ex4_common_gate',
    group: 'Single-Stage Amplifiers & Buffers',
    label: '#4: Common-Gate Amplifier',
    summary: 'nmos_left (4×, G=1A, D=3A, S=5A) vs mirp_a (1× on 3A); IN=ua[3], OUT=ua[2], bias=ua[1].',
    hex: '300000000000000000010000000000000040000408000000',
  },
  {
    id: 'nmos_source_follower',
    group: 'Single-Stage Amplifiers & Buffers',
    label: 'NMOS Source Follower',
    summary: 'nmos_left (4×, D=4A_VAPWR) with bias nmos_right (1× via 3AB); IN=ua[1], V_bias=ua[4], OUT=ua[2].',
    hex: '340002000000000000000000000000000044400090000010',
  },
  {
    id: 'nmos_cascode',
    group: 'Single-Stage Amplifiers & Buffers',
    label: 'NMOS Cascode (2-FET)',
    summary: 'Stacked nmos_left (2×) and nmos_right (2×) via 3AB (V_in=ua[1], V_casc=ua[4], OUT=ua[5]).',
    hex: '2a0000000000000000000000000000000044090400000010',
  },

  // Differential Stages & OTAs
  {
    id: 'lab3_nmos_dp_dc',
    group: 'Differential Stages & OTAs',
    label: 'Lab 3: NMOS Diff-Pair (DC)',
    summary: 'nmos_dp (4×/2× tail) with G_L=1A, G_R=2B, D_L=3A, D_R=4B for DC transfer & ICMR.',
    hex: '000000000000000000000000002409000000000000000000',
  },
  {
    id: 'lab4_dp_ac_cmrr',
    group: 'Differential Stages & OTAs',
    label: 'Lab 4: Diff-Pair AC & CMRR',
    summary: 'nmos_dp with active PMOS mirror load (pmos_left/pmos_right on internal 6AB); OUT=ua[5].',
    hex: '00000000c020002820000000002809000000000000000020',
  },
  {
    id: 'lab5a_5t_ota',
    group: 'Differential Stages & OTAs',
    label: 'Lab 5a: Single-Stage 5T-OTA',
    summary: 'ota_5t (2× tail) with left_diode_tie (ctrl[190]); IN+=ua[1], IN−=ua[4], OUT=ua[5].',
    hex: '400000000000000000000000000000000000000000242000',
  },
  {
    id: 'lab6_miller_ota',
    group: 'Differential Stages & OTAs',
    label: 'Lab 6: Two-Stage Miller OTA',
    summary: 'ota_5t drives pmos_right (4×) vs mirn_b (2×) on 4B; intermediate 5AB on ua[3] for Miller RC.',
    hex: '400100038000002200000000000000080000000000248008',
  },
  {
    id: 'ex13_rail_to_rail',
    group: 'Differential Stages & OTAs',
    label: '#13: Rail-to-Rail Input Stage',
    summary: 'Complementary nmos_dp + pmos_dp (2× tail) on shared 1A/2B inputs, summed at 3A/4B.',
    hex: '000000000000000000000090242409000000000000000000',
  },
  {
    id: 'ex14_diff_pga',
    group: 'Differential Stages & OTAs',
    label: '#14: Programmable Diff-PGA',
    summary: 'nmos_dp (2× tail) with symmetric PMOS diode loads (pmos_left/right) on 3A/4B.',
    hex: '00000000c010002090000000002409000000000000000000',
  },

  // Oscillators, Logic & Timing
  {
    id: 'mini555_hex',
    group: 'Oscillators, Logic & Timing',
    label: 'Mini-555 / Blinky (Lab Default)',
    summary: 'ota_5t comparator + CMOS inverter + open-drain discharge (nmos_right 4× on ua[5]).',
    hex: '4f0000007020000004000000000000000120080800844034',
  },
  {
    id: 'cmos_inv_2_1',
    group: 'Oscillators, Logic & Timing',
    label: 'CMOS Inverter (2×P / 1×N)',
    summary: 'Symmetric inverter with pmos_left (2×) and nmos_left (1×) on Side A (IN=ua[1], OUT=ua[2]).',
    hex: '080000006010000001000000000000000040000400000000',
  },
  {
    id: 'ex20_ring_vco',
    group: 'Oscillators, Logic & Timing',
    label: '#20: Current-Starved Ring Osc (VCO)',
    summary: 'Three-stage loop (Side-A inv, Side-B inv, inverting ota_5t) via 1AB/2AB; tuned via ua[0].',
    hex: '4c000002e004010101000000000000000044400100c01005',
  },

  // Analog Signal Processing, Filters & Power
  {
    id: 'ex9_11_gm_c',
    group: 'Analog Signal Processing, Filters & Power',
    label: '#9 / #11: Voltage Follower & g_m-C LPF',
    summary: 'ota_5t (2× tail, left_diode_tie) unity-gain feedback (G_R=D_R=2B); V_in=ua[1], V_out=ua[4].',
    hex: '400000000000000000000000000000000000000000244000',
  },
  {
    id: 'ex15_superdiode',
    group: 'Analog Signal Processing, Filters & Power',
    label: '#15: Precision Rectifier (Superdiode)',
    summary: 'ota_5t drives nmos_right (4×, D=1B_VAPWR, S=2B) for low-loss rectification on ua[4].',
    hex: '430001000000000000000000000000000020044000260000',
  },
  {
    id: 'ex16_sample_hold',
    group: 'Analog Signal Processing, Filters & Power',
    label: '#16: Sample-and-Hold Stage (S/H)',
    summary: 'nmos_left switch (G=1A clk, D=5A V_in, S=3A C_H) feeding ota_5t buffer to ua[4].',
    hex: '400000000000000000000000000000000040000210604000',
  },
  {
    id: 'ex17_vi_converter',
    group: 'Analog Signal Processing, Filters & Power',
    label: '#17: V-I Converter (Current Sink)',
    summary: 'ota_5t drives nmos_right (4×) gate (6B) matching V_sense (2B/ua[4]) to V_in (ua[1]).',
    hex: '430000000000000000000000000000000020084000260000',
  },
  {
    id: 'ex18_ldo',
    group: 'Analog Signal Processing, Filters & Power',
    label: '#18: Low-Dropout Regulator (LDO)',
    summary: 'ota_5t error amp (G_L=1A V_fb, G_R=2B V_ref) driving pmos_right (4×, vdd_tie) on ua[5].',
    hex: '400000038000002800000000000000000000000000260000',
  },
];
