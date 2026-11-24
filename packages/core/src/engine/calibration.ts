import { resolveSport } from '../archetypes.js'
import {
  computeLoadCarriageFactors,
  computeSweatCovariateMultiplier,
  SWEAT_NA_MAP,
  type HRZone,
} from '../constants.js'
import { PROTOCOLS, type ProtocolId } from '../evidence.js'
import { localizeWarnings } from '../i18n/index.js'
import type { FuelEngineRuntimeConfig } from './plan.js'
import {
  CalibrationStateSchema,
  SessionFeedbackSchema,
  type AthleteProfile,
  type CalibrationEnvironment,
  type CalibrationState,
  type Language,
  type SessionFeedback,
  type WarningItem,
} from '../schema.js'

export interface CalibrationUpdateResult {
  nextState: CalibrationState
  deltas: {
    measuredSweatRateLPerHour?: number
    normalizedSweatRate20CLPerHour?: number
    environmentBucket?: CalibrationEnvironment
    /** RQ-exact respiratory CO2-O2 net carbon mass + ventilation-coupled respiratory water vapor (Baker 2017) */
    nonSweatMassLossCreditG?: number
    sweatRateDeltaLPerHour?: number
    gutCarbCapDeltaGPerHour?: number
    sweatSodiumDeltaMgPerL?: number
  }
  appliedRules: string[]
  warnings: WarningItem[]
}

/**
 * RQ-exact respiratory mass loss (g):
 * - Carb oxidation (RQ=1.0): +0.1084 g/kcal
 * - Fat oxidation (RQ=0.70): -0.0133 g/kcal (inhaled O2 heavier than exhaled CO2!)
 * - Respiratory water vapor coupled to minute ventilation (~kcal/h) & ambient vapor pressure.
 */
function estimateRqRespiratoryNonSweatLossG(params: {
  hours: number
  tempC: number
  humidityPct?: number
  estimatedKcalBurned?: number
  carbOxidationFraction?: number
  hrZone?: HRZone
}): number {
  const { hours, tempC, humidityPct = 50, estimatedKcalBurned, carbOxidationFraction, hrZone } = params
  const kcal = estimatedKcalBurned ?? hours * 580
  const fCho =
    carbOxidationFraction ??
    (hrZone === '50-60' ? 0.20 : hrZone === '60-70' ? 0.35 : hrZone === '80-90' ? 0.80 : hrZone === '90-100' ? 0.92 : 0.56)

  const netGasLossG = kcal * (0.1084 * fCho - 0.0133 * (1 - fCho))

  // Ventilation-coupled respiratory water vapor loss (Mitchell 1972; Baker 2017)
  const metabolicW = (kcal / Math.max(0.05, hours)) * 1.163
  const veLPerMin = (metabolicW / 348) * 25
  const pSatAir = 4.58 * Math.exp((17.27 * tempC) / (tempC + 237.3))
  const pAir = pSatAir * (humidityPct / 100)
  const respVaporLossG = veLPerMin * Math.max(10, 47.0 - pAir) * 0.00075 * hours * 60

  return Math.max(0, Math.round(netGasLossG + respVaporLossG))
}

/**
 * Full covariate inversion using shared `computeSweatCovariateMultiplier` so `predict(calibrate(obs)) === obs`
 * with ZERO round-trip drift for indoor, outdoor, humidity, HR, load, and heat-acclimation!
 */
function invertSweatCovariatesTo20C(
  measuredLPerHour: number,
  params: {
    tempC: number
    humidityPct?: number
    hrZone?: HRZone
    sportSweatFactor: number
    loadSweatMultiplier: number
    environment: CalibrationEnvironment
    heatAcclimated?: boolean
  }
): number {
  const combinedDivisor = computeSweatCovariateMultiplier({
    tempC: params.tempC,
    maxTempC: params.tempC,
    humidityPct: params.humidityPct,
    hrZone: params.hrZone,
    sportSweatFactor: params.sportSweatFactor,
    loadSweatMultiplier: params.loadSweatMultiplier,
    isIndoor: params.environment === 'indoor',
    heatAcclimated: params.heatAcclimated,
  })
  return Math.round((measuredLPerHour / combinedDivisor) * 100) / 100
}

