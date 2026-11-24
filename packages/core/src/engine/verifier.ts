import {
  FuelingManifestItemSchema,
  type FuelingManifestItem,
} from '../schema.js'
import type { FuelPlanResult } from './plan.js'

export interface ManifestViolation {
  code: string
  phase: 'pre' | 'intra' | 'post' | 'global'
  severity: 'caution' | 'critical'
  actual?: number | string
  limit?: number | string
  itemName?: string
  detail: string
}

export interface PhaseManifestMetrics {
  carbsG: number
  glucoseG: number
  fructoseG: number
  proteinG: number
  fatG: number
  fiberG: number
  fluidMl: number
  sodiumMg: number
  caffeineMg: number
  concentrationPct: number | null
  sodiumMgPerL: number | null
}

export interface ManifestVerificationResult {
  pass: boolean
  score: number
  criticalCount: number
  cautionCount: number
  phaseMetrics: {
    pre: PhaseManifestMetrics
    intra: PhaseManifestMetrics
    post: PhaseManifestMetrics
  }
  violations: ManifestViolation[]
}

function emptyMetrics(): PhaseManifestMetrics {
  return {
    carbsG: 0,
    glucoseG: 0,
    fructoseG: 0,
    proteinG: 0,
    fatG: 0,
    fiberG: 0,
    fluidMl: 0,
    sodiumMg: 0,
    caffeineMg: 0,
    concentrationPct: null,
    sodiumMgPerL: null,
  }
}

/**
 * Paradigm 1: Deterministic Clinical Fueling Manifest Verifier (`verifyFuelingManifest`).
 *
 * Accepts ANY LLM-generated or user-assembled list of real foods/drinks/supplements and
 * deterministically audits them against `plan.envelope`.
 */
