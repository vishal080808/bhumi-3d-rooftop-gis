import {
  ENGINEERING_CONSTANTS,
  type SolarPanelSpec,
} from '../data/solarPanels';

export interface SolarEngineeringInput {
  grossRoofAreaSqM: number;
  latitude: number;
  pitchDeg?: number;
  azimuthDeg?: number;
  usableRoofFactor?: number;
  systemPerformanceRatio?: number;
  ambientTempC: number;
  irradianceWm2: number;
  peakSunHoursPerDay: number;
  tariffInrPerKwh: number;
  bifacialGainPctOverride?: number;
  applyResidentialSubsidy?: boolean;
  carbonOffsetFactorKgPerMwh?: number;
  chosenPanelCount?: number;
}

export interface SolarEngineeringOutput {
  panel: SolarPanelSpec;

  // Geometry & Array Sizing
  grossRoofAreaSqM: number;
  usableRoofAreaSqM: number;
  usableRoofFactor: number;
  modulePhysicalAreaSqM: number;
  moduleEffectiveFootprintSqM: number;
  maxPanels: number;
  panelCount: number;
  actualModuleAreaSqM: number;
  roofCoveragePct: number;

  // Capacity (STC vs Bifacial Effective)
  activeBifacialGainPct: number;
  effectiveWattsPerPanel: number;
  dcCapacityKwp: number;
  effectiveDcCapacityKwp: number;

  // Climate Thermal & Electrical Current Telemetry
  ambientTempC: number;
  irradianceWm2: number;
  cellTempC: number;
  deltaTempFromStcC: number;
  tempDeratePmaxPct: number;
  tempDerateFactor: number;
  orientationFactor: number;

  stcModuleImpAmps: number;
  stcModuleVmpVolts: number;
  climateModuleImpAmps: number;
  climateModuleVmpVolts: number;

  // String & Array Architecture
  panelsPerString: number;
  parallelStrings: number;
  stringVoltageVmp: number;
  arrayOperatingCurrentAmps: number;
  totalParallelCurrentAmps: number;
  instantaneousAcPowerKw: number;

  // Energy Yield & Lifecycle Degradation
  dailyGenerationKwh: number;
  annualGenerationKwh: number;
  specificYieldKwhPerKwp: number;
  lifetimeTotalKwh: number;
  eolExpectedPct: number;
  annualCo2OffsetTonnes: number;

  // Financial Model (INR)
  tariffInrPerKwh: number;
  grossCapexInr: number;
  subsidyInr: number;
  netCapexInr: number;
  capexBreakdown: {
    modulesInr: number;
    inverterAndBosInr: number;
    mountingAndInstallInr: number;
  };
  monthlySavingsInr: number;
  annualSavingsInr: number;
  paybackYears: number;
  lifetimeGrossSavingsInr: number;
  netLifetimeProfitInr: number;
  lcoeInrPerKwh: number;
}

/**
 * Estimates PM Surya Ghar Muft Bijli Yojana central residential subsidy (INR)
 * for grid-connected rooftop solar in India:
 * - ₹30,000/kW up to 2 kW
 * - ₹18,000/kW for additional capacity up to 3 kW
 * - Capped at ₹78,000 for systems >= 3 kW
 */
export function computePmSuryaGharSubsidyInr(dcCapacityKwp: number): number {
  if (dcCapacityKwp <= 0) return 0;
  if (dcCapacityKwp <= 2) return Math.round(dcCapacityKwp * 30000);
  if (dcCapacityKwp <= 3) {
    return Math.round(60000 + (dcCapacityKwp - 2) * 18000);
  }
  return 78000;
}

/**
 * Computes orientation loss/gain factor for Indian latitudes based on roof pitch & azimuth.
 * Flat roofs (< 5 deg) are assumed mounted on tilted frames facing true South (~15 deg).
 */
