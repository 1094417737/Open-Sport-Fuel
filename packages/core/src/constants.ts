/**
 * Validated Physiological Constants & Continuous Modifiers (v0.3)
 *
 * Cleaned of hallucinated references (AIZAWA_2009 removed) and aligned with
 * FFM-based liver/muscle glycogen bounds & Swain/Minetti/Cramer-Jay physics.
 */

/**
 * Single Source of Truth SDK Version (v0.4.0)
 */
export const SDK_VERSION = '0.4.0'

/**
 * Shared Sweat Rate Environmental & Physiological Covariate Multiplier.
 * Used identically by `calibration.ts` (inverse division) and `endurance.ts` (forward multiplication)
 * to guarantee algebraic round-trip consistency: `predict(calibrate(obs)) === obs`.
 */
export function computeSweatCovariateMultiplier(params: {
  tempC: number
  maxTempC?: number
  humidityPct?: number
  hrZone?: HRZone
  sportSweatFactor?: number
  loadSweatMultiplier?: number
  isIndoor?: boolean
  heatAcclimated?: boolean
}): number {
  const {
    tempC,
    maxTempC = tempC,
    humidityPct,
    hrZone = '70-80',
    sportSweatFactor = 1.0,
    loadSweatMultiplier = 1.0,
    isIndoor = false,
    heatAcclimated = false,
  } = params

  let tempMul = 1.0
  if (isIndoor) {
    if (tempC > 20) tempMul = Math.min(1.6, 1 + (tempC - 20) * 0.025)
  } else {
    if (tempC > 20) tempMul = Math.min(2.2, 1 + (tempC - 20) * 0.04)
    else if (tempC < 20) tempMul = Math.max(0.55, 1 - (20 - tempC) * 0.025)
  }

  const humMul =
    humidityPct !== undefined && humidityPct > 65 && tempC >= 18
      ? 1 + ((humidityPct - 65) / 35) * 0.25
      : 1.0

  const hrMulMap: Record<HRZone, number> = {
    '50-60': 0.78,
    '60-70': 0.90,
    '70-80': 1.0,
    '80-90': 1.14,
    '90-100': 1.26,
  }
  const hrMul = hrMulMap[hrZone] ?? 1.0
  const acclimMul = heatAcclimated === true && maxTempC >= 25 ? 1.12 : 1.0

  return Math.max(0.25, tempMul * humMul * hrMul * sportSweatFactor * loadSweatMultiplier * acclimMul)
}

export type HRZone = '50-60' | '60-70' | '70-80' | '80-90' | '90-100'
export type GITrainingLevel = 'Low' | 'Moderate' | 'Well'
export type SweatRateProfile = 'Low' | 'Normal' | 'High'
export type SweatSodiumProfile = 'light' | 'normal' | 'heavy'
export type HomemadeRatio = '1:0' | '2:1' | '1:0.8' | '1:1'
export type FuelForm = 'liquid' | 'gel' | 'solid_mixed'
export type WindLevel = 'calm' | 'moderate' | 'strong'
export type DraftingMode = 'solo' | 'mixed' | 'drafting'

export const HR_ZONE_MIDPOINT_PCT: Record<HRZone, number> = {
  '50-60': 55,
  '60-70': 65,
  '70-80': 75,
  '80-90': 85,
  '90-100': 94,
}

/**
 * Baseline fat oxidation fraction by %HRmax (Romijn 1993, Brooks & Mercier 1994, Swain 1994).
 * Corrected high-intensity zone ('90-100') to 0.05 (true CPT-1 inhibition above LT2!).
 */
export const FAT_BY_HR: Record<HRZone, number> = {
  '50-60': 0.80,
  '60-70': 0.65,
  '70-80': 0.44,
  '80-90': 0.18,
  '90-100': 0.05,
}

export function fatExemptionByHR(hrZone: HRZone): number {
  return Object.prototype.hasOwnProperty.call(FAT_BY_HR, hrZone) ? FAT_BY_HR[hrZone] : 0.44
}

export const MET_BY_HR: Record<HRZone, number> = {
  '50-60': 5.0,
  '60-70': 6.5,
  '70-80': 8.0,
  '80-90': 10.0,
  '90-100': 12.0,
}

export function metByHR(hrZone?: HRZone): number {
  if (!hrZone || !Object.prototype.hasOwnProperty.call(MET_BY_HR, hrZone)) return 8.0
  return MET_BY_HR[hrZone]
}

export const SWEAT_NA_MAP: Record<SweatSodiumProfile, number> = {
  light: 300,
  normal: 500,
  heavy: 1000,
}

