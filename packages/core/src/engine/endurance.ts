import type { SportDefinition } from '../archetypes.js'
import {
  altitudeCarbBoostPct,
  computeSweatCovariateMultiplier,
  estimateFfmKg,
  GI_CARB_MODIFIER,
  GI_FLUID_MAX,
  RATIO_CARB_CEILING,
  SPLANCHNIC_FLOW_BY_HR,
  SWEAT_NA_MAP,
  type DraftingMode,
  type GITrainingLevel,
  type HomemadeRatio,
  type HRZone,
  type SweatRateProfile,
  type SweatSodiumProfile,
  type WindLevel,
} from '../constants.js'
import type { EvidenceProtocol } from '../evidence.js'
import {
  computeMassConservingGlycogenState,
  computeSubstrateOxidation,
  type GlycogenState,
} from '../physics/bioenergetics.js'
import {
  computeDiurnalThermalProfile,
  computePartitionalFluidLoss,
  type DiurnalThermalProfile,
  type WetBulbAssessment,
} from '../physics/environment.js'
import { computeLocomotionEnergy, type EnergyModelKind } from '../physics/locomotion.js'
import type {
  BiologicalSex,
  CalibrationState,
  FitnessTier,
  MenstrualStatus,
  NumericRange,
  UncertainQuantity,
} from '../schema.js'

export type { GlycogenState }

export interface HomemadeMixPlan {
  ratio: HomemadeRatio
  glucoseGPerHour: number
  fructoseGPerHour: number
  totalSugarGPerHour: number
  waterMlPerHour: number
  glucoseTotalG: number
  fructoseTotalG: number
  totalSugarTotalG: number
  waterTotalMl: number
  concentrationPct: number
  concentrationCapped: boolean
}

export interface EnduranceCalculationResult {
  thermalProfile: DiurnalThermalProfile
  effectiveTempC: number
  wetBulb: WetBulbAssessment
  waterHypothermiaRisk: boolean
  energyModelUsed: EnergyModelKind
  loadCarriage: { packWeightKg: number; energyMultiplier: number; sweatMultiplier: number }
  glycogen: GlycogenState
  effectiveGutCapGPerHour: number
  effectiveSweatSodiumMgPerL: number
  ratioCeilingExceeded: boolean
  uncappedRatioTargetGPerHour: number
  carbsPerHour: NumericRange
  fluidPerHour: NumericRange
  sodiumPerHour: NumericRange
  estimatedSweatRateLPerHour: number
  respiratoryWaterLossLPerHour: number
  immersionDiuresisLPerHour: number
  estimatedTotalFluidLossLPerHour: number
  estimatedTotalSweatLossMl: number
  estimatedKcalTotal: number
  bmrKcalTotal: number
  estimatedCarbKcalTotal: number
  uncertainty: {
    kcalTotal: UncertainQuantity
    sweatRateLPerHour: UncertainQuantity
    sweatSodiumMgPerL: UncertainQuantity
  }
  homemadeMix?: HomemadeMixPlan
  appliedDraftingSavingPct: number
  appliedAltitudeBoostPct: number
  appliedCalibrationFields: string[]
  triggeredCitations: string[]
}

export function calculateHomemadeMix(
  ratio: HomemadeRatio,
  carbTargetPerHour: number,
  durationMinutes: number,
  fluidMlPerHour: number,
  maxIsotonicConcentration = 0.08
): HomemadeMixPlan {
  const hours = durationMinutes / 60
  const ratioMap: Record<HomemadeRatio, { g: number; f: number }> = {
    '1:0': { g: 1.0, f: 0.0 },
    '2:1': { g: 2 / 3, f: 1 / 3 },
    '1:1': { g: 1 / 2, f: 1 / 2 },
    '1:0.8': { g: 1 / 1.8, f: 0.8 / 1.8 },
  }

  const { g: gFrac, f: fFrac } = ratioMap[ratio]
  const glucoseGPerHour = Math.round(carbTargetPerHour * gFrac)
  const fructoseGPerHour = Math.round(carbTargetPerHour * fFrac)
  const totalSugarGPerHour = glucoseGPerHour + fructoseGPerHour

  let waterMlPerHour = fluidMlPerHour
  const actualConc = waterMlPerHour > 0 ? totalSugarGPerHour / waterMlPerHour : 0
  const concentrationCapped = actualConc > maxIsotonicConcentration
  if (concentrationCapped && totalSugarGPerHour > 0) {
    waterMlPerHour = Math.round(totalSugarGPerHour / maxIsotonicConcentration)
  }
  const finalConc = waterMlPerHour > 0 ? totalSugarGPerHour / waterMlPerHour : 0

  return {
    ratio,
    glucoseGPerHour,
    fructoseGPerHour,
    totalSugarGPerHour,
    waterMlPerHour,
    glucoseTotalG: Math.round(glucoseGPerHour * hours),
    fructoseTotalG: Math.round(fructoseGPerHour * hours),
    totalSugarTotalG: Math.round(totalSugarGPerHour * hours),
    waterTotalMl: Math.round(waterMlPerHour * hours),
    concentrationPct: Math.round(finalConc * 1000) / 10,
    concentrationCapped,
  }
}

