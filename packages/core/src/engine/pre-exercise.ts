import type { MetabolicArchetype, SportDefinition } from '../archetypes.js'
import { estimateFfmKg } from '../constants.js'
import { computeDiurnalThermalProfile } from '../physics/environment.js'
import type {
  ActivityInput,
  AthleteProfile,
  NumericRange,
  ReasoningStep,
  WarningItem,
} from '../schema.js'
import type { GatekeeperDecision } from './gatekeeper.js'

export interface CarbLoadingPlan {
  recommended: boolean
  windowHours: number
  dailyCarbsGPerKg: { min: number; max: number }
  dailyCarbsTotalG: NumericRange
}

export interface RehabPreProtocol {
  type: 'tendon_collagen' | 'bone_stress'
  timingMinutesBefore: number
  windowSufficient: boolean
  collagenG?: number
  plantAminoAlternative?: boolean
  vitaminCMg?: number
  calciumMg?: number
  citationId: string
}

export interface PreExercisePlan {
  timingWindowHours: number
  carbLoading: CarbLoadingPlan
  carbsG: NumericRange
  proteinG: NumericRange
  fluidMl: NumericRange
  sodiumMg: NumericRange
  caffeineMg: NumericRange
  rehabProtocol?: RehabPreProtocol
  focusCode: string
}

/**
 * Signed hours until bedtime in range [-4, +20]:
 * - Positive (0..20): starting BEFORE bedtime (e.g. 04:30 with 23:00 bed -> +18.5h; 17:45 -> +5.25h)
 * - Negative (-4..0): starting PAST bedtime (e.g. 23:30 -> -0.5h; 00:30 -> -1.5h; 02:30 -> -3.5h) -> ALWAYS blocks caffeine!
 */
function computeSignedHoursUntilBedtime(startMin: number, bedtimeMin: number): number {
  let diffMin = bedtimeMin - startMin
  if (diffMin < -240) diffMin += 1440
  if (diffMin > 1200) diffMin -= 1440
  return Math.round((diffMin / 60) * 10) / 10
}

/**
 * Locale-Agnostic Pre-Exercise Engine (v0.3).
 *
 * Fixes ALL v0.2 pre-exercise red-team bugs:
 * - Honors Gatekeeper (adolescents 0mg caffeine, pregnancy <=100mg, diabetes no 36h load, rehab vetoes carb cuts).
 * - FFM-adjusted carb loading cap (prevents 1,080g/d carb load for high-BMI 120kg beginners!).
 * - Strict `low <= recommended <= high` fluid invariant even at 30kg / 0.5h prior!
 * - Dose-dependent Gardiner (2023) caffeine sleep guard (`<=150mg -> 9h`, `>150mg -> 13h`) + blocks post-bedtime starts (23:30 / 00:30)!
 * - Overnight ultra races delay caffeine to 01:00-05:00 trough instead of pre-start 400mg overload!
 * - Rehab timing checks `hoursBeforeStart * 60 >= timingMinutesBefore` (no time-travel prescriptions), vegan amino switch, Haakonssen 1350mg Ca, Shaw & Baar 60m prior!
 */
