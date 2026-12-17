import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookmarkPlus,
  Check,
  ChevronDown,
  Download,
  Minus,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import {
  ENGINEERING_CONSTANTS,
  SOLAR_PANELS,
  SOLAR_PANEL_LIST,
  type PanelOptionId,
} from '../data/solarPanels';
import {
  buildIndiaClimateBaseline,
  fetchSiteClimateTelemetry,
  type SiteClimateTelemetry,
} from '../services/climateService';
import {
  fetchLocationTariff,
  type LocationTariffResult,
} from '../services/tariffService';
import type {
  BuildingFeature,
  SavedRoof,
  SolarLookupResult,
} from '../types/gis';
import { exportRoofsAsCsv, exportRoofsAsGeoJson } from '../utils/exportRoofs';
import { formatNumber, m2ToSqFt } from '../utils/geodesy';
import {
  computeCommunitySplit,
  type FlatCounts,
  type SplitMode,
} from '../utils/communitySplit';
import {
  computeSolarFeasibility,
  evaluateSmartGridRelay,
  evaluateSunlightFeasibility,
  formatInr,
  formatInrCompact,
} from '../utils/solarEngineering';
import { CostSplitPage } from './CostSplitPage';
import { RooftopVisualPane } from './RooftopVisualPane';
import { RulerTickSlider } from './RulerTickSlider';

interface SolarStudioViewProps {
  building: BuildingFeature;
  address: string;
  apiKey: string;
  solarResult: SolarLookupResult | null;
  isSaved: boolean;
  onExitStudio: () => void;
  onSaveRoof: (building: BuildingFeature, solar: SolarLookupResult | null) => void;
}