export const GI_CARB_MODIFIER: Record<GITrainingLevel, { min: number; rec: number; max: number }> = {
  Low: { min: 0.70, rec: 0.85, max: 1.00 },
  Moderate: { min: 0.85, rec: 1.00, max: 1.15 },
  Well: { min: 1.00, rec: 1.15, max: 1.30 },
}

export const GI_FLUID_MAX: Record<GITrainingLevel, number> = {
  Low: 800,
  Moderate: 1000,
  Well: 1200,
}

export const SWEAT_PROFILE_MULTIPLIER: Record<SweatRateProfile, number> = {
  Low: 0.65,
  Normal: 1.0,
  High: 1.45,
}

export const WIND_SPEED_MPS: Record<WindLevel, number> = {
  calm: 0.5,
  moderate: 3.5,
  strong: 7.5,
}

/** Aerodynamic drag factor applied STRICTLY to the v^3 aerodynamic term in Martin (1998) cycling physics! */
export const DRAFTING_AERO_FACTOR: Record<DraftingMode, number> = {
  solo: 1.0,
  mixed: 0.78,
  drafting: 0.58,
}

export const RATIO_CARB_CEILING: Record<HomemadeRatio, number> = {
  '1:0': 60,
  '2:1': 90,
  '1:0.8': 120,
  '1:1': 105,
}

/**
 * Splanchnic blood flow factor by HR zone (Costa et al. 2017) — actively wired into core gut ceiling & BMS!
 */
export const SPLANCHNIC_FLOW_BY_HR: Record<HRZone, number> = {
  '50-60': 1.0,
  '60-70': 1.0,
  '70-80': 0.94,
  '80-90': 0.84,
  '90-100': 0.70,
}

export const SALT_PER_SODIUM = 2.5
export const HIGH_FLUID_WARN_ML_PER_HOUR = 800

/**
 * Continuous monotonic heat stress carbohydrate shift (Febbraio 1994).
 */
export function heatCarbMultiplier(tempC?: number): number {
  if (tempC === undefined || !Number.isFinite(tempC) || tempC <= 23) return 1.0
  if (tempC <= 28) return 1 + (tempC - 23) * 0.02
  if (tempC <= 35) return 1.10 + (tempC - 28) * 0.03
  return 1.31 + (tempC - 35) * 0.01
}

export function getFatRatio(hrZone: HRZone, durationMinutes: number): number {
  const base = fatExemptionByHR(hrZone)
  if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) return base
  const hours = durationMinutes / 60
  const durationBoost = hrZone === '90-100' ? Math.min(0.04, hours * 0.01) : Math.min(0.15, hours * 0.025)
  return Math.min(0.90, base + durationBoost)
}

/**
 * Smooth, continuous high-altitude carbohydrate boost (>2000m, zero jump discontinuity at 3500m!).
 */
export function altitudeCarbBoostPct(altitudeM?: number): number {
  if (altitudeM === undefined || !Number.isFinite(altitudeM) || altitudeM <= 2000) return 0
  return Math.min(20, Math.round(((altitudeM - 2000) / 1500) * 12))
}

/**
 * Late-stage neuromuscular fatigue metabolic compensation (Millet et al. 2011).
 */
export function fatigueMultiplier(currentWorkload: number, totalWorkload: number): number {
  if (totalWorkload <= 0 || !Number.isFinite(currentWorkload)) return 1.0
  const ratio = Math.min(1.0, Math.max(0, currentWorkload / totalWorkload))
  if (ratio <= 0.80) return 1.0
  return Math.round((1.0 + ((ratio - 0.80) / 0.20) * 0.10) * 100) / 100
}

/**
 * Estimates Lean Body Mass / Fat-Free Mass (FFM, kg) from bodyFatPct or heightCm (Boer 1984) or sex/age defaults.
 */
export function estimateFfmKg(
  weightKg: number,
  options: { bodyFatPct?: number; heightCm?: number; sex?: 'male' | 'female' | 'unspecified'; ageYears?: number } = {}
): number {
  let ffm: number
  if (options.bodyFatPct !== undefined && Number.isFinite(options.bodyFatPct)) {
    ffm = weightKg * (1 - options.bodyFatPct / 100)
  } else if (options.heightCm !== undefined && Number.isFinite(options.heightCm)) {
    // Boer (1984) lean body mass equation
    if (options.sex === 'female') {
      ffm = 0.252 * weightKg + 0.473 * options.heightCm - 48.3
    } else {
      ffm = 0.407 * weightKg + 0.267 * options.heightCm - 19.2
    }
  } else {
    const defaultBf = options.sex === 'female' ? 0.24 : options.sex === 'male' ? 0.16 : 0.20
    ffm = weightKg * (1 - defaultBf)
  }

  // Age-related sarcopenia adjustment above 60y (Janssen et al. 2000)
  if (options.ageYears !== undefined && options.ageYears > 60) {
    const sarcopeniaFactor = Math.max(0.75, 1 - (options.ageYears - 60) * 0.008)
    ffm *= sarcopeniaFactor
  }

  return Math.round(Math.min(weightKg * 0.95, Math.max(weightKg * 0.45, ffm)) * 10) / 10
}

