import {
  ARCHETYPE_META,
  resolveSport,
  type ArchetypeMeta,
  type SportDefinition,
} from '../archetypes.js'
import { SDK_VERSION } from '../constants.js'
import {
  PROTOCOLS,
  resolveCitations,
  type Citation,
  type EvidenceProtocol,
} from '../evidence.js'
import { localizeWarnings } from '../i18n/index.js'
import {
  FuelPlanInputSchema,
  type ClinicalEnvelope,
  type FuelPlanInput,
  type NumericRange,
  type ReasoningStep,
  type UncertainQuantity,
  type WarningItem,
} from '../schema.js'
import { evaluateClinicalGatekeeper, type GatekeeperDecision } from './gatekeeper.js'
import { calculateIntraExercise, type IntraExercisePlan } from './intra-exercise.js'
import { calculatePostExercise, type PostExercisePlan } from './post-exercise.js'
import { calculatePreExercise, type PreExercisePlan } from './pre-exercise.js'

export interface FuelPlanPluginContext {
  input: ReturnType<typeof FuelPlanInputSchema.parse>
  sport: SportDefinition
  gatekeeper: GatekeeperDecision
  warnings: WarningItem[]
  reasoning: ReasoningStep[]
}

export type FuelPlanPlugin = (ctx: FuelPlanPluginContext) => void

export interface FuelEngineRuntimeConfig {
  sports?: readonly SportDefinition[]
  protocols?: Record<string, EvidenceProtocol>
  plugins?: readonly FuelPlanPlugin[]
}

export type PlanApplicability =
  | 'applicable_healthy_adult'
  | 'youth_educational_guardrails_only'
  | 'not_applicable_medical_referral'

export interface FuelPlanResult {
  meta: {
    sdkVersion: string
    provenanceHash: string
    applicability: PlanApplicability
    disclaimer: string
    protocol: Pick<EvidenceProtocol, 'id' | 'name' | 'tier'>
    lang: 'zh' | 'en'
    sport: SportDefinition
    archetype: ArchetypeMeta
    sessionIntent: string
    rehabTarget: string
    hoursBeforeStart: number
    durationMinutes: number
    dietaryPreference: string
    dietaryRestrictions: string[]
    calibratedFields: string[]
  }
  expenditure: {
    energyModelUsed: IntraExercisePlan['energyModelUsed']
    estimatedKcalTotal: number
    bmrKcalTotal: number
    estimatedSweatRateLPerHour: number
    estimatedTotalFluidLossLPerHour: number
    estimatedTotalSweatLossMl: number
    wetBulbC: number
    uncertainty: {
      kcalTotal: UncertainQuantity
      sweatRateLPerHour: UncertainQuantity
      sweatSodiumMgPerL: UncertainQuantity
    }
  }
  clinical: {
    pre: PreExercisePlan
    intra: IntraExercisePlan
    post: PostExercisePlan
  }
  envelope: ClinicalEnvelope
  reasoning: ReasoningStep[]
  warnings: WarningItem[]
  citations: Citation[]
}

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalStringify).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalStringify(v)}`).join(',')}}`
}

