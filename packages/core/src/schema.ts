import { z } from 'zod'

export const HRZoneSchema = z.enum(['50-60', '60-70', '70-80', '80-90', '90-100'])
export const GITrainingLevelSchema = z.enum(['Low', 'Moderate', 'Well'])
export const SweatRateProfileSchema = z.enum(['Low', 'Normal', 'High'])
export const SweatSodiumProfileSchema = z.enum(['light', 'normal', 'heavy'])
export const HomemadeRatioSchema = z.enum(['1:0', '2:1', '1:0.8', '1:1'])
export const FuelFormSchema = z.enum(['liquid', 'gel', 'solid_mixed'])
export const EccentricLoadSchema = z.enum(['low', 'moderate', 'high'])
export const CrampingTypeSchema = z.enum(['none', 'localized_fatigue', 'generalized_heat'])
export const WindowModelSchema = z.enum(['continuous', 'windowed', 'staged'])
export const PacingPatternSchema = z.enum([
  'steady',
  'intervals',
  'match_halves',
  'match_quarters',
  'combat_rounds',
  'pool_sets',
  'triathlon_staged',
  'strength_sets',
  'surface_intervals',
])
export const WindLevelSchema = z.enum(['calm', 'moderate', 'strong'])
export const DraftingModeSchema = z.enum(['solo', 'mixed', 'drafting'])
export const LanguageSchema = z.enum(['zh', 'en'])
export const ProtocolIdSchema = z.enum([
  'consensus-acsm-2016',
  'modern-endurance-2024',
  'experimental-elite-2026',
])
export const MetabolicArchetypeSchema = z.enum([
  'continuous_endurance',
  'intermittent_high_intensity',
  'strength_hypertrophy',
  'ultra_outdoor',
  'general_met_fallback',
])
export const GoalSchema = z.enum(['performance', 'fat_loss', 'muscle_gain', 'recovery'])
export const SessionIntentSchema = z.enum(['training', 'a_race', 'train_low', 'recovery'])
export const RehabTargetSchema = z.enum([
  'none',
  'tendon_collagen',
  'bone_stress',
  'eimd_heavy',
  'post_op_immobilization',
  'muscle_strain_repair',
])
export const CalibrationEnvironmentSchema = z.enum(['indoor', 'temperate', 'hot'])
export const BiologicalSexSchema = z.enum(['male', 'female', 'unspecified'])
export const MenstrualPhaseSchema = z.enum(['follicular', 'luteal'])
export const MenstrualStatusSchema = z.enum([
  'follicular',
  'luteal',
  'hormonal_contraceptive',
  'amenorrheic',
  'postmenopausal',
])
export const FitnessTierSchema = z.enum(['untrained', 'recreational', 'trained', 'elite'])
export const ReadinessStateSchema = z.enum(['fresh', 'normal', 'fatigued'])
export const DietaryPreferenceSchema = z.enum(['omnivore', 'vegetarian', 'vegan', 'low_fodmap'])
export const DietaryRestrictionSchema = z.enum([
  'vegan',
  'vegetarian',
  'low_fodmap',
  'gluten_free',
  'lactose_free',
])
export const MedicalConditionSchema = z.enum([
  'diabetes_t1',
  'diabetes_t2',
  'ckd',
  'hypertension',
  'ed_history',
])

export const CalibrationStateSchema = z.object({
  /** Measured/calibrated 20C temperate/outdoor baseline sweat rate (L/h) — NEVER polluted by indoor bucket */
  sweatRateLPerHour: z.number().min(0.2).max(3.5).optional(),
  /** Strictly isolated environment-bucketed baseline sweat rates */
  sweatRateByEnv: z
    .object({
      indoor: z.number().min(0.2).max(3.5).optional(),
      temperate: z.number().min(0.2).max(3.5).optional(),
      hot: z.number().min(0.2).max(3.5).optional(),
    })
    .optional(),
  /** Unacclimated baseline sweat sodium concentration (mg/L); dynamic heatAcclimated applies on top */
  sweatSodiumMgPerL: z.number().min(150).max(2200).optional(),
  /** True if sweatSodiumMgPerL came from a lab sweat patch test (protected from low-precision heuristics) */
  sweatSodiumLabMeasured: z.boolean().optional(),
  /** Calibrated personal gut carb ceiling in g/h */
  gutCarbCapGPerHour: z.number().min(30).max(130).optional(),
  /** Per-dimension sample counts so GI logs never inflate sweat confidence or bias EMA alpha */
  sampleCounts: z
    .object({
      sweatIndoor: z.number().int().min(0).default(0),
      sweatTemperate: z.number().int().min(0).default(0),
      sweatHot: z.number().int().min(0).default(0),
      gut: z.number().int().min(0).default(0),
      sodium: z.number().int().min(0).default(0),
    })
    .optional(),
  /** Aggregate feedback session count */
  sampleCount: z.number().int().min(0).default(0),
  /** Aggregate confidence [0, 1] */
  confidence: z.number().min(0).max(1).default(0),
  /** ISO timestamp of last update */
  updatedAt: z.string().optional(),
})