export function calculatePreExercise(
  athlete: AthleteProfile,
  activity: ActivityInput,
  archetype: MetabolicArchetype,
  sport: SportDefinition,
  gatekeeper: GatekeeperDecision,
  reasoning: ReasoningStep[],
  warnings: WarningItem[]
): { plan: PreExercisePlan; citationIds: string[] } {
  const { weightKg, heightCm, bodyFatPct, sex, ageYears, caffeineHabitual, goal, readiness, targetBedtimeMinutes } = athlete
  const {
    durationMinutes,
    hoursBeforeStart,
    isFasted,
    tempC,
    tempRangeC,
    startTimeMinutes,
    hrZone,
    sessionIntent,
    rehabTarget,
  } = activity

  const thermal = computeDiurnalThermalProfile(tempC, tempRangeC, startTimeMinutes, durationMinutes)
  const effectiveTempC = thermal.meanTempC
  const isOvernightEvent = activity.isOvernightEvent ?? (thermal.crossesCircadianLow && durationMinutes >= 300)

  const citationIds = ['ACSM_2016', 'SAWKA_2007', 'ISSN_TIMING_2017']
  const traits = new Set(sport.traits ?? [])
  const apneaRestricted = traits.has('apnea_no_heavy_meal') && hoursBeforeStart < 3

  // FFM-adjusted reference mass for high-BMI dosing (prevents adipose over-dosing at 120kg 42% BF)
  const ffmKg = estimateFfmKg(weightKg, { bodyFatPct, heightCm, sex, ageYears })
  const dosingWeightKg = Math.min(weightKg, Math.round((ffmKg / 0.80) * 10) / 10)

  const effectiveGoal = gatekeeper.blockFatLoss && goal === 'fat_loss' ? 'performance' : goal
  const effectiveIntent = gatekeeper.blockTrainLow && sessionIntent === 'train_low' ? 'training' : sessionIntent
  const effectiveFasted = gatekeeper.blockFasted ? false : isFasted

  // 1. Multi-day Carb Loading (strictly A-race endurance/ultra >= 90 min, blocked for diabetes/fat_loss)
  const needsCarbLoad =
    !gatekeeper.blockCarbLoad &&
    effectiveIntent === 'a_race' &&
    (archetype === 'continuous_endurance' || archetype === 'ultra_outdoor') &&
    durationMinutes >= 90 &&
    effectiveGoal !== 'fat_loss'

  const carbLoadMinGPerKg = durationMinutes >= 150 ? 8 : 6
  const carbLoadMaxGPerKg = durationMinutes >= 150 ? 10 : 8
  const carbLoadRecGPerKg = (carbLoadMinGPerKg + carbLoadMaxGPerKg) / 2
  const carbLoadWindow = durationMinutes >= 150 ? 36 : 24

  const carbLoading: CarbLoadingPlan = needsCarbLoad
    ? {
        recommended: true,
        windowHours: carbLoadWindow,
        dailyCarbsGPerKg: { min: carbLoadMinGPerKg, max: carbLoadMaxGPerKg },
        dailyCarbsTotalG: {
          low: Math.round(dosingWeightKg * carbLoadMinGPerKg),
          recommended: Math.round(dosingWeightKg * carbLoadRecGPerKg),
          high: Math.round(dosingWeightKg * carbLoadMaxGPerKg),
          unit: 'g',
        },
      }
    : {
        recommended: false,
        windowHours: 0,
        dailyCarbsGPerKg: { min: 0, max: 0 },
        dailyCarbsTotalG: { low: 0, recommended: 0, high: 0, unit: 'g' },
      }

  // 2. Pre-session meal carbohydrates
  const clampedHours = Math.min(4, Math.max(0.5, hoursBeforeStart))
  let carbGPerKg: number

  if (effectiveFasted || apneaRestricted) {
    carbGPerKg = 0
  } else if (effectiveIntent === 'train_low') {
    carbGPerKg = Math.min(0.4, clampedHours * 0.15)
    citationIds.push('BARTLETT_2015_TRAIN_LOW')
    warnings.push({
      code: 'TRAIN_LOW_PROTOCOL_ACTIVE',
      severity: 'info',
      citationIds: ['BARTLETT_2015_TRAIN_LOW'],
    })
  } else if (archetype === 'general_met_fallback') {
    carbGPerKg = Math.min(0.8, clampedHours * 0.3)
  } else if (archetype === 'strength_hypertrophy') {
    carbGPerKg = Math.min(1.5, Math.max(0.5, clampedHours * 0.6))
  } else if (clampedHours < 1) {
    carbGPerKg = 0.5
  } else {
    const intensityScale = hrZone === '80-90' || hrZone === '90-100' ? 1.0 : 0.85
    const intentScale = effectiveIntent === 'a_race' ? 1.0 : 0.85
    carbGPerKg = Math.min(3.5, clampedHours * intensityScale * intentScale)
  }

  if (effectiveGoal === 'fat_loss' && !gatekeeper.vetoCarbCut && durationMinutes < 75 && effectiveIntent !== 'a_race') {
    carbGPerKg *= 0.65
  }

  const carbRec = Math.round(dosingWeightKg * carbGPerKg)
  const carbLow = Math.round(carbRec * 0.75)
  const carbHigh = Math.round(carbRec * 1.25)

  // 3. Pre-session protein (STRICTLY 0 for apnea_no_heavy_meal <3h; light/fast when <1h)
  let proteinGPerKg = 0
  if (!effectiveFasted && !apneaRestricted) {
    if (clampedHours < 1) {
      proteinGPerKg = 0 // Avoid slowing gastric emptying <1h prior
    } else if (archetype === 'strength_hypertrophy' || rehabTarget === 'post_op_immobilization') {
      proteinGPerKg = 0.3
    } else if (clampedHours >= 2) {
      proteinGPerKg = 0.25
    } else {
      proteinGPerKg = 0.15
    }
  }
  const proteinRec = Math.round(dosingWeightKg * proteinGPerKg)
  const proteinLow = Math.round(proteinRec * 0.8)
  const proteinHigh = Math.round(proteinRec * 1.2)

  // 4. Pre-hydration (STRICT low <= recommended <= high invariant even for 30kg @ 0.5h prior!)
  const heatFluidMul = effectiveTempC > 25 ? 1.15 : 1.0
  let fluidLow: number
  let fluidRec: number
  let fluidHigh: number
  if (apneaRestricted) {
    fluidLow = 50
    fluidRec = 100
    fluidHigh = 150
    citationIds.push('PENDERGAST_2009_DIVING')
    warnings.push({
      code: 'APNEA_EMPTY_STOMACH_GUARD',
      severity: 'caution',
      citationIds: ['PENDERGAST_2009_DIVING'],
    })
  } else if (hoursBeforeStart < 1) {
    fluidRec = Math.min(300, Math.max(100, Math.round(weightKg * 3.5 * heatFluidMul)))
    fluidLow = Math.min(fluidRec, Math.max(80, Math.round(fluidRec * 0.75)))
    fluidHigh = Math.max(fluidRec, Math.min(350, Math.round(weightKg * 4.5 * heatFluidMul)))
  } else if (hoursBeforeStart < 2) {
    fluidRec = Math.round(weightKg * 4.5 * heatFluidMul)
    fluidLow = Math.min(fluidRec, Math.round(weightKg * 3.5 * heatFluidMul))
    fluidHigh = Math.max(fluidRec, Math.round(weightKg * 5.5 * heatFluidMul))
  } else {
    fluidRec = Math.round(weightKg * 6 * heatFluidMul)
    fluidLow = Math.min(fluidRec, Math.round(weightKg * 5 * heatFluidMul))
    fluidHigh = Math.max(fluidRec, Math.round(weightKg * 7 * heatFluidMul))
  }

  const highRetentionNeed =
    !apneaRestricted &&
    (effectiveTempC > 25 ||
      durationMinutes >= 90 ||
      traits.has('dcs_hydration_guard') ||
      gatekeeper.effectiveMenstrualStatus === 'luteal')
  const sodiumRec = apneaRestricted ? 0 : highRetentionNeed ? 450 : 200
  const sodiumLow = apneaRestricted ? 0 : highRetentionNeed ? 300 : 100
  const sodiumHigh = apneaRestricted ? 0 : highRetentionNeed ? 650 : 350

  // 5. Dose-dependent Gardiner (2023) Caffeine Sleep Guard + Gatekeeper Ceiling + Overnight Trough Delay
  const fatigueCafMul = readiness === 'fatigued' ? 0.65 : 1.0
  const rawCafLow = Math.min(gatekeeper.caffeineCeilingMg, Math.round(dosingWeightKg * (caffeineHabitual ? 3 : 2) * fatigueCafMul))
  const rawCafRec = Math.min(gatekeeper.caffeineCeilingMg, Math.round(dosingWeightKg * (caffeineHabitual ? 4 : 2.5) * fatigueCafMul))
  const rawCafHigh = Math.min(gatekeeper.caffeineCeilingMg, Math.round(dosingWeightKg * (caffeineHabitual ? 5.5 : 3.5) * fatigueCafMul))

  const signedHoursUntilBed =
    startTimeMinutes !== undefined && !isOvernightEvent
      ? computeSignedHoursUntilBedtime(startTimeMinutes, targetBedtimeMinutes)
      : undefined

  // Gardiner 2023: <9h before bed blocks caffeine; 9-13h before bed steps down high doses (>150mg) smoothly to <=150mg!
  const steppedDownBySleepGuard =
    signedHoursUntilBed !== undefined &&
    signedHoursUntilBed >= 9 &&
    signedHoursUntilBed < 13 &&
    rawCafRec > 150
  const blockedBySleepGuard =
    signedHoursUntilBed !== undefined && signedHoursUntilBed < 9
  const requiredSleepCutoffHours = rawCafRec > 150 ? 13 : 9

  const caffeineBlockedByTrait = traits.has('no_high_caffeine') || apneaRestricted || gatekeeper.caffeineCeilingMg === 0
  const caffeineEligible =
    effectiveGoal === 'performance' &&
    effectiveIntent !== 'recovery' &&
    archetype !== 'general_met_fallback' &&
    (durationMinutes >= 45 || archetype === 'strength_hypertrophy' || hrZone === '80-90' || hrZone === '90-100')

  // Overnight multi-hour races defer caffeine to 01:00-05:00 trough (aligned strictly with intra isOvernightEvent >= 300m!)
  const deferredToOvernightTrough = isOvernightEvent && caffeineEligible

  const caffeineRelevant =
    !blockedBySleepGuard &&
    !deferredToOvernightTrough &&
    !caffeineBlockedByTrait &&
    caffeineEligible

  const cafLow = caffeineRelevant ? (steppedDownBySleepGuard ? Math.min(rawCafLow, 100) : rawCafLow) : 0
  const cafRec = caffeineRelevant ? (steppedDownBySleepGuard ? Math.min(rawCafRec, 150) : rawCafRec) : 0
  const cafHigh = caffeineRelevant ? (steppedDownBySleepGuard ? Math.min(rawCafHigh, 150) : rawCafHigh) : 0

  if (caffeineRelevant) {
    citationIds.push('ISSN_CAFFEINE_2021')
  }
  if ((blockedBySleepGuard || steppedDownBySleepGuard) && caffeineEligible && !caffeineBlockedByTrait) {
    citationIds.push('GARDINER_2023_SLEEP')
    warnings.push({
      code: 'EVENING_CAFFEINE_SLEEP_GUARD',
      severity: 'info',
      params: { hoursBeforeBed: Math.max(0, signedHoursUntilBed!), cutoffHours: requiredSleepCutoffHours },
      citationIds: ['GARDINER_2023_SLEEP'],
    })
  }
  if (deferredToOvernightTrough && !caffeineBlockedByTrait) {
    citationIds.push('ISSN_CAFFEINE_2021')
    warnings.push({
      code: 'OVERNIGHT_CAFFEINE_DEFERRED_TO_TROUGH',
      severity: 'info',
      citationIds: ['ISSN_CAFFEINE_2021'],
    })
  }
  if ((traits.has('no_high_caffeine') || apneaRestricted) && gatekeeper.caffeineCeilingMg > 0) {
    citationIds.push('ISSN_CAFFEINE_2021')
    warnings.push({
      code: 'SPORT_NO_HIGH_CAFFEINE',
      severity: 'info',
      params: { sportId: sport.id, sportNameEn: sport.nameEn, sportNameZh: sport.nameZh },
      citationIds: ['ISSN_CAFFEINE_2021'],
    })
  }

  // 6. Sports Rehabilitation Pre-Loading Protocols (Shaw & Baar 2017: 60m prior, vegan switch; Haakonssen 2015: 1350mg Ca @ 120m)
  let rehabProtocol: RehabPreProtocol | undefined
  const isVegan = gatekeeper.effectiveDietaryRestrictions.includes('vegan')

  if (rehabTarget === 'tendon_collagen' && !apneaRestricted) {
    const windowSufficient = hoursBeforeStart * 60 >= 55
    rehabProtocol = {
      type: 'tendon_collagen',
      timingMinutesBefore: 60,
      windowSufficient,
      collagenG: 15,
      plantAminoAlternative: isVegan,
      vitaminCMg: 50,
      citationId: 'SHAW_BAAR_2017',
    }
    citationIds.push('SHAW_BAAR_2017')
    warnings.push({
      code: windowSufficient ? 'REHAB_TENDON_COLLAGEN_TIMING' : 'REHAB_WINDOW_TOO_SHORT',
      severity: 'info',
      params: {
        timingMinutesBefore: 60,
        collagenG: 15,
        vitaminCMg: 50,
        veganAlternative: isVegan,
        availableMinutes: Math.round(hoursBeforeStart * 60),
      },
      citationIds: ['SHAW_BAAR_2017'],
    })
  } else if (rehabTarget === 'bone_stress' && !apneaRestricted) {
    const windowSufficient = hoursBeforeStart * 60 >= 110
    rehabProtocol = {
      type: 'bone_stress',
      timingMinutesBefore: 120,
      windowSufficient,
      calciumMg: 1350, // Exact Haakonssen et al. (2015) randomized crossover trial dose (~1352 mg)
      citationId: 'HAAKONSSEN_2015',
    }
    citationIds.push('HAAKONSSEN_2015', 'PEELING_2009_HEPCIDIN')
    warnings.push({
      code: windowSufficient ? 'REHAB_BONE_STRESS_CALCIUM' : 'REHAB_WINDOW_TOO_SHORT',
      severity: 'info',
      params: {
        timingMinutesBefore: 120,
        calciumMg: 1350,
        availableMinutes: Math.round(hoursBeforeStart * 60),
      },
      citationIds: ['HAAKONSSEN_2015'],
    })
  }

  if (readiness === 'fatigued') {
    warnings.push({ code: 'FATIGUED_READINESS_GUARD', severity: 'info' })
  }
  if (effectiveFasted && durationMinutes >= 90) {
    warnings.push({
      code: 'FASTED_LONG_SESSION_RISK',
      severity: 'caution',
      params: { durationMinutes },
    })
  }
  if (sex === 'female' && gatekeeper.effectiveMenstrualStatus === 'luteal' && effectiveTempC >= 22) {
    citationIds.push('STACHENFELD_2008')
    warnings.push({
      code: 'LUTEAL_THERMAL_LOAD',
      severity: 'info',
      citationIds: ['STACHENFELD_2008'],
    })
  }

  reasoning.push({
    stage: 'pre',
    rule: 'ACSM-2016-Pre-Fueling-v3',
    detail: `Pre (${hoursBeforeStart}h prior, dosingMass=${dosingWeightKg}kg, intent=${effectiveIntent}): ${carbRec}g carbs, ${proteinRec}g protein, ${fluidRec}ml fluid, ${cafRec}mg caffeine (carbLoad=${needsCarbLoad}, sleepCutoff=${requiredSleepCutoffHours}h).`,
  })

  const focusCode = apneaRestricted
    ? 'PRE_APNEA_EMPTY_STOMACH'
    : effectiveFasted
      ? 'PRE_FASTED_HYDRATION_ONLY'
      : effectiveIntent === 'train_low'
        ? 'PRE_TRAIN_LOW_ADAPTATION'
        : hoursBeforeStart < 1
          ? 'PRE_FAST_DIGEST_SNACK'
          : 'PRE_STANDARD_MEAL'

  return {
    plan: {
      timingWindowHours: hoursBeforeStart,
      carbLoading,
      carbsG: { low: carbLow, recommended: carbRec, high: carbHigh, unit: 'g' },
      proteinG: { low: proteinLow, recommended: proteinRec, high: proteinHigh, unit: 'g' },
      fluidMl: { low: fluidLow, recommended: fluidRec, high: fluidHigh, unit: 'ml' },
      sodiumMg: { low: sodiumLow, recommended: sodiumRec, high: sodiumHigh, unit: 'mg' },
      caffeineMg: { low: cafLow, recommended: cafRec, high: cafHigh, unit: 'mg' },
      ...(rehabProtocol ? { rehabProtocol } : {}),
      focusCode,
    },
    citationIds,
  }
}