export function verifyFuelingManifest(
  plan: FuelPlanResult,
  rawItems: readonly FuelingManifestItem[]
): ManifestVerificationResult {
  const items = rawItems.map((it) => FuelingManifestItemSchema.parse(it))
  const env = plan.envelope
  const violations: ManifestViolation[] = []
  const restrictions = new Set(env.dietaryRestrictions)

  const metrics: ManifestVerificationResult['phaseMetrics'] = {
    pre: emptyMetrics(),
    intra: emptyMetrics(),
    post: emptyMetrics(),
  }

  // Hard medical exclusion gate: NEVER approve any self-directed fueling manifest!
  if (plan.meta.applicability === 'not_applicable_medical_referral') {
    violations.push({
      code: 'MEDICAL_EXCLUSION_DO_NOT_USE',
      phase: 'global',
      severity: 'critical',
      detail: 'Plan is medically excluded (chronic condition or pregnancy). Do NOT use self-directed fueling plans; consult a physician or clinical sports dietitian.',
    })
    return {
      pass: false,
      score: 0,
      criticalCount: 1,
      cautionCount: 0,
      phaseMetrics: metrics,
      violations,
    }
  }

  const planRequiresFueling =
    plan.clinical.pre.carbsG.recommended > 0 ||
    plan.clinical.intra.totalFluidMl > 0 ||
    plan.clinical.post.proteinG.recommended > 0
  if (items.length === 0 && planRequiresFueling) {
    violations.push({
      code: 'EMPTY_FUELING_MANIFEST',
      phase: 'global',
      severity: 'critical',
      detail: 'Fueling manifest is empty while plan prescribes hydration/nutrition targets.',
    })
  }

  const liquidMetrics = {
    pre: { fluidMl: 0, carbsG: 0, sodiumMg: 0 },
    intra: { fluidMl: 0, carbsG: 0, sodiumMg: 0 },
    post: { fluidMl: 0, carbsG: 0, sodiumMg: 0 },
  }

  for (const item of items) {
    const m = metrics[item.phase]
    m.carbsG += item.carbsG
    m.glucoseG += item.glucoseG ?? item.carbsG * 0.7
    m.fructoseG += item.fructoseG ?? item.carbsG * 0.3
    m.proteinG += item.proteinG
    m.fatG += item.fatG
    m.fiberG += item.fiberG
    m.fluidMl += item.fluidMl
    m.sodiumMg += item.sodiumMg
    m.caffeineMg += item.caffeineMg

    // Track drink/ORS solutes separately from solid protein/fat/fiber meals so salty solid recovery meals
    // paired with plain water are NOT falsely flagged as hypertonic ORS brine!
    const isBeverageOrDissolvedElectrolyte =
      item.isLiquid === true ||
      item.fluidMl > 0 ||
      (item.isLiquid !== false && item.proteinG <= 2 && item.fatG <= 1 && item.fiberG <= 1 && item.carbsG <= 35)
    if (isBeverageOrDissolvedElectrolyte) {
      liquidMetrics[item.phase].fluidMl += item.fluidMl
      liquidMetrics[item.phase].carbsG += item.carbsG
      liquidMetrics[item.phase].sodiumMg += item.sodiumMg
    }

    if (restrictions.has('vegan')) {
      if (item.isPlantBased === false) {
        violations.push({
          code: 'DIETARY_VEGAN_VIOLATION',
          phase: item.phase,
          severity: 'critical',
          itemName: item.name,
          detail: `Item "${item.name}" is non-plant-based but athlete requires vegan diet.`,
        })
      } else if (item.isPlantBased === undefined && (item.carbsG > 0 || item.proteinG > 0 || item.fatG > 0)) {
        violations.push({
          code: 'UNVERIFIED_DIETARY_TAG',
          phase: item.phase,
          severity: 'caution',
          itemName: item.name,
          detail: `Item "${item.name}" omits isPlantBased metadata while vegan restriction is active.`,
        })
      }
    }
    if (restrictions.has('vegetarian')) {
      if (item.isPlantBased === false && item.isOvoLacto !== true) {
        violations.push({
          code: 'DIETARY_VEGETARIAN_VIOLATION',
          phase: item.phase,
          severity: 'critical',
          itemName: item.name,
          detail: `Item "${item.name}" is neither plant-based nor ovo-lacto vegetarian.`,
        })
      } else if (item.isPlantBased === undefined && item.isOvoLacto === undefined && (item.proteinG > 0 || item.fatG > 0)) {
        violations.push({
          code: 'UNVERIFIED_DIETARY_TAG',
          phase: item.phase,
          severity: 'caution',
          itemName: item.name,
          detail: `Item "${item.name}" omits vegetarian metadata while vegetarian restriction is active.`,
        })
      }
    }
    if (restrictions.has('low_fodmap') && item.isHighFodmap === true) {
      violations.push({
        code: 'DIETARY_LOW_FODMAP_VIOLATION',
        phase: item.phase,
        severity: 'caution',
        itemName: item.name,
        detail: `Item "${item.name}" is high-FODMAP (IBS GI distress risk).`,
      })
    }
    if (restrictions.has('lactose_free')) {
      if (item.hasLactose === true) {
        violations.push({
          code: 'DIETARY_LACTOSE_VIOLATION',
          phase: item.phase,
          severity: 'critical',
          itemName: item.name,
          detail: `Item "${item.name}" contains lactose.`,
        })
      } else if (item.hasLactose === undefined && item.isPlantBased !== true && (item.proteinG > 0 || item.carbsG > 0)) {
        violations.push({
          code: 'UNVERIFIED_DIETARY_TAG',
          phase: item.phase,
          severity: 'caution',
          itemName: item.name,
          detail: `Item "${item.name}" omits hasLactose metadata while lactose_free restriction is active.`,
        })
      }
    }
    if (restrictions.has('gluten_free')) {
      if (item.hasGluten === true) {
        violations.push({
          code: 'DIETARY_GLUTEN_VIOLATION',
          phase: item.phase,
          severity: 'critical',
          itemName: item.name,
          detail: `Item "${item.name}" contains gluten.`,
        })
      } else if (item.hasGluten === undefined && item.carbsG > 5) {
        violations.push({
          code: 'UNVERIFIED_DIETARY_TAG',
          phase: item.phase,
          severity: 'caution',
          itemName: item.name,
          detail: `Item "${item.name}" omits hasGluten metadata while gluten_free restriction is active.`,
        })
      }
    }

    if (item.phase === 'pre' && item.digestSpeed && !env.pre.allowedDigestSpeeds.includes(item.digestSpeed)) {
      violations.push({
        code: 'PRE_DIGEST_SPEED_VIOLATION',
        phase: 'pre',
        severity: 'critical',
        itemName: item.name,
        actual: item.digestSpeed,
        limit: env.pre.allowedDigestSpeeds.join(','),
        detail: `Pre-exercise item "${item.name}" (${item.digestSpeed}) is too slow for ${plan.meta.hoursBeforeStart}h lead time.`,
      })
    }

    if (item.phase === 'intra' && env.intra.excludeTrailGear && item.isTrailGear === true) {
      violations.push({
        code: 'INTRA_TRAIL_GEAR_PROHIBITED',
        phase: 'intra',
        severity: 'caution',
        itemName: item.name,
        detail: `Trail gear item "${item.name}" is unsuitable for ${plan.meta.sport.id}.`,
      })
    }
  }

  for (const phase of ['pre', 'intra', 'post'] as const) {
    const m = metrics[phase]
    const lm = liquidMetrics[phase]
    m.concentrationPct = m.fluidMl > 0 ? Math.round((m.carbsG / m.fluidMl) * 1000) / 10 : null
    m.sodiumMgPerL = lm.fluidMl > 0 ? Math.round((lm.sodiumMg / lm.fluidMl) * 1000) : null
  }

  // GLOBAL cross-phase daily caffeine ceiling check (pre + intra + post)
  const totalCaffeineMg = metrics.pre.caffeineMg + metrics.intra.caffeineMg + metrics.post.caffeineMg
  if (totalCaffeineMg > env.pre.caffeineCeilingMg && items.some((i) => i.caffeineMg > 0)) {
    violations.push({
      code: 'TOTAL_CAFFEINE_EXCEEDS_CEILING',
      phase: 'global',
      severity: 'critical',
      actual: totalCaffeineMg,
      limit: env.pre.caffeineCeilingMg,
      detail: `Combined cross-phase caffeine (${totalCaffeineMg} mg) exceeds clinical safety ceiling (${env.pre.caffeineCeilingMg} mg).`,
    })
  }

  // PRE checks
  if (items.some((i) => i.phase === 'pre')) {
    if (metrics.pre.caffeineMg > env.pre.caffeineCeilingMg) {
      violations.push({
        code: 'PRE_CAFFEINE_EXCEEDS_CEILING',
        phase: 'pre',
        severity: 'critical',
        actual: metrics.pre.caffeineMg,
        limit: env.pre.caffeineCeilingMg,
        detail: `Pre-exercise caffeine (${metrics.pre.caffeineMg} mg) exceeds clinical safety ceiling (${env.pre.caffeineCeilingMg} mg).`,
      })
    }
    if (metrics.pre.fatG > env.pre.maxFatG) {
      violations.push({
        code: 'PRE_FAT_EXCEEDS_ENVELOPE',
        phase: 'pre',
        severity: 'caution',
        actual: metrics.pre.fatG,
        limit: env.pre.maxFatG,
        detail: `Pre-exercise fat (${metrics.pre.fatG}g) exceeds gastric-emptying envelope (${env.pre.maxFatG}g).`,
      })
    }
    if (metrics.pre.fiberG > env.pre.maxFiberG) {
      violations.push({
        code: 'PRE_FIBER_EXCEEDS_ENVELOPE',
        phase: 'pre',
        severity: 'caution',
        actual: metrics.pre.fiberG,
        limit: env.pre.maxFiberG,
        detail: `Pre-exercise fiber (${metrics.pre.fiberG}g) exceeds GI comfort limit (${env.pre.maxFiberG}g).`,
      })
    }
  }

  // INTRA checks
  if (items.some((i) => i.phase === 'intra')) {
    const hours = Math.max(0.25, plan.meta.durationMinutes / 60)
    if (metrics.intra.concentrationPct !== null && metrics.intra.concentrationPct > env.intra.maxConcentrationPct + 0.5) {
      violations.push({
        code: 'INTRA_CONCENTRATION_EXCEEDS_CAP',
        phase: 'intra',
        severity: 'critical',
        actual: metrics.intra.concentrationPct,
        limit: env.intra.maxConcentrationPct,
        detail: `Intra-exercise carb concentration (${metrics.intra.concentrationPct}%) exceeds safe limit (${env.intra.maxConcentrationPct}%).`,
      })
    }
    const gluPerHour = metrics.intra.glucoseG / hours
    const fruPerHour = metrics.intra.fructoseG / hours
    if (gluPerHour > env.intra.sglt1CapGPerHour * 1.1) {
      violations.push({
        code: 'INTRA_SGLT1_OVERLOAD',
        phase: 'intra',
        severity: 'caution',
        actual: Math.round(gluPerHour),
        limit: env.intra.sglt1CapGPerHour,
        detail: `Glucose rate (${Math.round(gluPerHour)} g/h) exceeds SGLT1 ceiling (${env.intra.sglt1CapGPerHour} g/h).`,
      })
    }
    if (fruPerHour > env.intra.glut5CapGPerHour * 1.1) {
      violations.push({
        code: 'INTRA_GLUT5_OVERLOAD',
        phase: 'intra',
        severity: 'caution',
        actual: Math.round(fruPerHour),
        limit: env.intra.glut5CapGPerHour,
        detail: `Fructose rate (${Math.round(fruPerHour)} g/h) exceeds GLUT5 ceiling (${env.intra.glut5CapGPerHour} g/h).`,
      })
    }
    if (env.intra.fluidTotalBoundsMl[0] >= 200 && metrics.intra.fluidMl < env.intra.fluidTotalBoundsMl[0] * 0.7) {
      violations.push({
        code: 'INTRA_FLUID_SEVERE_SHORTFALL',
        phase: 'intra',
        severity: 'critical',
        actual: metrics.intra.fluidMl,
        limit: env.intra.fluidTotalBoundsMl[0],
        detail: `Intra-exercise fluid (${metrics.intra.fluidMl} ml) severely below minimum envelope (${env.intra.fluidTotalBoundsMl[0]} ml).`,
      })
    }
    const maxSafeIntraFluidMl = Math.max(600, Math.round(env.intra.fluidTotalBoundsMl[1] * 1.35))
    if (metrics.intra.fluidMl > maxSafeIntraFluidMl) {
      violations.push({
        code: 'INTRA_FLUID_OVERHYDRATION_RISK',
        phase: 'intra',
        severity: 'critical',
        actual: metrics.intra.fluidMl,
        limit: maxSafeIntraFluidMl,
        detail: `Intra-exercise fluid (${metrics.intra.fluidMl} ml) exceeds upper safe envelope (${maxSafeIntraFluidMl} ml) — EAH overhydration risk!`,
      })
    }
    if (env.intra.requiresSavoryProteinFat && metrics.intra.proteinG < 10) {
      violations.push({
        code: 'INTRA_ULTRA_MISSING_PROTEIN_SAVORY',
        phase: 'intra',
        severity: 'caution',
        actual: metrics.intra.proteinG,
        limit: 15,
        detail: 'Ultra-endurance session (>=8h) manifest lacks easy-digest protein/savory food.',
      })
    }
  }

  // POST checks
  if (items.some((i) => i.phase === 'post')) {
    if (env.post.isOverhydratedTriage && metrics.post.fluidMl > 200) {
      violations.push({
        code: 'POST_OVERHYDRATED_FLUID_FORBIDDEN',
        phase: 'post',
        severity: 'critical',
        actual: metrics.post.fluidMl,
        limit: 200,
        detail: `Athlete is overhydrated (EAH triage): manifest prescribes ${metrics.post.fluidMl} ml fluid which worsens hyponatremia risk.`,
      })
    }
    if (!env.post.isOverhydratedTriage && metrics.post.fluidMl > env.post.immediateFluidMaxMl * 1.15) {
      violations.push({
        code: 'POST_IMMEDIATE_FLUID_EXCEEDS_CAP',
        phase: 'post',
        severity: 'caution',
        actual: metrics.post.fluidMl,
        limit: env.post.immediateFluidMaxMl,
        detail: `Immediate post-exercise fluid (${metrics.post.fluidMl} ml) exceeds safe single-window cap (${env.post.immediateFluidMaxMl} ml).`,
      })
    }
    if (!env.post.isOverhydratedTriage && metrics.post.sodiumMgPerL !== null) {
      if (metrics.post.sodiumMgPerL > env.post.orsSodiumRangeMgPerL[1] + 150) {
        violations.push({
          code: 'POST_ORS_HYPERTONIC_BRINE_RISK',
          phase: 'post',
          severity: 'critical',
          actual: metrics.post.sodiumMgPerL,
          limit: env.post.orsSodiumRangeMgPerL[1],
          detail: `Post-exercise drink sodium (${metrics.post.sodiumMgPerL} mg/L) exceeds safe ORS upper limit (${env.post.orsSodiumRangeMgPerL[1]} mg/L) — osmotic diarrhea/nausea risk!`,
        })
      } else if (
        plan.clinical.post.estimatedNetFluidDeficitMl >= 2000 &&
        metrics.post.sodiumMgPerL < env.post.orsSodiumRangeMgPerL[0] * 0.75
      ) {
        violations.push({
          code: 'POST_ORS_HYPOTONIC_HYPONATREMIA_RISK',
          phase: 'post',
          severity: 'critical',
          actual: metrics.post.sodiumMgPerL,
          limit: env.post.orsSodiumRangeMgPerL[0],
          detail: `Large-deficit rehydration drink sodium (${metrics.post.sodiumMgPerL} mg/L) is too dilute (min ${env.post.orsSodiumRangeMgPerL[0]} mg/L) — dilutional hyponatremia risk.`,
        })
      }
    }
    if (metrics.post.proteinG < env.post.proteinBoundsG[0] * 0.75) {
      violations.push({
        code: 'POST_PROTEIN_SHORTFALL',
        phase: 'post',
        severity: 'caution',
        actual: metrics.post.proteinG,
        limit: env.post.proteinBoundsG[0],
        detail: `Post-exercise protein (${metrics.post.proteinG}g) below recovery floor (${env.post.proteinBoundsG[0]}g).`,
      })
    }
    if (env.post.proteinBoundsG[1] > 0 && metrics.post.proteinG > env.post.proteinBoundsG[1] * 1.25) {
      violations.push({
        code: 'POST_PROTEIN_EXCEEDS_CEILING',
        phase: 'post',
        severity: 'caution',
        actual: metrics.post.proteinG,
        limit: env.post.proteinBoundsG[1],
        detail: `Post-exercise protein (${metrics.post.proteinG}g) exceeds single-window ceiling (${env.post.proteinBoundsG[1]}g).`,
      })
    }
    if (env.post.avoidHeavyRawFiber && metrics.post.fiberG > 10) {
      violations.push({
        code: 'POST_HIGH_FIBER_TRANSITION_OR_ANOREXIA',
        phase: 'post',
        severity: 'caution',
        actual: metrics.post.fiberG,
        limit: 10,
        detail: `Post-exercise fiber (${metrics.post.fiberG}g) is too high for tournament transition or post-ultra anorexia.`,
      })
    }
  }

  const criticalCount = violations.filter((v) => v.severity === 'critical').length
  const cautionCount = violations.filter((v) => v.severity === 'caution').length
  const score = Math.max(0, 100 - criticalCount * 30 - cautionCount * 10)

  return {
    pass: criticalCount === 0,
    score,
    criticalCount,
    cautionCount,
    phaseMetrics: metrics,
    violations,
  }
}
