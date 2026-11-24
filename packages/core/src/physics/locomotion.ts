import type { LocomotionClass, SportDefinition } from '../archetypes.js'
import {
  computeLoadCarriageFactors,
  DRAFTING_AERO_FACTOR,
  estimateFfmKg,
  HR_ZONE_MIDPOINT_PCT,
  metByHR,
  type DraftingMode,
  type HRZone,
} from '../constants.js'
import type { BiologicalSex, FitnessTier } from '../schema.js'

export type EnergyModelKind =
  | 'power_delta_efficiency'
  | 'foot_minetti_pandolf'
  | 'wheeled_martin_newton'
  | 'aquatic_hydrodynamic'
  | 'multi_stage_composite'
  | 'sport_met_capped'

export interface LocomotionEnergyInput {
  sport: SportDefinition
  weightKg: number
  heightCm?: number
  bodyFatPct?: number
  sex: BiologicalSex
  ageYears?: number
  vo2maxMlKgMin?: number
  fitnessTier: FitnessTier
  hrZone: HRZone
  durationMinutes: number
  distanceKm?: number
  powerWatts?: number
  elevationGainM: number
  elevationLossM?: number
  altitudeM?: number
  packWeightKg: number
  drafting?: DraftingMode
  meanTempC: number
  coldThermogenesisMultiplier: number
}

export interface LocomotionEnergyResult {
  energyModelUsed: EnergyModelKind
  estimatedKcalTotal: number
  bmrKcalTotal: number
  effectiveMet: number
  maxSustainableMet: number
  mechanicalEfficiency: number
  loadCarriage: { packWeightKg: number; energyMultiplier: number; sweatMultiplier: number }
  appliedDraftingSavingPct: number
  triggeredCitations: string[]
}

/**
 * Minetti et al. (2002) 5th-order polynomial net energy cost of running & walking (kcal / kg / km).
 * Slope i clamped to validated [-0.45, +0.45] bounds.
 */
export function minettiNetCostKcalPerKgKm(gradient: number, gait: 'run' | 'walk'): number {
  const i = Math.min(0.45, Math.max(-0.45, gradient))
  const jPerKgM =
    gait === 'run'
      ? 155.4 * Math.pow(i, 5) -
        30.4 * Math.pow(i, 4) -
        43.3 * Math.pow(i, 3) +
        46.3 * Math.pow(i, 2) +
        19.5 * i +
        3.6
      : 280.5 * Math.pow(i, 5) -
        58.7 * Math.pow(i, 4) -
        76.8 * Math.pow(i, 3) +
        51.9 * Math.pow(i, 2) +
        19.6 * i +
        2.5
  return Math.max(0.25, jPerKgM / 4.184)
}

/**
 * Estimates athlete's aerobic ceiling in METs accounting for fitness tier, age (Tanaka & Seals 2008),
 * and hypobaric hypoxia above 1500m (Wehrlin & Hallén 2006: -6.3% / 1000m).
 */
export function estimateMaxSustainableMet(params: {
  vo2maxMlKgMin?: number
  fitnessTier: FitnessTier
  sex: BiologicalSex
  ageYears?: number
  altitudeM?: number
}): { vo2max: number; maxMet: number; altitudeDeclineApplied: boolean } {
  const tierBase: Record<FitnessTier, number> = {
    untrained: 36,
    recreational: 46,
    trained: 58,
    elite: 72,
  }
  let vo2 = params.vo2maxMlKgMin ?? tierBase[params.fitnessTier]
  if (params.vo2maxMlKgMin === undefined && params.sex === 'female') {
    vo2 *= 0.88
  }
  if (params.vo2maxMlKgMin === undefined && params.ageYears !== undefined && params.ageYears > 30) {
    // ~0.7% VO2max decline per year above 30 (Tanaka & Seals 2008)
    vo2 *= Math.max(0.45, 1 - (params.ageYears - 30) * 0.007)
  }

  let altitudeDeclineApplied = false
  if (params.altitudeM !== undefined && params.altitudeM > 1500) {
    altitudeDeclineApplied = true
    const kmAbove = (params.altitudeM - 300) / 1000
    // Wehrlin & Hallén (2006): ~6.3% VO2max decline per 1000 m above 300 m
    const altFactor = Math.max(0.32, 1 - kmAbove * 0.063)
    vo2 *= altFactor
  }

  return {
    vo2max: Math.round(vo2 * 10) / 10,
    maxMet: Math.max(3.5, Math.round((vo2 / 3.5) * 10) / 10),
    altitudeDeclineApplied,
  }
}

