import type { SimProcessDeck, SimProcessDeckId } from './types';

export const U_T = 0.025852; // kT/q at 300 K (V)

export const SIM_PROCESS_DECKS: Record<SimProcessDeckId, SimProcessDeck> = {
  cmos5l_5v0: {
    id: 'cmos5l_5v0',
    label: 'CMOS5L (5.0V)',
    vdd: 5.0,
    vtoN: 0.72,
    vtoP: -0.78,
    kpN: 145e-6,
    kpP: 48e-6,
    n0N: 1.32,
    n0P: 1.36,
    gammaN: 0.45,
    gammaP: 0.48,
    phiF2: 0.70,
    lambdaN: 0.045,
    lambdaP: 0.055,
    cox: 4.6e-3,
    cov: 0.35e-9,
    cjW: 1.2e-9,
    rOnSwitch: 180,
    cBus: 0.15e-12,
    cPad: 1.5e-12,
  },
  sky130_3v3: {
    id: 'sky130_3v3',
    label: 'SKY130 (3.3V)',
    vdd: 3.3,
    vtoN: 0.68,
    vtoP: -0.75,
    kpN: 170e-6,
    kpP: 56e-6,
    n0N: 1.35,
    n0P: 1.38,
    gammaN: 0.40,
    gammaP: 0.42,
    phiF2: 0.70,
    lambdaN: 0.060,
    lambdaP: 0.075,
    cox: 6.9e-3,
    cov: 0.40e-9,
    cjW: 1.4e-9,
    rOnSwitch: 220,
    cBus: 0.15e-12,
    cPad: 1.5e-12,
  },
  gf180mcu_5v0: {
    id: 'gf180mcu_5v0',
    label: 'GF180mcu (5.0V)',
    vdd: 5.0,
    vtoN: 0.70,
    vtoP: -0.76,
    kpN: 155e-6,
    kpP: 52e-6,
    n0N: 1.33,
    n0P: 1.36,
    gammaN: 0.44,
    gammaP: 0.46,
    phiF2: 0.70,
    lambdaN: 0.048,
    lambdaP: 0.058,
    cox: 4.4e-3,
    cov: 0.35e-9,
    cjW: 1.2e-9,
    rOnSwitch: 160,
    cBus: 0.15e-12,
    cPad: 1.5e-12,
  },
};

export const SIM_DECK_ORDER: readonly SimProcessDeckId[] = [
  'cmos5l_5v0',
  'sky130_3v3',
  'gf180mcu_5v0',
];

export interface MosEvalResult {
  /** Current flowing from D into S (positive for NMOS when Vd > Vs, negative for PMOS when Vd < Vs) */
  ids: number;
  /** d(ids)/d(vd) */
  gD: number;
  /** d(ids)/d(vg) */
  gG: number;
  /** d(ids)/d(vs) */
  gS: number;
  /** d(ids)/d(vb) */
  gB: number;
  /** Intrinsic + overlap gate-source capacitance (F) */
  cgs: number;
  /** Intrinsic + overlap gate-drain capacitance (F) */
  cgd: number;
  /** Source-bulk junction capacitance (F) */
  csb: number;
  /** Drain-bulk junction capacitance (F) */
  cdb: number;
  /** Forward normalized inversion coefficient */
  ifNorm: number;
  /** Reverse normalized inversion coefficient */
  irNorm: number;
}

/**
 * Overflow-safe smooth C^inf EKV v2.6 interpolation function:
 *   F(u) = (ln(1 + exp(u/2)))^2
 * Returns both value and derivative dF/du.
 */
function ekvInterp(u: number): { f: number; df: number } {
  const x = u * 0.5;
  let lnTerm: number;
  let sig: number;
  if (x > 20) {
    const em = Math.exp(-x);
    lnTerm = x + Math.log1p(em);
    sig = 1 / (1 + em);
  } else if (x < -20) {
    const ep = Math.exp(x);
    lnTerm = ep;
    sig = ep;
  } else {
    const ep = Math.exp(x);
    lnTerm = Math.log1p(ep);
    sig = ep / (1 + ep);
  }
  return {
    f: lnTerm * lnTerm,
    df: lnTerm * sig, // 2 * lnTerm * sig * 0.5
  };
}

/**
 * Evaluates a bulk-referenced 4-terminal NMOS EKV v2.6 model with exact analytical Jacobian.
 * Inherently symmetric under S <-> D exchange (Id = Is * (if - ir) * (1 + lambda * sqrt(Vds^2 + eps))).
 */