export function computeOrientationFactor(
  latitude: number,
  pitchDeg?: number,
  azimuthDeg?: number
): number {
  if (pitchDeg === undefined || azimuthDeg === undefined) return 0.98;
  if (pitchDeg < 5) return 0.98; // Ballasted / elevated tilt structure facing South

  const idealTilt = Math.min(30, Math.max(10, Math.abs(latitude) * 0.85));
  const tiltDelta = Math.abs(pitchDeg - idealTilt);

  // Shortest angular distance from South (180 deg)
  const normAz = ((azimuthDeg % 360) + 360) % 360;
  const azDeltaFromSouth = Math.abs(normAz - 180);

  const tiltPenalty = Math.min(0.14, tiltDelta * 0.0022);
  const azPenalty =
    Math.min(0.24, (azDeltaFromSouth / 180) * 0.22 * (pitchDeg / 30));

  return Number(Math.max(0.68, 1 - tiltPenalty - azPenalty).toFixed(3));
}

export function computeSolarFeasibility(
  panel: SolarPanelSpec,
  input: SolarEngineeringInput
): SolarEngineeringOutput {
  const usableRoofFactor =
    input.usableRoofFactor ?? ENGINEERING_CONSTANTS.usableRoofFactor;
  const systemPr =
    input.systemPerformanceRatio ??
    ENGINEERING_CONSTANTS.systemPerformanceRatio;

  const grossRoofAreaSqM = Math.max(0, input.grossRoofAreaSqM);
  const usableRoofAreaSqM = grossRoofAreaSqM * usableRoofFactor;

  const modulePhysicalAreaSqM = panel.lengthM * panel.widthM;
  const moduleEffectiveFootprintSqM =
    modulePhysicalAreaSqM * panel.spacingFactor;

  const maxPanels = Math.max(
    0,
    Math.floor(usableRoofAreaSqM / moduleEffectiveFootprintSqM)
  );

  const panelCount =
    maxPanels === 0
      ? 0
      : input.chosenPanelCount !== undefined
        ? Math.max(1, Math.min(maxPanels, Math.round(input.chosenPanelCount)))
        : maxPanels;

  const actualModuleAreaSqM = panelCount * modulePhysicalAreaSqM;
  const roofCoveragePct =
    grossRoofAreaSqM > 0
      ? (actualModuleAreaSqM / grossRoofAreaSqM) * 100
      : 0;

  const activeBifacialGainPct = panel.isBifacial
    ? input.bifacialGainPctOverride ?? panel.nominalBifacialGainPct
    : 0;

  const effectiveWattsPerPanel =
    panel.wattsPeak * (1 + activeBifacialGainPct / 100);
  const dcCapacityKwp = (panelCount * panel.wattsPeak) / 1000;
  const effectiveDcCapacityKwp = (panelCount * effectiveWattsPerPanel) / 1000;

  // NOCT Thermal Model: T_cell = T_amb + ((NOCT - 20) / 800) * G
  const irradianceWm2 = Math.max(0, input.irradianceWm2);
  const cellTempC =
    input.ambientTempC + ((panel.noctCelsius - 20) / 800) * irradianceWm2;
  const deltaTempFromStcC = cellTempC - 25;

  const tempDeratePmaxPct = panel.tempCoeffPmaxPctPerC * deltaTempFromStcC;
  const tempDerateFactor = Math.max(0.55, 1 + tempDeratePmaxPct / 100);
  const orientationFactor = computeOrientationFactor(
    input.latitude,
    input.pitchDeg,
    input.azimuthDeg
  );

  // Climate-adjusted operating current & voltage
  const climateModuleImpAmps =
    panel.impRatedAmps *
    (irradianceWm2 / 1000) *
    (1 + panel.tempCoeffImpPerC * deltaTempFromStcC) *
    (1 + activeBifacialGainPct / 100);

  // Standard crystalline Si Vmp thermal drift (~ -0.30% / °C)
  const climateModuleVmpVolts =
    irradianceWm2 > 15
      ? panel.vmpVolts * Math.max(0.7, 1 - 0.003 * deltaTempFromStcC)
      : 0;

  // String sizing: target ~350V DC (small residential < 10 panels) or ~580V DC (commercial)
  const targetBusV = panelCount >= 12 ? 580 : 340;
  const idealPerString = Math.max(1, Math.round(targetBusV / panel.vmpVolts));
  const panelsPerString =
    panelCount === 0 ? 0 : Math.min(panelCount, idealPerString);
  const parallelStrings =
    panelCount === 0 || panelsPerString === 0
      ? 0
      : Math.ceil(panelCount / panelsPerString);

  const stringVoltageVmp = panelsPerString * climateModuleVmpVolts;
  const arrayOperatingCurrentAmps = parallelStrings * climateModuleImpAmps;
  const totalParallelCurrentAmps = panelCount * climateModuleImpAmps;

  const instantaneousAcPowerKw =
    (panelCount * climateModuleVmpVolts * climateModuleImpAmps * systemPr) /
    1000;

  // Annual Energy Generation (Year 1 AC)
  const annualGenerationKwh =
    effectiveDcCapacityKwp *
    input.peakSunHoursPerDay *
    365 *
    systemPr *
    tempDerateFactor *
    orientationFactor;

  const dailyGenerationKwh = annualGenerationKwh / 365;
  const specificYieldKwhPerKwp =
    dcCapacityKwp > 0 ? annualGenerationKwh / dcCapacityKwp : 0;

  // Multi-year cumulative yield with annual panel degradation
  let lifetimeTotalKwh = 0;
  const annualDegFactor = 1 - panel.annualDegradationPct / 100;
  for (let yr = 0; yr < panel.lifetimeYears; yr++) {
    lifetimeTotalKwh += annualGenerationKwh * Math.pow(annualDegFactor, yr);
  }
  const eolExpectedPct =
    100 * Math.pow(annualDegFactor, Math.max(0, panel.lifetimeYears - 1));

  // India CEA grid emission factor default ~ 716 kg CO2 / MWh
  const co2Factor = input.carbonOffsetFactorKgPerMwh ?? 716;
  const annualCo2OffsetTonnes = (annualGenerationKwh / 1000) * (co2Factor / 1000);

  // Financials (INR)
  const grossCapexInr = panelCount * panel.costPerPanelInr;
  const subsidyInr = input.applyResidentialSubsidy
    ? computePmSuryaGharSubsidyInr(dcCapacityKwp)
    : 0;
  const netCapexInr = Math.max(0, grossCapexInr - subsidyInr);

  const capexBreakdown = {
    modulesInr: Math.round(grossCapexInr * ENGINEERING_CONSTANTS.costSplit.modules),
    inverterAndBosInr: Math.round(
      grossCapexInr * ENGINEERING_CONSTANTS.costSplit.inverterAndBos
    ),
    mountingAndInstallInr: Math.round(
      grossCapexInr * ENGINEERING_CONSTANTS.costSplit.mountingAndInstall
    ),
  };

  const annualSavingsInr = annualGenerationKwh * input.tariffInrPerKwh;
  const monthlySavingsInr = annualSavingsInr / 12;
  const paybackYears =
    annualSavingsInr > 0 ? netCapexInr / annualSavingsInr : 0;
  const lifetimeGrossSavingsInr = lifetimeTotalKwh * input.tariffInrPerKwh;
  const netLifetimeProfitInr = lifetimeGrossSavingsInr - netCapexInr;
  const lcoeInrPerKwh =
    lifetimeTotalKwh > 0 ? netCapexInr / lifetimeTotalKwh : 0;

  return {
    panel,
    grossRoofAreaSqM,
    usableRoofAreaSqM,
    usableRoofFactor,
    modulePhysicalAreaSqM,
    moduleEffectiveFootprintSqM,
    maxPanels,
    panelCount,
    actualModuleAreaSqM,
    roofCoveragePct,
    activeBifacialGainPct,
    effectiveWattsPerPanel,
    dcCapacityKwp,
    effectiveDcCapacityKwp,
    ambientTempC: input.ambientTempC,
    irradianceWm2,
    cellTempC,
    deltaTempFromStcC,
    tempDeratePmaxPct,
    tempDerateFactor,
    orientationFactor,
    stcModuleImpAmps: panel.impRatedAmps,
    stcModuleVmpVolts: panel.vmpVolts,
    climateModuleImpAmps,
    climateModuleVmpVolts,
    panelsPerString,
    parallelStrings,
    stringVoltageVmp,
    arrayOperatingCurrentAmps,
    totalParallelCurrentAmps,
    instantaneousAcPowerKw,
    dailyGenerationKwh,
    annualGenerationKwh,
    specificYieldKwhPerKwp,
    lifetimeTotalKwh,
    eolExpectedPct,
    annualCo2OffsetTonnes,
    tariffInrPerKwh: input.tariffInrPerKwh,
    grossCapexInr,
    subsidyInr,
    netCapexInr,
    capexBreakdown,
    monthlySavingsInr,
    annualSavingsInr,
    paybackYears,
    lifetimeGrossSavingsInr,
    netLifetimeProfitInr,
    lcoeInrPerKwh,
  };
}

