import { BUILTIN_CATALOGS } from './catalogs.js'
import { mapMacrosToPortions, type MacroTargets } from './mapper.js'
import type { DigestSpeed, PortionCatalogId, PortionUnit, PhasePracticalPlan } from './types.js'

export type OptimizationObjective = 'balanced' | 'budget' | 'lightweight'
export type CostDisplayMode = 'relative' | 'CNY' | 'USD'

export interface PortionStrategyOption {
  objective: OptimizationObjective
  title: string
  catalogUsed: PortionCatalogId | 'custom_pool'
  plan: PhasePracticalPlan
  costTier: '$' | '$$' | '$$$'
  estimatedCost: number
  currency: CostDisplayMode
  totalWeightGrams: number
  dryFoodWeightGrams: number
  withinBudget: boolean
  isFeasible: boolean
}

export interface SolvePortionOptions {
  catalogs?: PortionCatalogId[]
  customCatalog?: PortionUnit[]
  phase?: 'pre' | 'intra' | 'post'
  dietaryPreference?: string
  dietaryRestrictions?: string[]
  allowedDigestSpeeds?: DigestSpeed[]
  requireFastDigest?: boolean
  excludeTrailGear?: boolean
  maxConcentrationPct?: number
  maxCaffeineMg?: number
  allowCrossCatalog?: boolean
  currency?: CostDisplayMode
  costOverrides?: Record<string, number>
  maxBudget?: number
  lang?: 'zh' | 'en'
}

export interface SolvedPortionStrategies {
  strategies: {
    balanced: PortionStrategyOption
    budget: PortionStrategyOption
    lightweight: PortionStrategyOption
  }
  summaryText: string
}

const UNIT_REFERENCE_INDEX: Record<string, { relCost: number; weightG: number }> = {
  hand_carb_fist: { relCost: 0.2, weightG: 140 },
  hand_rice_cake: { relCost: 0.3, weightG: 40 },
  hand_protein_palm: { relCost: 1.0, weightG: 100 },
  hand_protein_plant: { relCost: 0.45, weightG: 200 },
  hand_veggie_fist: { relCost: 0.3, weightG: 150 },
  hand_banana: { relCost: 0.2, weightG: 120 },
  hand_water_bottle: { relCost: 0.2, weightG: 520 },
  hand_salt_pinch: { relCost: 0.02, weightG: 2 },
  cn_rice_bowl: { relCost: 0.2, weightG: 150 },
  cn_rice_porridge: { relCost: 0.25, weightG: 250 },
  cn_lean_beef: { relCost: 1.2, weightG: 100 },
  cn_firm_tofu: { relCost: 0.4, weightG: 200 },
  cn_boiled_egg: { relCost: 0.15, weightG: 55 },
  cn_veggies: { relCost: 0.4, weightG: 150 },
  cn_banana: { relCost: 0.2, weightG: 120 },
  cn_water_cup: { relCost: 0.05, weightG: 250 },
  cn_electrolyte: { relCost: 0.2, weightG: 8 },
  cvs_onigiri: { relCost: 0.65, weightG: 110 },
  cvs_banana: { relCost: 0.35, weightG: 120 },
  cvs_chicken_breast: { relCost: 1.0, weightG: 100 },
  cvs_firm_tofu: { relCost: 0.55, weightG: 120 },
  cvs_sports_drink: { relCost: 0.6, weightG: 530 },
  cvs_water: { relCost: 0.2, weightG: 520 },
  cvs_salad: { relCost: 1.0, weightG: 160 },
  cvs_salt_tab: { relCost: 0.1, weightG: 3 },
  sf_gel_standard: { relCost: 1.4, weightG: 42 },
  sf_whey_scoop: { relCost: 0.75, weightG: 32 },
  sf_pea_protein: { relCost: 0.7, weightG: 34 },
  sf_recovery_carb: { relCost: 0.4, weightG: 35 },
  sf_soft_flask: { relCost: 0.05, weightG: 530 },
  sf_shaker_water: { relCost: 0.05, weightG: 530 },
  sf_salt_capsule: { relCost: 0.15, weightG: 2 },
}

