import { ARCHETYPE_META, type MetabolicArchetype, type SportDefinition } from '../archetypes.js'
import { estimateFfmKg } from '../constants.js'
import type { EvidenceProtocol } from '../evidence.js'
import type {
  ActivityInput,
  AthleteProfile,
  NumericRange,
  ReasoningStep,
  WarningItem,
} from '../schema.js'
import type { GatekeeperDecision, MicronutrientTimingGuidance } from './gatekeeper.js'
import type { IntraExercisePlan } from './intra-exercise.js'

export interface PostExercisePlan {
  urgency: 'urgent_rapid_refuel' | 'transition_refuel' | 'standard_24h_recovery'
  windowLabel: string
  /** True when hoursUntilNextSession <= 4 (merges post-session + next pre-session into 1 low-fat/low-fiber window) */
  isTransitionWindow: boolean
  /** Exercise-Induced Muscle Damage (EIMD) index [0, 1] including triathlon run leg & flat road running */
  eimdIndex: number
  /** Single-meal / immediate window carbs (g) */
  carbsG: NumericRange
  /** Multi-hour rapid refuel carb target (1.0-1.2 g/kg/h * min(4, hoursUntilNextSession)) when urgent/tournament */
  rapidRefuelTotalCarbsG?: number
  rapidRefuelHours?: number
  proteinG: NumericRange
  fluidMl: NumericRange
  /** Safe immediate 1-2h fluid cap (<=600ml late-night, <=1200ml standard, 0ml if overhydrated EAH triage!) */
  immediateFluidMl: number
  extendedRehydrationMl: number
  /** Safe max hourly fluid intake rate during extended rehydration (<= 1000 ml/h) */
  maxHourlyFluidRateMl: number
  lateNightSleepSplitApplied: boolean
  /** True when athlete over-drank during session (D_V < 0) -> triggers EAH triage mode */
  overhydratedEahTriage: boolean
  sodiumMg: NumericRange
  /** Proportional sodium strictly allocated to the immediate 1-2h fluid window (prevents 4500mg/L brine!) */
  immediateSodiumMg: number
  /** Effective ORS/rehydration beverage sodium concentration (mg/L) */
  targetRehydrationSodiumMgPerL: number
  /** Edelman equation projected serum [Na+] after prescribed rehydration (target safe corridor 136-144 mmol/L) */
  projectedSerumSodiumMmolL: number
  /** Signed net fluid deficit (ml); negative means overhydrated! */
  estimatedNetFluidDeficitMl: number
  /** True net sodium deficit (sweat loss - intra ingested + baseline) in mg */
  estimatedNetSodiumDeficitMg: number
  estimatedNetCarbDeficitG: number
  dailyProteinTargetG: NumericRange
  creatineSuggestion?: {
    recommended: boolean
    dailyGrams: number
  }
  micronutrientTiming?: MicronutrientTimingGuidance
  focusCode: string
}

function estimateEimdIndex(
  activity: ActivityInput,
  archetype: MetabolicArchetype,
  sport: SportDefinition
): number {
  if (activity.eccentricLoad === 'high' || activity.rehabTarget === 'eimd_heavy') return 0.85
  if (activity.eccentricLoad === 'moderate') return 0.55
  if (activity.eccentricLoad === 'low') return 0.15

  if (sport.locomotion === 'wheeled' || sport.locomotion === 'aquatic') {
    return 0.1
  }

  // Triathlon: explicitly evaluate the run leg (~32% of duration / ~18.3% of total distance)!
  if (sport.locomotion === 'multi_stage') {
    const runMin = activity.durationMinutes * 0.34
    const runDistKm = activity.distanceKm !== undefined ? activity.distanceKm * 0.183 : undefined
    const distScore = runDistKm !== undefined ? Math.max(0, (runDistKm - 6) / 38) : 0
    const durScore = Math.max(0, (runMin - 25) / 140) * 0.65
    return Math.min(1.0, Math.round(Math.max(0.25, distScore, durScore) * 100) / 100)
  }

  if (sport.locomotion === 'foot') {
    const inferredLossM =
      activity.elevationLossM ??
      (sport.id === 'trail_running' || sport.id === 'hiking' ? activity.elevationGainM : 0)
    const lossScore = inferredLossM / 1500
    const flatDistScore =
      sport.isRunningImpact && activity.distanceKm !== undefined
        ? Math.max(0, (activity.distanceKm - 8) / 52)
        : 0
    const flatDurationScore =
      sport.isRunningImpact
        ? Math.max(0, (activity.durationMinutes - 60) / 180) * 0.55
        : Math.max(0, (activity.durationMinutes - 120) / 240) * 0.35
    return Math.min(1.0, Math.round((lossScore + Math.max(flatDistScore, flatDurationScore)) * 100) / 100)
  }

  if (archetype === 'strength_hypertrophy') {
    return activity.durationMinutes >= 45 ? 0.65 : 0.4
  }

  if (archetype === 'intermittent_high_intensity') {
    if (sport.locomotion === 'ring_mat') {
      return activity.durationMinutes >= 30 ? 0.6 : 0.4
    }
    return activity.durationMinutes >= 60 ? 0.55 : 0.3
  }

  return 0.1
}