const AthleteProfileBaseFields = {
  weightKg: z.number().min(30).max(200),
  heightCm: z.number().min(120).max(230).optional(),
  bodyFatPct: z.number().min(3).max(60).optional(),
  vo2maxMlKgMin: z.number().min(18).max(95).optional(),
  fitnessTier: FitnessTierSchema.optional(),
  sex: BiologicalSexSchema.optional(),
  ageYears: z.number().min(12).max(100).optional(),
  isPregnant: z.boolean().optional(),
  menstrualPhase: MenstrualPhaseSchema.optional(),
  menstrualStatus: MenstrualStatusSchema.optional(),
  heatAcclimated: z.boolean().optional(),
  readiness: ReadinessStateSchema.optional(),
  dietaryPreference: DietaryPreferenceSchema.optional(),
  /** Multi-tag dietary intersection (e.g. ['vegan', 'low_fodmap', 'lactose_free']) */
  dietaryRestrictions: z.array(DietaryRestrictionSchema).optional(),
  medicalConditions: z.array(MedicalConditionSchema).optional(),
  targetBedtimeMinutes: z.number().min(0).max(1439).optional(),
  giTraining: GITrainingLevelSchema.optional(),
  sweatRateProfile: SweatRateProfileSchema.optional(),
  sweatSodiumProfile: SweatSodiumProfileSchema.optional(),
  caffeineHabitual: z.boolean().optional(),
  goal: GoalSchema.optional(),
  calibration: CalibrationStateSchema.optional(),
}

/**
 * Default-free partial override schema for MCP / Wearable bundle merging
 * (prevents Zod `.default()` values from silently clobbering telemetry!).
 */
export const AthleteOverrideSchema = z.object({
  ...AthleteProfileBaseFields,
  weightKg: z.number().min(30).max(200).optional(),
})

export const AthleteProfileSchema = z.object({
  ...AthleteProfileBaseFields,
  sex: BiologicalSexSchema.optional().default('unspecified'),
  fitnessTier: FitnessTierSchema.optional().default('recreational'),
  readiness: ReadinessStateSchema.optional().default('normal'),
  dietaryPreference: DietaryPreferenceSchema.optional().default('omnivore'),
  dietaryRestrictions: z.array(DietaryRestrictionSchema).optional().default([]),
  medicalConditions: z.array(MedicalConditionSchema).optional().default([]),
  targetBedtimeMinutes: z.number().min(0).max(1439).optional().default(23 * 60),
  giTraining: GITrainingLevelSchema.default('Moderate'),
  sweatRateProfile: SweatRateProfileSchema.default('Normal'),
  sweatSodiumProfile: SweatSodiumProfileSchema.default('normal'),
  caffeineHabitual: z.boolean().default(false),
  goal: GoalSchema.default('performance'),
})

const ActivityInputBaseFields = {
  sport: z.string().min(1),
  archetype: MetabolicArchetypeSchema.optional(),
  customMet: z.number().min(1.5).max(25).optional(),
  durationMinutes: z.number().min(5).max(2880),
  hrZone: HRZoneSchema.optional(),
  sessionIntent: SessionIntentSchema.optional(),
  rehabTarget: RehabTargetSchema.optional(),
  baselineFluidDeficitMl: z.number().min(0).max(8000).optional(),
  baselineGlycogenDepleted: z.boolean().optional(),
  tempC: z.number().min(-30).max(55).optional(),
  waterTempC: z.number().min(0).max(40).optional(),
  tempRangeC: z
    .object({
      low: z.number().min(-40).max(55),
      high: z.number().min(-40).max(60),
    })
    .refine((r) => r.low <= r.high, { message: 'tempRangeC.low must be <= tempRangeC.high' })
    .optional(),
  startTimeMinutes: z.number().min(0).max(1439).optional(),
  isOvernightEvent: z.boolean().optional(),
  isIndoor: z.boolean().optional(),
  humidityPct: z.number().min(0).max(100).optional(),
  elevationGainM: z.number().min(0).max(20000).optional(),
  elevationLossM: z.number().min(0).max(20000).optional(),
  eccentricLoad: EccentricLoadSchema.optional(),
  altitudeM: z.number().min(-500).max(8850).optional(),
  packWeightKg: z.number().min(0).max(60).optional(),
  distanceKm: z.number().min(0).max(500).optional(),
  powerWatts: z.number().min(0).max(1000).optional(),
  wind: WindLevelSchema.optional(),
  drafting: DraftingModeSchema.optional(),
  hoursBeforeStart: z.number().min(0.25).max(48).optional(),
  hoursUntilNextSession: z.number().min(1).max(72).optional(),
  isFasted: z.boolean().optional(),
  customCarbTargetGPerHour: z.number().min(0).max(140).optional(),
  homemadeRatio: HomemadeRatioSchema.optional(),
  fuelForm: FuelFormSchema.optional(),
  pacingPattern: PacingPatternSchema.optional(),
}