/**
 * Martin et al. (1998) Newtonian road cycling power balance (W -> kcal).
 * Drafting ONLY scales aerodynamic drag (v^3); climbing work is NEVER double-counted with HR;
 * includes full packWeightKg in rolling & gravitational mass!
 */
function computeMartinCyclingKcal(params: {
  weightKg: number
  packWeightKg: number
  distanceKm: number
  elevationGainM: number
  elevationLossM?: number
  durationMinutes: number
  altitudeM: number
  meanTempC: number
  drafting?: DraftingMode
  bmrKcalPerHour: number
}): { totalKcal: number; draftingSavingPct: number } {
  const hours = params.durationMinutes / 60
  const speedMps = (params.distanceKm * 1000) / (params.durationMinutes * 60)
  const netClimbM = params.elevationGainM - Math.max(0, params.elevationLossM ?? 0)
  const totalMassKg = params.weightKg + 9 + params.packWeightKg

  const rho = 1.225 * Math.exp(-Math.max(0, params.altitudeM) / 8500) * (288.15 / Math.max(230, params.meanTempC + 273.15))
  const cda = 0.32
  const crr = 0.0045
  const g = 9.81

  const kDraft = params.drafting ? DRAFTING_AERO_FACTOR[params.drafting] ?? 1.0 : 1.0
  const pAeroSolo = 0.5 * rho * cda * Math.pow(speedMps, 3)
  const pAero = pAeroSolo * kDraft
  const pRoll = crr * totalMassKg * g * speedMps

  // Account for net downhill coasting so pure descents do NOT overestimate kcal by 600%!
  const climbMps =
    netClimbM < -200 && params.elevationGainM < 200
      ? netClimbM / (params.durationMinutes * 60)
      : params.elevationGainM / (params.durationMinutes * 60)
  const pGrav = totalMassKg * g * climbMps

  const pMechSolo = Math.max(0, pAeroSolo + pRoll + pGrav) / 0.97
  const pMech = Math.max(0, pAero + pRoll + pGrav) / 0.97
  const draftingSavingPct = pMechSolo > 0 ? Math.round(((pMechSolo - pMech) / pMechSolo) * 100) : 0

  const pMetW = params.bmrKcalPerHour * 1.163 + (pMech > 20 ? 30 : 10) + pMech / 0.245
  const totalKcal = Math.round((pMetW / 1.163) * hours)
  return { totalKcal, draftingSavingPct }
}