function evalNmosEkvCore(
  vd: number,
  vg: number,
  vs: number,
  vb: number,
  wUm: number,
  lUm: number,
  mult: number,
  vto: number,
  kp: number,
  n: number,
  gamma: number,
  phiF2: number,
  lambdaRef: number,
  cox: number,
  cov: number,
  cjW: number,
): MosEvalResult {
  const wEffM = wUm * mult * 1e-6;
  const lM = lUm * 1e-6;
  const beta = kp * (wEffM / lM);
  const iSpec = 2 * n * beta * U_T * U_T;
  const lambdaEff = lambdaRef * (0.5 / lUm);

  const vgb = vg - vb;
  const vsb = vs - vb;
  const vdb = vd - vb;

  // Bulk-referenced EKV pinch-off voltage Vp(Vgb) with smooth body-effect floor:
  //   Vp = Vgb - Vto - gamma * (sqrt(Vgb - Vto + (gamma/2 + sqrt(phi))^2) - (gamma/2 + sqrt(phi)))
  // Actually simpler classic EKV formula (100% smooth & monotonic in Vgb):
  const sqrtPhi = Math.sqrt(phiF2);
  const gp = gamma * 0.5;
  const a0 = gp + sqrtPhi;
  const argRaw = vgb - vto + phiF2 + gamma * sqrtPhi;
  const argFloor = 0.05;
  const argEff = argRaw > argFloor ? argRaw : argFloor;
  const sqrtArg = Math.sqrt(argEff);
  const vp = vgb - vto - gamma * (sqrtArg - a0);

  // Derivative dVp / dVgb
  const dvpDvgb = argRaw > argFloor ? 1 - gp / sqrtArg : 1;

  // Normalized forward/reverse inversion arguments
  const uf = (vp - vsb) / U_T;
  const ur = (vp - vdb) / U_T;
  const { f: ifNorm, df: difDuf } = ekvInterp(uf);
  const { f: irNorm, df: dirDur } = ekvInterp(ur);

  const dIfDvp = difDuf / U_T;
  const dIrDvp = dirDur / U_T;
  const dIfDvsb = -dIfDvp;
  const dIrDvdb = -dIrDvp;

  const iCore = iSpec * (ifNorm - irNorm);
  const diCoreDvp = iSpec * (dIfDvp - dIrDvp);
  const diCoreDvsb = iSpec * dIfDvsb;
  const diCoreDvdb = -iSpec * dIrDvdb;

  // Smooth symmetric channel-length modulation factor: clm = 1 + lambdaEff * sqrt(Vds^2 + eps)
  const eps = 1e-6;
  const vds = vd - vs;
  const vdsMag = Math.sqrt(vds * vds + eps);
  const clm = 1 + lambdaEff * vdsMag;
  const dClmDvds = lambdaEff * (vds / vdsMag);

  const ids = iCore * clm;

  // Partial derivatives with respect to Vd, Vg, Vs, Vb
  const dVgbDvg = 1;
  const dVgbDvb = -1;
  const dVsbDvs = 1;
  const dVsbDvb = -1;
  const dVdbDvd = 1;
  const dVdbDvb = -1;

  const gG = clm * diCoreDvp * dvpDvgb * dVgbDvg;
  const gD = clm * diCoreDvdb * dVdbDvd + iCore * dClmDvds;
  const gS = clm * diCoreDvsb * dVsbDvs - iCore * dClmDvds;
  const gB =
    clm * (diCoreDvp * dvpDvgb * dVgbDvb + diCoreDvsb * dVsbDvb + diCoreDvdb * dVdbDvb);

  // Intrinsic + overlap capacitances
  const coxTot = cox * wEffM * lM;
  const cOv = cov * wEffM;
  const cgs = (2 / 3) * coxTot * (ifNorm / (ifNorm + 1)) + cOv;
  const cgd = (2 / 3) * coxTot * (irNorm / (irNorm + 1)) + cOv;
  const cj = cjW * wEffM;

  return {
    ids,
    gD,
    gG,
    gS,
    gB,
    cgs,
    cgd,
    csb: cj,
    cdb: cj,
    ifNorm,
    irNorm,
  };
}

/**
 * Evaluates a 4-terminal NMOS or PMOS EKV v2.6 MOSFET.
 * For PMOS, signs are reflected so ids is always the current flowing INTO the Drain terminal
 * (i.e. positive for NMOS sinking D->S, negative for PMOS sourcing S->D when Vs > Vd).
 */
export function evaluateMosfetEkv(
  polarity: 'nmos' | 'pmos',
  vd: number,
  vg: number,
  vs: number,
  vb: number,
  wUm: number,
  lUm: number,
  mult: number,
  deck: SimProcessDeck,
): MosEvalResult {
  if (polarity === 'nmos') {
    return evalNmosEkvCore(
      vd,
      vg,
      vs,
      vb,
      wUm,
      lUm,
      mult,
      deck.vtoN,
      deck.kpN,
      deck.n0N,
      deck.gammaN,
      deck.phiF2,
      deck.lambdaN,
      deck.cox,
      deck.cov,
      deck.cjW,
    );
  }
  // PMOS: map voltages via u = -v so V_SG = u_G - u_S, etc.
  const core = evalNmosEkvCore(
    -vd,
    -vg,
    -vs,
    -vb,
    wUm,
    lUm,
    mult,
    Math.abs(deck.vtoP),
    deck.kpP,
    deck.n0P,
    deck.gammaP,
    deck.phiF2,
    deck.lambdaP,
    deck.cox,
    deck.cov,
    deck.cjW,
  );
  // ids_pmos = -core.ids, and d(-core.ids)/d(v) = -(-d(core.ids)/d(u)) = +d(core.ids)/d(u)
  return {
    ...core,
    ids: -core.ids,
    gD: core.gD,
    gG: core.gG,
    gS: core.gS,
    gB: core.gB,
  };
}