/**
 * Default-free partial override schema for MCP / Wearable bundle merging.
 */
export const ActivityOverrideSchema = z.object({
  ...ActivityInputBaseFields,
  sport: z.string().min(1).optional(),
  durationMinutes: z.number().min(5).max(2880).optional(),
})

export const ActivityInputSchema = z.object({
  ...ActivityInputBaseFields,
  hrZone: HRZoneSchema.default('70-80'),
  sessionIntent: SessionIntentSchema.optional().default('training'),
  rehabTarget: RehabTargetSchema.optional().default('none'),
  baselineFluidDeficitMl: z.number().min(0).max(8000).optional().default(0),
  baselineGlycogenDepleted: z.boolean().optional().default(false),
  tempC: z.number().min(-30).max(55).default(20),
  elevationGainM: z.number().min(0).max(20000).default(0),
  packWeightKg: z.number().min(0).max(60).optional().default(0),
  hoursBeforeStart: z.number().min(0.25).max(48).default(2.5),
  hoursUntilNextSession: z.number().min(1).max(72).default(24),
  isFasted: z.boolean().default(false),
})

export const FuelPlanInputSchema = z.object({
  athlete: AthleteProfileSchema,
  activity: ActivityInputSchema,
  protocol: ProtocolIdSchema.default('consensus-acsm-2016'),
  /** Optional display hint; core calculation is 100% locale-agnostic */
  lang: LanguageSchema.optional().default('zh'),
})

export const SessionFeedbackSchema = z
  .object({
    durationMinutes: z.number().min(10).max(2880),
    tempC: z.number().min(-30).max(55).default(20),
    humidityPct: z.number().min(0).max(100).optional(),
    hrZone: HRZoneSchema.optional(),
    sport: z.string().optional(),
    packWeightKg: z.number().min(0).max(60).optional(),
    environment: CalibrationEnvironmentSchema.optional(),
    heatAcclimated: z.boolean().optional(),
    estimatedKcalBurned: z.number().min(0).max(25000).optional(),
    carbOxidationFraction: z.number().min(0.05).max(0.95).optional(),
    preWeightKg: z.number().min(30).max(200).optional(),
    postWeightKg: z.number().min(30).max(200).optional(),
    fluidConsumedMl: z.number().min(0).max(20000).default(0),
    solidFoodConsumedG: z.number().min(0).max(3000).default(0),
    urineOutputMl: z.number().min(0).max(5000).default(0),
    actualCarbsGPerHour: z.number().min(0).max(150).optional(),
    giDiscomfort: z.number().int().min(0).max(3).optional(),
    visibleSaltCrusting: z.boolean().optional(),
    muscleCramping: CrampingTypeSchema.optional(),
    /** Optional lab sweat patch measurement (mg/L) */
    measuredLabSweatSodiumMgPerL: z.number().min(150).max(2200).optional(),
    crampingOrHeavySalt: z.boolean().optional(),
    bonked: z.boolean().optional(),
    rpe: z.number().min(1).max(10).optional(),
  })
  .refine(
    (f) =>
      f.preWeightKg === undefined ||
      f.postWeightKg === undefined ||
      Math.abs(f.preWeightKg - f.postWeightKg) <= 12,
    { message: 'Pre/post body weight delta exceeds plausible 12 kg physiological bound' }
  )

/**
 * Input manifest item for deterministic clinical verification (`verifyFuelingManifest` / `fuel_verify`).
 */
export const FuelingManifestItemSchema = z.object({
  phase: z.enum(['pre', 'intra', 'post']),
  name: z.string().min(1),
  carbsG: z.number().min(0).max(2000).default(0),
  glucoseG: z.number().min(0).max(2000).optional(),
  fructoseG: z.number().min(0).max(2000).optional(),
  proteinG: z.number().min(0).max(500).default(0),
  fatG: z.number().min(0).max(300).default(0),
  fiberG: z.number().min(0).max(150).default(0),
  fluidMl: z.number().min(0).max(20000).default(0),
  sodiumMg: z.number().min(0).max(20000).default(0),
  caffeineMg: z.number().min(0).max(1000).default(0),
  digestSpeed: z.enum(['fast', 'medium', 'slow']).optional(),
  isLiquid: z.boolean().optional(),
  isPlantBased: z.boolean().optional(),
  isOvoLacto: z.boolean().optional(),
  isHighFodmap: z.boolean().optional(),
  hasLactose: z.boolean().optional(),
  hasGluten: z.boolean().optional(),
  isTrailGear: z.boolean().optional(),
})

