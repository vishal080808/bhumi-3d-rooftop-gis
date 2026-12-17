export type SplitMode = 'equal' | 'area' | 'fair';

export interface FlatCounts {
  bhk1: number;
  bhk2: number;
  bhk3: number;
}

export interface SplitBucket {
  id: '1bhk' | '2bhk' | '3bhk' | 'common';
  label: string;
  subtitle: string;
  unitCount: number;
  isPerFlat: boolean;
  upfrontPerUnitInr: number;
  groupTotalCapexInr: number;
  monthlySavingsPerUnitInr: number;
  paybackYears: number;
  costSharePct: number;
}

export interface CommunitySplitSummary {
  mode: SplitMode;
  buckets: SplitBucket[];
  predictedApprovalPct: number;
  passesThreshold: boolean;
  totalFlats: number;
}

const DEMAND_WEIGHT = {
  bhk1: 1.0,
  bhk2: 1.6,
  bhk3: 2.3,
} as const;

const AREA_WEIGHT = {
  bhk1: 1.0,
  bhk2: 1.45,
  bhk3: 2.0,
} as const;

export const SPLIT_MODE_LABELS: Record<SplitMode, string> = {
  equal: 'Equal Split',
  area: 'Area Split',
  fair: 'Fair Payback Split',
};

