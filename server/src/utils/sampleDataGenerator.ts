/**
 * Deterministic Sample Wholesale Data Generator
 *
 * Provides realistic, stable sample baseline commercial inputs for destination countries
 * and operators when actual saved simulations or custom commercial data are not present.
 * Uses a deterministic hash function so sample values remain 100% identical across
 * page reloads and server restarts without random variations.
 */

export interface OperatorSampleInput {
  operatorName: string;
  outgoingShare: number;       // % of country outgoing traffic
  incomingShare: number;       // % of country incoming traffic
  incomingRevenueRate: number; // $/min
  outgoingCostRate: number;    // $/min
  outgoingRevenueRate: number; // $/min
}

export interface CountrySampleBaseline {
  country: string;
  totalOutgoingMinutes: number;
  totalIncomingMinutes: number;
  outgoingRevenueRate: number;
  operators: OperatorSampleInput[];
}

function djb2Hash(str: string): number {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash) + str.charCodeAt(i);
    hash = hash & 0x7fffffff;
  }
  return Math.abs(hash);
}

/**
 * Generate stable, deterministic sample commercial baseline data for a given country and operator list.
 */
export function generateCountrySampleBaseline(
  countryName: string,
  operatorList: { operatorName: string }[]
): CountrySampleBaseline {
  const cName = countryName ? countryName.toUpperCase().trim() : 'DEFAULT';
  const cHash = djb2Hash(cName);

  // Deterministic realistic baseline traffic totals (rounded to 5,000 mins)
  const totalOutgoingMinutes = 50000 + (cHash % 15) * 10000;   // 50,000 to 190,000
  const totalIncomingMinutes = 75000 + ((cHash >> 2) % 20) * 10000; // 75,000 to 265,000

  // Country baseline outgoing revenue per minute ($0.50 to $1.00)
  const baseOutRevRate = Math.round((0.50 + ((cHash % 11) * 0.05)) * 100) / 100;

  const n = operatorList ? operatorList.length : 0;
  if (n === 0) {
    return {
      country: countryName,
      totalOutgoingMinutes,
      totalIncomingMinutes,
      outgoingRevenueRate: baseOutRevRate,
      operators: []
    };
  }

  if (n === 1) {
    const op = operatorList[0];
    const opHash = djb2Hash(`${cName}::${op.operatorName.toUpperCase()}`);
    const incRevRate = Math.round((0.40 + (opHash % 9) * 0.05) * 100) / 100;
    const outCostRate = Math.round((0.50 + ((opHash >> 2) % 9) * 0.05) * 100) / 100;

    return {
      country: countryName,
      totalOutgoingMinutes,
      totalIncomingMinutes,
      outgoingRevenueRate: baseOutRevRate,
      operators: [
        {
          operatorName: op.operatorName,
          outgoingShare: 100,
          incomingShare: 100,
          incomingRevenueRate: incRevRate,
          outgoingCostRate: outCostRate,
          outgoingRevenueRate: baseOutRevRate
        }
      ]
    };
  }

  // Multiple operators: Generate deterministic weights and normalize shares to 100%
  const outWeights: number[] = [];
  const incWeights: number[] = [];
  const rawOperators: { name: string; incRevRate: number; outCostRate: number; outRevRate: number }[] = [];

  for (let i = 0; i < n; i++) {
    const op = operatorList[i];
    const opHash = djb2Hash(`${cName}::${op.operatorName.toUpperCase()}`);

    const outW = 20 + (opHash % 60);
    const incW = 15 + ((opHash >> 3) % 65);

    outWeights.push(outW);
    incWeights.push(incW);

    const incRevRate = Math.round((0.35 + (opHash % 9) * 0.05) * 100) / 100;
    const outCostRate = Math.round((0.45 + ((opHash >> 2) % 9) * 0.05) * 100) / 100;
    const outRevRate = Math.round((baseOutRevRate + ((opHash >> 4) % 5) * 0.05) * 100) / 100;

    rawOperators.push({
      name: op.operatorName,
      incRevRate,
      outCostRate,
      outRevRate
    });
  }

  const outSumW = outWeights.reduce((a, b) => a + b, 0);
  const incSumW = incWeights.reduce((a, b) => a + b, 0);

  let outShareAcc = 0;
  let incShareAcc = 0;

  const operators: OperatorSampleInput[] = rawOperators.map((op, i) => {
    let outShare = Math.round((outWeights[i] / outSumW) * 100);
    let incShare = Math.round((incWeights[i] / incSumW) * 100);

    if (i === n - 1) {
      outShare = Math.max(0, 100 - outShareAcc);
      incShare = Math.max(0, 100 - incShareAcc);
    } else {
      outShareAcc += outShare;
      incShareAcc += incShare;
    }

    return {
      operatorName: op.name,
      outgoingShare: outShare,
      incomingShare: incShare,
      incomingRevenueRate: op.incRevRate,
      outgoingCostRate: op.outCostRate,
      outgoingRevenueRate: op.outRevRate
    };
  });

  return {
    country: countryName,
    totalOutgoingMinutes,
    totalIncomingMinutes,
    outgoingRevenueRate: baseOutRevRate,
    operators
  };
}