export type EccentricLoad = z.infer<typeof EccentricLoadSchema>
export type CrampingType = z.infer<typeof CrampingTypeSchema>
export type Goal = z.infer<typeof GoalSchema>
export type MetabolicArchetype = z.infer<typeof MetabolicArchetypeSchema>
export type BiologicalSex = z.infer<typeof BiologicalSexSchema>
export type MenstrualPhase = z.infer<typeof MenstrualPhaseSchema>
export type MenstrualStatus = z.infer<typeof MenstrualStatusSchema>
export type FitnessTier = z.infer<typeof FitnessTierSchema>
export type ReadinessState = z.infer<typeof ReadinessStateSchema>
export type DietaryPreference = z.infer<typeof DietaryPreferenceSchema>
export type DietaryRestriction = z.infer<typeof DietaryRestrictionSchema>
export type MedicalCondition = z.infer<typeof MedicalConditionSchema>
export type SessionIntent = z.infer<typeof SessionIntentSchema>
export type RehabTarget = z.infer<typeof RehabTargetSchema>
export type CalibrationEnvironment = z.infer<typeof CalibrationEnvironmentSchema>
export type WindowModel = z.infer<typeof WindowModelSchema>
export type PacingPattern = z.infer<typeof PacingPatternSchema>
export type CalibrationState = z.infer<typeof CalibrationStateSchema>
export type AthleteProfile = z.infer<typeof AthleteProfileSchema>
export type AthleteOverride = z.infer<typeof AthleteOverrideSchema>
export type ActivityInput = z.infer<typeof ActivityInputSchema>
export type ActivityOverride = z.infer<typeof ActivityOverrideSchema>
export type FuelPlanInput = z.input<typeof FuelPlanInputSchema>
export type ParsedFuelPlanInput = z.infer<typeof FuelPlanInputSchema>
export type SessionFeedback = z.input<typeof SessionFeedbackSchema>
export type FuelingManifestItem = z.input<typeof FuelingManifestItemSchema>
export type Language = z.infer<typeof LanguageSchema>

export type MeasurementProvenance = 'measured' | 'calibrated' | 'model_estimate' | 'population_prior'

export interface NumericRange {
  low: number
  recommended: number
  high: number
  unit: 'g' | 'ml' | 'mg' | 'kcal' | 'g/h' | 'ml/h' | 'mg/h'
}

/**
 * Paradigm 4: Confidence-aware Uncertain Quantity replacing false-precision point estimates.
 */
export interface UncertainQuantity {
  point: number
  interval: [number, number]
  unit: 'kcal' | 'L/h' | 'ml' | 'mg/L' | 'g/h' | 'g'
  provenance: MeasurementProvenance
  confidence: number
}

/**
 * Paradigm 1: First-class deterministic Clinical Envelope consumed by LLM self-correction loops
 * (`verifyFuelingManifest`) and reference portion mappers alike.
 */
export interface ClinicalEnvelope {
  pre: {
    allowedDigestSpeeds: Array<'fast' | 'medium' | 'slow'>
    maxFatG: number
    maxFiberG: number
    caffeineCeilingMg: number
    carbsBoundsG: [number, number]
    proteinBoundsG: [number, number]
    fluidBoundsMl: [number, number]
  }
  intra: {
    maxConcentrationPct: number
    sglt1CapGPerHour: number
    glut5CapGPerHour: number
    excludeTrailGear: boolean
    carbsTotalBoundsG: [number, number]
    fluidTotalBoundsMl: [number, number]
    sodiumTotalBoundsMg: [number, number]
    requiresSavoryProteinFat: boolean
  }
  post: {
    orsSodiumRangeMgPerL: [number, number]
    immediateFluidMaxMl: number
    maxHourlyFluidRateMl: number
    carbsBoundsG: [number, number]
    proteinBoundsG: [number, number]
    avoidHeavyRawFiber: boolean
    isOverhydratedTriage: boolean
  }
  dietaryRestrictions: DietaryRestriction[]
  contraindications: string[]
}

export interface WarningItem {
  code: string
  severity: 'info' | 'caution' | 'critical'
  params?: Record<string, string | number | boolean>
  citationIds?: string[]
  /** Populated by @open-sport-fuel/core/i18n formatter; optional in locale-agnostic mode */
  message?: string
}

export interface ReasoningStep {
  stage: 'gatekeeper' | 'classification' | 'expenditure' | 'environment' | 'pre' | 'intra' | 'post' | 'calibration' | 'guardrail'
  rule: string
  detail: string
}