export interface GlycogenPools {
  ffmKg: number
  referenceLiverG: number
  referenceMuscleG: number
  referenceTotalG: number
  initialLiverG: number
  initialMuscleG: number
  initialTotalG: number
}

/**
 * Single Source of Truth for active working-muscle + liver glycogen pools (v0.3 FFM-anchored).
 * - Hard biological cap on liver glycogen: [60, 120] g (Nilsson & Hultman 1973; Taylor 1996 13C-MRS).
 * - Active working-muscle glycogen scales with FFM (Areta & Hopkins 2018), never adipose tissue!
 */
export function computeGlycogenPools(
  weightKg: number,
  options: {
    carbLoaded?: boolean
    isFasted?: boolean
    baselineGlycogenDepleted?: boolean
    sex?: 'male' | 'female' | 'unspecified'
    bodyFatPct?: number
    heightCm?: number
    ageYears?: number
  } = {}
): GlycogenPools {
  const ffmKg = estimateFfmKg(weightKg, options)
  const carbLoadMuscleMul = options.carbLoaded ? 1.28 : 1.0

  // Biological liver ceiling strictly bounded [60, 120] g regardless of high BMI/weight
  const referenceLiverG = Math.min(120, Math.max(60, Math.round(ffmKg * 1.55)))
  // Active working-muscle glycogen (~4.8 g/kg FFM for normal fed state)
  const referenceMuscleG = Math.max(100, Math.round(ffmKg * 4.8))
  const referenceTotalG = referenceLiverG + referenceMuscleG

  let initialLiverG = options.isFasted ? Math.round(referenceLiverG * 0.38) : referenceLiverG
  let initialMuscleG = Math.round(
    referenceMuscleG * carbLoadMuscleMul * (options.isFasted ? 0.95 : 1.0)
  )

  if (options.baselineGlycogenDepleted) {
    initialLiverG = Math.round(initialLiverG * 0.55)
    initialMuscleG = Math.round(initialMuscleG * 0.65)
  }

  return {
    ffmKg,
    referenceLiverG,
    referenceMuscleG,
    referenceTotalG,
    initialLiverG,
    initialMuscleG,
    initialTotalG: initialLiverG + initialMuscleG,
  }
}

export function computeActiveGlycogenPoolG(
  weightKg: number,
  options: Parameters<typeof computeGlycogenPools>[1] = {}
): number {
  return computeGlycogenPools(weightKg, options).initialTotalG
}

/**
 * Metabolic water newly generated from glycogen oxidation (~0.555 ml/g) vs intracellular bound water (~2.7 ml/g).
 */
export function computeMetabolicWaterMl(depletedGlycogenG: number): number {
  if (!Number.isFinite(depletedGlycogenG) || depletedGlycogenG <= 0) return 0
  return Math.round(depletedGlycogenG * 0.555)
}

export function computeBoundWaterReleasedMl(depletedGlycogenG: number): number {
  if (!Number.isFinite(depletedGlycogenG) || depletedGlycogenG <= 0) return 0
  return Math.min(1080, Math.round(depletedGlycogenG * 2.7))
}

/**
 * Pandolf (1977) inspired load-carriage factors (applied cleanly to foot locomotion & torso thermal trap).
 */
export function computeLoadCarriageFactors(
  weightKg: number,
  packWeightKg: number,
  elevationGainM: number,
  durationMinutes: number
): { energyMultiplier: number; sweatMultiplier: number } {
  if (!Number.isFinite(packWeightKg) || packWeightKg <= 0 || weightKg <= 0) {
    return { energyMultiplier: 1.0, sweatMultiplier: 1.0 }
  }
  const loadRatio = packWeightKg / weightKg
  const climbRateMPerHour = durationMinutes > 0 ? elevationGainM / (durationMinutes / 60) : 0
  const uphillLoadPenalty = climbRateMPerHour >= 150 ? loadRatio * 0.35 : 0
  const energyMultiplier = Math.min(
    1.65,
    Math.round((1 + loadRatio * 0.85 + Math.pow(loadRatio, 2) * 0.4 + uphillLoadPenalty) * 100) / 100
  )
  const sweatMultiplier =
    packWeightKg >= 4
      ? Math.min(1.2, Math.round((1 + Math.min(0.2, loadRatio * 0.5)) * 100) / 100)
      : 1.0
  return { energyMultiplier, sweatMultiplier }
}
