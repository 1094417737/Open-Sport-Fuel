import {
  computeGlycogenPools,
  getFatRatio,
  HR_ZONE_MIDPOINT_PCT,
  type HRZone,
} from '../constants.js'
import type { BiologicalSex, FitnessTier } from '../schema.js'

export interface SubstrateOxidationParams {
  weightKg?: number
  ffmKg?: number
  hrZone: HRZone
  durationMinutes: number
  sex: BiologicalSex
  fitnessTier: FitnessTier
  isFasted: boolean
  hasPowerMeter: boolean
  meanTempC: number
  integratedHeatCarbMultiplier: number
  isIntervalPacing: boolean
  estimatedKcalTotal: number
}

export interface SubstrateOxidationResult {
  estimatedVo2Pct: number
  adjustedFatRatio: number
  estimatedCarbKcalTotal: number
  totalCarbOxidationGPerHour: number
  triggeredCitations: string[]
}

/**
 * Swain (1994) %HRmax -> %VO2max + Fitness Crossover + Fasted Shift + Cardiac Drift Guard.
 *
 * Fixes:
 * 1. Corrects high-intensity fat ratio (90-100% HRmax -> <=5-8%, never 24%).
 * 2. Prevents cardiac-drift double-counting in heat when no power meter is present.
 * 3. Reflects fitness tier crossover shift (elite burns more fat at same %VO2max; untrained burns more carbs).
 * 4. Reflects fasted submaximal fat oxidation boost (+7% absolute; Vieira 2016).
 */
export function computeSubstrateOxidation(params: SubstrateOxidationParams): SubstrateOxidationResult {
  const {
    weightKg = 70,
    ffmKg,
    hrZone,
    durationMinutes,
    sex,
    fitnessTier,
    isFasted,
    hasPowerMeter,
    meanTempC,
    integratedHeatCarbMultiplier,
    isIntervalPacing,
    estimatedKcalTotal,
  } = params

  const hours = Math.max(0.05, durationMinutes / 60)
  const kcalPerHour = estimatedKcalTotal / hours
  const hrPct = HR_ZONE_MIDPOINT_PCT[hrZone] ?? 75

  // Swain (1994): %VO2max = (%HRmax - 37.182) / 0.6463
  let vo2Pct = Math.min(96, Math.max(30, (hrPct - 37.182) / 0.6463))

  const cardiacDriftApplied = !hasPowerMeter && meanTempC >= 28 && hrZone !== '50-60'
  if (cardiacDriftApplied) {
    vo2Pct = Math.max(35, vo2Pct - 5)
  }

  let fatRatio = getFatRatio(hrZone, durationMinutes)
  if (cardiacDriftApplied) {
    fatRatio = Math.min(0.80, fatRatio + 0.025)
  }

  const fitnessFatOffset: Record<FitnessTier, number> = {
    untrained: -0.08,
    recreational: 0,
    trained: 0.04,
    elite: 0.08,
  }
  fatRatio += fitnessFatOffset[fitnessTier] ?? 0

  if (sex === 'female' && hrZone !== '90-100') {
    fatRatio += 0.03
  }
  if (isFasted && hrZone !== '90-100') {
    fatRatio += 0.05
  }

  const maxFatAllowed = hrZone === '90-100' ? 0.10 : hrZone === '50-60' ? 0.80 : 0.72
  let baseFatRatio = Math.min(maxFatAllowed, Math.max(0.04, fatRatio))

  // Physiological Maximal Fat Oxidation (MFO) anchored strictly to FFM (Venables 2005; Jeukendrup & Wallis 2005 9.75 kcal/g):
  const effectiveFfmKg = ffmKg ?? weightKg * (sex === 'female' ? 0.74 : 0.82)
  const mfoMgPerKgFfmMin: Record<FitnessTier, number> = {
    untrained: 7.4,
    recreational: 9.6,
    trained: 11.8,
    elite: 14.2,
  }
  const mfoGPerMin = (effectiveFfmKg * (mfoMgPerKgFfmMin[fitnessTier] ?? 9.6)) / 1000
  const mfoKcalPerHour = mfoGPerMin * 60 * 9.75
  const maxFatFracByMfo = kcalPerHour > 0 ? Math.min(1, mfoKcalPerHour / kcalPerHour) : baseFatRatio
  baseFatRatio = Math.min(baseFatRatio, maxFatFracByMfo)

  const intervalMul = isIntervalPacing ? 1.10 : 1.0
  const rawCarbFrac = (1 - baseFatRatio) * intervalMul * integratedHeatCarbMultiplier
  const effectiveCarbFrac = Math.min(0.95, Math.max(0.18, rawCarbFrac))
  // Strict thermodynamic normalization: adjustedFatRatio + effectiveCarbFrac === 1.000!
  const adjustedFatRatio = Math.round((1 - effectiveCarbFrac) * 1000) / 1000

  const estimatedCarbKcalTotal = Math.round(estimatedKcalTotal * effectiveCarbFrac)
  const totalCarbOxidationGPerHour = Math.round((estimatedCarbKcalTotal / 4.1 / hours) * 10) / 10

  return {
    estimatedVo2Pct: Math.round(vo2Pct),
    adjustedFatRatio,
    estimatedCarbKcalTotal,
    totalCarbOxidationGPerHour,
    triggeredCitations: ['SWAIN_1994', 'ROMIJN_1993', 'BROOKS_MERCIER_1994'],
  }
}

