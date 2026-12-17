export type PanelOptionId = '1' | '2' | '3' | '4';

export interface SolarPanelSpec {
  id: PanelOptionId;
  code: string;
  name: string;
  shortLabel: string;
  pitch: string;

  // Lifespan & Warranty
  lifetimeYears: number;
  eolWarrantyPct: number;
  annualDegradationPct: number;

  // Physical Dimensions & Roof Footprint
  lengthM: number;
  widthM: number;
  physicalAreaSqM: number;
  spacingFactor: number;
  effectiveFootprintSqM: number;

  // Electrical Specs at STC (1000 W/m², 25°C cell temp)
  wattsPeak: number;
  vmpVolts: number;
  impRatedAmps: number;
  efficiencyPct: number;
  tempCoeffPmaxPctPerC: number; // % per °C
  tempCoeffImpPerC: number; // fractional per °C (~0.0005 / °C)
  noctCelsius: number; // Nominal Operating Cell Temp (45°C)
  isBifacial: boolean;
  nominalBifacialGainPct: number; // e.g., 12% nominal rear gain

  // India Benchmark Installed Cost (All-inclusive with inverter, mounting, wiring & GST)
  costPerKwpInr: number;
  costPerPanelInr: number;
}

export const SOLAR_PANELS: Record<PanelOptionId, SolarPanelSpec> = {
  '1': {
    id: '1',
    code: 'MONO-PERC-545',
    name: 'Mono PERC (Half-Cut)',
    shortLabel: 'Mono PERC',
    pitch:
      'Choose this for the best balance of upfront affordability and reliable daily output on a standard home or commercial roof.',

    lifetimeYears: 25,
    eolWarrantyPct: 84.8,
    annualDegradationPct: 0.55,

    lengthM: 2.278,
    widthM: 1.134,
    physicalAreaSqM: 2.58,
    spacingFactor: 1.25,
    effectiveFootprintSqM: 3.22,

    wattsPeak: 545,
    vmpVolts: 41.8,
    impRatedAmps: 13.04,
    efficiencyPct: 21.1,
    tempCoeffPmaxPctPerC: -0.35,
    tempCoeffImpPerC: 0.0005,
    noctCelsius: 45,
    isBifacial: false,
    nominalBifacialGainPct: 0,

    costPerKwpInr: 48000,
    costPerPanelInr: 26160,
  },

  '2': {
    id: '2',
    code: 'N-TOPCON-585',
    name: 'N-Type TOPCon',
    shortLabel: 'N-Type TOPCon',
    pitch:
      'Choose this to squeeze maximum electricity out of tight roof space while losing the least power during scorching summer heat.',

    lifetimeYears: 30,
    eolWarrantyPct: 87.4,
    annualDegradationPct: 0.4,

    lengthM: 2.278,
    widthM: 1.134,
    physicalAreaSqM: 2.58,
    spacingFactor: 1.25,
    effectiveFootprintSqM: 3.22,

    wattsPeak: 585,
    vmpVolts: 43.6,
    impRatedAmps: 13.42,
    efficiencyPct: 22.6,
    tempCoeffPmaxPctPerC: -0.29,
    tempCoeffImpPerC: 0.0005,
    noctCelsius: 45,
    isBifacial: false,
    nominalBifacialGainPct: 0,

    costPerKwpInr: 54000,
    costPerPanelInr: 31590,
  },

  '3': {
    id: '3',
    code: 'BIFACIAL-580',
    name: 'Bifacial (Mono / TOPCon)',
    shortLabel: 'Bifacial',
    pitch:
      'Choose this to harvest bonus electricity from reflected sunlight underneath elevated structures, pergolas, or white-coated terraces.',

    lifetimeYears: 30,
    eolWarrantyPct: 87.4,
    annualDegradationPct: 0.4,

    lengthM: 2.278,
    widthM: 1.134,
    physicalAreaSqM: 2.58,
    spacingFactor: 1.35,
    effectiveFootprintSqM: 3.48,

    wattsPeak: 580, // ~650 Wp effective with 12% bifacial albedo gain
    vmpVolts: 43.3,
    impRatedAmps: 13.4, // ~15.01 A effective with 12% rear gain
    efficiencyPct: 22.4,
    tempCoeffPmaxPctPerC: -0.29,
    tempCoeffImpPerC: 0.0005,
    noctCelsius: 45,
    isBifacial: true,
    nominalBifacialGainPct: 12,

    costPerKwpInr: 58500,
    costPerPanelInr: 33930,
  },

  '4': {
    id: '4',
    code: 'POLY-335',
    name: 'Polycrystalline (Legacy Baseline)',
    shortLabel: 'Polycrystalline',
    pitch:
      'Choose this only when minimizing initial hardware cost on a large, open plot matters more than high efficiency or roof space.',

    lifetimeYears: 20,
    eolWarrantyPct: 80.0,
    annualDegradationPct: 0.7,

    lengthM: 1.956,
    widthM: 0.992,
    physicalAreaSqM: 1.94,
    spacingFactor: 1.25,
    effectiveFootprintSqM: 2.43,

    wattsPeak: 335,
    vmpVolts: 38.0,
    impRatedAmps: 8.82,
    efficiencyPct: 17.2,
    tempCoeffPmaxPctPerC: -0.4,
    tempCoeffImpPerC: 0.0005,
    noctCelsius: 45,
    isBifacial: false,
    nominalBifacialGainPct: 0,

    costPerKwpInr: 41000,
    costPerPanelInr: 13735,
  },
};

export const SOLAR_PANEL_LIST: SolarPanelSpec[] = [
  SOLAR_PANELS['1'],
  SOLAR_PANELS['2'],
  SOLAR_PANELS['3'],
  SOLAR_PANELS['4'],
];

export const ENGINEERING_CONSTANTS = {
  usableRoofFactor: 0.85, // 15% parapet & obstruction setback
  systemPerformanceRatio: 0.8, // Inverter, wiring & mismatch losses
  defaultTariffInrPerKwh: 7.5,
  costSplit: {
    modules: 0.62,
    inverterAndBos: 0.23,
    mountingAndInstall: 0.15,
  },
} as const;