export function SolarStudioView({
  building,
  address,
  apiKey,
  solarResult,
  isSaved,
  onExitStudio,
  onSaveRoof,
}: SolarStudioViewProps) {
  const solarInsights = solarResult?.insights ?? null;
  const hasSolarArea =
    solarInsights?.wholeRoofAreaM2 !== undefined &&
    solarInsights.wholeRoofAreaM2 > 0;

  const grossAreaSqM =
    building.source === 'manual'
      ? building.areaSqM
      : hasSolarArea
        ? solarInsights!.wholeRoofAreaM2!
        : building.areaSqM;

  const dominantSegment = solarInsights?.roofSegments?.[0];

  // Scroll-linked transition state between Stage 1 (Rooftop Layout), Stage 2 (Peak Hours), and Horizontal Page 3 (Cost Split)
  const studioViewportRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const stageTwoScrollRef = useRef<HTMLDivElement | null>(null);
  const pageThreeWrapRef = useRef<HTMLDivElement | null>(null);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [horizontalPage, setHorizontalPage] = useState<0 | 1>(0);
  const peakSettledAtRef = useRef<number>(0);
  const lastSlideAtRef = useRef<number>(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  // Page 3: Community Cost Split state
  const [flats, setFlats] = useState<FlatCounts>({
    bhk1: 10,
    bhk2: 20,
    bhk3: 10,
  });
  const [splitMode, setSplitMode] = useState<SplitMode>('fair');

  // Panel selection & Options drawer
  const [selectedPanelId, setSelectedPanelId] = useState<PanelOptionId>('1');
  const [isOptionsOpen, setIsOptionsOpen] = useState<boolean>(false);
  const [customPanelCount, setCustomPanelCount] = useState<number | null>(null);
  const [bifacialGainPct, setBifacialGainPct] = useState<number>(
    SOLAR_PANELS['3'].nominalBifacialGainPct
  );
  const [tariffInrPerKwh, setTariffInrPerKwh] = useState<number>(
    ENGINEERING_CONSTANTS.defaultTariffInrPerKwh
  );
  const [isTariffLocked, setIsTariffLocked] = useState<boolean>(true);
  const [locationTariff, setLocationTariff] =
    useState<LocationTariffResult | null>(null);
  const [isLoadingTariff, setIsLoadingTariff] = useState<boolean>(true);
  const [applySubsidy, setApplySubsidy] = useState<boolean>(false);
  const [showAdvancedParams, setShowAdvancedParams] = useState<boolean>(false);

  // Engineering factors
  const [usableRoofFactor, setUsableRoofFactor] = useState<number>(
    ENGINEERING_CONSTANTS.usableRoofFactor
  );
  const [systemPr, setSystemPr] = useState<number>(
    ENGINEERING_CONSTANTS.systemPerformanceRatio
  );

  // Climate telemetry
  const [climate, setClimate] = useState<SiteClimateTelemetry>(() =>
    buildIndiaClimateBaseline(building.centroid)
  );
  const [isLoadingClimate, setIsLoadingClimate] = useState<boolean>(true);

  // Peak hours inspected hour & building load
  const [inspectedHourIdx, setInspectedHourIdx] = useState<number | null>(null);
  const [buildingLoadKw, setBuildingLoadKw] = useState<number>(() =>
    Math.max(4, Math.min(180, Math.round(grossAreaSqM * 0.08)))
  );

  useEffect(() => {
    let active = true;
    setIsLoadingClimate(true);
    setCustomPanelCount(null);
    setInspectedHourIdx(null);
    setBuildingLoadKw(
      Math.max(4, Math.min(180, Math.round(grossAreaSqM * 0.08)))
    );

    fetchSiteClimateTelemetry(building.centroid).then((data) => {
      if (!active) return;
      setClimate(data);
      setIsLoadingClimate(false);
    });

    return () => {
      active = false;
    };
  }, [building.centroid, grossAreaSqM]);

  // Lock and fetch location-specific electricity tariff whenever building/location changes
  useEffect(() => {
    const controller = new AbortController();
    setIsTariffLocked(true);
    setIsLoadingTariff(true);

    fetchLocationTariff(building.centroid, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setLocationTariff(data);
        setTariffInrPerKwh(data.rateInrPerKwh);
        setIsLoadingTariff(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setIsLoadingTariff(false);
      });

    return () => {
      controller.abort();
    };
  }, [building.id, building.centroid.lat, building.centroid.lng]);

  const handleToggleTariffLock = useCallback(() => {
    setIsTariffLocked((prevLocked) => {
      const nextLocked = !prevLocked;
      if (nextLocked) {
        setTariffInrPerKwh(
          locationTariff?.rateInrPerKwh ??
            ENGINEERING_CONSTANTS.defaultTariffInrPerKwh
        );
      }
      return nextLocked;
    });
  }, [locationTariff]);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const maxScroll = el.scrollHeight - el.clientHeight;
    if (maxScroll <= 0) {
      setScrollProgress(0);
      peakSettledAtRef.current = 0;
      return;
    }
    const p = Math.max(0, Math.min(1, el.scrollTop / maxScroll));
    setScrollProgress(p);
    if (p >= 0.92) {
      if (peakSettledAtRef.current === 0) {
        peakSettledAtRef.current = Date.now();
      }
    } else {
      peakSettledAtRef.current = 0;
    }
  }, []);

  const scrollToStage = useCallback(
    (stage: 'rooftop' | 'peak' | 'cost') => {
      const el = scrollContainerRef.current;
      lastSlideAtRef.current = Date.now();

      if (stage === 'rooftop') {
        setHorizontalPage(0);
        if (el) el.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      if (stage === 'peak') {
        setHorizontalPage(0);
        if (el) {
          el.scrollTo({
            top: el.scrollHeight - el.clientHeight,
            behavior: 'smooth',
          });
        }
        return;
      }

      if (el) {
        const maxTop = el.scrollHeight - el.clientHeight;
        if (el.scrollTop < maxTop - 4) {
          el.scrollTop = maxTop;
          setScrollProgress(1);
          peakSettledAtRef.current = Date.now();
        }
      }
      setHorizontalPage(1);
    },
    []
  );

  // Native non-passive wheel handoff: vertical (Pages 1 <-> 2) -> horizontal (Pages 2 <-> 3)
  useEffect(() => {
    const container = studioViewportRef.current;
    if (!container) return;

    const handleWheel = (e: WheelEvent) => {
      const now = Date.now();
      if (now - lastSlideAtRef.current < 560) {
        if (horizontalPage > 0) e.preventDefault();
        return;
      }

      if (horizontalPage === 0) {
        if (
          scrollProgress >= 0.92 &&
          e.deltaY > 14 &&
          now - peakSettledAtRef.current > 320
        ) {
          const s2 = stageTwoScrollRef.current;
          const atBottom =
            !s2 || s2.scrollTop + s2.clientHeight >= s2.scrollHeight - 4;
          if (atBottom) {
            e.preventDefault();
            lastSlideAtRef.current = now;
            setHorizontalPage(1);
          }
        }
        return;
      }

      if (horizontalPage === 1) {
        const p3 = pageThreeWrapRef.current?.firstElementChild as HTMLElement | null;
        const atTop = !p3 || p3.scrollTop <= 4;
        if (e.deltaY < -14 && atTop) {
          e.preventDefault();
          lastSlideAtRef.current = now;
          setHorizontalPage(0);
        }
      }
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, [horizontalPage, scrollProgress]);

  const selectedPanel = SOLAR_PANELS[selectedPanelId];

  const computeMaxForPanel = (panelId: PanelOptionId) => {
    const p = SOLAR_PANELS[panelId];
    const usable = Math.max(0, grossAreaSqM) * usableRoofFactor;
    const footprint = p.lengthM * p.widthM * p.spacingFactor;
    return footprint > 0 ? Math.max(0, Math.floor(usable / footprint)) : 0;
  };

  const handleSelectPanelOption = (nextId: PanelOptionId) => {
    const nextMax = computeMaxForPanel(nextId);
    setSelectedPanelId(nextId);
    setCustomPanelCount((prev) => {
      if (prev === null) return null;
      if (nextMax === 0) return 0;
      return Math.max(1, Math.min(nextMax, prev));
    });
    setIsOptionsOpen(false);
  };

  const baseInput = useMemo(
    () => ({
      grossRoofAreaSqM: grossAreaSqM,
      latitude: building.centroid.lat,
      pitchDeg: dominantSegment?.pitchDegrees,
      azimuthDeg: dominantSegment?.azimuthDegrees,
      usableRoofFactor,
      systemPerformanceRatio: systemPr,
      ambientTempC: climate.peakAmbientTempC,
      irradianceWm2: climate.peakDesignIrradianceWm2,
      peakSunHoursPerDay: climate.peakSunHoursPerDay,
      tariffInrPerKwh,
      bifacialGainPctOverride: bifacialGainPct,
      applyResidentialSubsidy: applySubsidy,
      carbonOffsetFactorKgPerMwh: solarInsights?.carbonOffsetFactorKgPerMwh,
    }),
    [
      applySubsidy,
      bifacialGainPct,
      building.centroid.lat,
      climate.peakAmbientTempC,
      climate.peakDesignIrradianceWm2,
      climate.peakSunHoursPerDay,
      dominantSegment?.azimuthDegrees,
      dominantSegment?.pitchDegrees,
      grossAreaSqM,
      solarInsights?.carbonOffsetFactorKgPerMwh,
      systemPr,
      tariffInrPerKwh,
      usableRoofFactor,
    ]
  );

  const feasibility = useMemo(
    () =>
      computeSolarFeasibility(selectedPanel, {
        ...baseInput,
        chosenPanelCount:
          customPanelCount === null ? undefined : customPanelCount,
      }),
    [selectedPanel, baseInput, customPanelCount]
  );

  const sunlightVerdict = useMemo(
    () =>
      evaluateSunlightFeasibility(
        climate.avgDirectSunlightHoursPerDay,
        climate.seasonalConsistencyPct,
        feasibility
      ),
    [
      climate.avgDirectSunlightHoursPerDay,
      climate.seasonalConsistencyPct,
      feasibility,
    ]
  );

  // Compute hourly PV output (kW AC) & peak sunlight window across the 24-hr forecast
  const hourlyAnalysis = useMemo(() => {
    const hours = climate.hourlyForecast.map((h) => {
      const sim = computeSolarFeasibility(selectedPanel, {
        ...baseInput,
        irradianceWm2: h.irradianceWm2,
        ambientTempC: h.ambientTempC,
        chosenPanelCount:
          customPanelCount === null ? undefined : customPanelCount,
      });
      return {
        ...h,
        outputKw: sim.instantaneousAcPowerKw,
        moduleCurrentAmps: sim.climateModuleImpAmps,
      };
    });

    const maxIrr = Math.max(...hours.map((h) => h.irradianceWm2), 1);
    const peakThreshold = maxIrr * 0.6;
    const peakHours = hours.filter((h) => h.irradianceWm2 >= peakThreshold);
    const windowStart = peakHours[0]?.hourLabel ?? '10:00';
    const windowEnd =
      peakHours[peakHours.length - 1]?.hourLabel ?? '15:00';

    const totalDailyKwh = hours.reduce((acc, h) => acc + h.outputKw, 0);
    const peakWindowKwh = peakHours.reduce((acc, h) => acc + h.outputKw, 0);
    const peakSharePct =
      totalDailyKwh > 0 ? Math.round((peakWindowKwh / totalDailyKwh) * 100) : 0;
    const peakOutputKw = Math.max(...hours.map((h) => h.outputKw), 0);

    let bestHourIdx = 12;
    let bestKw = -1;
    hours.forEach((h, i) => {
      if (h.outputKw > bestKw) {
        bestKw = h.outputKw;
        bestHourIdx = i;
      }
    });

    return {
      hours,
      peakThreshold,
      windowStart,
      windowEnd,
      peakSharePct,
      peakOutputKw,
      peakWindowKwh,
      totalDailyKwh,
      bestHourIdx,
    };
  }, [baseInput, climate.hourlyForecast, customPanelCount, selectedPanel]);

  const activeHourIdx = inspectedHourIdx ?? hourlyAnalysis.bestHourIdx;
  const activeHour = hourlyAnalysis.hours[activeHourIdx] ?? hourlyAnalysis.hours[12];

  const relayState = useMemo(
    () =>
      evaluateSmartGridRelay({
        pvGenerationKw: activeHour?.outputKw ?? 0,
        buildingLoadKw,
        irradianceWm2: activeHour?.irradianceWm2 ?? 0,
        cloudCoverPct: activeHour?.cloudCoverPct ?? 0,
        batterySocPct: 68,
        tariffInrPerKwh,
        autoMode: true,
      }),
    [activeHour, buildingLoadKw, tariffInrPerKwh]
  );

  const exportPayload: SavedRoof = {
    id: building.id,
    label: building.name || 'Measured Roof',
    polygon: building.polygon,
    centroid: building.centroid,
    areaSqM: grossAreaSqM,
    areaSqFt: m2ToSqFt(grossAreaSqM),
    perimeterM: building.perimeterM,
    perimeterFt: building.perimeterFt,
    heightMeters: building.heightMeters,
    floors: building.floors,
    address,
    source:
      building.source === 'manual'
        ? 'manual'
        : hasSolarArea
          ? 'solar'
          : 'footprint',
    solarInsights,
    savedAt: new Date().toISOString(),
  };

  const communitySplit = useMemo(
    () =>
      computeCommunitySplit({
        totalSystemCostInr: feasibility.netCapexInr,
        annualSavingsInr: feasibility.annualSavingsInr,
        overallPaybackYears: feasibility.paybackYears,
        flats,
        mode: splitMode,
      }),
    [
      feasibility.annualSavingsInr,
      feasibility.netCapexInr,
      feasibility.paybackYears,
      flats,
      splitMode,
    ]
  );

  // Scroll-linked transforms
  const stageOneOpacity = Math.max(0, 1 - scrollProgress * 1.45);
  const stageOneTranslateY = -scrollProgress * 46;
  const stageOneScale = 1 - scrollProgress * 0.04;
  const stageTwoOpacity = Math.max(0, Math.min(1, (scrollProgress - 0.14) / 0.82));
  const stageTwoTranslateY = (1 - scrollProgress) * 52;
  const isPeakStageActive = scrollProgress > 0.5;
  const activeNavStage: 'rooftop' | 'peak' | 'cost' =
    horizontalPage === 1
      ? 'cost'
      : isPeakStageActive
        ? 'peak'
        : 'rooftop';

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-[#0B0D10] text-[#F3F4F6]">
      {/* Studio Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 bg-[#111418] border-b border-[#26292E] shrink-0 z-30">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onExitStudio}
            className="px-2.5 py-1 bg-[#0B0D10] hover:bg-[#191D24] border border-[#26292E] text-xs font-mono-gis text-[#F3F4F6] flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#F59E0B]" />
            <span>Map</span>
          </button>

          <div className="h-4 w-px bg-[#26292E] hidden sm:block" />

          <div className="min-w-0 flex items-center gap-3">
            <h1 className="font-display-cad text-sm font-bold tracking-wide text-[#F3F4F6] truncate">
              {building.name || 'Solar Engineering Studio'}
            </h1>
            <span className="hidden md:inline-block text-[11px] font-mono-gis text-[#7D8590] tabular-nums">
              {building.centroid.lat.toFixed(5)}, {building.centroid.lng.toFixed(5)}
            </span>
          </div>
        </div>

        {/* Section Scroll Switcher + Exports */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center border border-[#26292E] bg-[#0B0D10] text-[11px] font-mono-gis mr-1">
            {(
              [
                ['rooftop', 'Rooftop Layout'],
                ['peak', 'Peak Hours'],
                ['cost', 'Cost Split'],
              ] as const
            ).map(([stageKey, label], idx) => {
              const isActive = activeNavStage === stageKey;
              return (
                <button
                  key={stageKey}
                  type="button"
                  onClick={() => scrollToStage(stageKey)}
                  className={`px-2.5 py-1 cursor-pointer transition-colors ${
                    idx > 0 ? 'border-l border-[#26292E]' : ''
                  } ${
                    isActive
                      ? 'bg-[#F59E0B] text-[#0B0D10] font-bold'
                      : 'text-[#7D8590] hover:text-[#F3F4F6]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => exportRoofsAsCsv([exportPayload], 'solar-roof-spec')}
            className="hidden sm:flex px-2.5 py-1 bg-[#0B0D10] hover:bg-[#191D24] border border-[#26292E] text-[11px] font-mono-gis text-[#F3F4F6] items-center gap-1 cursor-pointer"
          >
            <Download className="w-3 h-3 text-[#F59E0B]" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() =>
              exportRoofsAsGeoJson([exportPayload], 'solar-roof-spec')
            }
            className="hidden sm:flex px-2.5 py-1 bg-[#0B0D10] hover:bg-[#191D24] border border-[#26292E] text-[11px] font-mono-gis text-[#F3F4F6] items-center gap-1 cursor-pointer"
          >
            <Download className="w-3 h-3 text-[#F59E0B]" />
            <span>GeoJSON</span>
          </button>
          <button
            type="button"
            onClick={() => onSaveRoof(building, solarResult)}
            className={`px-3 py-1 text-xs font-mono-gis font-bold flex items-center gap-1.5 border cursor-pointer ${
              isSaved
                ? 'bg-[#0B0D10] border-[#F59E0B] text-[#F59E0B]'
                : 'bg-[#F59E0B] hover:bg-[#fbbf24] border-[#F59E0B] text-[#0B0D10]'
            }`}
          >
            {isSaved ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Saved</span>
              </>
            ) : (
              <>
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>Save Roof</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Horizontal Slide Viewport: Panel 0 = Vertical (Rooftop / Peak Hours), Panel 1 = Cost Split */}
      <div
        ref={studioViewportRef}
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          const start = touchStartRef.current;
          const t = e.changedTouches[0];
          touchStartRef.current = null;
          if (!start || !t) return;
          const now = Date.now();
          if (now - lastSlideAtRef.current < 560) return;

          const dx = t.clientX - start.x;
          const dy = t.clientY - start.y;
          const isHorizSwipe = Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 45;
          const isVertSwipe = Math.abs(dy) >= Math.abs(dx) && Math.abs(dy) > 45;

          if (horizontalPage === 0 && scrollProgress >= 0.92) {
            const s2 = stageTwoScrollRef.current;
            const atBottom =
              !s2 || s2.scrollTop + s2.clientHeight >= s2.scrollHeight - 4;
            if ((isHorizSwipe && dx < 0) || (isVertSwipe && dy < 0 && atBottom)) {
              lastSlideAtRef.current = now;
              setHorizontalPage(1);
            }
          } else if (horizontalPage === 1) {
            if ((isHorizSwipe && dx > 0) || (isVertSwipe && dy > 0)) {
              lastSlideAtRef.current = now;
              setHorizontalPage(0);
            }
          }
        }}
        className="relative flex-1 overflow-hidden"
      >
        {/* PANEL 0: Existing Scroll-Driven Two-Stage Container (Page 1 Rooftop <-> Page 2 Peak Hours) */}
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          style={{ transform: `translate3d(${-horizontalPage * 100}%, 0, 0)` }}
          className={`absolute inset-0 overflow-y-auto snap-y snap-mandatory gis-scroll transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            horizontalPage === 0 ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
        {/* Scroll Track (200% height with 2 snap stops) */}
        <div className="relative h-[200%] w-full">
          <div className="h-1/2 w-full snap-start pointer-events-none" />
          <div className="h-1/2 w-full snap-start pointer-events-none" />

          {/* Sticky Viewport Rendering Both Stages with Scroll-Linked Transitions */}
          <div className="sticky top-0 -mt-[200%] h-1/2 w-full overflow-hidden">
            {/* STAGE 1: Centered Rooftop Layout Focal Point + Sliding Side Controls */}
            <div
              className={`absolute inset-0 grid grid-cols-1 lg:grid-cols-12 min-h-0 ${
                isPeakStageActive ? 'pointer-events-none' : 'pointer-events-auto'
              }`}
              style={{
                opacity: stageOneOpacity,
                transform: `translate3d(0, ${stageOneTranslateY}px, 0) scale(${stageOneScale})`,
              }}
            >
              {/* Controls & Stats Panel (slides in cleanly beside rooftop layout) */}
              <div
                className="lg:col-span-5 h-full overflow-y-auto gis-scroll bg-[#0B0D10] border-b lg:border-b-0 lg:border-r border-[#26292E] p-4 sm:p-5 space-y-4 anim-studio-controls-in"
                style={{
                  transform: `translate3d(${-scrollProgress * 28}px, 0, 0)`,
                }}
              >
                {/* Clean Panel Type Selector + "Options" Trigger */}
                <section className="bg-[#111418] border border-[#26292E]">
                  <div className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[10px] font-mono-gis uppercase tracking-wider text-[#7D8590]">
                          Solar Panel Type
                        </div>
                        <div className="mt-0.5 flex items-baseline gap-2">
                          <span className="text-sm font-semibold text-[#F3F4F6] truncate">
                            {selectedPanel.name}
                          </span>
                          <span className="font-mono-gis text-xs text-[#F59E0B] tabular-nums shrink-0">
                            {selectedPanel.wattsPeak} W
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono-gis text-[11px] text-[#7D8590] tabular-nums">
                          {selectedPanel.lengthM.toFixed(2)} × {selectedPanel.widthM.toFixed(2)} m ·{' '}
                          {selectedPanel.lifetimeYears} yr warranty ·{' '}
                          {selectedPanel.efficiencyPct}% eff ·{' '}
                          {selectedPanel.tempCoeffPmaxPctPerC}%/°C
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setIsOptionsOpen((v) => !v)}
                        className={`px-3 py-1.5 border text-xs font-mono-gis font-semibold flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 ${
                          isOptionsOpen
                            ? 'bg-[#F59E0B] border-[#F59E0B] text-[#0B0D10]'
                            : 'bg-[#0B0D10] border-[#26292E] hover:border-[#F59E0B] text-[#F3F4F6]'
                        }`}
                      >
                        <span>Options</span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform duration-200 ${
                            isOptionsOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    </div>

                    <p
                      key={`desc-${selectedPanelId}`}
                      className="text-xs text-[#D1D5DB] leading-relaxed border-t border-[#26292E] pt-2 anim-cad-reveal"
                    >
                      {selectedPanel.pitch}
                    </p>
                  </div>

                  {/* Smooth Expandable 4-Option Selector */}
                  <div
                    className={`grid transition-[grid-template-rows,opacity] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      isOptionsOpen
                        ? 'grid-rows-[1fr] opacity-100'
                        : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                    }`}
                  >
                    <div className="overflow-hidden">
                      <div className="border-t border-[#26292E] divide-y divide-[#26292E] bg-[#0B0D10]">
                        {SOLAR_PANEL_LIST.map((opt) => {
                          const isSelected = opt.id === selectedPanelId;
                          const maxFit = computeMaxForPanel(opt.id);
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => handleSelectPanelOption(opt.id)}
                              className={`w-full px-3.5 py-2.5 text-left transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                                isSelected
                                  ? 'bg-[#171B22] border-l-2 border-[#F59E0B]'
                                  : 'hover:bg-[#111418] border-l-2 border-transparent'
                              }`}
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`text-xs font-semibold ${
                                      isSelected
                                        ? 'text-[#F59E0B]'
                                        : 'text-[#F3F4F6]'
                                    }`}
                                  >
                                    {opt.name}
                                  </span>
                                  <span className="font-mono-gis text-[10px] text-[#7D8590] tabular-nums">
                                    {opt.wattsPeak}W · {opt.efficiencyPct}%
                                  </span>
                                </div>
                                <p className="text-[11px] text-[#9CA3AF] leading-snug">
                                  {opt.pitch}
                                </p>
                                <div className="text-[10px] font-mono-gis text-[#7D8590] tabular-nums">
                                  {opt.lengthM.toFixed(2)}×{opt.widthM.toFixed(2)} m ·{' '}
                                  {opt.spacingFactor.toFixed(2)}× spacing ·{' '}
                                  {opt.lifetimeYears} yrs
                                </div>
                              </div>

                              <div className="text-right font-mono-gis tabular-nums shrink-0 pt-0.5">
                                <div
                                  className={`text-xs font-semibold ${
                                    isSelected
                                      ? 'text-[#F59E0B]'
                                      : 'text-[#F3F4F6]'
                                  }`}
                                >
                                  Fits {maxFit}
                                </div>
                                <div className="text-[10px] text-[#7D8590]">
                                  ₹{(opt.costPerKwpInr / 1000).toFixed(1)}k/kWp
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </section>

                {/* Panel Count Stepper & Slider */}
                <section className="bg-[#111418] border border-[#26292E] p-3.5 space-y-2 anim-stagger-up">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[10px] font-mono-gis uppercase tracking-wider text-[#7D8590]">
                        Panel Count
                      </div>
                      <div className="text-xs font-mono-gis text-[#D1D5DB] tabular-nums mt-0.5">
                        {feasibility.panelCount} of {feasibility.maxPanels} max
                        fit ({feasibility.usableRoofAreaSqM.toFixed(0)} m² usable)
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={feasibility.panelCount <= 1}
                        onClick={() =>
                          setCustomPanelCount(
                            Math.max(1, feasibility.panelCount - 1)
                          )
                        }
                        className="w-6 h-6 border border-[#26292E] bg-[#0B0D10] hover:border-[#F59E0B] disabled:opacity-35 flex items-center justify-center text-[#F3F4F6] cursor-pointer"
                        aria-label="Decrease panels"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={
                          feasibility.panelCount >= feasibility.maxPanels
                        }
                        onClick={() =>
                          setCustomPanelCount(
                            Math.min(
                              feasibility.maxPanels,
                              feasibility.panelCount + 1
                            )
                          )
                        }
                        className="w-6 h-6 border border-[#26292E] bg-[#0B0D10] hover:border-[#F59E0B] disabled:opacity-35 flex items-center justify-center text-[#F3F4F6] cursor-pointer"
                        aria-label="Increase panels"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={customPanelCount === null}
                        onClick={() => setCustomPanelCount(null)}
                        className="px-2 h-6 border border-[#26292E] bg-[#0B0D10] hover:border-[#F59E0B] disabled:opacity-35 text-[10px] font-mono-gis text-[#F3F4F6] cursor-pointer"
                      >
                        Max
                      </button>
                    </div>
                  </div>

                  {feasibility.maxPanels > 1 && (
                    <RulerTickSlider
                      min={1}
                      max={feasibility.maxPanels}
                      step={1}
                      value={feasibility.panelCount}
                      onChange={(val) => setCustomPanelCount(val)}
                      ariaLabel="Adjust panel count"
                    />
                  )}

                  {selectedPanel.isBifacial && (
                    <div className="pt-2 border-t border-[#26292E]">
                      <div className="flex justify-between font-mono-gis text-[11px] text-[#7D8590]">
                        <span>Rear Bifacial Gain</span>
                        <span className="text-[#F59E0B] tabular-nums">
                          +{bifacialGainPct}%
                        </span>
                      </div>
                      <RulerTickSlider
                        min={0}
                        max={20}
                        step={1}
                        value={bifacialGainPct}
                        onChange={setBifacialGainPct}
                        ariaLabel="Bifacial gain percentage"
                        tickCount={21}
                      />
                    </div>
                  )}
                </section>

                {/* Core Performance & Cost Metrics (2x2 clean grid) */}
                <section className="grid grid-cols-2 gap-px bg-[#26292E] border border-[#26292E] anim-stagger-up">
                  <div className="bg-[#111418] p-3">
                    <div className="text-[10px] font-mono-gis uppercase tracking-wider text-[#7D8590]">
                      System Capacity
                    </div>
                    <div className="mt-1 text-lg font-bold font-mono-gis text-[#F3F4F6] tabular-nums">
                      {formatNumber(feasibility.dcCapacityKwp, 2)} kWp
                    </div>
                    <div className="text-[11px] font-mono-gis text-[#7D8590] tabular-nums mt-0.5">
                      {formatNumber(feasibility.actualModuleAreaSqM, 1)} m² (
                      {feasibility.roofCoveragePct.toFixed(0)}% roof)
                    </div>
                  </div>

                  <div className="bg-[#111418] p-3">
                    <div className="text-[10px] font-mono-gis uppercase tracking-wider text-[#7D8590]">
                      Operating Current
                    </div>
                    <div className="mt-1 text-lg font-bold font-mono-gis text-[#F59E0B] tabular-nums">
                      {feasibility.climateModuleImpAmps.toFixed(2)} A
                      <span className="text-[11px] font-normal text-[#7D8590]">
                        {' '}
                        / panel
                      </span>
                    </div>
                    <div className="text-[11px] font-mono-gis text-[#7D8590] tabular-nums mt-0.5">
                      {feasibility.arrayOperatingCurrentAmps.toFixed(1)} A array ·{' '}
                      {Math.round(feasibility.stringVoltageVmp)} V
                    </div>
                  </div>

                  <div className="bg-[#111418] p-3">
                    <div className="text-[10px] font-mono-gis uppercase tracking-wider text-[#7D8590]">
                      Annual Generation
                    </div>
                    <div className="mt-1 text-lg font-bold font-mono-gis text-[#F3F4F6] tabular-nums">
                      {Math.round(
                        feasibility.annualGenerationKwh
                      ).toLocaleString('en-IN')}{' '}
                      <span className="text-xs font-normal text-[#7D8590]">
                        kWh
                      </span>
                    </div>
                    <div className="text-[11px] font-mono-gis text-[#7D8590] tabular-nums mt-0.5">
                      {feasibility.dailyGenerationKwh.toFixed(1)} kWh/day · -
                      {feasibility.annualCo2OffsetTonnes.toFixed(1)} t CO₂
                    </div>
                  </div>

                  <div className="bg-[#111418] p-3">
                    <div className="text-[10px] font-mono-gis uppercase tracking-wider text-[#7D8590]">
                      Estimated Cost
                    </div>
                    <div className="mt-1 text-lg font-bold font-mono-gis text-[#F59E0B] tabular-nums">
                      {formatInrCompact(feasibility.netCapexInr)}
                    </div>
                    <div className="text-[11px] font-mono-gis text-[#7D8590] tabular-nums mt-0.5">
                      {feasibility.paybackYears.toFixed(1)} yr payback ·{' '}
                      {formatInr(feasibility.monthlySavingsInr)}/mo
                    </div>
                  </div>
                </section>

                {/* Electricity Tariff & Subsidy */}
                <section className="relative bg-[#111418] border border-[#26292E] p-3.5 space-y-2.5 anim-stagger-up">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isTariffLocked}
                    aria-label={
                      isTariffLocked
                        ? 'Unlock per-unit electricity rate for manual adjustment'
                        : 'Lock and reset per-unit electricity rate to location API tariff'
                    }
                    title={
                      isTariffLocked
                        ? 'Locked to location tariff (uncheck to adjust manually)'
                        : 'Manual override active (check to reset & lock to location tariff)'
                    }
                    onClick={handleToggleTariffLock}
                    className={`absolute top-2.5 right-2.5 w-5 h-5 flex items-center justify-center border transition-colors cursor-pointer ${
                      isTariffLocked
                        ? 'bg-[#F59E0B] border-[#F59E0B] text-[#0B0D10]'
                        : 'bg-[#0B0D10] border-[#4B5563] text-transparent hover:border-[#F59E0B]'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" strokeWidth={3} />
                  </button>

                  <div className="pr-7 flex flex-wrap items-center justify-between gap-2 text-xs font-mono-gis">
                    <span className="text-[#7D8590]">
                      Electricity Rate:{' '}
                      <span className="text-[#F59E0B] font-semibold tabular-nums">
                        ₹{tariffInrPerKwh.toFixed(2)}/kWh
                      </span>
                    </span>
                    <span className="text-[10px] uppercase tracking-wider text-[#7D8590] truncate">
                      {isLoadingTariff
                        ? 'Fetching location tariff…'
                        : isTariffLocked
                          ? `${locationTariff?.city || locationTariff?.state || 'Location'} · ${
                              locationTariff?.isLive ? 'Atlas Live' : 'Locked'
                            }`
                          : 'Manual Override'}
                    </span>
                  </div>

                  <RulerTickSlider
                    min={3}
                    max={15}
                    step={0.05}
                    value={tariffInrPerKwh}
                    onChange={setTariffInrPerKwh}
                    disabled={isTariffLocked}
                    ariaLabel="Electricity tariff in rupees per kWh"
                    tickCount={25}
                  />

                  <div className="flex items-center justify-between pt-1 border-t border-[#26292E] text-[11px] font-mono-gis text-[#7D8590]">
                    <label className="flex items-center gap-1.5 text-[11px] text-[#D1D5DB] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={applySubsidy}
                        onChange={(e) => setApplySubsidy(e.target.checked)}
                        className="accent-[#F59E0B] cursor-pointer"
                      />
                      <span>Residential Subsidy</span>
                    </label>
                    <div className="flex items-center gap-3">
                      <span>
                        {selectedPanel.lifetimeYears}-yr:{' '}
                        <span className="text-[#F3F4F6] tabular-nums">
                          {formatInrCompact(feasibility.netLifetimeProfitInr)}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAdvancedParams((v) => !v)}
                        className="text-[#F3F4F6] hover:text-[#F59E0B] flex items-center gap-1 cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3 h-3" />
                        <span>{showAdvancedParams ? 'Hide' : 'Parameters'}</span>
                      </button>
                    </div>
                  </div>

                  {showAdvancedParams && (
                    <div className="pt-2 border-t border-[#26292E] space-y-2.5 text-[11px] font-mono-gis">
                      <div>
                        <div className="flex justify-between text-[#7D8590]">
                          <span>Usable Roof Factor</span>
                          <span className="text-[#F59E0B] tabular-nums">
                            {Math.round(usableRoofFactor * 100)}%
                          </span>
                        </div>
                        <RulerTickSlider
                          min={0.5}
                          max={0.95}
                          step={0.01}
                          value={usableRoofFactor}
                          onChange={(nextFactor) => {
                            setUsableRoofFactor(nextFactor);
                            if (customPanelCount !== null) {
                              const footprint =
                                selectedPanel.lengthM *
                                selectedPanel.widthM *
                                selectedPanel.spacingFactor;
                              const nextMax = Math.max(
                                0,
                                Math.floor(
                                  (grossAreaSqM * nextFactor) / footprint
                                )
                              );
                              setCustomPanelCount(
                                nextMax === 0
                                  ? 0
                                  : Math.max(
                                      1,
                                      Math.min(nextMax, customPanelCount)
                                    )
                              );
                            }
                          }}
                          ariaLabel="Usable roof setback factor"
                          tickCount={21}
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[#7D8590]">
                          <span>System Efficiency (PR)</span>
                          <span className="text-[#F59E0B] tabular-nums">
                            {Math.round(systemPr * 100)}%
                          </span>
                        </div>
                        <RulerTickSlider
                          min={0.65}
                          max={0.9}
                          step={0.01}
                          value={systemPr}
                          onChange={setSystemPr}
                          ariaLabel="System performance ratio"
                          tickCount={21}
                        />
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-1 text-[10px] text-[#7D8590] tabular-nums">
                        <div>
                          Modules (62%)
                          <div className="text-[#F3F4F6]">
                            {formatInr(feasibility.capexBreakdown.modulesInr)}
                          </div>
                        </div>
                        <div>
                          Inverter (23%)
                          <div className="text-[#F3F4F6]">
                            {formatInr(
                              feasibility.capexBreakdown.inverterAndBosInr
                            )}
                          </div>
                        </div>
                        <div>
                          Mounting (15%)
                          <div className="text-[#F3F4F6]">
                            {formatInr(
                              feasibility.capexBreakdown.mountingAndInstallInr
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </section>

                {/* Scroll Down Prompt */}
                <button
                  type="button"
                  onClick={() => scrollToStage('peak')}
                  className="w-full py-2.5 bg-[#111418] hover:bg-[#171B22] border border-[#26292E] text-xs font-mono-gis text-[#F3F4F6] flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <span>Scroll down for Peak Sunlight Hours</span>
                  <ArrowDown className="w-3.5 h-3.5 text-[#F59E0B]" />
                </button>
              </div>

              {/* Centered Visual Focal Point: Rooftop Diagram */}
              <div
                className="lg:col-span-7 min-h-[340px] lg:min-h-0 h-full overflow-hidden"
                style={{
                  transform: `translate3d(${scrollProgress * 28}px, 0, 0)`,
                }}
              >
                <RooftopVisualPane
                  building={building}
                  address={address}
                  apiKey={apiKey}
                  solarInsights={solarInsights}
                  selectedPanel={selectedPanel}
                  panelCount={feasibility.panelCount}
                  maxPanels={feasibility.maxPanels}
                  grossAreaSqM={grossAreaSqM}
                  usableAreaSqM={feasibility.usableRoofAreaSqM}
                  usableRoofFactor={usableRoofFactor}
                />
              </div>
            </div>

            {/* STAGE 2: Dedicated Peak Hours & Site Sunlight View (Scroll/Swipe Reveal) */}
            <div
              ref={stageTwoScrollRef}
              className={`absolute inset-0 bg-[#0B0D10] overflow-y-auto gis-scroll p-5 sm:p-6 ${
                isPeakStageActive ? 'pointer-events-auto' : 'pointer-events-none'
              }`}
              style={{
                opacity: stageTwoOpacity,
                transform: `translate3d(0, ${stageTwoTranslateY}px, 0)`,
              }}
            >
              <div className="max-w-6xl mx-auto space-y-5">
                {/* Top Navigation Back Up to Rooftop */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#26292E]">
                  <div>
                    <div className="text-[10px] font-mono-gis uppercase tracking-wider text-[#F59E0B]">
                      Peak Sunlight Analysis ·{' '}
                      {isLoadingClimate
                        ? 'Updating weather...'
                        : climate.source === 'open-meteo-live'
                          ? 'Live site telemetry'
                          : 'Regional solar baseline'}
                    </div>
                    <h2 className="font-display-cad text-xl font-bold text-[#F3F4F6] mt-0.5">
                      Best Generating Hours & Daily Output
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => scrollToStage('rooftop')}
                    className="px-3 py-1.5 bg-[#111418] hover:bg-[#191D24] border border-[#26292E] text-xs font-mono-gis text-[#F3F4F6] flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5 text-[#F59E0B]" />
                    <span>Back to Rooftop</span>
                  </button>
                </div>

                {/* Peak Window Summary Grid */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#26292E] border border-[#26292E]">
                  <div className="bg-[#111418] p-4">
                    <div className="text-[10px] font-mono-gis uppercase tracking-wider text-[#7D8590]">
                      Peak Output Window
                    </div>
                    <div className="mt-1 text-2xl font-bold font-mono-gis text-[#F59E0B] tabular-nums">
                      {hourlyAnalysis.windowStart} – {hourlyAnalysis.windowEnd}
                    </div>
                    <div className="text-xs font-mono-gis text-[#7D8590] mt-0.5 tabular-nums">
                      Generates {hourlyAnalysis.peakSharePct}% of daily energy
                    </div>
                  </div>

                  <div className="bg-[#111418] p-4">
                    <div className="text-[10px] font-mono-gis uppercase tracking-wider text-[#7D8590]">
                      Peak AC Power
                    </div>
                    <div className="mt-1 text-2xl font-bold font-mono-gis text-[#F3F4F6] tabular-nums">
                      {hourlyAnalysis.peakOutputKw.toFixed(1)} kW
                    </div>
                    <div className="text-xs font-mono-gis text-[#7D8590] mt-0.5 tabular-nums">
                      {hourlyAnalysis.totalDailyKwh.toFixed(1)} kWh daily forecast
                    </div>
                  </div>

                  <div className="bg-[#111418] p-4">
                    <div className="text-[10px] font-mono-gis uppercase tracking-wider text-[#7D8590]">
                      Direct Sunlight
                    </div>
                    <div className="mt-1 text-2xl font-bold font-mono-gis text-[#F3F4F6] tabular-nums">
                      {climate.avgDirectSunlightHoursPerDay.toFixed(1)} hrs/day
                    </div>
                    <div className="text-xs font-mono-gis text-[#7D8590] mt-0.5 tabular-nums">
                      {climate.seasonalConsistencyPct}% seasonal consistency
                    </div>
                  </div>

                  <div className="bg-[#111418] p-4">
                    <div className="text-[10px] font-mono-gis uppercase tracking-wider text-[#7D8590]">
                      Site Verdict
                    </div>
                    <div className="mt-1 text-sm font-bold font-display-cad text-[#F59E0B]">
                      {sunlightVerdict.code.replace('_', ' ')}
                    </div>
                    <div className="text-xs font-mono-gis text-[#7D8590] mt-0.5 tabular-nums">
                      {feasibility.paybackYears.toFixed(1)} yr payback · ₹
                      {sunlightVerdict.lcoeAdvantageInr.toFixed(2)}/kWh saved
                    </div>
                  </div>
                </div>

                {/* Interactive 24-Hour Peak Output Chart */}
                <section className="bg-[#111418] border border-[#26292E] p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#26292E] pb-2.5">
                    <div>
                      <div className="text-xs font-semibold text-[#F3F4F6]">
                        Hourly Output & Solar Irradiance
                      </div>
                      <div className="text-[11px] font-mono-gis text-[#7D8590]">
                        Amber bars highlight peak generation hours. Click any hour to inspect output and grid status.
                      </div>
                    </div>

                    {activeHour && (
                      <div className="flex items-center gap-4 font-mono-gis text-xs tabular-nums bg-[#0B0D10] border border-[#26292E] px-3 py-1.5">
                        <span className="text-[#F59E0B] font-bold">
                          {activeHour.hourLabel}
                        </span>
                        <span className="text-[#F3F4F6]">
                          {activeHour.outputKw.toFixed(2)} kW
                        </span>
                        <span className="text-[#7D8590]">
                          {activeHour.irradianceWm2} W/m²
                        </span>
                        <span className="text-[#7D8590]">
                          {activeHour.cloudCoverPct}% cloud
                        </span>
                      </div>
                    )}
                  </div>

                  <div
                    className="grid gap-1 items-end h-[190px] pt-4"
                    style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}
                  >
                    {hourlyAnalysis.hours.map((h, idx) => {
                      const isPeak = h.irradianceWm2 >= hourlyAnalysis.peakThreshold;
                      const isSelected = idx === activeHourIdx;
                      const barHeight = Math.max(
                        6,
                        Math.round(
                          (h.outputKw /
                            Math.max(hourlyAnalysis.peakOutputKw, 0.5)) *
                            155
                        )
                      );
                      return (
                        <button
                          key={h.timeIso}
                          type="button"
                          onClick={() => setInspectedHourIdx(idx)}
                          className="flex flex-col items-center justify-end h-full cursor-pointer group"
                          title={`${h.hourLabel}: ${h.outputKw.toFixed(2)} kW (${h.irradianceWm2} W/m², ${h.cloudCoverPct}% cloud)`}
                        >
                          <div
                            style={{ height: `${barHeight}px` }}
                            className={`w-full border transition-all duration-150 ${
                              isSelected
                                ? 'bg-[#F59E0B] border-[#F3F4F6]'
                                : isPeak
                                  ? 'bg-[#F59E0B]/45 border-[#F59E0B] group-hover:bg-[#F59E0B]/75'
                                  : 'bg-[#1E2229] border-[#3A414E] group-hover:border-[#7D8590]'
                            }`}
                          />
                          <span
                            className={`font-mono-gis text-[9px] mt-1.5 tabular-nums ${
                              isSelected
                                ? 'text-[#F59E0B] font-bold'
                                : idx % 3 === 0
                                  ? 'text-[#7D8590]'
                                  : 'text-transparent'
                            }`}
                          >
                            {h.hourLabel.slice(0, 2)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Bottom Two-Column: Feasibility Assessment + Grid Relay Status */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <section className="bg-[#111418] border border-[#26292E] p-4 space-y-3">
                    <div className="text-xs font-semibold text-[#F3F4F6]">
                      Site Feasibility Assessment
                    </div>
                    <p className="text-xs font-mono-gis leading-relaxed text-[#D1D5DB]">
                      {sunlightVerdict.recommendation}
                    </p>
                    <div className="grid grid-cols-6 sm:grid-cols-12 gap-1 pt-2 border-t border-[#26292E] items-end h-20">
                      {climate.seasonalProfile.map((m) => {
                        const hPx = Math.max(
                          6,
                          Math.round((m.directSunHoursPerDay / 10.5) * 44)
                        );
                        return (
                          <div
                            key={m.month}
                            className="flex flex-col items-center justify-end h-full"
                            title={`${m.month}: ${m.directSunHoursPerDay} hrs/day`}
                          >
                            <div
                              style={{ height: `${hPx}px` }}
                              className={`w-full border ${
                                m.directSunHoursPerDay < 6.0
                                  ? 'bg-[#1E2229] border-[#3A414E]'
                                  : 'bg-[#F59E0B]/35 border-[#F59E0B]'
                              }`}
                            />
                            <span className="font-mono-gis text-[8px] text-[#7D8590] mt-1">
                              {m.month.slice(0, 1)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  <section className="bg-[#111418] border border-[#26292E] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#F3F4F6]">
                        Smart Grid Relay Status ({activeHour?.hourLabel})
                      </span>
                      <span className="font-mono-gis text-xs font-bold text-[#F59E0B]">
                        {relayState.mode}
                      </span>
                    </div>

                    <p className="text-xs font-mono-gis text-[#7D8590] leading-relaxed">
                      {relayState.reason}
                    </p>

                    <div className="grid grid-cols-3 gap-px bg-[#26292E] border border-[#26292E] text-[11px] font-mono-gis">
                      <div className="bg-[#0B0D10] p-2.5">
                        <div className="text-[9px] text-[#7D8590]">INVERTER</div>
                        <div className="text-[#F59E0B] font-semibold mt-0.5">
                          {relayState.pvGenerationKw.toFixed(1)} kW
                        </div>
                      </div>
                      <div className="bg-[#0B0D10] p-2.5">
                        <div className="text-[9px] text-[#7D8590]">BATTERY</div>
                        <div className="text-[#F3F4F6] font-semibold mt-0.5">
                          {relayState.bessFlowKw >= 0 ? '+' : ''}
                          {relayState.bessFlowKw.toFixed(1)} kW
                        </div>
                      </div>
                      <div className="bg-[#0B0D10] p-2.5">
                        <div className="text-[9px] text-[#7D8590]">GRID TIE</div>
                        <div className="text-[#F3F4F6] font-semibold mt-0.5">
                          {relayState.gridExchangeKw >= 0 ? 'IMP ' : 'EXP '}
                          {Math.abs(relayState.gridExchangeKw).toFixed(1)} kW
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between font-mono-gis text-[11px] text-[#7D8590]">
                        <span>Building Load</span>
                        <span className="text-[#F59E0B] tabular-nums">
                          {buildingLoadKw} kW
                        </span>
                      </div>
                      <RulerTickSlider
                        min={2}
                        max={250}
                        step={1}
                        value={buildingLoadKw}
                        onChange={setBuildingLoadKw}
                        ariaLabel="Building demand load in kW"
                        tickCount={25}
                      />
                    </div>
                  </section>
                </div>

                {/* Subtle Bottom Scroll Cue to Page 3 (Cost Split) */}
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => scrollToStage('cost')}
                    className="px-5 py-2.5 bg-[#111418] hover:bg-[#171B22] border border-[#26292E] text-xs font-mono-gis text-[#F3F4F6] flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <span>Scroll for Cost Split</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#F59E0B]" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
        </div>

        {/* PANEL 1: Page 3 — Cost Split (Multi-Resident Fair Sharing) */}
        <div
          ref={pageThreeWrapRef}
          style={{ transform: `translate3d(${(1 - horizontalPage) * 100}%, 0, 0)` }}
          className={`absolute inset-0 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            horizontalPage === 1 ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          <CostSplitPage
            totalSystemCostInr={feasibility.netCapexInr}
            annualGenerationKwh={feasibility.annualGenerationKwh}
            annualSavingsInr={feasibility.annualSavingsInr}
            paybackYears={feasibility.paybackYears}
            flats={flats}
            splitMode={splitMode}
            splitSummary={communitySplit}
            onChangeFlats={setFlats}
            onChangeSplitMode={setSplitMode}
          />
        </div>
      </div>
    </div>
  );
}
