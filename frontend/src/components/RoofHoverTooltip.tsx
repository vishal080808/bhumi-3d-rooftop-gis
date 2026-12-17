import type { BuildingFeature } from '../types/gis';
import { formatAreaM2, formatAreaSqFt, formatNumber } from '../utils/geodesy';

interface RoofHoverTooltipProps {
  building: BuildingFeature | null;
  x: number;
  y: number;
}

export function RoofHoverTooltip({ building, x, y }: RoofHoverTooltipProps) {
  if (!building) return null;

  return (
    <div
      className="pointer-events-none fixed z-40 bg-[#111418] border border-[#F59E0B] px-3 py-2"
      style={{
        left: Math.min(x + 16, window.innerWidth - 230),
        top: Math.max(16, y - 64),
      }}
    >
      <div className="text-[11px] font-semibold text-[#F3F4F6] truncate max-w-[195px]">
        {building.name || 'Building Footprint'}
      </div>
      <div className="mt-0.5 text-xs font-mono-gis font-semibold text-[#F59E0B] tabular-nums">
        {formatAreaM2(building.areaSqM)} · {formatAreaSqFt(building.areaSqFt)}
      </div>
      <div className="text-[10px] font-mono-gis text-[#7D8590] tabular-nums">
        H {formatNumber(building.heightMeters, 1)} m ({building.floors}F) · Click to lock
      </div>
    </div>
  );
}