export function computeCommunitySplit(params: {
  totalSystemCostInr: number;
  annualSavingsInr: number;
  overallPaybackYears: number;
  flats: FlatCounts;
  mode: SplitMode;
}): CommunitySplitSummary {
  const { totalSystemCostInr, annualSavingsInr, flats, mode } = params;

  const n1 = Math.max(0, Math.round(flats.bhk1));
  const n2 = Math.max(0, Math.round(flats.bhk2));
  const n3 = Math.max(0, Math.round(flats.bhk3));
  const totalFlats = n1 + n2 + n3;

  const safeCapex = Math.max(0, totalSystemCostInr);
  const safeAnnualSavings = Math.max(0, annualSavingsInr);
  const totalMonthlySavings = safeAnnualSavings / 12;

  const totalDemand =
    n1 * DEMAND_WEIGHT.bhk1 +
    n2 * DEMAND_WEIGHT.bhk2 +
    n3 * DEMAND_WEIGHT.bhk3;

  // Common area (lifts, water pumps, corridor lighting) draws ~15% of solar offset
  const commonSavingsFrac = totalDemand > 0 ? 0.15 : 1.0;
  const flatSavingsPoolFrac = 1 - commonSavingsFrac;

  const savingsShares = {
    bhk1:
      totalDemand > 0
        ? flatSavingsPoolFrac * ((n1 * DEMAND_WEIGHT.bhk1) / totalDemand)
        : 0,
    bhk2:
      totalDemand > 0
        ? flatSavingsPoolFrac * ((n2 * DEMAND_WEIGHT.bhk2) / totalDemand)
        : 0,
    bhk3:
      totalDemand > 0
        ? flatSavingsPoolFrac * ((n3 * DEMAND_WEIGHT.bhk3) / totalDemand)
        : 0,
    common: commonSavingsFrac,
  };

  let capexShares: { bhk1: number; bhk2: number; bhk3: number; common: number };

  if (totalFlats === 0) {
    capexShares = { bhk1: 0, bhk2: 0, bhk3: 0, common: 1 };
  } else if (mode === 'equal') {
    const commonCapexFrac = 0.15;
    const flatPool = 1 - commonCapexFrac;
    capexShares = {
      bhk1: flatPool * (n1 / totalFlats),
      bhk2: flatPool * (n2 / totalFlats),
      bhk3: flatPool * (n3 / totalFlats),
      common: commonCapexFrac,
    };
  } else if (mode === 'area') {
    const totalAreaWeight =
      n1 * AREA_WEIGHT.bhk1 + n2 * AREA_WEIGHT.bhk2 + n3 * AREA_WEIGHT.bhk3;
    const commonCapexFrac = 0.12;
    const flatPool = 1 - commonCapexFrac;
    capexShares = {
      bhk1: flatPool * ((n1 * AREA_WEIGHT.bhk1) / totalAreaWeight),
      bhk2: flatPool * ((n2 * AREA_WEIGHT.bhk2) / totalAreaWeight),
      bhk3: flatPool * ((n3 * AREA_WEIGHT.bhk3) / totalAreaWeight),
      common: commonCapexFrac,
    };
  } else {
    // Fair Payback Split: align capex share with savings share so every flat & common area shares the same payback
    capexShares = { ...savingsShares };
  }

  const makeBucket = (
    id: SplitBucket['id'],
    label: string,
    subtitle: string,
    unitCount: number,
    isPerFlat: boolean,
    capexFrac: number,
    savingsFrac: number
  ): SplitBucket => {
    const groupTotalCapexInr = safeCapex * capexFrac;
    const groupMonthlySavingsInr = totalMonthlySavings * savingsFrac;
    const divisor = isPerFlat ? Math.max(1, unitCount) : 1;

    const upfrontPerUnitInr =
      isPerFlat && unitCount === 0 ? 0 : groupTotalCapexInr / divisor;
    const monthlySavingsPerUnitInr =
      isPerFlat && unitCount === 0 ? 0 : groupMonthlySavingsInr / divisor;

    const annualGroupSavings = groupMonthlySavingsInr * 12;
    const paybackYears =
      annualGroupSavings > 0 && groupTotalCapexInr > 0
        ? groupTotalCapexInr / annualGroupSavings
        : 0;

    return {
      id,
      label,
      subtitle,
      unitCount,
      isPerFlat,
      upfrontPerUnitInr,
      groupTotalCapexInr,
      monthlySavingsPerUnitInr,
      paybackYears,
      costSharePct: capexFrac * 100,
    };
  };

  const buckets: SplitBucket[] = [
    makeBucket(
      '1bhk',
      '1-BHK',
      `${n1} ${n1 === 1 ? 'Flat' : 'Flats'}`,
      n1,
      true,
      capexShares.bhk1,
      savingsShares.bhk1
    ),
    makeBucket(
      '2bhk',
      '2-BHK',
      `${n2} ${n2 === 1 ? 'Flat' : 'Flats'}`,
      n2,
      true,
      capexShares.bhk2,
      savingsShares.bhk2
    ),
    makeBucket(
      '3bhk',
      '3-BHK',
      `${n3} ${n3 === 1 ? 'Flat' : 'Flats'}`,
      n3,
      true,
      capexShares.bhk3,
      savingsShares.bhk3
    ),
    makeBucket(
      'common',
      'Common Area',
      'Lifts & Pumps',
      1,
      false,
      capexShares.common,
      savingsShares.common
    ),
  ];

  // Dynamic approval probability driven by payback parity & economic payback
  const activePaybacks = buckets
    .filter((b) => b.unitCount > 0 && b.paybackYears > 0)
    .map((b) => b.paybackYears);

  let disparityRatio = 0;
  if (activePaybacks.length >= 2) {
    const minPb = Math.min(...activePaybacks);
    const maxPb = Math.max(...activePaybacks);
    const avgPb =
      activePaybacks.reduce((s, v) => s + v, 0) / activePaybacks.length;
    disparityRatio = avgPb > 0 ? (maxPb - minPb) / avgPb : 0;
  }

  // Base approval ~94% when perfectly balanced, penalized by payback disparity & very long payback (> 7.5 yrs)
  const disparityPenalty = Math.min(45, disparityRatio * 48);
  const paybackPenalty = Math.max(
    0,
    (params.overallPaybackYears - 6.5) * 3.5
  );
  const modeBonus = mode === 'fair' ? 0 : mode === 'area' ? -2 : -5;

  const predictedApprovalPct = Math.round(
    Math.max(25, Math.min(96, 94 - disparityPenalty - paybackPenalty + modeBonus))
  );

  return {
    mode,
    buckets,
    predictedApprovalPct,
    passesThreshold: predictedApprovalPct >= 75,
    totalFlats,
  };
}
