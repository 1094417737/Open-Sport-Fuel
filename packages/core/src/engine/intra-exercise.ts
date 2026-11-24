import type { SportDefinition } from '../archetypes.js'
import { HIGH_FLUID_WARN_ML_PER_HOUR, RATIO_CARB_CEILING } from '../constants.js'
import type { EvidenceProtocol } from '../evidence.js'
import { computeMassConservingGlycogenState } from '../physics/bioenergetics.js'
import type { DiurnalThermalProfile, WetBulbAssessment } from '../physics/environment.js'
import type { EnergyModelKind } from '../physics/locomotion.js'
import type {
  ActivityInput,
  AthleteProfile,
  NumericRange,
  PacingPattern,
  ReasoningStep,
  UncertainQuantity,
  WarningItem,
} from '../schema.js'
import {
  calculateHomemadeMix,
  computeEnduranceCore,
  type GlycogenState,
  type HomemadeMixPlan,
} from './endurance.js'
import { buildIngestionEventStream, type IngestionEvent } from './events.js'
import type { GatekeeperDecision } from './gatekeeper.js'

export interface IntraExercisePlan {
  carbsRequired: boolean
  mode: 'water_only' | 'carb_rinse_or_sip' | 'structured_endurance' | 'solid_mixed_ultra'
  pacingPattern: PacingPattern
  energyModelUsed: EnergyModelKind
  thermalProfile: DiurnalThermalProfile
  effectiveTempC: number
  wetBulb: WetBulbAssessment
  nightFraction: number
  packWeightKg: number
  effectiveGutCapGPerHour: number
  effectiveSweatSodiumMgPerL: number
  carbsPerHour: NumericRange
  /** IRON CONSERVATION: strictly equals sum(events.carbsG) */
  totalCarbsG: number
  totalProteinG: number
  totalFatG: number
  fluidPerHour: NumericRange
  /** IRON CONSERVATION: strictly equals sum(events.fluidMl) */
  totalFluidMl: number
  sodiumPerHour: NumericRange
  /** IRON CONSERVATION: strictly equals sum(events.sodiumMg) */
  totalSodiumMg: number
  totalCaffeineMg: number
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
  glycogen?: GlycogenState
  homemadeMix?: HomemadeMixPlan
  events: IngestionEvent[]
  stageBoundaries?: {
    swimEndMin: number
    bikeEndMin: number
  }
  focusCode: string
}

/**
 * Locale-Agnostic Intra-Exercise Engine (v0.3).
 *
 * Fixes ALL v0.2 intra-exercise red-team bugs:
 * - Explicit `customCarbTargetGPerHour === 0` short-circuits cleanly to `water_only` (fixes Plan C inversion!).
 * - Fires `CARB_TARGET_EXCEEDS_RATIO_CEILING` truthfully (checked BEFORE clamping!).
 * - Wet-bulb uncompensable heat abort (`>= 30.5C`, Vecellio 2022) & cold-water hypothermia risk alerts.
 * - Independent peak heat + peak cold warnings for 24h ultras (no Jensen cancellation!).
 * - Reconciles `carbsPerHour`, `events`, and `homemadeMix` identically for swimming `<= 6%` isotonic cap.
 * - Final glycogen state recomputed with exact conserved `totalCarbsG`!
 */