function isNearBedtimeFinish(
  startTimeMinutes: number | undefined,
  durationMinutes: number,
  targetBedtimeMinutes: number,
  isOvernightEvent: boolean
): boolean {
  if (startTimeMinutes === undefined || isOvernightEvent) return false
  const endMin = (startTimeMinutes + durationMinutes) % 1440
  let minsUntilBed = targetBedtimeMinutes - endMin
  if (minsUntilBed < -720) minsUntilBed += 1440
  if (minsUntilBed > 720) minsUntilBed -= 1440
  return minsUntilBed <= 150 && minsUntilBed >= -120
}

/**
 * Locale-Agnostic Post-Exercise Recovery Engine (v0.3).
 *
 * Fixes ALL v0.2 post-exercise red-team bugs:
 * - True signed fluid deficit + true net sodium deficit (subtracts intra.totalSodiumMg!).
 * - Overhydrated athletes (D_V < 0) enter EAH triage mode (0 ml forced water, hypertonic sodium only).
 * - Edelman serum [Na+] corridor (136-144 mmol/L) + Shirreffs-Maughan retention floor (>= 1050 mg/L urgent).
 * - Immediate sodium proportionally split (`immediateSodiumMg`) so 1-2h drink NEVER exceeds safe ORS ceiling!
 * - Tournament / twice-a-day (`<= 8h`, including <60m combat/7s/badminton): true `1.0-1.2 g/kg/h * hours` + `transition_refuel` (<= 4h)!
 * - `post_op_immobilization` (Tipton 2015: 2.0-2.5 g/kg/d protein + creatine + Omega-3); smooth Moore (2015) >=60y ramp.
 * - Independent `if` alerts (never swallows dehydration warning during late-night split; removes false GARDINER_2023_SLEEP nocturia citation).
 */