function computeFootMinettiKcal(params: {
  gait: 'run' | 'walk'
  weightKg: number
  distanceKm: number
  elevationGainM: number
  elevationLossM: number
  durationMinutes: number
  bmrKcalPerHour: number
  loadEnergyMultiplier: number
  ageYears?: number
}): number {
  const hours = params.durationMinutes / 60
  const distM = params.distanceKm * 1000

  // Partition total distance cleanly into uphill, downhill, and flat segments
  const gainM = Math.max(0, params.elevationGainM)
  const lossM = Math.max(0, params.elevationLossM)
  let netKcal = 0

  if (gainM === 0 && lossM === 0) {
    netKcal = minettiNetCostKcalPerKgKm(0, params.gait) * params.weightKg * params.distanceKm
  } else if (gainM > 0 && lossM === 0) {
    const upGrade = Math.min(0.45, gainM / Math.max(100, distM))
    netKcal = minettiNetCostKcalPerKgKm(upGrade, params.gait) * params.weightKg * params.distanceKm
  } else if (lossM > 0 && gainM === 0) {
    const downGrade = -Math.min(0.45, lossM / Math.max(100, distM))
    netKcal = minettiNetCostKcalPerKgKm(downGrade, params.gait) * params.weightKg * params.distanceKm
  } else {
    const totalVert = gainM + lossM
    const upDistKm = params.distanceKm * (gainM / totalVert)
    const downDistKm = params.distanceKm * (lossM / totalVert)
    const upGrade = Math.min(0.45, gainM / Math.max(100, upDistKm * 1000))
    const downGrade = -Math.min(0.45, lossM / Math.max(100, downDistKm * 1000))
    netKcal =
      (minettiNetCostKcalPerKgKm(upGrade, params.gait) * upDistKm +
        minettiNetCostKcalPerKgKm(downGrade, params.gait) * downDistKm) *
      params.weightKg
  }

  // Youth running/walking economy is ~12% higher cost per kg (Butte 2018 Youth Compendium)
  const youthMul = params.ageYears !== undefined && params.ageYears < 18 ? 1.12 : 1.0
  if (params.gait === 'walk') {
    // Pandolf (1977) / Soule & Goldman (1972) mountain trail hiking adjustment:
    // Upright standing posture cost (~1.35x supine BMR) + uneven trail terrain factor (1.28 mountain / 1.12 flat trail)
    const standingBmrTotal = params.bmrKcalPerHour * 1.35 * hours
    const terrainFactor = gainM > 0 || params.loadEnergyMultiplier > 1.0 ? 1.28 : 1.12
    return Math.round(standingBmrTotal + netKcal * terrainFactor * params.loadEnergyMultiplier * youthMul)
  }
  const bmrTotal = params.bmrKcalPerHour * hours
  return Math.round(bmrTotal + netKcal * params.loadEnergyMultiplier * youthMul)
}

/**
 * First-Principles Mechanical-Metabolic Locomotion Energy Engine (v0.3).
 *
 * Strictly enforces:
 * - Thermodynamic floor: total kcal NEVER falls below time-dependent BMR (>= 1.1 MET).
 * - Minetti (2002) uphill + downhill + BMR for foot locomotion (separates hiking walk vs running).
 * - Martin (1998) Newtonian power balance for cycling (zero climb double-counting, aero-only drafting, full pack mass).
 * - Sport-specific Delta-efficiency + internal work for power meters (rowing 16-20% GE, nordic skiing 17% GE, cycling 24% GE).
 * - Hydrodynamic swimming scaling & multi-stage triathlon composite energy.
 * - Wehrlin & Hallén (2006) altitude VO2max ceiling & Tanaka (2008) age aerobic ceiling.
 */