export function formatInr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function formatInrCompact(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1e7) {
    return `${sign}₹${(abs / 1e7).toFixed(2)} Cr`;
  }
  if (abs >= 1e5) {
    return `${sign}₹${(abs / 1e5).toFixed(2)} L`;
  }
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
}

export interface SunlightFeasibilityVerdict {
  code: 'OPTIMAL_SOLAR' | 'VIABLE_STANDARD' | 'HYBRID_RECOMMENDED' | 'GRID_PRIORITY';
  headline: string;
  recommendation: string;
  avgDirectSunHours: number;
  thresholdMinHours: number;
  thresholdOptimalHours: number;
  sunDeficitHours: number;
  isFinanciallyNecessary: boolean;
  lcoeAdvantageInr: number;
}

export function evaluateSunlightFeasibility(
  avgDirectSunHours: number,
  seasonalConsistencyPct: number,
  feasibility: SolarEngineeringOutput
): SunlightFeasibilityVerdict {
  const thresholdMinHours = 6.0;
  const thresholdOptimalHours = 7.0;
  const sunDeficitHours = Number(
    Math.max(0, thresholdMinHours - avgDirectSunHours).toFixed(1)
  );
  const lcoeAdvantageInr = Number(
    (feasibility.tariffInrPerKwh - feasibility.lcoeInrPerKwh).toFixed(2)
  );
  const economical =
    feasibility.paybackYears > 0 &&
    feasibility.paybackYears <= 7.5 &&
    lcoeAdvantageInr > 1.0;

  if (avgDirectSunHours >= thresholdOptimalHours && economical) {
    return {
      code: 'OPTIMAL_SOLAR',
      headline: 'FULL ROOFTOP PV RECOMMENDED — HIGH DIRECT INSOLATION',
      recommendation: `Site averages ${avgDirectSunHours.toFixed(1)} hrs/day direct sunlight (exceeds 7.0 hr/day optimal threshold) with ₹${lcoeAdvantageInr.toFixed(2)}/kWh LCOE margin over grid tariff. Full grid-tied array (${feasibility.panelCount} modules, ${feasibility.paybackYears.toFixed(1)} yr payback) is technically and financially justified.`,
      avgDirectSunHours,
      thresholdMinHours,
      thresholdOptimalHours,
      sunDeficitHours: 0,
      isFinanciallyNecessary: true,
      lcoeAdvantageInr,
    };
  }

  if (avgDirectSunHours >= thresholdMinHours && economical) {
    return {
      code: 'VIABLE_STANDARD',
      headline: 'VIABLE SOLAR INSTALLATION — VERIFY PARAPET SHADING',
      recommendation: `Site averages ${avgDirectSunHours.toFixed(1)} hrs/day direct sunlight (within 6.0–7.0 hr/day window, ${seasonalConsistencyPct}% seasonal consistency). Net-metered PV achieves ${feasibility.paybackYears.toFixed(1)} yr payback; keep 15% parapet setback and avoid adjacent high-rise shadow zones.`,
      avgDirectSunHours,
      thresholdMinHours,
      thresholdOptimalHours,
      sunDeficitHours: 0,
      isFinanciallyNecessary: true,
      lcoeAdvantageInr,
    };
  }

  if (avgDirectSunHours >= 4.2 && economical) {
    return {
      code: 'HYBRID_RECOMMENDED',
      headline: 'BELOW 6.0 HR/DAY BENCHMARK — HYBRID PV + GRID ASSIST',
      recommendation: `Direct sunlight averages ${avgDirectSunHours.toFixed(1)} hrs/day (${sunDeficitHours.toFixed(1)} hrs below 6.0 hr threshold due to cloud cover/monsoon). Standalone off-grid solar is NOT sufficient; deploy hybrid PV + utility grid tie (or resize array below max fit) to capture ₹${lcoeAdvantageInr.toFixed(2)}/kWh tariff offset.`,
      avgDirectSunHours,
      thresholdMinHours,
      thresholdOptimalHours,
      sunDeficitHours,
      isFinanciallyNecessary: true,
      lcoeAdvantageInr,
    };
  }

  return {
    code: 'GRID_PRIORITY',
    headline: 'INSUFFICIENT DIRECT INSOLATION — GRID-ONLY PRIORITY',
    recommendation: `Direct sunlight is ${avgDirectSunHours.toFixed(1)} hrs/day (${sunDeficitHours.toFixed(1)} hrs below 6.0 hr benchmark) or payback (${feasibility.paybackYears.toFixed(1)} yrs) exceeds economic viability. Full rooftop PV installation is NOT recommended; remain on utility grid or limit to critical-load backup.`,
    avgDirectSunHours,
    thresholdMinHours,
    thresholdOptimalHours,
    sunDeficitHours,
    isFinanciallyNecessary: false,
    lcoeAdvantageInr,
  };
}