export function calculatePostExercise(
  athlete: AthleteProfile,
  activity: ActivityInput,
  archetype: MetabolicArchetype,
  sport: SportDefinition,
  intra: IntraExercisePlan,
  protocol: EvidenceProtocol,
  gatekeeper: GatekeeperDecision,
  reasoning: ReasoningStep[],
  warnings: WarningItem[]
): { plan: PostExercisePlan; citationIds: string[] } {
  const { weightKg, heightCm, bodyFatPct, goal, ageYears, readiness, sex, targetBedtimeMinutes } = athlete
  const { durationMinutes, hoursUntilNextSession, baselineFluidDeficitMl, baselineGlycogenDepleted, startTimeMinutes, rehabTarget } = activity
  const archetypeMeta = ARCHETYPE_META[archetype]
  const citationIds = ['ACSM_2016', 'ISSN_PROTEIN_2017', 'ISSN_TIMING_2017', 'SAWKA_2007', 'SHIRREFFS_MAUGHAN_1998']

  const isOvernightEvent = activity.isOvernightEvent ?? (intra.thermalProfile.crossesCircadianLow && durationMinutes >= 300)
  const effectiveGoal = gatekeeper.blockFatLoss && goal === 'fat_loss' ? 'performance' : goal

  // FFM-adjusted dosing weight prevents adipose overdosing at high BMI
  const ffmKg = estimateFfmKg(weightKg, { bodyFatPct, heightCm, sex, ageYears })
  const dosingWeightKg = Math.min(weightKg, Math.round((ffmKg / 0.80) * 10) / 10)

  // Tournament & twice-a-day urgency (now covers <60m combat/racket/7s tournament matches too!)
  const isTransitionWindow =
    hoursUntilNextSession <= 4 &&
    (durationMinutes >= 20 && archetype !== 'general_met_fallback')
  const isUrgent =
    hoursUntilNextSession <= 8 &&
    (durationMinutes >= 25 && (archetype === 'continuous_endurance' || archetype === 'intermittent_high_intensity' || archetype === 'ultra_outdoor'))
  const urgency: PostExercisePlan['urgency'] = isTransitionWindow
    ? 'transition_refuel'
    : isUrgent
      ? 'urgent_rapid_refuel'
      : 'standard_24h_recovery'

  const eimdIndex = estimateEimdIndex(activity, archetype, sport)
  const highEimd = eimdIndex >= 0.5

  // 1. Net Carbohydrate Deficit & Rapid Tournament Refuel Rate (ACSM 2016: 1.0-1.2 g/kg/h up to 4h!)
  const estimatedBurnedCarbsG = Math.round(intra.estimatedCarbKcalTotal / 4.1)
  const baselineDepletionBonusG = baselineGlycogenDepleted ? Math.round(dosingWeightKg * 1.5) : 0
  const netCarbDeficitG = Math.max(0, estimatedBurnedCarbsG - Math.round(intra.totalCarbsG * 0.85) + baselineDepletionBonusG)

  let postCarbRec: number
  let rapidRefuelHours: number | undefined
  let rapidRefuelTotalCarbsG: number | undefined

  if ((isUrgent || isTransitionWindow) && (netCarbDeficitG >= dosingWeightKg * 0.5 || archetype !== 'strength_hypertrophy')) {
    rapidRefuelHours = Math.min(4, Math.max(1, Math.round(hoursUntilNextSession)))
    const hourlyRapidCarbs = Math.round(dosingWeightKg * 1.1)
    rapidRefuelTotalCarbsG = hourlyRapidCarbs * rapidRefuelHours
    // Immediate 0-1h feeding target equals the first hourly bolus (or capped comfortably)
    postCarbRec = hourlyRapidCarbs
    if (archetype === 'intermittent_high_intensity') citationIds.push('UEFA_2021')
  } else if (rehabTarget === 'post_op_immobilization') {
    postCarbRec = Math.round(dosingWeightKg * 0.65)
  } else if (archetype === 'strength_hypertrophy') {
    postCarbRec = Math.round(dosingWeightKg * (effectiveGoal === 'fat_loss' ? 0.45 : 0.75))
  } else if (archetype === 'general_met_fallback') {
    postCarbRec = Math.round(Math.min(dosingWeightKg * 0.6, Math.max(20, netCarbDeficitG * 0.6)))
  } else {
    const goalMul = effectiveGoal === 'fat_loss' && !gatekeeper.vetoCarbCut ? 0.7 : effectiveGoal === 'muscle_gain' ? 1.1 : 1.0
    const rawTarget = Math.max(dosingWeightKg * 0.6, Math.min(dosingWeightKg * 1.3, netCarbDeficitG * 0.85))
    postCarbRec = Math.round(rawTarget * goalMul)
  }

  if (readiness === 'fatigued') {
    postCarbRec = Math.round(postCarbRec * 1.1)
  }
  // EIMD GLUT4 window now applies to strength/CrossFit when rehabTarget === 'eimd_heavy' too!
  if (highEimd && (archetype !== 'strength_hypertrophy' || rehabTarget === 'eimd_heavy')) {
    postCarbRec = Math.round(postCarbRec * 1.12)
  }

  postCarbRec = Math.max(15, postCarbRec)
  const postCarbLow = Math.min(postCarbRec, Math.max(12, Math.round(postCarbRec * 0.8)))
  const postCarbHigh = Math.max(postCarbRec, Math.round(postCarbRec * 1.25))

  // 2. Post-Exercise Protein (smooth Moore 2015 >=60y ramp, post-op Tipton 2015, CKD gatekeeper ceiling)
  const isPostOp = rehabTarget === 'post_op_immobilization'
  let baseProteinPerKg = isPostOp ? 0.42 : archetypeMeta.postProteinGPerKg
  if (highEimd && baseProteinPerKg < 0.38) {
    baseProteinPerKg = 0.38
  }

  // Smooth Moore (2015) anabolic-resistance floor rising from 60y -> 0.40 g/kg at >=70y (faithful to 71y study cohort)
  let olderProteinFloorG = 0
  if (ageYears !== undefined && ageYears >= 60) {
    const olderFloorPerKg = Math.min(0.42, 0.34 + ((ageYears - 60) / 10) * 0.08)
    if (baseProteinPerKg < olderFloorPerKg) baseProteinPerKg = olderFloorPerKg
    // Moore (2015) showed older adults need higher absolute protein (~0.40 g/kg body mass / ~0.61 g/kg FFM),
    // so age-related sarcopenic FFM loss must NOT downward-bias absolute single-meal protein!
    olderProteinFloorG = Math.min(weightKg, dosingWeightKg * 1.2) * olderFloorPerKg
    citationIds.push('MOORE_2015')
    reasoning.push({
      stage: 'post',
      rule: 'Moore-2015-Smooth-Age-Anabolic-Floor',
      detail: `Age ${ageYears} (>=60y): ensured post-exercise protein floor >= ${Math.round(olderFloorPerKg * 100) / 100} g/kg (${Math.round(olderProteinFloorG)}g).`,
    })
  }

  let proteinMul = 1.0
  if (gatekeeper.effectiveDietaryRestrictions.includes('vegan')) {
    proteinMul *= 1.1
  }
  if (sex === 'female' && gatekeeper.effectiveMenstrualStatus === 'luteal') {
    proteinMul *= 1.05
  }

  const rawProtein = Math.max(dosingWeightKg * baseProteinPerKg, olderProteinFloorG) * proteinMul
  // Cap single-meal protein cleanly during tight transition windows (avoid gastric lag) or CKD
  const defaultCeiling = isTransitionWindow
    ? Math.min(35, Math.round(dosingWeightKg * 0.4))
    : Math.min(75, Math.max(45, Math.round(dosingWeightKg * 0.60)))
  const effectiveProteinCeiling = gatekeeper.maxSingleMealProteinG !== undefined
    ? Math.min(defaultCeiling, gatekeeper.maxSingleMealProteinG)
    : defaultCeiling

  const proteinRec = Math.min(effectiveProteinCeiling, Math.max(18, Math.round(rawProtein)))
  if (proteinRec > 45) citationIds.push('TROMMELEN_2023')
  const proteinLow = Math.min(proteinRec, Math.max(15, Math.round(proteinRec * 0.85)))
  const proteinHigh = Math.min(effectiveProteinCeiling, Math.max(proteinRec, Math.round(proteinRec * 1.2)))

  // Daily protein target (post-op immobilization: 2.0-2.5 g/kg/d per Tipton 2015; CKD gated!)
  const highRepairNeed = archetype === 'strength_hypertrophy' || effectiveGoal === 'muscle_gain' || highEimd || rehabTarget === 'muscle_strain_repair'
  let dailyMinPerKg = isPostOp ? 2.0 : highRepairNeed ? 1.6 : 1.3
  let dailyMaxPerKg = isPostOp ? 2.5 : highRepairNeed ? 2.2 : 1.8
  if (isPostOp) citationIds.push('TIPTON_2015_IMMOB')
  if (gatekeeper.maxDailyProteinGPerKg !== undefined) {
    dailyMaxPerKg = Math.min(dailyMaxPerKg, gatekeeper.maxDailyProteinGPerKg)
    dailyMinPerKg = Math.min(dailyMinPerKg, Math.max(0.7, dailyMaxPerKg - 0.2))
  }

  const dailyProteinTargetG: NumericRange = {
    low: Math.round(dosingWeightKg * dailyMinPerKg),
    recommended: Math.round(dosingWeightKg * ((dailyMinPerKg + dailyMaxPerKg) / 2)),
    high: Math.round(dosingWeightKg * dailyMaxPerKg),
    unit: 'g',
  }

  if (highEimd) {
    citationIds.push('COSTILL_1990_EIMD')
    warnings.push({
      code: 'EIMD_GLYCOGEN_IMPAIRMENT_48H',
      severity: 'info',
      params: { eimdIndex },
      citationIds: ['COSTILL_1990_EIMD'],
    })
  }

  // 3. True Signed Fluid & Sodium Mass Balance + Edelman Serum [Na+] Safe Corridor!
  const signedFluidDeficitMl = Math.round(
    intra.estimatedTotalSweatLossMl - intra.totalFluidMl + baselineFluidDeficitMl
  )
  const overhydratedEahTriage = signedFluidDeficitMl < -200

  const sweatSodiumLostSessionMg = Math.round(
    (intra.estimatedSweatRateLPerHour * (durationMinutes / 60)) * intra.effectiveSweatSodiumMgPerL
  )
  const baselineSodiumDeficitMg = Math.round((baselineFluidDeficitMl / 1000) * intra.effectiveSweatSodiumMgPerL)
  const netSodiumDeficitMg = Math.max(
    0,
    sweatSodiumLostSessionMg - intra.totalSodiumMg + baselineSodiumDeficitMg
  )

  if (baselineFluidDeficitMl > 0) {
    citationIds.push('REALE_2017_COMBAT')
    warnings.push({
      code: 'WEIGHT_CUT_OR_MULTIDAY_DEFICIT_ACTIVE',
      severity: 'info',
      params: { baselineFluidDeficitMl },
      citationIds: ['SAWKA_2007', 'REALE_2017_COMBAT'],
    })
  }

  const lateNightSleepSplitApplied = isNearBedtimeFinish(
    startTimeMinutes,
    durationMinutes,
    targetBedtimeMinutes,
    isOvernightEvent
  )

  let fluidRec: number
  let fluidLow: number
  let fluidHigh: number
  let immediateFluidMl: number
  let extendedRehydrationMl: number
  let sodiumRec: number
  let sodiumLow: number
  let sodiumHigh: number
  let immediateSodiumMg: number
  let targetRehydrationSodiumMgPerL: number
  const maxHourlyFluidRateMl = 1000 // Renal / GI safe ceiling <= 1.0 L/h

  if (overhydratedEahTriage) {
    // EAH Triage: DO NOT force +300ml water onto an overhydrated athlete!
    fluidRec = 0
    fluidLow = 0
    fluidHigh = 150
    immediateFluidMl = 0
    extendedRehydrationMl = 0
    sodiumRec = Math.min(gatekeeper.maxPostSodiumMg ?? 1500, Math.max(500, Math.round(netSodiumDeficitMg * 0.9)))
    sodiumLow = Math.round(sodiumRec * 0.75)
    sodiumHigh = Math.round(sodiumRec * 1.2)
    immediateSodiumMg = Math.min(800, sodiumRec)
    targetRehydrationSodiumMgPerL = 0
    warnings.push({
      code: 'OVERHYDRATION_EAH_TRIAGE_POST',
      severity: 'critical',
      params: { fluidSurplusMl: Math.abs(signedFluidDeficitMl), netSodiumDeficitMg },
      citationIds: ['SAWKA_2007'],
    })
  } else {
    const positiveDeficitMl = Math.max(0, signedFluidDeficitMl)
    const replacementFactor = isUrgent || isTransitionWindow ? 1.45 : protocol.defaultPostFluidReplacementFactor
    fluidRec = positiveDeficitMl === 0 ? 250 : Math.max(300, Math.round(positiveDeficitMl * replacementFactor))
    fluidLow = Math.min(fluidRec, Math.max(200, Math.round(positiveDeficitMl * 1.15)))
    fluidHigh = Math.max(fluidRec, Math.max(350, Math.round(positiveDeficitMl * 1.5)))

    const immediateCap = lateNightSleepSplitApplied ? 600 : 1200
    immediateFluidMl = Math.min(immediateCap, fluidRec)
    extendedRehydrationMl = Math.max(0, fluidRec - immediateFluidMl)

    // Shirreffs & Maughan (1998) + Reale (2017) ORS retention stoichiometry:
    // Urgent/large deficits require >= 1050-1200 mg/L (~46-52 mmol/L) to prevent dilutional hyponatremia!
    const fluidL = fluidRec / 1000
    const minRetentionConcMgPerL = isUrgent || positiveDeficitMl >= 2000 ? 1100 : 650
    const maxSafeOrsConcMgPerL = 1450 // ~63 mmol/L ORS upper safety bound (prevents hypertonic diarrhea!)
    const urineNaAllowanceMg = Math.max(0, (fluidRec - positiveDeficitMl) / 1000) * 650
    const rawTargetNa = Math.max(
      netSodiumDeficitMg + urineNaAllowanceMg,
      Math.round(fluidL * minRetentionConcMgPerL)
    )
    const smoothCeiling = Math.min(9000, Math.max(1800, Math.round(fluidL * maxSafeOrsConcMgPerL)))
    const finalCeiling = gatekeeper.maxPostSodiumMg !== undefined ? Math.min(smoothCeiling, gatekeeper.maxPostSodiumMg) : smoothCeiling

    sodiumRec = Math.max(250, Math.min(finalCeiling, Math.round(rawTargetNa)))
    sodiumLow = Math.min(sodiumRec, Math.max(200, Math.round(sodiumRec * 0.8)))
    sodiumHigh = Math.max(sodiumRec, Math.min(finalCeiling + 300, Math.round(sodiumRec * 1.15)))

    // Proportionally split immediate sodium to immediateFluidMl & enforce <= 1450 mg/L ORS cap!
    const immediateFraction = fluidRec > 0 ? immediateFluidMl / fluidRec : 1
    immediateSodiumMg = Math.min(
      Math.round((immediateFluidMl / 1000) * maxSafeOrsConcMgPerL),
      Math.round(sodiumRec * immediateFraction)
    )
    targetRehydrationSodiumMgPerL = fluidL > 0 ? Math.round(sodiumRec / fluidL) : 0

    // Independent IF checks (NEVER swallow significant dehydration alert during late-night split!)
    if (lateNightSleepSplitApplied && extendedRehydrationMl > 0) {
      warnings.push({
        code: 'LATE_NIGHT_REHYDRATION_SPLIT',
        severity: 'info',
        params: { immediateFluidMl, extendedRehydrationMl },
        citationIds: ['SAWKA_2007'], // Removed unrelated GARDINER_2023_SLEEP caffeine citation!
      })
    }
    if (positiveDeficitMl >= weightKg * 1000 * 0.05) {
      warnings.push({
        code: 'SEVERE_DEHYDRATION_MULTI_HOUR_ORS',
        severity: 'critical',
        params: {
          netFluidDeficitMl: positiveDeficitMl,
          minRehydrationHours: Math.ceil(fluidRec / maxHourlyFluidRateMl),
        },
        citationIds: ['SAWKA_2007', 'SHIRREFFS_MAUGHAN_1998', 'REALE_2017_COMBAT'],
      })
    } else if (positiveDeficitMl >= weightKg * 1000 * 0.03) {
      warnings.push({
        code: 'SIGNIFICANT_DEHYDRATION_RECOVERY',
        severity: 'caution',
        params: { netFluidDeficitMl: positiveDeficitMl, immediateFluidMl, extendedRehydrationMl },
        citationIds: ['SAWKA_2007'],
      })
    }
  }

  // Edelman serum [Na+] projection (mmol/L) assuming worst-case high-AVP retention
  const tbw0L = weightKg * (sex === 'female' ? 0.55 : 0.60)
  const deficitL = signedFluidDeficitMl / 1000
  const postDrinkL = fluidRec / 1000
  const naLostMmol = netSodiumDeficitMg / 22.99
  const naReplacedMmol = sodiumRec / 22.99
  const tbwPostL = Math.max(15, tbw0L - deficitL + postDrinkL)
  const projectedSerumSodiumMmolL =
    Math.round(((tbw0L * 140 - naLostMmol + naReplacedMmol) / tbwPostL) * 10) / 10

  if (!overhydratedEahTriage && (projectedSerumSodiumMmolL < 136 || projectedSerumSodiumMmolL > 144)) {
    warnings.push({
      code: 'SERUM_SODIUM_CORRIDOR_ALERT',
      severity: 'caution',
      params: { projectedSerumSodiumMmolL, fluidRec, sodiumRec },
      citationIds: ['SHIRREFFS_MAUGHAN_1998', 'SAWKA_2007'],
    })
  }

  // 4. Creatine recommendation (respects adolescent/CKD/pregnancy gatekeeper; includes post_op_immobilization!)
  const creatineRecommended =
    !gatekeeper.blockCreatine &&
    (isPostOp ||
      archetype === 'strength_hypertrophy' ||
      (archetype === 'intermittent_high_intensity' && effectiveGoal !== 'fat_loss'))
  if (creatineRecommended) citationIds.push('ISSN_CREATINE_2017')

  reasoning.push({
    stage: 'post',
    rule: 'Edelman-Shirreffs-Post-Recovery-v3',
    detail: `Post (${urgency}, EIMD=${eimdIndex}): ${postCarbRec}g C${rapidRefuelTotalCarbsG ? ` (${rapidRefuelTotalCarbsG}g over ${rapidRefuelHours}h)` : ''}, ${proteinRec}g P, ${fluidRec}ml F (${immediateFluidMl}ml immed), ${sodiumRec}mg Na (${immediateSodiumMg}mg immed, ${targetRehydrationSodiumMgPerL}mg/L, Edelman Na=${projectedSerumSodiumMmolL} mmol/L).`,
  })

  const windowLabel = overhydratedEahTriage
    ? 'eah_overhydration_triage'
    : isTransitionWindow
      ? `0-${Math.round(hoursUntilNextSession)}h_transition_refuel`
      : isUrgent
        ? '0-4h_urgent_rapid_refuel'
        : lateNightSleepSplitApplied
          ? 'pre_sleep_compact_plus_next_morning'
          : '0-2h_meal_plus_24h_recovery'

  const focusCode = overhydratedEahTriage
    ? 'POST_EAH_OVERHYDRATION_TRIAGE'
    : isTransitionWindow
      ? 'POST_TOURNAMENT_TRANSITION_REFUEL'
      : lateNightSleepSplitApplied
        ? 'POST_LATE_NIGHT_COMPACT_RECOVERY'
        : isPostOp
          ? 'POST_IMMOBILIZATION_MUSCLE_PRESERVATION'
          : isUrgent
            ? 'POST_URGENT_GLYCOGEN_AND_REHYDRATION'
            : highEimd
              ? 'POST_HIGH_EIMD_REPAIR'
              : 'POST_STANDARD_RECOVERY'

  return {
    plan: {
      urgency,
      windowLabel,
      isTransitionWindow,
      eimdIndex,
      carbsG: { low: postCarbLow, recommended: postCarbRec, high: postCarbHigh, unit: 'g' },
      ...(rapidRefuelTotalCarbsG !== undefined ? { rapidRefuelTotalCarbsG, rapidRefuelHours } : {}),
      proteinG: { low: proteinLow, recommended: proteinRec, high: proteinHigh, unit: 'g' },
      fluidMl: { low: fluidLow, recommended: fluidRec, high: fluidHigh, unit: 'ml' },
      immediateFluidMl,
      extendedRehydrationMl,
      maxHourlyFluidRateMl,
      lateNightSleepSplitApplied,
      overhydratedEahTriage,
      sodiumMg: { low: sodiumLow, recommended: sodiumRec, high: sodiumHigh, unit: 'mg' },
      immediateSodiumMg,
      targetRehydrationSodiumMgPerL,
      projectedSerumSodiumMmolL,
      estimatedNetFluidDeficitMl: signedFluidDeficitMl,
      estimatedNetSodiumDeficitMg: netSodiumDeficitMg,
      estimatedNetCarbDeficitG: netCarbDeficitG,
      dailyProteinTargetG,
      ...(creatineRecommended ? { creatineSuggestion: { recommended: true, dailyGrams: 5 } } : {}),
      ...(gatekeeper.micronutrientTiming ? { micronutrientTiming: gatekeeper.micronutrientTiming } : {}),
      focusCode,
    },
    citationIds,
  }
}
