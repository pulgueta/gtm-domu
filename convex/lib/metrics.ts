// Judge-vs-human agreement metrics. Pure functions, plain TypeScript (no
// Python), so they run inside a Convex query and are easy to unit-test.

export type BinaryMetrics = {
  n: number;
  agreement: number; // observed % agreement, 0-1
  kappa: number; // Cohen's kappa
  precision: number; // of judge-flagged violations, share humans also flagged
  recall: number; // of human violations, share the judge caught (the key number)
  confusion: { bothFail: number; judgeOnlyFail: number; humanOnlyFail: number; bothPass: number };
};

// Cohen's kappa for two binary raters. "fail"/violation is the positive class
// because, for a compliance tool, catching violations (recall) is what matters.
export function cohenKappaBinary(
  judge: ("pass" | "fail")[],
  human: ("pass" | "fail")[],
): BinaryMetrics {
  const n = judge.length;
  let a = 0; // both fail
  let b = 0; // judge fail, human pass
  let c = 0; // judge pass, human fail
  let d = 0; // both pass
  for (let i = 0; i < n; i++) {
    const jf = judge[i] === "fail";
    const hf = human[i] === "fail";
    if (jf && hf) a++;
    else if (jf && !hf) b++;
    else if (!jf && hf) c++;
    else d++;
  }
  const po = n === 0 ? 0 : (a + d) / n;
  const pJudgeFail = n === 0 ? 0 : (a + b) / n;
  const pHumanFail = n === 0 ? 0 : (a + c) / n;
  const pe = pJudgeFail * pHumanFail + (1 - pJudgeFail) * (1 - pHumanFail);
  const kappa = pe === 1 ? 1 : (po - pe) / (1 - pe);
  return {
    n,
    agreement: po,
    kappa,
    precision: a + b === 0 ? NaN : a / (a + b),
    recall: a + c === 0 ? NaN : a / (a + c),
    confusion: { bothFail: a, judgeOnlyFail: b, humanOnlyFail: c, bothPass: d },
  };
}

export type OrdinalMetrics = {
  n: number;
  exactAgreement: number; // share where judge == human
  adjacentAgreement: number; // share where |judge - human| <= 1
  weightedKappa: number; // quadratic-weighted Cohen's kappa
};

// Quadratic-weighted kappa for ordinal scores (e.g. 1-5). Penalizes a 5-vs-1
// disagreement far more than 4-vs-5. lo/hi are the inclusive score bounds.
export function weightedKappa(
  judge: number[],
  human: number[],
  lo: number,
  hi: number,
): OrdinalMetrics {
  const n = judge.length;
  const K = hi - lo + 1;
  if (n === 0) return { n: 0, exactAgreement: 0, adjacentAgreement: 0, weightedKappa: 1 };

  let exact = 0;
  let adjacent = 0;
  const O: number[][] = Array.from({ length: K }, () => Array(K).fill(0));
  for (let i = 0; i < n; i++) {
    const ji = judge[i] - lo;
    const hi2 = human[i] - lo;
    O[ji][hi2]++;
    if (judge[i] === human[i]) exact++;
    if (Math.abs(judge[i] - human[i]) <= 1) adjacent++;
  }
  const rowSum = O.map((r) => r.reduce((x, y) => x + y, 0));
  const colSum = Array.from({ length: K }, (_, c) => O.reduce((x, r) => x + r[c], 0));
  const w = (i: number, j: number) => ((i - j) / (K - 1)) ** 2;
  let num = 0;
  let den = 0;
  for (let i = 0; i < K; i++) {
    for (let j = 0; j < K; j++) {
      const eij = (rowSum[i] * colSum[j]) / n;
      num += w(i, j) * O[i][j];
      den += w(i, j) * eij;
    }
  }
  const wk = den === 0 ? 1 : 1 - num / den;
  return {
    n,
    exactAgreement: exact / n,
    adjacentAgreement: adjacent / n,
    weightedKappa: wk,
  };
}

// Landis & Koch interpretation bands for a kappa value.
export function kappaBand(kappa: number): string {
  if (Number.isNaN(kappa)) return "n/a";
  if (kappa < 0) return "poor";
  if (kappa <= 0.2) return "slight";
  if (kappa <= 0.4) return "fair";
  if (kappa <= 0.6) return "moderate";
  if (kappa <= 0.8) return "substantial";
  return "almost perfect";
}