export type RelayMode =
  | 'SOLAR_ISLAND'
  | 'HYBRID_ASSIST'
  | 'CLOUD_BUFFER'
  | 'GRID_PRIORITY';

export interface SmartGridRelayState {
  mode: RelayMode;
  reason: string;
  pvGenerationKw: number;
  buildingLoadKw: number;
  netBalanceKw: number;
  gridExchangeKw: number; // + = import from grid, - = export to grid
  bessFlowKw: number; // + = charging, - = discharging
  relays: {
    pvInverter: 'CLOSED_MPPT' | 'CURTAILED' | 'STANDBY_OPEN';
    bessContactor: 'CHARGING' | 'DISCHARGING' | 'FLOAT_IDLE';
    utilityGridTie: 'ISOLATED_EXPORT' | 'PARALLEL_IMPORT' | 'GRID_FEED';
  };
  hourlyGridCostDeltaInr: number;
}

export function evaluateSmartGridRelay(params: {
  pvGenerationKw: number;
  buildingLoadKw: number;
  irradianceWm2: number;
  cloudCoverPct: number;
  batterySocPct: number;
  tariffInrPerKwh: number;
  autoMode: boolean;
  manualOverrideMode?: RelayMode;
}): SmartGridRelayState {
  const {
    pvGenerationKw,
    buildingLoadKw,
    irradianceWm2,
    cloudCoverPct,
    batterySocPct,
    tariffInrPerKwh,
    autoMode,
    manualOverrideMode,
  } = params;

  const netBalanceKw = Number((pvGenerationKw - buildingLoadKw).toFixed(2));
  let mode: RelayMode = 'GRID_PRIORITY';
  let reason = '';

  if (!autoMode && manualOverrideMode) {
    mode = manualOverrideMode;
    reason = `Manual operator override active (${manualOverrideMode}).`;
  } else if (irradianceWm2 < 45 || pvGenerationKw < 0.25) {
    if (batterySocPct > 25 && buildingLoadKw > 0) {
      mode = 'CLOUD_BUFFER';
      reason = `Irradiance ${irradianceWm2} W/m² below inverter cut-in; BESS discharging buffer to reduce utility draw.`;
    } else {
      mode = 'GRID_PRIORITY';
      reason = `Irradiance ${irradianceWm2} W/m² insufficient for PV generation; utility grid carrying building load.`;
    }
  } else if (netBalanceKw >= 0 && cloudCoverPct < 45) {
    mode = 'SOLAR_ISLAND';
    reason = `PV (${pvGenerationKw.toFixed(1)} kW) exceeds load (${buildingLoadKw.toFixed(1)} kW) at ${cloudCoverPct}% cloud cover; surplus charging BESS / exporting.`;
  } else if (cloudCoverPct >= 55 && batterySocPct > 20) {
    mode = 'CLOUD_BUFFER';
    reason = `Transient cloud cover (${cloudCoverPct}%) detected; BESS buffering DC bus alongside PV (${pvGenerationKw.toFixed(1)} kW).`;
  } else {
    mode = 'HYBRID_ASSIST';
    reason = `PV (${pvGenerationKw.toFixed(1)} kW) supplying base daytime load while utility grid supplements ${(buildingLoadKw - pvGenerationKw).toFixed(1)} kW deficit.`;
  }

  let bessFlowKw = 0;
  let gridExchangeKw = 0;
  let relays: SmartGridRelayState['relays'];

  if (mode === 'SOLAR_ISLAND') {
    const surplus = Math.max(0, netBalanceKw);
    const chargeCap = batterySocPct < 95 ? Math.min(surplus, buildingLoadKw * 0.6 + 5) : 0;
    bessFlowKw = Number(chargeCap.toFixed(2));
    gridExchangeKw = Number((-(surplus - chargeCap)).toFixed(2));
    relays = {
      pvInverter: 'CLOSED_MPPT',
      bessContactor: chargeCap > 0.1 ? 'CHARGING' : 'FLOAT_IDLE',
      utilityGridTie: gridExchangeKw < -0.1 ? 'ISOLATED_EXPORT' : 'ISOLATED_EXPORT',
    };
  } else if (mode === 'CLOUD_BUFFER') {
    const deficit = Math.max(0, buildingLoadKw - pvGenerationKw);
    const discharge = batterySocPct > 15 ? Math.min(deficit, buildingLoadKw * 0.55 + 4) : 0;
    bessFlowKw = Number((-discharge).toFixed(2));
    gridExchangeKw = Number(Math.max(0, deficit - discharge).toFixed(2));
    relays = {
      pvInverter: pvGenerationKw >= 0.25 ? 'CLOSED_MPPT' : 'STANDBY_OPEN',
      bessContactor: discharge > 0.1 ? 'DISCHARGING' : 'FLOAT_IDLE',
      utilityGridTie: gridExchangeKw > 0.1 ? 'PARALLEL_IMPORT' : 'ISOLATED_EXPORT',
    };
  } else if (mode === 'HYBRID_ASSIST') {
    const deficit = Math.max(0, buildingLoadKw - pvGenerationKw);
    bessFlowKw = 0;
    gridExchangeKw = Number(deficit.toFixed(2));
    relays = {
      pvInverter: 'CLOSED_MPPT',
      bessContactor: 'FLOAT_IDLE',
      utilityGridTie: 'PARALLEL_IMPORT',
    };
  } else {
    bessFlowKw = 0;
    gridExchangeKw = Number(buildingLoadKw.toFixed(2));
    relays = {
      pvInverter: 'STANDBY_OPEN',
      bessContactor: 'FLOAT_IDLE',
      utilityGridTie: 'GRID_FEED',
    };
  }

  const hourlyGridCostDeltaInr = Number(
    ((buildingLoadKw - gridExchangeKw) * tariffInrPerKwh).toFixed(2)
  );

  return {
    mode,
    reason,
    pvGenerationKw: Number(pvGenerationKw.toFixed(2)),
    buildingLoadKw: Number(buildingLoadKw.toFixed(2)),
    netBalanceKw,
    gridExchangeKw,
    bessFlowKw,
    relays,
    hourlyGridCostDeltaInr,
  };
}