export interface EnduranceCoreParams {
  sport: SportDefinition
  weightKg: number
  heightCm?: number
  bodyFatPct?: number
  vo2maxMlKgMin?: number
  fitnessTier: FitnessTier
  sex: BiologicalSex
  ageYears?: number
  menstrualStatus?: MenstrualStatus
  heatAcclimated?: boolean
  hrZone: HRZone
  giTraining: GITrainingLevel
  sweatRateProfile: SweatRateProfile
  sweatSodiumProfile: SweatSodiumProfile
  durationMinutes: number
  tempC: number
  waterTempC?: number
  tempRangeC?: { low: number; high: number }
  startTimeMinutes?: number
  isIndoor?: boolean
  humidityPct?: number
  elevationGainM: number
  elevationLossM?: number
  altitudeM?: number
  packWeightKg: number
  distanceKm?: number
  powerWatts?: number
  wind?: WindLevel
  drafting?: DraftingMode
  isFasted: boolean
  carbLoaded?: boolean
  sessionIntent?: string
  baselineGlycogenDepleted?: boolean
  customCarbTargetGPerHour?: number
  homemadeRatio?: HomemadeRatio
  isIntervalPacing?: boolean
  maxIntraCarbGPerHour?: number
  maxFluidMlPerHour?: number
  protocol: EvidenceProtocol
  calibration?: CalibrationState
}

function makeUncertain(
  point: number,
  relHalfWidth: number,
  unit: UncertainQuantity['unit'],
  provenance: UncertainQuantity['provenance'],
  confidence: number,
  minVal = 0
): UncertainQuantity {
  const low = Math.max(minVal, Math.round(point * (1 - relHalfWidth) * 100) / 100)
  const high = Math.round(point * (1 + relHalfWidth) * 100) / 100
  return { point, interval: [low, high], unit, provenance, confidence }
}

/**
 * First-Principles Core Physiological Engine (v0.3).
 *
 * Orchestrates:
 * 1. Parton-Logan asymmetric diurnal thermal integration & Stull wet-bulb safety.
 * 2. Mechanical-metabolic locomotion energy (Minetti + BMR / Martin cycling / Delta-eff power).
 * 3. Partitional calorimetry fluid loss + respiratory + immersion diuresis + isolated calibration buckets.
 * 4. Swain %VO2max substrate oxidation + active Costa (2017) SPLANCHNIC_FLOW_BY_HR gut ceiling.
 * 5. Confidence-aware UncertainQuantity outputs (Paradigm 4).
 */