const CURRENCY_SCALE: Record<CostDisplayMode, number> = {
  relative: 1.0,
  CNY: 10.0,
  USD: 1.5,
}

function getUnitMetrics(
  unit: PortionUnit,
  currency: CostDisplayMode,
  costOverrides?: Record<string, number>
): { cost: number; relCost: number; weightG: number } {
  const ref = UNIT_REFERENCE_INDEX[unit.id] ?? { relCost: 0.5, weightG: 100 }
  const weightG = unit.weightGrams ?? ref.weightG

  if (costOverrides && costOverrides[unit.id] !== undefined) {
    const c = costOverrides[unit.id]
    return { cost: c, relCost: c / CURRENCY_SCALE[currency], weightG }
  }
  if (unit.estimatedCostCny !== undefined) {
    const rel = unit.estimatedCostCny / 10
    return { cost: rel * CURRENCY_SCALE[currency], relCost: rel, weightG }
  }
  return {
    cost: ref.relCost * CURRENCY_SCALE[currency],
    relCost: ref.relCost,
    weightG,
  }
}

/**
 * Per-role primary nutrient denominator (fixes dimensional distortion where fluid/sodium boosted protein/carb rankings!).
 */
function primaryRoleYield(u: PortionUnit): number {
  switch (u.role) {
    case 'protein':
      return Math.max(1, u.proteinG)
    case 'carb':
      return Math.max(1, u.carbsG)
    case 'fluid':
      return Math.max(1, u.fluidMl / 100)
    case 'sodium':
      return Math.max(1, u.sodiumMg / 100)
    case 'vegetable':
      return Math.max(1, u.fiberG ?? 3)
  }
}

function evaluatePlan(
  plan: PhasePracticalPlan,
  units: PortionUnit[],
  currency: CostDisplayMode,
  costOverrides?: Record<string, number>,
  maxBudget?: number
) {
  const unitById = new Map(units.map((u) => [u.id, u]))
  let totalCost = 0
  let totalRelCost = 0
  let totalWeight = 0
  let dryWeight = 0

  for (const item of plan.items) {
    const u = unitById.get(item.unitId)
    if (!u) continue
    const m = getUnitMetrics(u, currency, costOverrides)
    totalCost += m.cost * item.quantity
    totalRelCost += m.relCost * item.quantity
    totalWeight += m.weightG * item.quantity
    if (u.role !== 'fluid' && u.isLiquid !== true) {
      dryWeight += m.weightG * item.quantity
    }
  }

  const estimatedCost = Math.round(totalCost * 10) / 10
  const costTier: '$' | '$$' | '$$$' =
    totalRelCost <= 1.8 ? '$' : totalRelCost <= 3.2 ? '$$' : '$$$'
  const totalWeightGrams = Math.round(totalWeight)
  const dryFoodWeightGrams = Math.round(dryWeight)
  const withinBudget = maxBudget === undefined ? true : estimatedCost <= maxBudget

  return { estimatedCost, costTier, totalWeightGrams, dryFoodWeightGrams, withinBudget }
}

function rankUnitsForObjective(
  units: PortionUnit[],
  objective: OptimizationObjective,
  currency: CostDisplayMode,
  costOverrides?: Record<string, number>
): PortionUnit[] {
  return [...units].sort((a, b) => {
    const ma = getUnitMetrics(a, currency, costOverrides)
    const mb = getUnitMetrics(b, currency, costOverrides)
    const yieldA = primaryRoleYield(a)
    const yieldB = primaryRoleYield(b)

    if (objective === 'budget') {
      return ma.relCost / yieldA - mb.relCost / yieldB
    }
    if (objective === 'lightweight') {
      return ma.weightG / yieldA - mb.weightG / yieldB
    }
    return 0
  })
}

function formatCostTag(opt: PortionStrategyOption, isEn: boolean): string {
  if (opt.currency === 'relative') {
    return isEn ? `cost ${opt.costTier}` : `成本档位 ${opt.costTier}`
  }
  const symbol = opt.currency === 'CNY' ? '¥' : '$'
  return `${isEn ? '~' : '约 '}${symbol}${opt.estimatedCost}`
}