export function computeLocomotionEnergy(input: LocomotionEnergyInput): LocomotionEnergyResult {
  const {
    sport,
    weightKg,
    heightCm,
    bodyFatPct,
    sex,
    ageYears,
    vo2maxMlKgMin,
    fitnessTier,
    hrZone,
    durationMinutes,
    distanceKm,
    powerWatts,
    elevationGainM,
    elevationLossM,
    altitudeM = 0,
    packWeightKg,
    drafting,
    meanTempC,
    coldThermogenesisMultiplier,
  } = input

  const hours = Math.max(0.05, durationMinutes / 60)
  const ffmKg = estimateFfmKg(weightKg, { bodyFatPct, heightCm, sex, ageYears })
  // Resting metabolic rate (~1.25 kcal/kg FFM/h -> ~70-75 kcal/h for 70kg adult)
  const bmrKcalPerHour = Math.max(45, Math.round(ffmKg * 1.25))
  const bmrKcalTotal = Math.round(bmrKcalPerHour * hours)

  const loadCarriage = computeLoadCarriageFactors(weightKg, packWeightKg, elevationGainM, durationMinutes)
  const aerobicCap = estimateMaxSustainableMet({ vo2maxMlKgMin, fitnessTier, sex, ageYears, altitudeM })
  const triggeredCitations: string[] = []
  if (packWeightKg > 0) triggeredCitations.push('PANDOLF_1977')
  if (aerobicCap.altitudeDeclineApplied) triggeredCitations.push('WEHRLIN_HALLEN_2006')

  // Swain (1994) %HRmax -> %VO2max for intensity-scaled MET fallback
  const hrPct = HR_ZONE_MIDPOINT_PCT[hrZone] ?? 75
  const vo2Frac = Math.min(0.95, Math.max(0.30, (hrPct - 37.182) / 64.63))
  const hrScaleByZone: Record<HRZone, number> = {
    '50-60': 0.72,
    '60-70': 0.86,
    '70-80': 1.0,
    '80-90': 1.15,
    '90-100': 1.28,
  }
  const rawSportMet = sport.defaultMet > 0 ? sport.defaultMet * (hrScaleByZone[hrZone] ?? 1.0) : metByHR(hrZone)
  // Fitness & altitude bounded sustainable MET
  const fitnessMetScale = fitnessTier === 'elite' ? 1.18 : fitnessTier === 'trained' ? 1.08 : fitnessTier === 'untrained' ? 0.80 : 1.0
  const maxIntensityMet = Math.max(2.0, aerobicCap.maxMet * Math.min(0.96, vo2Frac + 0.08))
  const cappedSportMet = Math.round(Math.min(maxIntensityMet, rawSportMet * fitnessMetScale) * 100) / 100

  const hasPower = powerWatts !== undefined && powerWatts > 0
  const hasDist = distanceKm !== undefined && distanceKm > 0

  let energyModelUsed: EnergyModelKind
  let estimatedKcalTotal: number
  // Cramer & Jay (2016): level foot/court/gym/low-MET activities perform minimal net external mechanical work (~5%),
  // so ~95% of metabolic rate becomes internal heat H_prod; cycling (~22%), rowing (~18%), and climbing do real external work.
  let mechanicalEfficiency = 0.05
  let appliedDraftingSavingPct = 0

  if (hasPower) {
    energyModelUsed = 'power_delta_efficiency'
    // Sport-specific delta efficiency + internal limb work + BMR
    let deltaEff = 0.25
    let internalWorkW = 30
    if (sport.id === 'rowing') {
      // Concept2 / Bourdin (2004): ~18-20% gross efficiency without double-counting BMR inside internal work
      deltaEff = 0.20
      internalWorkW = 85
      mechanicalEfficiency = 0.18
    } else {
      mechanicalEfficiency = 0.22
    }
    const pMetW = bmrKcalPerHour * 1.163 + internalWorkW + powerWatts! / deltaEff
    estimatedKcalTotal = Math.round((pMetW / 1.163) * hours)
  } else if (sport.locomotion === 'foot' && hasDist) {
    energyModelUsed = 'foot_minetti_pandolf'
    triggeredCitations.push('MINETTI_2002')
    const gait: 'run' | 'walk' = sport.id === 'hiking' ? 'walk' : 'run'
    const inferredLossM = elevationLossM ?? (sport.id === 'trail_running' || sport.id === 'hiking' ? elevationGainM : 0)
    estimatedKcalTotal = computeFootMinettiKcal({
      gait,
      weightKg,
      distanceKm: distanceKm!,
      elevationGainM,
      elevationLossM: inferredLossM,
      durationMinutes,
      bmrKcalPerHour,
      loadEnergyMultiplier: loadCarriage.energyMultiplier,
      ageYears,
    })
    const netClimbM = Math.max(0, elevationGainM - inferredLossM)
    mechanicalEfficiency = netClimbM > 150 ? Math.min(0.12, 0.05 + (netClimbM / Math.max(1000, distanceKm! * 1000)) * 0.5) : 0.05
  } else if (sport.locomotion === 'wheeled' && hasDist) {
    energyModelUsed = 'wheeled_martin_newton'
    triggeredCitations.push('MARTIN_1998_CYCLING')
    if (drafting && drafting !== 'solo') triggeredCitations.push('BLOCKEN_2018')
    const res = computeMartinCyclingKcal({
      weightKg,
      packWeightKg,
      distanceKm: distanceKm!,
      elevationGainM,
      elevationLossM,
      durationMinutes,
      altitudeM,
      meanTempC,
      drafting,
      bmrKcalPerHour,
    })
    estimatedKcalTotal = res.totalKcal
    appliedDraftingSavingPct = res.draftingSavingPct
    mechanicalEfficiency = 0.22
  } else if (sport.id === 'swimming' && hasDist) {
    energyModelUsed = 'aquatic_hydrodynamic'
    // Zamparo (2005/2011): swimming energy cost rises with hydrodynamic velocity (~3.2 - 4.4 kcal/kg/km)
    const speedKmh = distanceKm! / hours
    const costKcalPerKgKm = Math.min(4.6, Math.max(2.8, 2.7 + Math.pow(speedKmh / 3.2, 1.5) * 0.85))
    estimatedKcalTotal = Math.round(bmrKcalTotal + costKcalPerKgKm * weightKg * distanceKm!)
    mechanicalEfficiency = 0.08
  } else if (sport.locomotion === 'multi_stage' && hasDist) {
    energyModelUsed = 'multi_stage_composite'
    triggeredCitations.push('MARTIN_1998_CYCLING', 'MINETTI_2002', 'JEUKENDRUP_2011_TRI')
    // Composite Ironman/70.3/Olympic distance splits: ~1.7% swim, ~80% bike, ~18.3% run (times strictly sum to durationMinutes)
    const swimKm = distanceKm! * 0.017
    const bikeKm = distanceKm! * 0.80
    const runKm = distanceKm! * 0.183
    const swimMin = durationMinutes * 0.12
    const bikeMin = durationMinutes * 0.52
    const runMin = Math.max(0.5, durationMinutes - swimMin - bikeMin)
    const swimKcal = Math.round(3.6 * weightKg * swimKm + bmrKcalPerHour * (swimMin / 60))
    const bikeRes = computeMartinCyclingKcal({
      weightKg,
      packWeightKg: 0,
      distanceKm: bikeKm,
      elevationGainM: elevationGainM * 0.75,
      elevationLossM: (elevationLossM ?? elevationGainM) * 0.75,
      durationMinutes: bikeMin,
      altitudeM,
      meanTempC,
      drafting: 'solo',
      bmrKcalPerHour,
    })
    const runKcal = computeFootMinettiKcal({
      gait: 'run',
      weightKg,
      distanceKm: runKm,
      elevationGainM: elevationGainM * 0.25,
      elevationLossM: (elevationLossM ?? elevationGainM) * 0.25,
      durationMinutes: runMin,
      bmrKcalPerHour,
      loadEnergyMultiplier: 1.0,
      ageYears,
    })
    estimatedKcalTotal = swimKcal + bikeRes.totalKcal + runKcal
    // Weighted external work efficiency across swim (8%), bike (22% + aero work), and run (5%)
    mechanicalEfficiency = 0.17
  } else {
    energyModelUsed = 'sport_met_capped'
    estimatedKcalTotal = Math.round(weightKg * cappedSportMet * hours * loadCarriage.energyMultiplier)
  }

  // Apply cold/cold-water thermogenesis multiplier & enforce thermodynamic floor >= 1.15 * BMR
  estimatedKcalTotal = Math.max(
    Math.round(bmrKcalTotal * 1.15),
    Math.round(estimatedKcalTotal * coldThermogenesisMultiplier)
  )

  const effectiveMet = Math.round((estimatedKcalTotal / Math.max(1, weightKg * hours)) * 100) / 100

  return {
    energyModelUsed,
    estimatedKcalTotal,
    bmrKcalTotal,
    effectiveMet,
    maxSustainableMet: aerobicCap.maxMet,
    mechanicalEfficiency,
    loadCarriage: {
      packWeightKg,
      ...loadCarriage,
    },
    appliedDraftingSavingPct,
    triggeredCitations,
  }
}
