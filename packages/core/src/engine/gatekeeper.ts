import type { SportDefinition } from '../archetypes.js'
import type {
  ActivityInput,
  AthleteProfile,
  DietaryRestriction,
  MenstrualStatus,
  ReasoningStep,
  WarningItem,
} from '../schema.js'

export interface MicronutrientTimingGuidance {
  ironWindow: 'morning_or_immediate_post_morning' | 'standard'
  avoidIronPostExerciseHours: [number, number]
  separateIronFromCalciumHours: number
  vitaminDScreeningRecommended: boolean
  omega3DailyGrams?: number
}

export interface GatekeeperDecision {
  /**
   * Hard Scope Boundary (v0.4 Subtraction Principle):
   * True when athlete reports chronic medical conditions (diabetes, CKD, hypertension, ED history)
   * or pregnancy. The engine REFUSES quantitative prescriptions and returns a clear medical referral.
   */
  medicalExclusionActive: boolean
  medicalExclusionReasons: string[]
  isAdolescent: boolean
  isOlderAdult: boolean
  isPregnant: boolean
  effectiveMenstrualStatus?: MenstrualStatus
  effectiveDietaryRestrictions: DietaryRestriction[]
  bmi?: number
  caffeineCeilingMg: number
  blockCarbLoad: boolean
  blockTrainLow: boolean
  blockFatLoss: boolean
  blockFasted: boolean
  blockCreatine: boolean
  blockExperimentalProtocol: boolean
  vetoCarbCut: boolean
  maxIntraCarbGPerHour?: number
  maxFluidMlPerHour?: number
  maxDailyProteinGPerKg?: number
  maxSingleMealProteinG?: number
  maxPostSodiumMg?: number
  contraindications: string[]
  micronutrientTiming?: MicronutrientTimingGuidance
  citationIds: string[]
}

/**
 * Non-Bypassable Scope & Safety Gatekeeper (v0.4 — Strict Subtraction Model).
 *
 * Open-Sport-Fuel is strictly scoped to HEALTHY recreational & endurance athletes.
 * Any reported chronic disease (diabetes, CKD, hypertension, ED history) or pregnancy
 * triggers an immediate hard refusal (`medicalExclusionActive = true`) instead of
 * attempting unsafe heuristic clinical dosing.
 */