function computeProvenanceHash(payload: unknown): string {
  const str = canonicalStringify(payload)
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 ^= ch
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= ch + (i & 0xff)
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  return `osf4_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

function zeroRange(unit: NumericRange['unit']): NumericRange {
  return { low: 0, recommended: 0, high: 0, unit }
}

function buildDisclaimer(lang: 'zh' | 'en', medicalExcluded: boolean): string {
  if (medicalExcluded) {
    return lang === 'zh'
      ? '本工具仅面向健康人群的常规运动营养参考，不适用于慢性疾病或孕期人群，请勿参考本方案，请遵医嘱。'
      : 'Educational reference for healthy athletes ONLY. Do NOT use for chronic medical conditions or pregnancy — consult your physician.'
  }
  return lang === 'zh'
    ? '本计算结果仅供健康运动爱好者参考，不构成医疗诊断或临床营养处方；如有慢性病、孕期或特殊伤病请勿参考本方案。'
    : 'Educational sports-nutrition estimate for healthy individuals only; not medical advice. Do not use for chronic medical conditions or pregnancy.'
}

function buildExcludedMedicalResult(params: {
  input: ReturnType<typeof FuelPlanInputSchema.parse>
  sport: SportDefinition
  archetypeMeta: ArchetypeMeta
  protocol: EvidenceProtocol
  gatekeeper: GatekeeperDecision
  reasoning: ReasoningStep[]
  warnings: WarningItem[]
}): FuelPlanResult {
  const { input, sport, archetypeMeta, protocol, gatekeeper, reasoning, warnings } = params
  const { athlete, activity, lang } = input
  const zeroUncertain = (unit: UncertainQuantity['unit']): UncertainQuantity => ({
    point: 0,
    interval: [0, 0],
    unit,
    provenance: 'population_prior',
    confidence: 0,
  })

  const pre: PreExercisePlan = {
    timingWindowHours: activity.hoursBeforeStart,
    carbLoading: {
      recommended: false,
      windowHours: 0,
      dailyCarbsGPerKg: { min: 0, max: 0 },
      dailyCarbsTotalG: zeroRange('g'),
    },
    carbsG: zeroRange('g'),
    proteinG: zeroRange('g'),
    fluidMl: zeroRange('ml'),
    sodiumMg: zeroRange('mg'),
    caffeineMg: zeroRange('mg'),
    focusCode: 'MEDICAL_EXCLUSION_DO_NOT_USE',
  }

  const intra: IntraExercisePlan = {
    carbsRequired: false,
    mode: 'water_only',
    pacingPattern: activity.pacingPattern ?? sport.defaultPacing,
    energyModelUsed: 'sport_met_capped',
    thermalProfile: {
      meanTempC: activity.tempC,
      minTempC: activity.tempC,
      maxTempC: activity.tempC,
      integratedHeatCarbMultiplier: 1,
      heatExposureMinutes: 0,
      coldExposureMinutes: 0,
      nightFraction: 0,
      solarDaytimeFraction: 0,
      crossesCircadianLow: false,
    },
    effectiveTempC: activity.tempC,
    wetBulb: { wetBulbC: activity.tempC, riskLevel: 'nominal' },
    nightFraction: 0,
    packWeightKg: activity.packWeightKg,
    effectiveGutCapGPerHour: 0,
    effectiveSweatSodiumMgPerL: 0,
    carbsPerHour: zeroRange('g/h'),
    totalCarbsG: 0,
    totalProteinG: 0,
    totalFatG: 0,
    fluidPerHour: zeroRange('ml/h'),
    totalFluidMl: 0,
    sodiumPerHour: zeroRange('mg/h'),
    totalSodiumMg: 0,
    totalCaffeineMg: 0,
    estimatedSweatRateLPerHour: 0,
    respiratoryWaterLossLPerHour: 0,
    immersionDiuresisLPerHour: 0,
    estimatedTotalFluidLossLPerHour: 0,
    estimatedTotalSweatLossMl: 0,
    estimatedKcalTotal: 0,
    estimatedCarbKcalTotal: 0,
    bmrKcalTotal: 0,
    uncertainty: {
      kcalTotal: zeroUncertain('kcal'),
      sweatRateLPerHour: zeroUncertain('L/h'),
      sweatSodiumMgPerL: zeroUncertain('mg/L'),
    },
    events: [],
    focusCode: 'MEDICAL_EXCLUSION_DO_NOT_USE',
  }

  const post: PostExercisePlan = {
    urgency: 'standard_24h_recovery',
    windowLabel: 'N/A',
    isTransitionWindow: false,
    eimdIndex: 0,
    carbsG: zeroRange('g'),
    proteinG: zeroRange('g'),
    fluidMl: zeroRange('ml'),
    immediateFluidMl: 0,
    extendedRehydrationMl: 0,
    maxHourlyFluidRateMl: 0,
    lateNightSleepSplitApplied: false,
    overhydratedEahTriage: false,
    sodiumMg: zeroRange('mg'),
    immediateSodiumMg: 0,
    targetRehydrationSodiumMgPerL: 0,
    projectedSerumSodiumMmolL: 140,
    estimatedNetFluidDeficitMl: 0,
    estimatedNetSodiumDeficitMg: 0,
    estimatedNetCarbDeficitG: 0,
    dailyProteinTargetG: zeroRange('g'),
    focusCode: 'MEDICAL_EXCLUSION_DO_NOT_USE',
  }

  const envelope: ClinicalEnvelope = {
    pre: {
      allowedDigestSpeeds: ['fast'],
      maxFatG: 0,
      maxFiberG: 0,
      caffeineCeilingMg: 0,
      carbsBoundsG: [0, 0],
      proteinBoundsG: [0, 0],
      fluidBoundsMl: [0, 0],
    },
    intra: {
      maxConcentrationPct: 0,
      sglt1CapGPerHour: 0,
      glut5CapGPerHour: 0,
      excludeTrailGear: true,
      carbsTotalBoundsG: [0, 0],
      fluidTotalBoundsMl: [0, 0],
      sodiumTotalBoundsMg: [0, 0],
      requiresSavoryProteinFat: false,
    },
    post: {
      orsSodiumRangeMgPerL: [0, 0],
      immediateFluidMaxMl: 0,
      maxHourlyFluidRateMl: 0,
      carbsBoundsG: [0, 0],
      proteinBoundsG: [0, 0],
      avoidHeavyRawFiber: true,
      isOverhydratedTriage: false,
    },
    dietaryRestrictions: gatekeeper.effectiveDietaryRestrictions,
    contraindications: gatekeeper.contraindications,
  }

  const localizedWarnings = localizeWarnings(warnings, lang)
  const provenanceHash = computeProvenanceHash({
    sdkVersion: SDK_VERSION,
    applicability: 'not_applicable_medical_referral',
    protocolId: protocol.id,
    sportId: sport.id,
    athlete,
    activity,
  })

  return {
    meta: {
      sdkVersion: SDK_VERSION,
      provenanceHash,
      applicability: 'not_applicable_medical_referral',
      disclaimer: buildDisclaimer(lang, true),
      protocol: { id: protocol.id, name: protocol.name, tier: protocol.tier },
      lang,
      sport,
      archetype: archetypeMeta,
      sessionIntent: activity.sessionIntent,
      rehabTarget: activity.rehabTarget,
      hoursBeforeStart: activity.hoursBeforeStart,
      durationMinutes: activity.durationMinutes,
      dietaryPreference: athlete.dietaryPreference,
      dietaryRestrictions: gatekeeper.effectiveDietaryRestrictions,
      calibratedFields: [],
    },
    expenditure: {
      energyModelUsed: 'sport_met_capped',
      estimatedKcalTotal: 0,
      bmrKcalTotal: 0,
      estimatedSweatRateLPerHour: 0,
      estimatedTotalFluidLossLPerHour: 0,
      estimatedTotalSweatLossMl: 0,
      wetBulbC: activity.tempC,
      uncertainty: intra.uncertainty,
    },
    clinical: { pre, intra, post },
    envelope,
    reasoning,
    warnings: localizedWarnings,
    citations: [],
  }
}

function buildClinicalEnvelope(
  sport: SportDefinition,
  protocol: EvidenceProtocol,
  hoursBeforeStart: number,
  durationMinutes: number,
  gatekeeper: GatekeeperDecision,
  warnings: WarningItem[],
  pre: PreExercisePlan,
  intra: IntraExercisePlan,
  post: PostExercisePlan
): ClinicalEnvelope {
  const traits = new Set(sport.traits ?? [])
  const allowedDigestSpeeds: Array<'fast' | 'medium' | 'slow'> =
    hoursBeforeStart <= 1.0
      ? ['fast']
      : hoursBeforeStart < 2.0
        ? ['fast', 'medium']
        : ['fast', 'medium', 'slow']

  const maxPreFatG = hoursBeforeStart <= 1.0 ? 5 : hoursBeforeStart < 2.0 ? 12 : 25
  const maxPreFiberG = hoursBeforeStart <= 1.0 ? 3 : hoursBeforeStart < 2.0 ? 6 : 12

  // Sync intra concentration ceiling with the active protocol (e.g. 8% / 9% / 10%) unless sport caps lower (swim 6%)
  const protocolConcPct = Math.round(protocol.maxIsotonicConcentration * 1000) / 10
  const maxIntraConcPct =
    sport.maxIntraConcentrationPct !== undefined
      ? Math.min(sport.maxIntraConcentrationPct, protocolConcPct)
      : protocolConcPct

  const sglt1Cap = Math.min(65, intra.effectiveGutCapGPerHour)
  const glut5Cap = Math.min(55, Math.round(intra.effectiveGutCapGPerHour * 0.48))

  // Only clamp pre caffeine ceiling to 0 when explicitly prohibited by age/sleep/sport guard;
  // do NOT falsely flag a healthy adult's normal morning coffee when goal != performance.
  const explicitCaffeineBlock =
    gatekeeper.caffeineCeilingMg === 0 ||
    warnings.some(
      (w) =>
        w.code === 'EVENING_CAFFEINE_SLEEP_GUARD' ||
        w.code === 'SPORT_NO_HIGH_CAFFEINE' ||
        w.code === 'APNEA_EMPTY_STOMACH_GUARD'
    )
  const preCaffeineCeiling = explicitCaffeineBlock
    ? 0
    : pre.caffeineMg.high > 0
      ? Math.min(gatekeeper.caffeineCeilingMg, pre.caffeineMg.high)
      : Math.min(gatekeeper.caffeineCeilingMg, 200)

  return {
    pre: {
      allowedDigestSpeeds,
      maxFatG: maxPreFatG,
      maxFiberG: maxPreFiberG,
      caffeineCeilingMg: preCaffeineCeiling,
      carbsBoundsG: [pre.carbsG.low, pre.carbsG.high],
      proteinBoundsG: [pre.proteinG.low, pre.proteinG.high],
      fluidBoundsMl: [pre.fluidMl.low, pre.fluidMl.high],
    },
    intra: {
      maxConcentrationPct: maxIntraConcPct,
      sglt1CapGPerHour: sglt1Cap,
      glut5CapGPerHour: glut5Cap,
      excludeTrailGear: traits.has('no_soft_flask_or_gel'),
      carbsTotalBoundsG: [Math.round(intra.totalCarbsG * 0.8), Math.round(intra.totalCarbsG * 1.2)],
      fluidTotalBoundsMl: [Math.round(intra.totalFluidMl * 0.75), Math.round(intra.totalFluidMl * 1.25)],
      sodiumTotalBoundsMg: [Math.round(intra.totalSodiumMg * 0.7), Math.round(intra.totalSodiumMg * 1.3)],
      requiresSavoryProteinFat:
        durationMinutes >= 480 &&
        (sport.archetype === 'ultra_outdoor' || sport.archetype === 'continuous_endurance'),
    },
    post: {
      orsSodiumRangeMgPerL: post.overhydratedEahTriage
        ? [1500, 3000]
        : [
            post.estimatedNetFluidDeficitMl >= 2000 || post.urgency !== 'standard_24h_recovery'
              ? 1000
              : 400,
            1500,
          ],
      immediateFluidMaxMl: post.immediateFluidMl,
      maxHourlyFluidRateMl: post.maxHourlyFluidRateMl,
      carbsBoundsG: [post.carbsG.low, post.rapidRefuelTotalCarbsG ?? post.carbsG.high],
      proteinBoundsG: [post.proteinG.low, post.proteinG.high],
      avoidHeavyRawFiber: post.isTransitionWindow || durationMinutes >= 240 || post.eimdIndex >= 0.7,
      isOverhydratedTriage: post.overhydratedEahTriage,
    },
    dietaryRestrictions: gatekeeper.effectiveDietaryRestrictions,
    contraindications: gatekeeper.contraindications,
  }
}

/**
 * Primary Deterministic Sports Fueling Calculation Entry Point (v0.4).
 *
 * Scoped strictly to healthy recreational/endurance athletes across 12 evidence-bounded sports.
 * Chronic medical conditions & pregnancy trigger an immediate safe refusal without quantitative dosing.
 */
export function calculateFuelPlan(
  rawInput: FuelPlanInput,
  config: FuelEngineRuntimeConfig = {}
): FuelPlanResult {
  const input = FuelPlanInputSchema.parse(rawInput)
  const { athlete, activity, protocol: requestedProtocolId, lang } = input
  const protocolMap = config.protocols ?? PROTOCOLS
  const reasoning: ReasoningStep[] = []
  const warnings: WarningItem[] = []

  // 1. Pure sport resolution (bounded 12-sport catalog + honest Tier-3 fallback)
  const sport = resolveSport(activity.sport, activity.archetype, activity.customMet, config.sports)
  const archetypeMeta = ARCHETYPE_META[sport.archetype]

  reasoning.push({
    stage: 'classification',
    rule: 'Evidence-Bounded-Sport-Router-v4',
    detail: `Resolved "${activity.sport}" -> ${sport.id} (tier=${sport.supportTier}, archetype=${sport.archetype}, locomotion=${sport.locomotion}, window=${sport.windowModel}, MET=${sport.defaultMet}).`,
  })

  if (sport.supportTier === 'tier3_generic_met') {
    warnings.push({
      code: 'OUT_OF_SCOPE_GENERIC_MET_FALLBACK',
      severity: 'info',
      params: { sport: activity.sport },
      citationIds: ['COMPENDIUM_2024', 'SAWKA_2007'],
    })
  }

  // 2. Non-Bypassable Scope & Safety Gatekeeper (runs BEFORE any calculation)
  const gatekeeper = evaluateClinicalGatekeeper(athlete, activity, sport, reasoning, warnings)

  // HARD MEDICAL EXCLUSION SHORT-CIRCUIT (do NOT compute quantitative dosing for chronic disease / pregnancy!)
  const requestedProtocol = protocolMap[requestedProtocolId] ?? PROTOCOLS[requestedProtocolId]
  if (gatekeeper.medicalExclusionActive) {
    return buildExcludedMedicalResult({
      input,
      sport,
      archetypeMeta,
      protocol: requestedProtocol,
      gatekeeper,
      reasoning,
      warnings,
    })
  }

  // Downgrade experimental elite protocol for youth (<18y)
  const effectiveProtocolId =
    gatekeeper.blockExperimentalProtocol && requestedProtocol.tier === 'emerging'
      ? 'consensus-acsm-2016'
      : requestedProtocolId
  const protocol = protocolMap[effectiveProtocolId] ?? PROTOCOLS[effectiveProtocolId]

  if (protocol.tier === 'emerging') {
    warnings.push({
      code: 'EXPERIMENTAL_PROTOCOL_ACTIVE',
      severity: 'info',
      params: { protocolId: protocol.id },
    })
  }

  if (config.plugins && config.plugins.length > 0) {
    const ctx: FuelPlanPluginContext = { input, sport, gatekeeper, warnings, reasoning }
    for (const plugin of config.plugins) plugin(ctx)
  }

  // Default indoor state when sport is inherently indoor (gym, badminton, treadmill, etc.) and caller omitted `isIndoor`
  const resolvedActivity =
    activity.isIndoor === undefined && sport.defaultIsIndoor === true
      ? { ...activity, isIndoor: true }
      : activity

  // 3. Pre-Exercise Engine
  const preRes = calculatePreExercise(athlete, resolvedActivity, sport.archetype, sport, gatekeeper, reasoning, warnings)

  // 4. Intra-Exercise Engine (pass remaining caffeine budget so pre + intra NEVER double-count!)
  const remainingCaffeineBudgetMg = Math.max(0, gatekeeper.caffeineCeilingMg - preRes.plan.caffeineMg.recommended)
  const intraRes = calculateIntraExercise(
    athlete,
    resolvedActivity,
    sport,
    protocol,
    gatekeeper,
    reasoning,
    warnings,
    remainingCaffeineBudgetMg
  )

  reasoning.push({
    stage: 'expenditure',
    rule: 'Total-Expenditure-Summary-v4',
    detail: `Energy ~${intraRes.plan.estimatedKcalTotal} kcal (${intraRes.plan.energyModelUsed}, BMR ${intraRes.plan.bmrKcalTotal} kcal), sweat ${intraRes.plan.estimatedSweatRateLPerHour} L/h + resp ${intraRes.plan.respiratoryWaterLossLPerHour} L/h (Twb ${intraRes.plan.wetBulb.wetBulbC}C).`,
  })

  // 5. Post-Exercise Engine
  const postRes = calculatePostExercise(
    athlete,
    resolvedActivity,
    sport.archetype,
    sport,
    intraRes.plan,
    protocol,
    gatekeeper,
    reasoning,
    warnings
  )

  const citations = resolveCitations([
    ...(sport.consensusCitationIds ?? []),
    ...gatekeeper.citationIds,
    ...preRes.citationIds,
    ...intraRes.citationIds,
    ...postRes.citationIds,
  ])

  const envelope = buildClinicalEnvelope(
    sport,
    protocol,
    resolvedActivity.hoursBeforeStart,
    resolvedActivity.durationMinutes,
    gatekeeper,
    warnings,
    preRes.plan,
    intraRes.plan,
    postRes.plan
  )

  const localizedWarnings = localizeWarnings(warnings, lang)
  const applicability: PlanApplicability = gatekeeper.isAdolescent
    ? 'youth_educational_guardrails_only'
    : 'applicable_healthy_adult'

  const provenanceHash = computeProvenanceHash({
    sdkVersion: SDK_VERSION,
    applicability,
    protocolId: protocol.id,
    sportId: sport.id,
    athlete,
    activity: resolvedActivity,
  })

  return {
    meta: {
      sdkVersion: SDK_VERSION,
      provenanceHash,
      applicability,
      disclaimer: buildDisclaimer(lang, false),
      protocol: {
        id: protocol.id,
        name: protocol.name,
        tier: protocol.tier,
      },
      lang,
      sport,
      archetype: archetypeMeta,
      sessionIntent: resolvedActivity.sessionIntent,
      rehabTarget: resolvedActivity.rehabTarget,
      hoursBeforeStart: resolvedActivity.hoursBeforeStart,
      durationMinutes: resolvedActivity.durationMinutes,
      dietaryPreference: athlete.dietaryPreference,
      dietaryRestrictions: gatekeeper.effectiveDietaryRestrictions,
      calibratedFields: intraRes.calibratedFields,
    },
    expenditure: {
      energyModelUsed: intraRes.plan.energyModelUsed,
      estimatedKcalTotal: intraRes.plan.estimatedKcalTotal,
      bmrKcalTotal: intraRes.plan.bmrKcalTotal,
      estimatedSweatRateLPerHour: intraRes.plan.estimatedSweatRateLPerHour,
      estimatedTotalFluidLossLPerHour: intraRes.plan.estimatedTotalFluidLossLPerHour,
      estimatedTotalSweatLossMl: intraRes.plan.estimatedTotalSweatLossMl,
      wetBulbC: intraRes.plan.wetBulb.wetBulbC,
      uncertainty: intraRes.plan.uncertainty,
    },
    clinical: {
      pre: preRes.plan,
      intra: intraRes.plan,
      post: postRes.plan,
    },
    envelope,
    reasoning,
    warnings: localizedWarnings,
    citations,
  }
}