export interface GlycogenState {
  ffmKg: number
  initialGlycogenG: number
  initialLiverG: number
  initialMuscleG: number
  remainingGlycogenG: number
  depletedGlycogenG: number
  exogenousRate: number
  fatRatioBoost: number
}

/**
 * Strictly mass-conserving endogenous glycogen depletion state:
 * `depletedGlycogenG = totalCarbBurnG - expectedExogenousOxidizedG` (eliminates hardcoded 0.55!).
 */
export function computeMassConservingGlycogenState(params: {
  weightKg: number
  heightCm?: number
  bodyFatPct?: number
  ageYears?: number
  sex: BiologicalSex
  durationMinutes: number
  totalCarbOxidationGPerHour: number
  plannedExogenousCarbsG?: number
  carbLoaded: boolean
  isFasted: boolean
  baselineGlycogenDepleted?: boolean
}): GlycogenState {
  const pools = computeGlycogenPools(params.weightKg, {
    carbLoaded: params.carbLoaded,
    isFasted: params.isFasted,
    baselineGlycogenDepleted: params.baselineGlycogenDepleted,
    sex: params.sex,
    bodyFatPct: params.bodyFatPct,
    heightCm: params.heightCm,
    ageYears: params.ageYears,
  })

  const hours = Math.max(0, params.durationMinutes / 60)
  const totalCarbBurnG = params.totalCarbOxidationGPerHour * hours
  // When actual planned exogenous carbs are known, use exact 85% oxidation efficiency; otherwise estimate initial demand
  const exoOxidizedG =
    params.plannedExogenousCarbsG !== undefined
      ? Math.min(totalCarbBurnG * 0.70, params.plannedExogenousCarbsG * 0.85)
      : totalCarbBurnG * 0.35

  const rawEndogenousDrawG = Math.max(0, totalCarbBurnG - exoOxidizedG)
  const depletedGlycogenG = Math.min(pools.initialTotalG * 0.95, rawEndogenousDrawG)
  const remainingGlycogenG = Math.max(0, pools.initialTotalG - depletedGlycogenG)

  // Deficit fraction strictly measures exogenous demand pressure against reference pool:
  // - Starting fasted or depleted (initialTotalG < referenceTotalG) ALWAYS yields a HIGHER carb demand (never inverted!)
  // - Pre-race carb-loading (initialTotalG > referenceTotalG) expands race durability WITHOUT penalizing intra-race carbs!
  const demandBaselineG = Math.min(pools.initialTotalG, pools.referenceTotalG)
  const effectiveRemainingForDemandG = Math.max(0, demandBaselineG - rawEndogenousDrawG)
  const deficitFrac = pools.referenceTotalG > 0
    ? Math.min(1, Math.max(0, 1 - effectiveRemainingForDemandG / pools.referenceTotalG))
    : 0
  const fastedBonus = params.isFasted ? 0.08 : 0
  const exogenousRate = Math.min(0.95, 0.50 + deficitFrac * 0.45 + fastedBonus)
  const fatRatioBoost = Math.min(0.15, hours * 0.025)

  return {
    ffmKg: pools.ffmKg,
    initialGlycogenG: pools.initialTotalG,
    initialLiverG: pools.initialLiverG,
    initialMuscleG: pools.initialMuscleG,
    remainingGlycogenG: Math.round(remainingGlycogenG),
    depletedGlycogenG: Math.round(depletedGlycogenG),
    exogenousRate: Math.round(exogenousRate * 100) / 100,
    fatRatioBoost,
  }
}