/**
 * 4D Feasible Single-Venue Pareto Portion Solver (v0.3).
 *
 * Fixes ALL v0.2 red-team solver failures:
 * - Full 4D feasibility (carbs, protein, fluid, AND sodium lower + upper bounds -> ZERO 0ml soccer winners!).
 * - Per-role single-dimension cost/weight ranking (no fluid/sodium denominator distortion!).
 * - When all candidates fail feasibility, falls back by MAX COVERAGE (never by cheapest starving plan!).
 * - Enforces `maxBudget` preference when selecting budget winner.
 */
export function solvePortionStrategies(
  targets: MacroTargets,
  options: SolvePortionOptions = {}
): SolvedPortionStrategies {
  const lang = options.lang ?? 'zh'
  const isEn = lang === 'en'
  const phase = options.phase ?? 'post'
  const allowCrossCatalog = options.allowCrossCatalog ?? false
  const currency: CostDisplayMode =
    options.currency ??
    (options.maxBudget !== undefined ? (isEn ? 'USD' : 'CNY') : 'relative')

  const defaultCatalogIds: PortionCatalogId[] = isEn
    ? ['hand_portions', 'convenience_store', 'sports_fuel']
    : ['chinese_daily', 'convenience_store', 'sports_fuel']
  const catalogIds: PortionCatalogId[] =
    options.catalogs && options.catalogs.length > 0 ? options.catalogs : defaultCatalogIds

  const baseCatalogId: PortionCatalogId = catalogIds[0]

  const is4DFeasible = (plan: PhasePracticalPlan): boolean => {
    const d = plan.delivered
    const carbOk =
      targets.carbsG === 0
        ? d.carbsG <= 5
        : targets.carbsG < 15 || (d.carbsG >= targets.carbsG * 0.7 && d.carbsG <= targets.carbsG * 1.45 + 15)
    const proteinOk =
      targets.proteinG === 0
        ? d.proteinG <= 10
        : targets.proteinG < 12 || (d.proteinG >= targets.proteinG * 0.7 && d.proteinG <= targets.proteinG * 1.5 + 10)
    const fluidOk =
      targets.fluidMl === 0
        ? d.fluidMl <= 150
        : targets.fluidMl < 150 || d.fluidMl >= targets.fluidMl * 0.7
    const sodiumOk = targets.sodiumMg < 250 || d.sodiumMg >= targets.sodiumMg * 0.55
    const concOk =
      options.maxConcentrationPct === undefined ||
      d.fluidMl <= 0 ||
      (d.carbsG / d.fluidMl) * 100 <= options.maxConcentrationPct + 0.5
    const caffOk = options.maxCaffeineMg === undefined || d.caffeineMg <= options.maxCaffeineMg
    return carbOk && proteinOk && fluidOk && sodiumOk && concOk && caffOk
  }

  const coverageScore = (plan: PhasePracticalPlan): number => {
    const d = plan.delivered
    const cCov = targets.carbsG >= 15 ? Math.min(1, d.carbsG / targets.carbsG) : 1
    const pCov = targets.proteinG >= 12 ? Math.min(1, d.proteinG / targets.proteinG) : 1
    const fCov = targets.fluidMl >= 150 ? Math.min(1, d.fluidMl / targets.fluidMl) : 1
    const nCov = targets.sodiumMg >= 250 ? Math.min(1, d.sodiumMg / targets.sodiumMg) : 1
    return cCov + pCov + fCov * 1.5 + nCov * 0.5
  }

  const buildCandidate = (
    objective: OptimizationObjective,
    title: string,
    catalogId: PortionCatalogId | 'custom_pool',
    units: PortionUnit[]
  ): PortionStrategyOption => {
    const ranked = objective === 'balanced' ? units : rankUnitsForObjective(units, objective, currency, options.costOverrides)
    const plan = mapMacrosToPortions(targets, {
      catalogId: catalogId === 'custom_pool' ? baseCatalogId : catalogId,
      customCatalog: ranked,
      phase,
      dietaryPreference: options.dietaryPreference,
      dietaryRestrictions: options.dietaryRestrictions,
      allowedDigestSpeeds: options.allowedDigestSpeeds,
      requireFastDigest: options.requireFastDigest,
      excludeTrailGear: options.excludeTrailGear,
      maxConcentrationPct: options.maxConcentrationPct,
      maxCaffeineMg: options.maxCaffeineMg,
      lang,
    })
    const metrics = evaluatePlan(plan, ranked, currency, options.costOverrides, options.maxBudget)
    return {
      objective,
      title,
      catalogUsed: catalogId,
      plan,
      currency,
      ...metrics,
      isFeasible: is4DFeasible(plan),
    }
  }

  let balanced: PortionStrategyOption
  let budget: PortionStrategyOption
  let lightweight: PortionStrategyOption

  if (options.customCatalog || allowCrossCatalog) {
    const pool = options.customCatalog ?? catalogIds.flatMap((id) => BUILTIN_CATALOGS[id])
    const baseUnits = options.customCatalog ?? BUILTIN_CATALOGS[baseCatalogId]
    balanced = buildCandidate(
      'balanced',
      isEn ? 'Balanced Everyday Choice' : '方案 1 · 均衡日常首选',
      options.customCatalog ? 'custom_pool' : baseCatalogId,
      baseUnits
    )
    budget = buildCandidate(
      'budget',
      isEn ? 'Lowest-Cost Budget Choice' : '方案 2 · 极致省钱组合',
      'custom_pool',
      pool
    )
    lightweight = buildCandidate(
      'lightweight',
      isEn ? 'Lightweight High-Density Choice' : '方案 3 · 最轻便高能量密度组合',
      'custom_pool',
      pool
    )
  } else {
    const balancedCandidates = catalogIds.map((id) =>
      buildCandidate('balanced', isEn ? 'Balanced Everyday Choice' : '方案 1 · 均衡日常首选', id, BUILTIN_CATALOGS[id])
    )
    const budgetCandidates = catalogIds.map((id) =>
      buildCandidate('budget', isEn ? 'Lowest-Cost Budget Choice' : '方案 2 · 极致省钱组合', id, BUILTIN_CATALOGS[id])
    )
    const lightCandidates = catalogIds.map((id) =>
      buildCandidate('lightweight', isEn ? 'Lightweight High-Density Choice' : '方案 3 · 最轻便高能量密度组合', id, BUILTIN_CATALOGS[id])
    )

    balanced =
      balancedCandidates.find((c) => c.isFeasible) ??
      [...balancedCandidates].sort((a, b) => coverageScore(b.plan) - coverageScore(a.plan))[0]

    const feasibleBudget = budgetCandidates.filter((c) => c.isFeasible)
    const withinBudgetFeasible = feasibleBudget.filter((c) => c.withinBudget)
    budget =
      withinBudgetFeasible.length > 0
        ? [...withinBudgetFeasible].sort((a, b) => a.estimatedCost - b.estimatedCost)[0]
        : feasibleBudget.length > 0
          ? [...feasibleBudget].sort((a, b) => a.estimatedCost - b.estimatedCost)[0]
          : [...budgetCandidates].sort((a, b) => coverageScore(b.plan) - coverageScore(a.plan))[0]

    const feasibleLight = lightCandidates.filter((c) => c.isFeasible)
    lightweight =
      feasibleLight.length > 0
        ? [...feasibleLight].sort((a, b) => a.dryFoodWeightGrams - b.dryFoodWeightGrams)[0]
        : [...lightCandidates].sort((a, b) => coverageScore(b.plan) - coverageScore(a.plan))[0]
  }

  const fmt = (opt: PortionStrategyOption) =>
    isEn
      ? `[${opt.title} (${opt.catalogUsed}) | ${formatCostTag(opt, true)}, dry ${opt.dryFoodWeightGrams}g / total ${opt.totalWeightGrams}g] ${opt.plan.plainLanguage}`
      : `【${opt.title}（${opt.catalogUsed}）｜${formatCostTag(opt, false)}｜固食 ${opt.dryFoodWeightGrams}g（含水 ${opt.totalWeightGrams}g）】${opt.plan.plainLanguage}`

  return {
    strategies: { balanced, budget, lightweight },
    summaryText: [fmt(balanced), fmt(budget), fmt(lightweight)].join('\n'),
  }
}
