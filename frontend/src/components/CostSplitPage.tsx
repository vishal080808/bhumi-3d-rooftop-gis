import {
  SPLIT_MODE_LABELS,
  type CommunitySplitSummary,
  type FlatCounts,
  type SplitMode,
} from '../utils/communitySplit';
import { formatNumber } from '../utils/geodesy';
import { formatInr, formatInrCompact } from '../utils/solarEngineering';

interface CostSplitPageProps {
  totalSystemCostInr: number;
  annualGenerationKwh: number;
  annualSavingsInr: number;
  paybackYears: number;
  flats: FlatCounts;
  splitMode: SplitMode;
  splitSummary: CommunitySplitSummary;
  onChangeFlats: (next: FlatCounts) => void;
  onChangeSplitMode: (mode: SplitMode) => void;
}

const SPLIT_MODES: SplitMode[] = ['equal', 'area', 'fair'];

export function CostSplitPage({
  totalSystemCostInr,
  annualGenerationKwh,
  annualSavingsInr,
  paybackYears,
  flats,
  splitMode,
  splitSummary,
  onChangeFlats,
  onChangeSplitMode,
}: CostSplitPageProps) {
  const updateCount = (key: keyof FlatCounts, raw: string) => {
    const parsed = parseInt(raw, 10);
    const val = Number.isNaN(parsed) ? 0 : Math.max(0, Math.min(500, parsed));
    onChangeFlats({ ...flats, [key]: val });
  };

  return (
    <div className="h-full w-full bg-[#0b0d10] overflow-y-auto gis-scroll p-6 sm:p-8 flex flex-col">
      <div className="max-w-6xl w-full mx-auto flex-1 flex flex-col justify-between gap-6">
        {/* Page Header + Dynamic System Totals */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#1f242d]">
          <div>
            <div className="text-xs font-mono-gis uppercase tracking-wider text-[#f59e0b]">
              Page 3 // Multi-Resident Fair Sharing
            </div>
            <h2 className="font-display-cad text-2xl font-bold text-white mt-1">
              Community Cost Split
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-6 font-mono-gis text-xs tabular-nums">
            <div>
              <div className="text-neutral-400 uppercase tracking-wider">
                System Cost
              </div>
              <div className="text-white font-bold text-sm mt-0.5">
                {formatInrCompact(totalSystemCostInr)}
              </div>
            </div>
            <div>
              <div className="text-neutral-400 uppercase tracking-wider">
                Annual Gen
              </div>
              <div className="text-white font-bold text-sm mt-0.5">
                {formatNumber(annualGenerationKwh, 0)} kWh
              </div>
            </div>
            <div>
              <div className="text-neutral-400 uppercase tracking-wider">
                Annual Savings
              </div>
              <div className="text-[#f59e0b] font-bold text-sm mt-0.5">
                {formatInrCompact(annualSavingsInr)}
              </div>
            </div>
            <div>
              <div className="text-neutral-400 uppercase tracking-wider">
                Payback
              </div>
              <div className="text-white font-bold text-sm mt-0.5">
                {paybackYears.toFixed(1)} yrs
              </div>
            </div>
          </div>
        </div>

        {/* Top Strip: Compact Editable Flat Counts + 3-Option Split Mode Toggle */}
        <div className="bg-[#111318] border border-[#1f242d] p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            {(
              [
                ['bhk1', '1-BHK'],
                ['bhk2', '2-BHK'],
                ['bhk3', '3-BHK'],
              ] as Array<[keyof FlatCounts, string]>
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center gap-2 font-mono-gis text-xs"
              >
                <span className="uppercase tracking-wider text-neutral-400">
                  {label}
                </span>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={flats[key]}
                  onChange={(e) => updateCount(key, e.target.value)}
                  aria-label={`${label} flat count`}
                  className="w-16 bg-[#0b0d10] border border-[#1f242d] focus:border-[#f59e0b] px-2.5 py-1.5 text-center text-white font-bold tabular-nums focus:outline-none"
                />
              </label>
            ))}
          </div>

          <div
            role="radiogroup"
            aria-label="Cost split mode"
            className="flex flex-wrap items-center border border-[#1f242d] bg-[#0b0d10] text-xs font-mono-gis"
          >
            {SPLIT_MODES.map((mode, idx) => {
              const active = splitMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onChangeSplitMode(mode)}
                  className={`px-3.5 py-2 cursor-pointer transition-colors ${
                    idx > 0 ? 'border-l border-[#1f242d]' : ''
                  } ${
                    active
                      ? 'bg-[#f59e0b] text-[#0b0d10] font-bold'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  {SPLIT_MODE_LABELS[mode]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Main Grid: 4 Clean Cards in 1 Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 my-auto">
          {splitSummary.buckets.map((bucket) => (
            <section
              key={bucket.id}
              className="bg-[#111318] border border-[#1f242d] p-5 flex flex-col justify-between gap-5"
            >
              <div className="flex items-baseline justify-between gap-2 pb-3 border-b border-[#1f242d]">
                <h3 className="font-display-cad text-base font-bold text-white">
                  {bucket.label}
                </h3>
                <span className="text-xs font-mono-gis uppercase tracking-wider text-neutral-400">
                  {bucket.subtitle}
                </span>
              </div>

              <div className="space-y-4 font-mono-gis tabular-nums">
                <div>
                  <div className="text-xs uppercase tracking-wider text-neutral-400">
                    Upfront Share{bucket.isPerFlat ? ' / Flat' : ''}
                  </div>
                  <div className="text-xl font-bold text-white mt-1">
                    {formatInr(bucket.upfrontPerUnitInr)}
                  </div>
                </div>

                <div>
                  <div className="text-xs uppercase tracking-wider text-neutral-400">
                    Monthly Savings
                  </div>
                  <div className="text-lg font-bold text-[#f59e0b] mt-1">
                    {formatInr(bucket.monthlySavingsPerUnitInr)}/mo
                  </div>
                </div>

                <div>
                  <div className="text-xs uppercase tracking-wider text-neutral-400">
                    Payback
                  </div>
                  <div className="text-lg font-bold text-white mt-1">
                    {bucket.paybackYears.toFixed(1)} yrs
                  </div>
                </div>
              </div>

              {/* Thin Amber Cost Share Progress Bar */}
              <div className="pt-2 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono-gis text-neutral-400 tabular-nums">
                  <span className="uppercase tracking-wider">Cost Share</span>
                  <span className="text-white font-semibold">
                    {bucket.costSharePct.toFixed(0)}%
                  </span>
                </div>
                <div className="h-1 w-full bg-[#1f242d] overflow-hidden">
                  <div
                    className="h-full bg-[#f59e0b] transition-all duration-300"
                    style={{
                      width: `${Math.max(0, Math.min(100, bucket.costSharePct))}%`,
                    }}
                  />
                </div>
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