export function calculateIntraExercise(
  athlete: AthleteProfile,
  activity: ActivityInput,
  sport: SportDefinition,
  protocol: EvidenceProtocol,
  gatekeeper: GatekeeperDecision,
  reasoning: ReasoningStep[],
  warnings: WarningItem[],
  remainingCaffeineBudgetMg?: number
): { plan: IntraExercisePlan; citationIds: string[]; calibratedFields: string[] } {
  const archetype = sport.archetype
  const pacingPattern: PacingPattern = activity.pacingPattern ?? sport.defaultPacing
  const traits = new Set(sport.traits ?? [])
  const citationIds = [...protocol.citations]

  if (traits.has('hypotonic_prone')) {
    citationIds.push('FINA_2014')
    warnings.push({
      code: 'ISOTONIC_SWIM_CAP_6PCT',
      severity: 'info',
      citationIds: ['FINA_2014'],
    })
  }
  if (traits.has('dcs_hydration_guard')) {
    citationIds.push('PENDERGAST_2009_DIVING')
    warnings.push({
      code: 'DCS_HYDRATION_GUARD',
      severity: 'caution',
      citationIds: ['PENDERGAST_2009_DIVING'],
    })
  }

  const effectiveIntent = gatekeeper.blockTrainLow && activity.sessionIntent === 'train_low' ? 'training' : activity.sessionIntent
  const effectiveGoal = gatekeeper.blockFatLoss && athlete.goal === 'fat_loss' ? 'performance' : athlete.goal
  const effectiveFasted = gatekeeper.blockFasted ? false : activity.isFasted

  const carbLoaded =
    !gatekeeper.blockCarbLoad &&
    effectiveIntent === 'a_race' &&
    (archetype === 'continuous_endurance' || archetype === 'ultra_outdoor') &&
    activity.durationMinutes >= 90 &&
    effectiveGoal !== 'fat_loss'

  const core = computeEnduranceCore({
    sport,
    weightKg: athlete.weightKg,
    heightCm: athlete.heightCm,
    bodyFatPct: athlete.bodyFatPct,
    vo2maxMlKgMin: athlete.vo2maxMlKgMin,
    fitnessTier: athlete.fitnessTier,
    sex: athlete.sex,
    ageYears: athlete.ageYears,
    menstrualStatus: gatekeeper.effectiveMenstrualStatus,
    heatAcclimated: athlete.heatAcclimated,
    hrZone: activity.hrZone,
    giTraining: athlete.giTraining,
    sweatRateProfile: athlete.sweatRateProfile,
    sweatSodiumProfile: athlete.sweatSodiumProfile,
    durationMinutes: activity.durationMinutes,
    tempC: activity.tempC,
    waterTempC: activity.waterTempC,
    tempRangeC: activity.tempRangeC,
    startTimeMinutes: activity.startTimeMinutes,
    isIndoor: activity.isIndoor,
    humidityPct: activity.humidityPct,
    elevationGainM: activity.elevationGainM,
    elevationLossM: activity.elevationLossM,
    altitudeM: activity.altitudeM,
    packWeightKg: activity.packWeightKg,
    distanceKm: activity.distanceKm,
    powerWatts: activity.powerWatts,
    wind: activity.wind,
    drafting: activity.drafting,
    isFasted: effectiveFasted,
    carbLoaded,
    sessionIntent: effectiveIntent,
    baselineGlycogenDepleted: activity.baselineGlycogenDepleted,
    customCarbTargetGPerHour: activity.customCarbTargetGPerHour,
    homemadeRatio: activity.homemadeRatio,
    isIntervalPacing: pacingPattern === 'intervals',
    maxIntraCarbGPerHour: gatekeeper.maxIntraCarbGPerHour,
    maxFluidMlPerHour: gatekeeper.maxFluidMlPerHour,
    protocol,
    calibration: athlete.calibration,
  })
  citationIds.push(...core.triggeredCitations)

  // Environmental safety guardrails (using true peak/trough exposure + Stull wet-bulb!)
  if (core.wetBulb.riskLevel === 'uncompensable_abort') {
    warnings.push({
      code: 'CRITICAL_UNCOMPENSABLE_HEAT_ABORT',
      severity: 'critical',
      params: { wetBulbC: core.wetBulb.wetBulbC, maxTempC: core.thermalProfile.maxTempC },
      citationIds: ['VECELLIO_2022_WETBULB'],
    })
  } else if (core.wetBulb.riskLevel === 'extreme') {
    warnings.push({
      code: 'EXTREME_HEAT_EHS_RISK',
      severity: 'caution',
      params: { wetBulbC: core.wetBulb.wetBulbC, maxTempC: core.thermalProfile.maxTempC },
      citationIds: ['VECELLIO_2022_WETBULB'],
    })
  }

  if (core.waterHypothermiaRisk) {
    warnings.push({
      code: 'COLD_WATER_HYPOTHERMIA_RISK',
      severity: 'caution',
      params: { waterTempC: activity.waterTempC ?? core.effectiveTempC },
      citationIds: ['PENDERGAST_2009_DIVING', 'CASTELLANI_2006_COLD'],
    })
  }

  if (core.thermalProfile.coldExposureMinutes >= 45 || (core.thermalProfile.minTempC <= 5 && activity.durationMinutes >= 45)) {
    warnings.push({
      code: 'COLD_WEATHER_ENERGY_AND_FLUID_GUARD',
      severity: 'caution',
      params: { minTempC: core.thermalProfile.minTempC, coldMinutes: core.thermalProfile.coldExposureMinutes },
      citationIds: ['CASTELLANI_2006_COLD'],
    })
  }

  const unacclimatedExposedToHeat =
    (athlete.heatAcclimated === false && (core.thermalProfile.maxTempC >= 27 || core.thermalProfile.heatExposureMinutes >= 60)) ||
    (athlete.heatAcclimated !== true && core.thermalProfile.maxTempC >= 30 && (core.thermalProfile.heatExposureMinutes >= 45 || activity.durationMinutes >= 45))

  if (unacclimatedExposedToHeat) {
    warnings.push({
      code: 'UNACCLIMATED_HEAT_STRESS',
      severity: 'caution',
      params: { maxTempC: core.thermalProfile.maxTempC },
      citationIds: ['PERIARD_2015'],
    })
  }

  if (core.thermalProfile.crossesCircadianLow) {
    warnings.push({ code: 'CIRCADIAN_TROUGH_NIGHT_SESSION', severity: 'info' })
  }

  if (athlete.ageYears !== undefined && athlete.ageYears >= 55 && activity.durationMinutes >= 45) {
    warnings.push({ code: 'BLUNTED_THIRST_OLDER_ATHLETE', severity: 'info', citationIds: ['SAWKA_2007'] })
  }

  if (gatekeeper.effectiveDietaryRestrictions.includes('low_fodmap') && activity.durationMinutes >= 60) {
    warnings.push({ code: 'LOW_FODMAP_INTRA_SELECTION', severity: 'info', citationIds: ['COSTA_2017'] })
  }

  if (core.fluidPerHour.recommended > HIGH_FLUID_WARN_ML_PER_HOUR) {
    warnings.push({
      code: 'HIGH_FLUID_HYPONATREMIA_GUARD',
      severity: 'caution',
      params: { fluidMlPerHour: core.fluidPerHour.recommended, sodiumMgPerHour: core.sodiumPerHour.recommended },
      citationIds: ['SAWKA_2007'],
    })
  }

  if (core.estimatedTotalFluidLossLPerHour * 1000 > core.fluidPerHour.high * 1.4 && core.thermalProfile.maxTempC >= 24) {
    warnings.push({
      code: 'SWEAT_LOSS_EXCEEDS_GUT_ABSORPTION',
      severity: 'caution',
      params: { sweatRateLPerHour: core.estimatedSweatRateLPerHour, fluidMlPerHour: core.fluidPerHour.recommended },
      citationIds: ['SAWKA_2007'],
    })
  }

  if (activity.altitudeM !== undefined && activity.altitudeM > 4000) {
    warnings.push({
      code: 'HIGH_ALTITUDE_GI_CAP',
      severity: 'caution',
      params: { altitudeM: activity.altitudeM },
      citationIds: ['COSTA_2017', 'WEHRLIN_HALLEN_2006'],
    })
  }

  if (core.loadCarriage.packWeightKg > 0) {
    reasoning.push({
      stage: 'expenditure',
      rule: 'Pandolf-1977-Load-Carriage',
      detail: `External load ${core.loadCarriage.packWeightKg}kg applied (energy x${core.loadCarriage.energyMultiplier}, sweat x${core.loadCarriage.sweatMultiplier}).`,
    })
  }
  if (core.appliedCalibrationFields.length > 0) {
    reasoning.push({
      stage: 'calibration',
      rule: 'Personal-Calibration-Override',
      detail: `Applied calibrated parameters: ${core.appliedCalibrationFields.join(', ')}.`,
    })
  }

  // P0 FIX: explicit customCarbTargetGPerHour === 0 ALWAYS short-circuits cleanly to water_only!
  const explicitZeroCarb = activity.customCarbTargetGPerHour === 0

  const isTrainLowSuppressed =
    effectiveIntent === 'train_low' &&
    activity.durationMinutes < 120 &&
    activity.hrZone !== '80-90' &&
    activity.hrZone !== '90-100' &&
    activity.customCarbTargetGPerHour === undefined

  const isWaterOnlyCase =
    explicitZeroCarb ||
    isTrainLowSuppressed ||
    traits.has('apnea_no_heavy_meal') ||
    traits.has('dcs_hydration_guard') ||
    (archetype === 'strength_hypertrophy' && activity.durationMinutes < 75 && activity.customCarbTargetGPerHour === undefined) ||
    (archetype === 'general_met_fallback' && activity.durationMinutes < 90 && activity.customCarbTargetGPerHour === undefined) ||
    (activity.durationMinutes < 45 && !effectiveFasted && activity.customCarbTargetGPerHour === undefined) ||
    (activity.durationMinutes < 60 &&
      archetype === 'continuous_endurance' &&
      activity.hrZone !== '80-90' &&
      activity.hrZone !== '90-100' &&
      !effectiveFasted &&
      activity.customCarbTargetGPerHour === undefined)

  let carbsPerHour: NumericRange
  let mode: IntraExercisePlan['mode']
  let focusCode: string

  if (isWaterOnlyCase) {
    carbsPerHour = { low: 0, recommended: 0, high: 0, unit: 'g/h' }
    mode = 'water_only'
    focusCode = explicitZeroCarb
      ? 'INTRA_EXPLICIT_ZERO_CARB'
      : isTrainLowSuppressed
        ? 'INTRA_TRAIN_LOW_WATER_ONLY'
        : 'INTRA_WATER_ELECTROLYTE_ONLY'
    reasoning.push({
      stage: 'intra',
      rule: 'No-Unnecessary-Intra-Carbs-Guardrail',
      detail: `Intra carbs = 0 g/h (explicitZero=${explicitZeroCarb}, archetype=${archetype}, duration=${activity.durationMinutes}m, intent=${effectiveIntent}).`,
    })
  } else {
    carbsPerHour = { ...core.carbsPerHour }

    if (activity.customCarbTargetGPerHour === undefined) {
      if (archetype === 'intermittent_high_intensity') {
        const cap = Math.min(60, core.effectiveGutCapGPerHour)
        carbsPerHour = {
          low: Math.min(cap, Math.max(20, Math.round(carbsPerHour.low * 0.75))),
          recommended: Math.min(cap, Math.max(30, Math.round(carbsPerHour.recommended * 0.8))),
          high: Math.min(cap, Math.max(40, Math.round(carbsPerHour.high * 0.85))),
          unit: 'g/h',
        }
      } else if (archetype === 'strength_hypertrophy') {
        const cap = Math.min(45, core.effectiveGutCapGPerHour)
        carbsPerHour = { low: Math.min(cap, 20), recommended: Math.min(cap, 30), high: Math.min(cap, 45), unit: 'g/h' }
      } else if (archetype === 'general_met_fallback') {
        const cap = Math.min(35, core.effectiveGutCapGPerHour)
        carbsPerHour = { low: Math.min(cap, 15), recommended: Math.min(cap, 25), high: Math.min(cap, 35), unit: 'g/h' }
      } else if (activity.durationMinutes <= 75) {
        const cap = Math.min(45, core.effectiveGutCapGPerHour)
        carbsPerHour = {
          low: Math.min(cap, Math.max(20, Math.round(carbsPerHour.low * 0.75))),
          recommended: Math.min(cap, Math.max(30, Math.round(carbsPerHour.recommended * 0.8))),
          high: Math.min(cap, Math.max(40, Math.round(carbsPerHour.high * 0.85))),
          unit: 'g/h',
        }
      }

      if (athlete.readiness === 'fatigued' && (archetype === 'continuous_endurance' || archetype === 'ultra_outdoor')) {
        carbsPerHour = {
          low: Math.min(core.effectiveGutCapGPerHour, Math.round(carbsPerHour.low * 1.08)),
          recommended: Math.min(core.effectiveGutCapGPerHour, Math.round(carbsPerHour.recommended * 1.1)),
          high: Math.min(core.effectiveGutCapGPerHour, Math.round(carbsPerHour.high * 1.1)),
          unit: 'g/h',
        }
      }
    }

    mode =
      archetype === 'intermittent_high_intensity' || archetype === 'strength_hypertrophy' || archetype === 'general_met_fallback'
        ? 'carb_rinse_or_sip'
        : archetype === 'ultra_outdoor' && activity.durationMinutes >= 180
          ? 'solid_mixed_ultra'
          : 'structured_endurance'
    focusCode =
      pacingPattern === 'combat_rounds'
        ? 'INTRA_COMBAT_RINSE_AND_SIP'
        : mode === 'solid_mixed_ultra'
          ? 'INTRA_ULTRA_SOLID_MIXED'
          : 'INTRA_STRUCTURED_ENDURANCE'

    // P1 FIX: Truthfully fire CARB_TARGET_EXCEEDS_RATIO_CEILING using pre-clamped check!
    if (activity.homemadeRatio && core.ratioCeilingExceeded) {
      warnings.push({
        code: 'CARB_TARGET_EXCEEDS_RATIO_CEILING',
        severity: 'caution',
        params: {
          ratio: activity.homemadeRatio,
          ceiling: RATIO_CARB_CEILING[activity.homemadeRatio],
          target: core.uncappedRatioTargetGPerHour,
        },
        citationIds: ['JEUKENDRUP_2014', 'PODLOGAR_2022'],
      })
    }
  }

  const isOvernightEvent = activity.isOvernightEvent ?? (core.thermalProfile.crossesCircadianLow && activity.durationMinutes >= 300)

  // Build Exact-Quota Canonical IngestionEvent[] stream
  const maxIntraCaffeineMg =
    remainingCaffeineBudgetMg !== undefined
      ? Math.max(0, Math.min(300, remainingCaffeineBudgetMg))
      : Math.min(300, gatekeeper.caffeineCeilingMg)

  const stream = buildIngestionEventStream({
    sport,
    pacingPattern,
    durationMinutes: activity.durationMinutes,
    startTimeMinutes: activity.startTimeMinutes,
    isOvernightEvent,
    caffeineAllowed: gatekeeper.caffeineCeilingMg > 0 && !traits.has('no_high_caffeine') && maxIntraCaffeineMg > 0,
    maxIntraCaffeineMg,
    carbsGPerHour: carbsPerHour.recommended,
    fluidMlPerHour: core.fluidPerHour.recommended,
    sodiumMgPerHour: core.sodiumPerHour.recommended,
    effectiveGutCapGPerHour: core.effectiveGutCapGPerHour,
    carbsRequired: carbsPerHour.recommended > 0,
  })
  citationIds.push(...stream.citationIds)

  // Reconcile carbsPerHour & homemadeMix with concentration-capped or window-capped streams (swim, match_halves, combat!)
  if (stream.totals.carbsG > 0 && stream.effectiveCarbsGPerHour < carbsPerHour.recommended) {
    const rec = stream.effectiveCarbsGPerHour
    carbsPerHour = {
      low: Math.min(rec, Math.round(rec * 0.8)),
      recommended: rec,
      high: rec,
      unit: 'g/h',
    }
  }

  let finalHomemadeMix: HomemadeMixPlan | undefined
  if (!isWaterOnlyCase && activity.homemadeRatio && stream.totals.carbsG > 0) {
    const maxConc =
      sport.maxIntraConcentrationPct !== undefined
        ? Math.min(protocol.maxIsotonicConcentration, sport.maxIntraConcentrationPct / 100)
        : protocol.maxIsotonicConcentration
    // Anchor homemadeMix directly to the reconciled stream totals so mix & events NEVER diverge!
    const hours = Math.max(0.05, activity.durationMinutes / 60)
    finalHomemadeMix = calculateHomemadeMix(
      activity.homemadeRatio,
      stream.totals.carbsG / hours,
      activity.durationMinutes,
      Math.max(100, stream.totals.fluidMl / hours),
      maxConc
    )
  }

  // Recompute mass-conserving glycogen state using EXACT planned exogenous carbs!
  const finalGlycogen = computeMassConservingGlycogenState({
    weightKg: athlete.weightKg,
    heightCm: athlete.heightCm,
    bodyFatPct: athlete.bodyFatPct,
    ageYears: athlete.ageYears,
    sex: athlete.sex,
    durationMinutes: activity.durationMinutes,
    totalCarbOxidationGPerHour: core.estimatedCarbKcalTotal / 4.1 / Math.max(0.05, activity.durationMinutes / 60),
    plannedExogenousCarbsG: stream.totals.carbsG,
    carbLoaded,
    isFasted: effectiveFasted,
    baselineGlycogenDepleted: activity.baselineGlycogenDepleted,
  })

  reasoning.push({
    stage: 'intra',
    rule: 'Exact-Quota-Event-Stream-Conservation-v3',
    detail: `Generated ${stream.events.length} events (${sport.windowModel}/${pacingPattern}, energy=${core.energyModelUsed}, Twb=${core.wetBulb.wetBulbC}C): conserved totals ${stream.totals.carbsG}g C, ${stream.totals.proteinG}g P, ${stream.totals.fluidMl}ml F, ${stream.totals.sodiumMg}mg Na.`,
  })

  return {
    plan: {
      carbsRequired: stream.totals.carbsG > 0,
      mode,
      pacingPattern,
      energyModelUsed: core.energyModelUsed,
      thermalProfile: core.thermalProfile,
      effectiveTempC: core.effectiveTempC,
      wetBulb: core.wetBulb,
      nightFraction: core.thermalProfile.nightFraction,
      packWeightKg: core.loadCarriage.packWeightKg,
      effectiveGutCapGPerHour: core.effectiveGutCapGPerHour,
      effectiveSweatSodiumMgPerL: core.effectiveSweatSodiumMgPerL,
      carbsPerHour,
      totalCarbsG: stream.totals.carbsG,
      totalProteinG: stream.totals.proteinG,
      totalFatG: stream.totals.fatG,
      fluidPerHour: core.fluidPerHour,
      totalFluidMl: stream.totals.fluidMl,
      sodiumPerHour: core.sodiumPerHour,
      totalSodiumMg: stream.totals.sodiumMg,
      totalCaffeineMg: stream.totals.caffeineMg,
      estimatedSweatRateLPerHour: core.estimatedSweatRateLPerHour,
      respiratoryWaterLossLPerHour: core.respiratoryWaterLossLPerHour,
      immersionDiuresisLPerHour: core.immersionDiuresisLPerHour,
      estimatedTotalFluidLossLPerHour: core.estimatedTotalFluidLossLPerHour,
      estimatedTotalSweatLossMl: core.estimatedTotalSweatLossMl,
      estimatedKcalTotal: core.estimatedKcalTotal,
      bmrKcalTotal: core.bmrKcalTotal,
      estimatedCarbKcalTotal: core.estimatedCarbKcalTotal,
      uncertainty: core.uncertainty,
      glycogen: finalGlycogen,
      homemadeMix: finalHomemadeMix,
      events: stream.events,
      ...(stream.stageBoundaries ? { stageBoundaries: stream.stageBoundaries } : {}),
      focusCode,
    },
    citationIds,
    calibratedFields: core.appliedCalibrationFields,
  }
}