export function computeEnduranceCore(params: EnduranceCoreParams): EnduranceCalculationResult {
  const {
    sport,
    weightKg,
    heightCm,
    bodyFatPct,
    vo2maxMlKgMin,
    fitnessTier,
    sex,
    ageYears,
    menstrualStatus,
    heatAcclimated,
    hrZone,
    giTraining,
    sweatRateProfile,
    sweatSodiumProfile,
    durationMinutes,
    tempC: rawTempC,
    waterTempC,
    tempRangeC,
    startTimeMinutes,
    isIndoor = false,
    humidityPct,
    elevationGainM,
    elevationLossM,
    altitudeM,
    packWeightKg,
    distanceKm,
    powerWatts,
    wind,
    drafting,
    isFasted,
    carbLoaded = false,
    sessionIntent = 'training',
    baselineGlycogenDepleted = false,
    customCarbTargetGPerHour,
    homemadeRatio,
    isIntervalPacing = false,
    protocol,
    calibration,
  } = params

  const hours = Math.max(0.05, durationMinutes / 60)
  const appliedCalibrationFields: string[] = []
  const triggeredCitations: string[] = []

  // 1. Parton-Logan Asymmetric Diurnal Thermal Integration (eliminates Jensen cancellation)
  const thermalProfile = computeDiurnalThermalProfile(rawTempC, tempRangeC, startTimeMinutes, durationMinutes)
  if (tempRangeC && tempRangeC.high > tempRangeC.low) {
    triggeredCitations.push('PARTON_LOGAN_1981')
  }

  const isAquaticImmersion = sport.id === 'swimming'
  const isScuba = false

  // Preliminary cold multiplier for energy calculation
  const effectiveWaterT = isAquaticImmersion ? (waterTempC ?? thermalProfile.meanTempC) : undefined
  const prelimColdMul =
    effectiveWaterT !== undefined && effectiveWaterT < 18
      ? Math.min(1.45, Math.round((1 + (18 - effectiveWaterT) * 0.035) * 100) / 100)
      : thermalProfile.minTempC < 5
        ? Math.min(1.20, Math.round((1 + (5 - thermalProfile.minTempC) * 0.008) * 100) / 100)
        : 1.0

  // 2. First-Principles Mechanical-Metabolic Energy Engine
  const energyRes = computeLocomotionEnergy({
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
    altitudeM,
    packWeightKg,
    drafting,
    meanTempC: thermalProfile.meanTempC,
    coldThermogenesisMultiplier: prelimColdMul,
  })
  triggeredCitations.push(...energyRes.triggeredCitations)

  // 3. Partitional Calorimetry Fluid Loss Engine (Cramer & Jay 2016 + Wet-Bulb Vecellio 2022)
  const fluidPhys = computePartitionalFluidLoss({
    weightKg,
    heightCm,
    sex,
    ageYears,
    menstrualStatus,
    heatAcclimated,
    sweatRateProfile,
    metabolicKcalPerHour: energyRes.estimatedKcalTotal / hours,
    mechanicalEfficiency: energyRes.mechanicalEfficiency,
    thermalProfile,
    humidityPct,
    wind,
    altitudeM,
    isIndoor,
    waterTempC,
    sportSweatFactor: sport.sweatFactor,
    isAquaticImmersion,
    isScuba,
    loadSweatMultiplier: energyRes.loadCarriage.sweatMultiplier,
  })
  triggeredCitations.push(...fluidPhys.triggeredCitations)

  // Strictly isolated calibration bucket lookup: outdoor NEVER reads indoor bucket!
  let sweatRateLPerHour = fluidPhys.sweatRateLPerHour
  let sweatProvenance: UncertainQuantity['provenance'] = 'model_estimate'
  let sweatConfidence = 0.45

  const targetBucket = isIndoor ? 'indoor' : thermalProfile.meanTempC >= 26 ? 'hot' : 'temperate'
  const bucketVal = isIndoor
    ? calibration?.sweatRateByEnv?.indoor
    : targetBucket === 'hot'
      ? calibration?.sweatRateByEnv?.hot ?? calibration?.sweatRateByEnv?.temperate ?? calibration?.sweatRateLPerHour
      : calibration?.sweatRateByEnv?.temperate ?? calibration?.sweatRateLPerHour

  if (bucketVal !== undefined) {
    // Re-apply environmental covariates via shared function so predict(calibrate(obs)) === obs (zero drift!)
    const covMul = computeSweatCovariateMultiplier({
      tempC: thermalProfile.meanTempC,
      maxTempC: thermalProfile.maxTempC,
      humidityPct,
      hrZone,
      sportSweatFactor: sport.sweatFactor,
      loadSweatMultiplier: energyRes.loadCarriage.sweatMultiplier,
      isIndoor,
      heatAcclimated,
    })

    sweatRateLPerHour = Math.min(
      3.5,
      Math.max(0.15, Math.round(bucketVal * covMul * 100) / 100)
    )
    const bucketField = isIndoor
      ? 'sweatRateByEnv.indoor'
      : calibration?.sweatRateByEnv?.[targetBucket] !== undefined
        ? `sweatRateByEnv.${targetBucket}`
        : 'sweatRateLPerHour'
    appliedCalibrationFields.push(bucketField)
    sweatProvenance = 'calibrated'
    sweatConfidence = Math.min(0.95, Math.max(0.60, calibration?.confidence ?? 0.65))
  }

  const totalFluidLossLPerHour =
    Math.round((sweatRateLPerHour + fluidPhys.respiratoryWaterLossLPerHour + fluidPhys.immersionDiuresisLPerHour) * 100) / 100
  const estimatedTotalSweatLossMl = Math.round(totalFluidLossLPerHour * 1000 * hours)

  // 4. Substrate Oxidation (Swain %VO2max + FFM-anchored MFO ceiling + cardiac drift guard + fitness crossover)
  const ffmKg = estimateFfmKg(weightKg, { bodyFatPct, heightCm, sex, ageYears })
  const subOx = computeSubstrateOxidation({
    weightKg,
    ffmKg,
    hrZone,
    durationMinutes,
    sex,
    fitnessTier,
    isFasted,
    hasPowerMeter: powerWatts !== undefined && powerWatts > 0,
    meanTempC: thermalProfile.meanTempC,
    integratedHeatCarbMultiplier: thermalProfile.integratedHeatCarbMultiplier,
    isIntervalPacing,
    estimatedKcalTotal: energyRes.estimatedKcalTotal,
  })
  triggeredCitations.push(...subOx.triggeredCitations)
  if (sex === 'female' || sex === 'male') triggeredCitations.push('TARNOPOLSKY_2008')

  // Initial mass-conserving glycogen assessment
  const glycogen = computeMassConservingGlycogenState({
    weightKg,
    heightCm,
    bodyFatPct,
    ageYears,
    sex,
    durationMinutes,
    totalCarbOxidationGPerHour: subOx.totalCarbOxidationGPerHour,
    carbLoaded,
    isFasted,
    baselineGlycogenDepleted,
  })

  // 5. Hourly Fluid Target (computed BEFORE proactive carb floor so carb floor stays strictly solvent-safe <= 13%!)
  const effectiveFluidMax = Math.min(
    GI_FLUID_MAX[giTraining] ?? 800,
    protocol.maxFluidMlPerHour,
    params.maxFluidMlPerHour ?? Infinity
  )
  // Target 75-85% replacement of total fluid loss during exercise (Sawka 2007 prevents overdrinking in cold/low-sweat!)
  const desiredFluidMlPerHour = Math.round(totalFluidLossLPerHour * 1000 * 0.78)
  const safeFluidFloor = Math.min(200, Math.max(80, Math.round(totalFluidLossLPerHour * 1000 * 0.85)))
  const fluidRec = Math.max(safeFluidFloor, Math.min(effectiveFluidMax, desiredFluidMlPerHour))
  const fluidLow = Math.min(fluidRec, Math.max(Math.min(150, safeFluidFloor), Math.round(fluidRec * 0.75)))
  const fluidHigh = Math.max(fluidRec, Math.min(effectiveFluidMax, Math.round(fluidRec * 1.25)))

  // 6. Exogenous Carb Target + ACTIVE Costa (2017) SPLANCHNIC_FLOW_BY_HR
  const mod = GI_CARB_MODIFIER[giTraining] ?? GI_CARB_MODIFIER.Moderate
  const baseRec = subOx.totalCarbOxidationGPerHour * glycogen.exogenousRate
  let carbRec = Math.round(baseRec * mod.rec)
  let carbLow = Math.round(baseRec * mod.min)
  let carbHigh = Math.round(baseRec * mod.max)

  // Proactive glycogen-sparing & central-fatigue protection floor for prolonged competitive endurance (>= 2.5h A-race)
  // per ACSM 2016, Tiller 2019 (ISSN Ultra), Podlogar 2022, and UCI 2026 — strictly bounded by energy rate,
  // solvent-safe gastric concentration (<= 13% w/v), AND gut ceiling!
  const isProlongedCompetitiveEndurance =
    customCarbTargetGPerHour === undefined &&
    durationMinutes >= 150 &&
    sessionIntent === 'a_race' &&
    (sport.archetype === 'continuous_endurance' || sport.archetype === 'ultra_outdoor') &&
    sport.id !== 'hiking'

  if (isProlongedCompetitiveEndurance) {
    const floorByProtocol: Record<string, Record<GITrainingLevel, number>> = {
      'consensus-acsm-2016': { Low: 45, Moderate: 55, Well: 65 },
      'modern-endurance-2024': { Low: 50, Moderate: 65, Well: 80 },
      'experimental-elite-2026': { Low: 55, Moderate: 75, Well: 95 },
    }
    const rawFloor =
      floorByProtocol[protocol.id]?.[giTraining] ??
      Math.min(60, Math.round((protocol.gutCarbCapGPerHour[giTraining] ?? 60) * 0.72))
    const kcalPerHour = energyRes.estimatedKcalTotal / hours
    // Bound by 48% of total hourly kcal AND solvent-safe 13% w/v concentration (prevents hypertonic GI sludge in cold/low-sweat races!)
    const solventSafeFloor = Math.round(fluidRec * 0.13)
    const energyBoundedFloor = Math.min(rawFloor, solventSafeFloor, Math.round((kcalPerHour * 0.48) / 4.1))
    if (energyBoundedFloor > carbRec) {
      carbRec = energyBoundedFloor
      carbLow = Math.max(carbLow, Math.round(carbRec * 0.85))
      carbHigh = Math.max(carbHigh, Math.round(carbRec * 1.15))
    }
  }

  const appliedAltitudeBoostPct = altitudeCarbBoostPct(altitudeM)
  if (appliedAltitudeBoostPct > 0) {
    const altMul = 1 + appliedAltitudeBoostPct / 100
    carbRec = Math.round(carbRec * altMul)
    carbLow = Math.round(carbLow * altMul)
    carbHigh = Math.round(carbHigh * altMul)
  }

  // Gut ceiling integrates protocol, personal calibration, altitude >4000m, AND splanchnic hypoperfusion (Costa 2017)!
  const splanchnicFactor = SPLANCHNIC_FLOW_BY_HR[hrZone] ?? 0.94
  let protocolAndSplanchnicCap = Math.round((protocol.gutCarbCapGPerHour[giTraining] ?? 60) * splanchnicFactor)
  if (calibration?.gutCarbCapGPerHour !== undefined) {
    protocolAndSplanchnicCap = Math.round(calibration.gutCarbCapGPerHour * Math.min(1.0, splanchnicFactor + 0.06))
    appliedCalibrationFields.push('gutCarbCapGPerHour')
  }
  if (altitudeM !== undefined && altitudeM > 4000) {
    protocolAndSplanchnicCap = Math.min(protocolAndSplanchnicCap, 60)
  }
  if (params.maxIntraCarbGPerHour !== undefined) {
    protocolAndSplanchnicCap = Math.min(protocolAndSplanchnicCap, params.maxIntraCarbGPerHour)
  }

  // Apply custom target cleanly BEFORE ratio ceiling check so ratio warnings ALWAYS fire truthfully!
  if (customCarbTargetGPerHour !== undefined) {
    const custom = Math.round(customCarbTargetGPerHour)
    carbRec = custom
    carbLow = custom === 0 ? 0 : Math.max(0, Math.round(custom * 0.85))
    carbHigh = custom === 0 ? 0 : Math.round(custom * 1.15)
  }

  const uncappedRatioTargetGPerHour = Math.min(
    protocolAndSplanchnicCap,
    customCarbTargetGPerHour !== undefined ? carbRec : Math.max(carbRec, carbHigh)
  )
  const ratioCeiling = homemadeRatio ? RATIO_CARB_CEILING[homemadeRatio] : undefined
  const ratioCeilingExceeded = ratioCeiling !== undefined && uncappedRatioTargetGPerHour > ratioCeiling

  let effectiveGutCapGPerHour = protocolAndSplanchnicCap
  if (ratioCeiling !== undefined) {
    effectiveGutCapGPerHour = Math.min(effectiveGutCapGPerHour, ratioCeiling)
  }

  carbRec = Math.min(effectiveGutCapGPerHour, Math.max(0, carbRec))
  carbHigh = Math.min(effectiveGutCapGPerHour, Math.max(carbRec, carbHigh))
  carbLow = Math.min(carbRec, Math.max(0, carbLow))

  // 7. Sweat Sodium (preserves dynamic heatAcclimated 0.75x even when unacclimated baseline is calibrated!
  //    Luteal phase prioritizes sodium & plasma volume retention per Stachenfeld 2008!)
  const acclimationSodiumMul = heatAcclimated === true && thermalProfile.maxTempC >= 25 ? 0.75 : 1.0
  const lutealSodiumRetentionMul = sex === 'female' && menstrualStatus === 'luteal' ? 1.12 : 1.0
  if (lutealSodiumRetentionMul > 1) triggeredCitations.push('STACHENFELD_2008')

  let baseSweatNa = SWEAT_NA_MAP[sweatSodiumProfile] ?? 500
  let sodiumProvenance: UncertainQuantity['provenance'] = 'population_prior'
  let sodiumConfidence = 0.35

  if (calibration?.sweatSodiumMgPerL !== undefined) {
    baseSweatNa = calibration.sweatSodiumMgPerL
    appliedCalibrationFields.push('sweatSodiumMgPerL')
    sodiumProvenance = calibration.sweatSodiumLabMeasured ? 'measured' : 'calibrated'
    sodiumConfidence = calibration.sweatSodiumLabMeasured ? 0.92 : Math.min(0.82, Math.max(0.55, calibration.confidence))
  }

  const effectiveSweatSodiumMgPerL = Math.round(baseSweatNa * acclimationSodiumMul)
  const sodiumRec = Math.max(
    200,
    Math.min(1500, Math.round(sweatRateLPerHour * effectiveSweatSodiumMgPerL * 0.72 * lutealSodiumRetentionMul))
  )
  const sodiumLow = Math.min(sodiumRec, Math.max(150, Math.round(sodiumRec * 0.65)))
  const sodiumHigh = Math.max(sodiumRec, Math.min(1800, Math.round(sodiumRec * 1.4)))

  // 8. Homemade mix (respects sport concentration cap, e.g. 6% for swimming)
  const effectiveMaxConc =
    sport.maxIntraConcentrationPct !== undefined
      ? Math.min(protocol.maxIsotonicConcentration, sport.maxIntraConcentrationPct / 100)
      : protocol.maxIsotonicConcentration

  const homemadeMix = homemadeRatio
    ? calculateHomemadeMix(homemadeRatio, carbRec, durationMinutes, fluidRec, effectiveMaxConc)
    : undefined

  // 9. Paradigm 4: Confidence-aware UncertainQuantities
  const kcalProvenance: UncertainQuantity['provenance'] =
    energyRes.energyModelUsed === 'power_delta_efficiency' ? 'measured' : 'model_estimate'
  const kcalConfidence =
    energyRes.energyModelUsed === 'power_delta_efficiency'
      ? 0.90
      : energyRes.energyModelUsed === 'foot_minetti_pandolf' || energyRes.energyModelUsed === 'wheeled_martin_newton'
        ? 0.72
        : 0.50
  const kcalHalfWidth = kcalConfidence >= 0.85 ? 0.08 : kcalConfidence >= 0.7 ? 0.15 : 0.25
  const sweatHalfWidth = sweatProvenance === 'calibrated' ? Math.max(0.10, 0.25 * (1 - sweatConfidence)) : 0.35
  const sodiumHalfWidth = sodiumProvenance === 'measured' ? 0.08 : sodiumProvenance === 'calibrated' ? 0.20 : 0.45

  return {
    thermalProfile,
    effectiveTempC: thermalProfile.meanTempC,
    wetBulb: fluidPhys.wetBulb,
    waterHypothermiaRisk: fluidPhys.waterHypothermiaRisk,
    energyModelUsed: energyRes.energyModelUsed,
    loadCarriage: energyRes.loadCarriage,
    glycogen,
    effectiveGutCapGPerHour,
    effectiveSweatSodiumMgPerL,
    ratioCeilingExceeded,
    uncappedRatioTargetGPerHour,
    carbsPerHour: { low: carbLow, recommended: carbRec, high: carbHigh, unit: 'g/h' },
    fluidPerHour: { low: fluidLow, recommended: fluidRec, high: fluidHigh, unit: 'ml/h' },
    sodiumPerHour: { low: sodiumLow, recommended: sodiumRec, high: sodiumHigh, unit: 'mg/h' },
    estimatedSweatRateLPerHour: sweatRateLPerHour,
    respiratoryWaterLossLPerHour: fluidPhys.respiratoryWaterLossLPerHour,
    immersionDiuresisLPerHour: fluidPhys.immersionDiuresisLPerHour,
    estimatedTotalFluidLossLPerHour: totalFluidLossLPerHour,
    estimatedTotalSweatLossMl,
    estimatedKcalTotal: energyRes.estimatedKcalTotal,
    bmrKcalTotal: energyRes.bmrKcalTotal,
    estimatedCarbKcalTotal: subOx.estimatedCarbKcalTotal,
    uncertainty: {
      kcalTotal: makeUncertain(energyRes.estimatedKcalTotal, kcalHalfWidth, 'kcal', kcalProvenance, kcalConfidence, 50),
      sweatRateLPerHour: makeUncertain(sweatRateLPerHour, sweatHalfWidth, 'L/h', sweatProvenance, sweatConfidence, 0.1),
      sweatSodiumMgPerL: makeUncertain(effectiveSweatSodiumMgPerL, sodiumHalfWidth, 'mg/L', sodiumProvenance, sodiumConfidence, 150),
    },
    homemadeMix,
    appliedDraftingSavingPct: energyRes.appliedDraftingSavingPct,
    appliedAltitudeBoostPct,
    appliedCalibrationFields,
    triggeredCitations,
  }
}