export function evaluateClinicalGatekeeper(
  athlete: AthleteProfile,
  activity: ActivityInput,
  sport: SportDefinition,
  reasoning: ReasoningStep[],
  warnings: WarningItem[]
): GatekeeperDecision {
  const citationIds: string[] = []
  const contraindications: string[] = []
  const medicalExclusionReasons: string[] = []

  const isAdolescent = athlete.ageYears !== undefined && athlete.ageYears < 18
  const isOlderAdult = athlete.ageYears !== undefined && athlete.ageYears >= 65
  // Guard against male profile mistakenly passing pregnancy or menstrual phase
  const isPregnant = athlete.sex !== 'male' && athlete.isPregnant === true
  const effectiveMenstrualStatus: MenstrualStatus | undefined =
    athlete.sex === 'male' ? undefined : athlete.menstrualStatus ?? athlete.menstrualPhase

  const restrictionSet = new Set<DietaryRestriction>(athlete.dietaryRestrictions ?? [])
  if (athlete.dietaryPreference === 'vegan') restrictionSet.add('vegan')
  if (athlete.dietaryPreference === 'vegetarian') restrictionSet.add('vegetarian')
  if (athlete.dietaryPreference === 'low_fodmap') restrictionSet.add('low_fodmap')
  const effectiveDietaryRestrictions = Array.from(restrictionSet)

  const bmi =
    athlete.heightCm !== undefined && athlete.heightCm > 0
      ? Math.round((athlete.weightKg / Math.pow(athlete.heightCm / 100, 2)) * 10) / 10
      : undefined

  let caffeineCeilingMg = athlete.caffeineHabitual ? 400 : 200
  let blockCarbLoad = false
  let blockTrainLow = false
  let blockFatLoss = false
  let blockFasted = false
  let blockCreatine = false
  let blockExperimentalProtocol = false
  let vetoCarbCut = false
  let maxIntraCarbGPerHour: number | undefined
  let maxFluidMlPerHour: number | undefined

  // 1. HARD MEDICAL EXCLUSION (Chronic Diseases & Pregnancy -> Do NOT prescribe quantitative plans!)
  const conditions = Array.from(new Set(athlete.medicalConditions ?? []))
  if (isPregnant) medicalExclusionReasons.push('pregnancy')
  for (const c of conditions) medicalExclusionReasons.push(c)

  const medicalExclusionActive = medicalExclusionReasons.length > 0
  if (medicalExclusionActive) {
    caffeineCeilingMg = 0
    blockCarbLoad = true
    blockTrainLow = true
    blockFatLoss = true
    blockFasted = true
    blockCreatine = true
    blockExperimentalProtocol = true
    vetoCarbCut = true
    maxIntraCarbGPerHour = 0
    maxFluidMlPerHour = 0
    contraindications.push('MEDICAL_EXCLUSION_DO_NOT_USE_PLAN')
    for (const reason of medicalExclusionReasons) {
      contraindications.push(`EXCLUDED_CONDITION_${reason.toUpperCase()}`)
    }
    warnings.push({
      code: 'MEDICAL_EXCLUSION_DO_NOT_USE',
      severity: 'critical',
      params: { reasons: medicalExclusionReasons.join(', ') },
    })
    reasoning.push({
      stage: 'gatekeeper',
      rule: 'Medical-Scope-Hard-Exclusion-v4',
      detail: `Hard exclusion triggered (${medicalExclusionReasons.join(', ')}): quantitative fueling plan disabled. Tool is for healthy athletes only; refer to physician / clinical dietitian.`,
    })
    return {
      medicalExclusionActive: true,
      medicalExclusionReasons,
      isAdolescent,
      isOlderAdult,
      isPregnant,
      effectiveMenstrualStatus,
      effectiveDietaryRestrictions,
      bmi,
      caffeineCeilingMg: 0,
      blockCarbLoad: true,
      blockTrainLow: true,
      blockFatLoss: true,
      blockFasted: true,
      blockCreatine: true,
      blockExperimentalProtocol: true,
      vetoCarbCut: true,
      maxIntraCarbGPerHour: 0,
      maxFluidMlPerHour: 0,
      contraindications,
      citationIds,
    }
  }

  // 2. Pediatric / Adolescent Safety Guard (< 18y; AAP 2011, IOC REDs 2023)
  if (isAdolescent) {
    caffeineCeilingMg = 0
    blockTrainLow = true
    blockFatLoss = true
    blockFasted = true
    blockCreatine = true
    blockExperimentalProtocol = true
    vetoCarbCut = true
    maxIntraCarbGPerHour = 60
    maxFluidMlPerHour = Math.min(800, Math.max(300, Math.round(athlete.weightKg * 14)))
    citationIds.push('AAP_2011_YOUTH', 'IOC_REDS_2023')
    contraindications.push(
      'NO_ERGOGENIC_CAFFEINE_UNDER_18',
      'NO_UNSUPERVISED_WEIGHT_LOSS_OR_TRAIN_LOW_UNDER_18',
      'NO_ROUTINE_CREATINE_UNDER_18'
    )
    warnings.push({
      code: 'ADOLESCENT_SAFETY_GUARD',
      severity: 'caution',
      params: { ageYears: Math.floor(athlete.ageYears!) },
      citationIds: ['AAP_2011_YOUTH', 'IOC_REDS_2023'],
    })
  }

  // 3. Low BMI Red Flag (< 18.5)
  if (bmi !== undefined && bmi < 18.5) {
    blockFatLoss = true
    blockTrainLow = true
    blockFasted = true
    vetoCarbCut = true
    citationIds.push('IOC_REDS_2023')
    contraindications.push('LOW_ENERGY_AVAILABILITY_STRICTLY_CONTRAINDICATED')
    warnings.push({
      code: 'REDS_ED_CLINICAL_GUARD',
      severity: 'critical',
      params: { bmi },
      citationIds: ['IOC_REDS_2023'],
    })
  }

  // 4. Rehab Energy-Adequacy Guard (bone_stress / post_op_immobilization / tendon / muscle_strain)
  const activeRehab = activity.rehabTarget !== 'none'
  const rehabEnergyCritical =
    activity.rehabTarget === 'bone_stress' ||
    activity.rehabTarget === 'post_op_immobilization' ||
    activity.rehabTarget === 'tendon_collagen' ||
    activity.rehabTarget === 'muscle_strain_repair'

  if (rehabEnergyCritical) {
    contraindications.push('AVOID_POST_SESSION_ALCOHOL_MPS_BLUNTING')
    if (athlete.goal === 'fat_loss' || activity.sessionIntent === 'train_low' || activity.isFasted) {
      vetoCarbCut = true
      blockTrainLow = true
      blockFatLoss = true
      citationIds.push('IOC_REDS_2023')
      warnings.push({
        code: 'REHAB_ENERGY_DEFICIT_CONFLICT',
        severity: 'critical',
        params: { rehabTarget: activity.rehabTarget },
        citationIds: ['IOC_REDS_2023'],
      })
    }
  }

  // 5. Female Endocrine & REDs Guard (IOC 2023)
  if (effectiveMenstrualStatus === 'amenorrheic') {
    blockFatLoss = true
    blockTrainLow = true
    blockFasted = true
    vetoCarbCut = true
    citationIds.push('IOC_REDS_2023')
    contraindications.push('AMENORRHEA_EVALUATE_REDS_AND_BONE_DENSITY')
    warnings.push({
      code: 'AMENORRHEA_REDS_CRITICAL_FLAG',
      severity: 'critical',
      citationIds: ['IOC_REDS_2023'],
    })
  } else if (
    athlete.sex === 'female' &&
    sport.archetype !== 'general_met_fallback' &&
    activity.durationMinutes >= 60 &&
    (activity.isFasted || activity.sessionIntent === 'train_low' || athlete.goal === 'fat_loss')
  ) {
    citationIds.push('IOC_REDS_2023')
    warnings.push({
      code: 'FEMALE_FASTED_REDS_GUARD',
      severity: 'caution',
      citationIds: ['IOC_REDS_2023'],
    })
  }

  // 6. Iron / Hepcidin & Rehab Micronutrient Timing (Peeling 2009; Tipton 2015)
  const needsIronTiming =
    athlete.sex === 'female' ||
    sport.isRunningImpact ||
    activity.rehabTarget === 'bone_stress' ||
    sport.archetype === 'ultra_outdoor'

  let micronutrientTiming: MicronutrientTimingGuidance | undefined
  if (needsIronTiming || activity.rehabTarget === 'post_op_immobilization' || activeRehab) {
    if (needsIronTiming) citationIds.push('PEELING_2009_HEPCIDIN')
    micronutrientTiming = {
      ironWindow: needsIronTiming ? 'morning_or_immediate_post_morning' : 'standard',
      avoidIronPostExerciseHours: [3, 6],
      separateIronFromCalciumHours: 2,
      vitaminDScreeningRecommended:
        activity.rehabTarget === 'bone_stress' ||
        activity.rehabTarget === 'post_op_immobilization' ||
        effectiveMenstrualStatus === 'amenorrheic',
      ...(activity.rehabTarget === 'post_op_immobilization' || activity.rehabTarget === 'muscle_strain_repair'
        ? { omega3DailyGrams: 3 }
        : {}),
    }
  }

  reasoning.push({
    stage: 'gatekeeper',
    rule: 'Safety-Gatekeeper-v4',
    detail: `Gatekeeper passed (adolescent=${isAdolescent}, rehab=${activity.rehabTarget}, caffeineCap=${caffeineCeilingMg}mg, vetoCarbCut=${vetoCarbCut}).`,
  })

  return {
    medicalExclusionActive: false,
    medicalExclusionReasons: [],
    isAdolescent,
    isOlderAdult,
    isPregnant: false,
    effectiveMenstrualStatus,
    effectiveDietaryRestrictions,
    bmi,
    caffeineCeilingMg,
    blockCarbLoad,
    blockTrainLow,
    blockFatLoss,
    blockFasted,
    blockCreatine,
    blockExperimentalProtocol,
    vetoCarbCut,
    maxIntraCarbGPerHour,
    maxFluidMlPerHour,
    contraindications,
    micronutrientTiming,
    citationIds,
  }
}