/**
 * Bidirectional, Full-Covariate-Inverting Personal Calibration State Machine (v0.3).
 *
 * Fixes ALL v0.2 red-team calibration flaws:
 * 1. RQ-exact CO2-O2 stoichiometry (negative net gas loss for fat!) + ventilation-coupled vapor loss.
 * 2. Full covariate inversion (temp, humidity, HR, sport, load -> zero round-trip inflation/deflation!).
 * 3. STRICT indoor isolation: `environment: 'indoor'` NEVER pollutes global outdoor `sweatRateLPerHour`!
 * 4. Per-dimension sample counts + duration precision weight + asymptotic alpha down to 0.12 (no idle confidence inflation!).
 * 5. GI step-down floor respects sensitive athletes (<45 g/h NEVER raised UP to 45 g/h!); `bonked` requires high intake.
 * 6. Bidirectional sweat sodium (clean hot high-sweat sessions gently step DOWN; lab patch measurements protected!).
 */
export function updateCalibrationState(
  prevStateInput: Partial<CalibrationState> | undefined,
  rawFeedback: SessionFeedback,
  athlete?: Pick<AthleteProfile, 'giTraining' | 'sweatSodiumProfile'> & Partial<Pick<AthleteProfile, 'heatAcclimated'>>,
  protocolId: string = 'consensus-acsm-2016',
  lang: Language = 'zh',
  nowIso?: string,
  runtimeConfig?: FuelEngineRuntimeConfig
): CalibrationUpdateResult {
  const feedback = SessionFeedbackSchema.parse(rawFeedback)
  const prev = CalibrationStateSchema.parse(prevStateInput ?? {})
  const protocolMap = runtimeConfig?.protocols ?? PROTOCOLS
  const protocol = protocolMap[protocolId as ProtocolId] ?? PROTOCOLS['consensus-acsm-2016']

  const counts = {
    sweatIndoor: prev.sampleCounts?.sweatIndoor ?? 0,
    sweatTemperate: prev.sampleCounts?.sweatTemperate ?? 0,
    sweatHot: prev.sampleCounts?.sweatHot ?? 0,
    gut: prev.sampleCounts?.gut ?? 0,
    sodium: prev.sampleCounts?.sodium ?? 0,
  }

  const next: CalibrationState = {
    ...prev,
    sweatRateByEnv: { ...(prev.sweatRateByEnv ?? {}) },
    sampleCounts: counts,
    updatedAt: nowIso ?? new Date().toISOString(),
  }

  const deltas: CalibrationUpdateResult['deltas'] = {}
  const appliedRules: string[] = []
  const warnings: WarningItem[] = []
  const hours = feedback.durationMinutes / 60
  const durationWeight = Math.min(1.0, Math.sqrt(feedback.durationMinutes / 60))
  let actualMutationCount = 0

  // 1. Sweat Rate Calibration (strictly bucket-isolated & full covariate inversion)
  if (feedback.preWeightKg !== undefined && feedback.postWeightKg !== undefined && hours > 0) {
    const weightLossG = (feedback.preWeightKg - feedback.postWeightKg) * 1000

    if (weightLossG < -200) {
      warnings.push({
        code: 'OVERHYDRATION_DETECTED',
        severity: 'critical',
        params: { gainG: Math.abs(Math.round(weightLossG)) },
        citationIds: ['SAWKA_2007'],
      })
    }

    const nonSweatMassLossCreditG = estimateRqRespiratoryNonSweatLossG({
      hours,
      tempC: feedback.tempC,
      humidityPct: feedback.humidityPct,
      estimatedKcalBurned: feedback.estimatedKcalBurned,
      carbOxidationFraction: feedback.carbOxidationFraction,
      hrZone: feedback.hrZone,
    })
    deltas.nonSweatMassLossCreditG = nonSweatMassLossCreditG

    const totalSweatLossMl =
      weightLossG -
      nonSweatMassLossCreditG +
      feedback.fluidConsumedMl +
      feedback.solidFoodConsumedG -
      feedback.urineOutputMl

    if (totalSweatLossMl > 100) {
      const envBucket: CalibrationEnvironment =
        feedback.environment ?? (feedback.tempC >= 26 ? 'hot' : 'temperate')
      const sportFactor = feedback.sport
        ? resolveSport(feedback.sport, undefined, undefined, runtimeConfig?.sports).sweatFactor
        : 1.0
      const loadMul = feedback.packWeightKg
        ? computeLoadCarriageFactors(feedback.preWeightKg, feedback.packWeightKg, 0, feedback.durationMinutes).sweatMultiplier
        : 1.0

      const measuredRate = Math.min(3.5, Math.max(0.2, Math.round((totalSweatLossMl / 1000 / hours) * 100) / 100))
      const normalized20C = Math.min(
        3.0,
        Math.max(
          0.25,
          invertSweatCovariatesTo20C(measuredRate, {
            tempC: feedback.tempC,
            humidityPct: feedback.humidityPct,
            hrZone: feedback.hrZone,
            sportSweatFactor: sportFactor,
            loadSweatMultiplier: loadMul,
            environment: envBucket,
            heatAcclimated: feedback.heatAcclimated ?? athlete?.heatAcclimated,
          })
        )
      )

      deltas.measuredSweatRateLPerHour = measuredRate
      deltas.normalizedSweatRate20CLPerHour = normalized20C
      deltas.environmentBucket = envBucket

      const bucketCountKey =
        envBucket === 'indoor' ? 'sweatIndoor' : envBucket === 'hot' ? 'sweatHot' : 'sweatTemperate'
      const prevN = counts[bucketCountKey]
      const prevBucketRate = prev.sweatRateByEnv?.[envBucket]
      // Protect pre-populated baselines from instant wipe when sampleCounts starts at 0
      const effectivePrevN = prevN === 0 && prevBucketRate !== undefined ? 1 : prevN
      const alpha = effectivePrevN === 0 ? 1.0 : Math.max(0.12, durationWeight / (effectivePrevN + durationWeight))

      const updatedBucket =
        prevBucketRate !== undefined
          ? Math.round((prevBucketRate * (1 - alpha) + normalized20C * alpha) * 100) / 100
          : normalized20C

      next.sweatRateByEnv = {
        ...(next.sweatRateByEnv ?? {}),
        [envBucket]: updatedBucket,
      }
      counts[bucketCountKey] = prevN + 1

      // STRICT ISOLATION: NEVER write indoor sweat rate into global outdoor `sweatRateLPerHour`!
      if (envBucket !== 'indoor') {
        const outdoorN = counts.sweatTemperate + counts.sweatHot - 1
        const effectiveOutN = outdoorN === 0 && prev.sweatRateLPerHour !== undefined ? 1 : outdoorN
        const alphaOut = effectiveOutN === 0 ? 1.0 : Math.max(0.12, durationWeight / (effectiveOutN + durationWeight))
        const updatedGlobal =
          prev.sweatRateLPerHour !== undefined
            ? Math.round((prev.sweatRateLPerHour * (1 - alphaOut) + normalized20C * alphaOut) * 100) / 100
            : normalized20C
        deltas.sweatRateDeltaLPerHour =
          prev.sweatRateLPerHour !== undefined
            ? Math.round((updatedGlobal - prev.sweatRateLPerHour) * 100) / 100
            : 0
        next.sweatRateLPerHour = updatedGlobal
      } else {
        deltas.sweatRateDeltaLPerHour =
          prevBucketRate !== undefined ? Math.round((updatedBucket - prevBucketRate) * 100) / 100 : 0
      }

      actualMutationCount++
      appliedRules.push(`SWEAT_CALIBRATED_${envBucket.toUpperCase()}`)
    }
  }

  // 2. Gut Carbohydrate Ceiling Calibration (never raises sensitive <45 g/h runner on GI distress!)
  if (feedback.actualCarbsGPerHour !== undefined && feedback.giDiscomfort !== undefined) {
    const baselineCap =
      prev.gutCarbCapGPerHour ??
      (athlete ? protocol.gutCarbCapGPerHour[athlete.giTraining] : 75)
    const protocolMax = protocol.gutCarbCapGPerHour.Well
    let updatedCap = baselineCap
    let ruleFired = false

    if (feedback.giDiscomfort >= 2 && feedback.actualCarbsGPerHour >= 25) {
      // Bound single-session drop to <= 20 g/h so one non-carb stomach bug never wipes an elite athlete's gut ceiling
      const reduction = feedback.giDiscomfort === 3 ? 15 : 10
      const rawTarget = Math.min(baselineCap, feedback.actualCarbsGPerHour) - reduction
      const boundedTarget = Math.max(baselineCap - 20, rawTarget)
      const safeFloor = Math.min(baselineCap, 30)
      updatedCap = Math.max(safeFloor, Math.round(boundedTarget))
      warnings.push({
        code: 'GI_DISTRESS_STEPDOWN',
        severity: 'caution',
        params: { level: feedback.giDiscomfort, actualCarbs: feedback.actualCarbsGPerHour, updatedCap },
        citationIds: ['COSTA_2017'],
      })
      appliedRules.push('GUT_CAP_STEPDOWN')
      ruleFired = true
    } else if (
      feedback.giDiscomfort === 0 &&
      feedback.durationMinutes >= 60 &&
      feedback.actualCarbsGPerHour >= baselineCap - 5
    ) {
      // Progress by +5 g/h without accidentally lowering an existing cap if protocol ceiling differs
      updatedCap = Math.max(baselineCap, Math.min(protocolMax, Math.round(baselineCap + 5)))
      if (updatedCap > baselineCap) {
        appliedRules.push('GUT_CAP_PROGRESSED')
        ruleFired = true
      }
    } else if (
      feedback.bonked &&
      feedback.giDiscomfort <= 1 &&
      feedback.durationMinutes >= 60 &&
      feedback.actualCarbsGPerHour >= baselineCap - 5
    ) {
      updatedCap = Math.max(baselineCap, Math.min(protocolMax, Math.round(baselineCap + 5)))
      if (updatedCap > baselineCap) {
        appliedRules.push('GUT_CAP_BONK_NUDGE')
        ruleFired = true
      }
    }

    if (ruleFired) {
      deltas.gutCarbCapDeltaGPerHour = updatedCap - baselineCap
      next.gutCarbCapGPerHour = updatedCap
      counts.gut += 1
      actualMutationCount++
    }
  }

  // 3. Bidirectional Sweat Sodium Calibration (supports lab patch + downward relaxation!)
  if (feedback.measuredLabSweatSodiumMgPerL !== undefined) {
    const prevNa = prev.sweatSodiumMgPerL ?? (athlete ? SWEAT_NA_MAP[athlete.sweatSodiumProfile] : 500)
    const labNa = Math.round(feedback.measuredLabSweatSodiumMgPerL)
    deltas.sweatSodiumDeltaMgPerL = labNa - prevNa
    next.sweatSodiumMgPerL = labNa
    next.sweatSodiumLabMeasured = true
    counts.sodium += 1
    actualMutationCount++
    appliedRules.push('SWEAT_SODIUM_LAB_MEASURED')
  } else {
    const hasExplicitEamcFields =
      feedback.visibleSaltCrusting !== undefined || feedback.muscleCramping !== undefined
    const shouldRaiseSodium = hasExplicitEamcFields
      ? feedback.visibleSaltCrusting === true ||
        (feedback.muscleCramping === 'generalized_heat' && feedback.tempC >= 25)
      : feedback.crampingOrHeavySalt === true

    const baselineNa =
      prev.sweatSodiumMgPerL ?? (athlete ? SWEAT_NA_MAP[athlete.sweatSodiumProfile] : 500)

    if (shouldRaiseSodium && !prev.sweatSodiumLabMeasured) {
      // NEVER drop a high baseline down to 1600!
      const upperCap = Math.max(1600, baselineNa)
      const updatedNa = Math.min(2200, Math.min(upperCap, baselineNa + 100))
      if (updatedNa !== baselineNa) {
        deltas.sweatSodiumDeltaMgPerL = updatedNa - baselineNa
        next.sweatSodiumMgPerL = updatedNa
        counts.sodium += 1
        actualMutationCount++
        appliedRules.push('SWEAT_SODIUM_NUDGE_UP')
      }
    } else if (
      !prev.sweatSodiumLabMeasured &&
      feedback.visibleSaltCrusting === false &&
      (feedback.muscleCramping === 'none' || feedback.muscleCramping === undefined) &&
      feedback.tempC >= 24 &&
      feedback.durationMinutes >= 45 &&
      baselineNa > 550
    ) {
      // Bidirectional relaxation: clean hot sweat session gently steps inflated sodium back down!
      const updatedNa = Math.max(450, baselineNa - 40)
      deltas.sweatSodiumDeltaMgPerL = updatedNa - baselineNa
      next.sweatSodiumMgPerL = updatedNa
      counts.sodium += 1
      actualMutationCount++
      appliedRules.push('SWEAT_SODIUM_BIDIRECTIONAL_RELAX')
    } else if (feedback.muscleCramping === 'localized_fatigue') {
      appliedRules.push('EAMC_NEUROMUSCULAR_NO_SODIUM_INFLATION')
    }
  }

  if (actualMutationCount > 0) {
    next.sampleCount = prev.sampleCount + 1
    next.confidence = Math.round((1 - Math.exp(-next.sampleCount * 0.42)) * 100) / 100
  } else {
    next.sampleCount = prev.sampleCount
    next.confidence = prev.confidence
  }

  return {
    nextState: next,
    deltas,
    appliedRules,
    warnings: localizeWarnings(warnings, lang),
  }
}
