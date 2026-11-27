import type { FuelPlanResult } from '@open-sport-fuel/core'
import { BUILTIN_CATALOGS } from './catalogs.js'
import type {
  DigestSpeed,
  MappedPortionItem,
  PhasePracticalPlan,
  PortionCatalogId,
  PortionUnit,
  PracticalFuelPlan,
} from './types.js'

export interface MacroTargets {
  carbsG: number
  proteinG: number
  fluidMl: number
  sodiumMg: number
  includeVegetables?: boolean
}

export interface MapOptions {
  catalogId?: PortionCatalogId
  customCatalog?: PortionUnit[]
  phase?: 'pre' | 'intra' | 'post'
  /** Legacy single preference (merged cleanly with dietaryRestrictions) */
  dietaryPreference?: string
  /** Multi-tag dietary intersection (e.g. ['vegan', 'low_fodmap', 'lactose_free']) */
  dietaryRestrictions?: string[]
  /** 3-tier gastric digestion gate (<=1h: ['fast']; 1-2h: ['fast','medium']; >=2h: all) */
  allowedDigestSpeeds?: DigestSpeed[]
  /** Legacy shorthand for allowedDigestSpeeds = ['fast'] */
  requireFastDigest?: boolean
  /** Exclude trail gear (soft flasks, thick gels) for boxing/swimming/team sports */
  excludeTrailGear?: boolean
  /** Hard beverage carb concentration ceiling (e.g. 6% for swimming -> fluid-first dilution!) */
  maxConcentrationPct?: number
  /** Hard cumulative caffeine ceiling in mg for this phase (0 = strictly caffeine-free, e.g. <18y youth) */
  maxCaffeineMg?: number
  lang?: 'zh' | 'en'
}

export interface MapFuelPlanOptions {
  mealCatalog?: PortionCatalogId
  intraCatalog?: PortionCatalogId
  customCatalog?: PortionUnit[]
  dietaryPreference?: string
  dietaryRestrictions?: string[]
  lang?: 'zh' | 'en'
}

function roundToStep(value: number, step: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0
  const safeStep = Number.isFinite(step) && step > 0 ? step : 0.5
  return Math.max(safeStep, Math.round(value / safeStep) * safeStep)
}

function formatQty(qty: number): string {
  return Number.isInteger(qty) ? String(qty) : qty.toFixed(1)
}

function resolveRestrictionSet(pref?: string, list?: string[]): Set<string> {
  const s = new Set<string>(list ?? [])
  if (pref && pref !== 'omnivore') s.add(pref)
  return s
}

function safeUnitCaffeineMg(unit: PortionUnit): number {
  return unit.caffeineMg !== undefined && Number.isFinite(unit.caffeineMg) && unit.caffeineMg > 0
    ? unit.caffeineMg
    : 0
}

function resolveUnitKcal(unit: PortionUnit): number {
  if (unit.kcal !== undefined && Number.isFinite(unit.kcal) && unit.kcal >= 0) {
    return unit.kcal
  }
  const fat = unit.fatG !== undefined && Number.isFinite(unit.fatG) && unit.fatG > 0 ? unit.fatG : 0
  return Math.max(0, unit.carbsG * 4 + unit.proteinG * 4 + fat * 9)
}

function filterEligibleUnits(
  units: PortionUnit[],
  phase: 'pre' | 'intra' | 'post',
  options: Pick<MapOptions, 'dietaryPreference' | 'dietaryRestrictions' | 'excludeTrailGear' | 'maxCaffeineMg'>,
  unmetConstraints: string[]
): PortionUnit[] {
  // STRICT phase enforcement + step > 0 NaN safety guard!
  let pool = units.filter((u) => u.phases.includes(phase) && Number.isFinite(u.step) && u.step > 0)

  if (options.excludeTrailGear) {
    pool = pool.filter((u) => u.isTrailGear !== true)
  }

  if (options.maxCaffeineMg !== undefined && options.maxCaffeineMg <= 0) {
    const caffeineFree = pool.filter((u) => safeUnitCaffeineMg(u) === 0)
    if (caffeineFree.length === 0 && pool.length > 0) {
      unmetConstraints.push('NO_CAFFEINE_FREE_ITEMS_IN_CATALOG')
    }
    pool = caffeineFree
  }

  const restrictions = resolveRestrictionSet(options.dietaryPreference, options.dietaryRestrictions)
  if (restrictions.has('vegan')) {
    pool = pool.filter((u) => u.isPlantBased !== false)
  } else if (restrictions.has('vegetarian')) {
    pool = pool.filter((u) => u.isPlantBased !== false || u.isOvoLacto === true)
  }
  if (restrictions.has('low_fodmap')) {
    // NEVER silently drop the low_fodmap filter when empty! Record unmetConstraint honestly instead!
    const filtered = pool.filter((u) => u.isHighFodmap !== true)
    if (filtered.length === 0 && pool.length > 0) {
      unmetConstraints.push('NO_LOW_FODMAP_ITEMS_IN_CATALOG')
    }
    pool = filtered
  }
  if (restrictions.has('lactose_free')) {
    pool = pool.filter((u) => u.hasLactose !== true)
  }
  if (restrictions.has('gluten_free')) {
    pool = pool.filter((u) => u.hasGluten !== true)
  }

  return pool
}

function pickUnitsForRole(
  pool: PortionUnit[],
  role: PortionUnit['role'],
  allowedDigestSpeeds?: DigestSpeed[]
): PortionUnit[] {
  const candidates = pool.filter((u) => u.role === role)
  if (!allowedDigestSpeeds || allowedDigestSpeeds.length === 0) return candidates
  const allowedSet = new Set(allowedDigestSpeeds)
  return candidates.filter((u) => !u.digestSpeed || allowedSet.has(u.digestSpeed))
}

/**
 * Constraint-Aware Clinical-to-Practical Portion Mapper (v0.3).
 *
 * Fixes ALL v0.2 red-team portion failures:
 * - Zero `step <= 0` NaN poisoning.
 * - Multi-tag `vegan ∩ low_fodmap` intersection supported cleanly (zero silent filter abandonment!).
 * - 3-tier pre-exercise digestion speed (`<=1h` fast only, `1-2h` excludes slow braised beef!).
 * - Fluid-first dilution for concentration-capped intra sessions (swimming <=6% NEVER becomes 3 bananas + 3 sports drinks = 11.4%!).
 * - Explicit `shortfalls` & `multiMealSplitRecommended` when `maxQtyPerMeal` cannot cover 250g carbs / 65g+ protein in 1 sitting.
 */
export function mapMacrosToPortions(
  targets: MacroTargets,
  options: MapOptions = {}
): PhasePracticalPlan {
  const lang = options.lang ?? 'zh'
  const isEn = lang === 'en'
  const phase = options.phase ?? 'post'
  const catalogId: PortionCatalogId = options.catalogId ?? (isEn ? 'hand_portions' : 'chinese_daily')
  const catalog = options.customCatalog ?? BUILTIN_CATALOGS[catalogId]
  const unmetConstraints: string[] = []

  const allowedDigestSpeeds: DigestSpeed[] | undefined =
    options.allowedDigestSpeeds ?? (options.requireFastDigest ? ['fast'] : undefined)

  const items: MappedPortionItem[] = []
  let remCarbs = Math.max(0, targets.carbsG)
  let remProtein = Math.max(0, targets.proteinG)
  let remFluid = Math.max(0, targets.fluidMl)
  let remSodium = Math.max(0, targets.sodiumMg)
  let usedCaffeineMg = 0
  let caffeineCapped = false

  const addUnit = (unit: PortionUnit, rawQty: number) => {
    let cappedQty = unit.maxQtyPerMeal !== undefined ? Math.min(unit.maxQtyPerMeal, rawQty) : rawQty
    const unitCaff = safeUnitCaffeineMg(unit)
    if (options.maxCaffeineMg !== undefined && unitCaff > 0) {
      const remainingCaff = Math.max(0, options.maxCaffeineMg - usedCaffeineMg)
      const maxByCaff = Math.floor((remainingCaff / unitCaff) / unit.step) * unit.step
      if (maxByCaff < cappedQty) {
        caffeineCapped = true
        cappedQty = maxByCaff
      }
    }
    if (!Number.isFinite(cappedQty) || cappedQty <= 0) return
    const provides = {
      carbsG: Math.round(unit.carbsG * cappedQty),
      proteinG: Math.round(unit.proteinG * cappedQty),
      fatG: Math.round((unit.fatG ?? 0) * cappedQty * 10) / 10,
      fiberG: Math.round((unit.fiberG ?? 0) * cappedQty * 10) / 10,
      fluidMl: Math.round(unit.fluidMl * cappedQty),
      sodiumMg: Math.round(unit.sodiumMg * cappedQty),
      kcal: Math.round(resolveUnitKcal(unit) * cappedQty),
      caffeineMg: Math.round(unitCaff * cappedQty),
    }
    items.push({
      unitId: unit.id,
      quantity: cappedQty,
      label: isEn
        ? `${formatQty(cappedQty)} x ${unit.unitLabelEn} ${unit.nameEn}`
        : `${formatQty(cappedQty)}${unit.unitLabelZh}${unit.nameZh}`,
      visualCue: isEn ? unit.visualCueEn : unit.visualCueZh,
      role: unit.role,
      provides,
    })
    remCarbs = Math.max(0, remCarbs - provides.carbsG)
    remProtein = Math.max(0, remProtein - provides.proteinG)
    remFluid = Math.max(0, remFluid - provides.fluidMl)
    remSodium = Math.max(0, remSodium - provides.sodiumMg)
    usedCaffeineMg += provides.caffeineMg
  }

  const eligible = filterEligibleUnits(catalog, phase, options, unmetConstraints)

  // SPECIAL FLUID-FIRST DILUTION MODE for concentration-capped intra sports (e.g. swimming <= 6%!)
  const concentrationCappedIntra =
    phase === 'intra' &&
    options.maxConcentrationPct !== undefined &&
    options.maxConcentrationPct <= 6.5 &&
    targets.fluidMl >= 150

  if (concentrationCappedIntra) {
    const fluidUnits = pickUnitsForRole(eligible, 'fluid')
    const carbDrink = fluidUnits.find((u) => u.carbsG > 0 && u.fluidMl > 0 && (u.carbsG / u.fluidMl) * 100 <= options.maxConcentrationPct! + 0.2)
    const plainWater = fluidUnits.find((u) => u.carbsG === 0 && u.fluidMl > 0)

    if (carbDrink && remCarbs >= 10) {
      // Max bottles of isotonic drink without exceeding EITHER remFluid or remCarbs
      const maxByCarb = Math.floor((remCarbs / carbDrink.carbsG) / carbDrink.step) * carbDrink.step
      const maxByFluid = Math.floor((remFluid / carbDrink.fluidMl) / carbDrink.step) * carbDrink.step
      const drinkQty = Math.min(maxByCarb, maxByFluid)
      if (drinkQty > 0) addUnit(carbDrink, drinkQty)
    }
    if (plainWater && remFluid >= 150) {
      const waterQty = roundToStep(remFluid / plainWater.fluidMl, plainWater.step)
      addUnit(plainWater, waterQty)
    }
    // If sports_fuel powder + water is used (no premixed isotonic bottle), cap powder strictly <= fluid * maxConcPct!
    if (!carbDrink && remCarbs >= 10) {
      const liquidCarbPowder = pickUnitsForRole(eligible, 'carb').find(
        (u) => u.fluidMl === 0 && u.isTrailGear !== true && u.digestSpeed === 'fast'
      )
      const totalLiquidNow = items.reduce((s, it) => s + it.provides.fluidMl, 0)
      if (liquidCarbPowder && totalLiquidNow > 0) {
        const maxSafeCarbs = Math.floor(totalLiquidNow * (options.maxConcentrationPct! / 100))
        const allowedCarbs = Math.min(remCarbs, maxSafeCarbs)
        if (allowedCarbs >= liquidCarbPowder.carbsG * liquidCarbPowder.step) {
          const qty = Math.floor((allowedCarbs / liquidCarbPowder.carbsG) / liquidCarbPowder.step) * liquidCarbPowder.step
          addUnit(liquidCarbPowder, qty)
        }
      }
    }
    if (remSodium >= 180) {
      const sodiumUnit = pickUnitsForRole(eligible, 'sodium')[0]
      if (sodiumUnit && sodiumUnit.sodiumMg > 0) {
        addUnit(sodiumUnit, roundToStep(remSodium / sodiumUnit.sodiumMg, sodiumUnit.step))
      }
    }
  } else {
    // STANDARD MULTI-ROLE ALLOCATION
    const forbidFluidCarbs = targets.fluidMl === 0
    // 1. Protein source (strictly respects 3-tier allowedDigestSpeeds -> no slow beef <2h prior!)
    if (remProtein >= 12) {
      const proteinUnits = pickUnitsForRole(eligible, 'protein', allowedDigestSpeeds).filter(
        (u) => !forbidFluidCarbs || u.fluidMl === 0
      )
      for (const u of proteinUnits) {
        if (remProtein < 10) break
        if (u.proteinG <= 0) continue
        const qty = roundToStep(remProtein / u.proteinG, u.step)
        addUnit(u, qty)
      }
    }

    // 2. Carbohydrate source (supports overflow across compatible units; excludes fluid-bearing porridge in EAH fluid=0 triage!)
    if (remCarbs >= 15) {
      const carbUnits = pickUnitsForRole(eligible, 'carb', allowedDigestSpeeds).filter(
        (u) => !forbidFluidCarbs || u.fluidMl === 0
      )
      for (const u of carbUnits) {
        if (remCarbs < 12) break
        if (u.carbsG <= 0) continue
        const qty = roundToStep(remCarbs / u.carbsG, u.step)
        addUnit(u, qty)
      }
    }

    // 3. Post-exercise vegetables (omitted during transition / post-ultra anorexia)
    if (targets.includeVegetables && phase === 'post') {
      const vegUnit = pickUnitsForRole(eligible, 'vegetable')[0]
      if (vegUnit) addUnit(vegUnit, 1)
    }

    // 4. Fluid source (NEVER fall back plainWater to a sugary carb drink when carbs=0!)
    if (remFluid >= 150) {
      const fluidUnits = pickUnitsForRole(eligible, 'fluid')
      const carbDrink = fluidUnits.find((u) => u.carbsG > 0 && u.fluidMl > 0)
      const plainWater = fluidUnits.find((u) => u.carbsG === 0 && u.fluidMl > 0)

      if (remCarbs >= 20 && carbDrink) {
        const drinkQty = Math.min(
          Math.floor((remCarbs / carbDrink.carbsG) / carbDrink.step) * carbDrink.step,
          Math.floor((remFluid / carbDrink.fluidMl) / carbDrink.step) * carbDrink.step
        )
        if (drinkQty > 0) addUnit(carbDrink, drinkQty)
      }
      if (remFluid >= 150 && plainWater && plainWater.fluidMl > 0) {
        addUnit(plainWater, roundToStep(remFluid / plainWater.fluidMl, plainWater.step))
      }
    }

    // 5. Remaining sodium gap
    if (remSodium >= 180) {
      const sodiumUnit = pickUnitsForRole(eligible, 'sodium')[0]
      if (sodiumUnit && sodiumUnit.sodiumMg > 0) {
        addUnit(sodiumUnit, roundToStep(remSodium / sodiumUnit.sodiumMg, sodiumUnit.step))
      }
    }
  }

  const delivered = items.reduce(
    (acc, item) => ({
      carbsG: acc.carbsG + item.provides.carbsG,
      proteinG: acc.proteinG + item.provides.proteinG,
      fatG: Math.round((acc.fatG + item.provides.fatG) * 10) / 10,
      fiberG: Math.round((acc.fiberG + item.provides.fiberG) * 10) / 10,
      fluidMl: acc.fluidMl + item.provides.fluidMl,
      sodiumMg: acc.sodiumMg + item.provides.sodiumMg,
      kcal: acc.kcal + item.provides.kcal,
      caffeineMg: acc.caffeineMg + item.provides.caffeineMg,
    }),
    { carbsG: 0, proteinG: 0, fatG: 0, fiberG: 0, fluidMl: 0, sodiumMg: 0, kcal: 0, caffeineMg: 0 }
  )

  const shortfalls = {
    carbsG: Math.max(0, Math.round(targets.carbsG - delivered.carbsG)),
    proteinG: Math.max(0, Math.round(targets.proteinG - delivered.proteinG)),
    fluidMl: Math.max(0, Math.round(targets.fluidMl - delivered.fluidMl)),
    sodiumMg: Math.max(0, Math.round(targets.sodiumMg - delivered.sodiumMg)),
  }

  const multiMealSplitRecommended =
    (targets.carbsG >= 150 && delivered.carbsG < targets.carbsG * 0.8) ||
    (targets.proteinG >= 50 && delivered.proteinG < targets.proteinG * 0.8)

  if (targets.proteinG >= 15 && delivered.proteinG === 0) {
    unmetConstraints.push('PROTEIN_TARGET_UNMET')
  }
  if (targets.fluidMl >= 200 && delivered.fluidMl === 0) {
    unmetConstraints.push('FLUID_TARGET_UNMET')
  }
  if (
    caffeineCapped &&
    (shortfalls.carbsG >= 15 || shortfalls.fluidMl >= 150 || shortfalls.sodiumMg >= 180)
  ) {
    unmetConstraints.push('CAFFEINE_CEILING_REACHED')
  }

  const effectiveConcentrationPct =
    delivered.fluidMl > 0 ? Math.round((delivered.carbsG / delivered.fluidMl) * 1000) / 10 : null

  const plainLanguage =
    items.length === 0
      ? isEn
        ? 'No extra fueling required; simply drink water by thirst.'
        : '无需额外刻意加餐，按口渴感正常喝水即可。'
      : items.map((i) => i.label).join(' + ')

  return {
    catalogId,
    items,
    plainLanguage,
    delivered,
    diagnostics: {
      shortfalls,
      multiMealSplitRecommended,
      unmetConstraints,
      effectiveConcentrationPct,
    },
  }
}

/**
 * Converts a full clinical FuelPlanResult (v0.3) into an envelope-compliant practical portion plan.
 */
export function mapFuelPlanToPractical(
  plan: FuelPlanResult,
  options: MapFuelPlanOptions = {}
): PracticalFuelPlan {
  const lang = options.lang ?? plan.meta.lang
  const isEn = lang === 'en'
  const env = plan.envelope
  const excludeTrailGear = env.intra.excludeTrailGear
  const dietaryRestrictions = options.dietaryRestrictions ?? plan.meta.dietaryRestrictions
  const dietaryPreference = options.dietaryPreference ?? plan.meta.dietaryPreference

  const mealCatalog: PortionCatalogId =
    options.mealCatalog ?? (isEn ? 'hand_portions' : 'chinese_daily')

  if (plan.meta.applicability === 'not_applicable_medical_referral') {
    const emptyMsg = isEn
      ? 'Not applicable: chronic medical condition or pregnancy detected. Do not use this tool; follow your physician or clinical dietitian.'
      : '不适用：检测到慢性病或孕期状态，请勿参考本工具方案，请遵医嘱或咨询注册临床营养师。'
    const emptyPhase: PhasePracticalPlan = {
      catalogId: mealCatalog,
      items: [],
      plainLanguage: emptyMsg,
      delivered: { carbsG: 0, proteinG: 0, fatG: 0, fiberG: 0, fluidMl: 0, sodiumMg: 0, kcal: 0, caffeineMg: 0 },
      diagnostics: {
        shortfalls: { carbsG: 0, proteinG: 0, fluidMl: 0, sodiumMg: 0 },
        multiMealSplitRecommended: false,
        unmetConstraints: ['MEDICAL_EXCLUSION_DO_NOT_USE'],
        effectiveConcentrationPct: null,
      },
    }
    return {
      catalogsUsed: { pre: mealCatalog, intra: mealCatalog, post: mealCatalog },
      pre: emptyPhase,
      intra: emptyPhase,
      post: emptyPhase,
      oneGlanceSummary: emptyMsg,
    }
  }

  const intraCatalog: PortionCatalogId =
    options.intraCatalog ??
    (plan.clinical.intra.carbsRequired && !excludeTrailGear
      ? 'sports_fuel'
      : excludeTrailGear && plan.clinical.intra.carbsRequired
        ? 'convenience_store'
        : mealCatalog)

  const sessionCaffeineCeilingMg = env.pre.caffeineCeilingMg

  const pre = mapMacrosToPortions(
    {
      carbsG: plan.clinical.pre.carbsG.recommended,
      proteinG: plan.clinical.pre.proteinG.recommended,
      fluidMl: plan.clinical.pre.fluidMl.recommended,
      sodiumMg: plan.clinical.pre.sodiumMg.recommended,
      includeVegetables: false,
    },
    {
      catalogId: mealCatalog,
      customCatalog: options.customCatalog,
      phase: 'pre',
      dietaryPreference,
      dietaryRestrictions,
      allowedDigestSpeeds: env.pre.allowedDigestSpeeds,
      excludeTrailGear,
      maxCaffeineMg: sessionCaffeineCeilingMg,
      lang,
    }
  )

  const remainingCaffAfterPre = Math.max(0, sessionCaffeineCeilingMg - pre.delivered.caffeineMg)

  const hasOnlyMouthRinse =
    plan.clinical.intra.events.length > 0 &&
    plan.clinical.intra.events.every((e) => e.action === 'rinse')

  const intra: PhasePracticalPlan = hasOnlyMouthRinse
    ? {
        catalogId: intraCatalog,
        items: [],
        plainLanguage: isEn
          ? 'Between rounds: carb mouth rinse (5-10s swish & spit) — no gels or heavy fluids in stomach.'
          : '局间休息：含糖饮料漱口 5-10 秒后吐出，切勿吞咽厚重能量胶或大口灌水。',
        delivered: { carbsG: 0, proteinG: 0, fatG: 0, fiberG: 0, fluidMl: 0, sodiumMg: 0, kcal: 0, caffeineMg: 0 },
        diagnostics: {
          shortfalls: { carbsG: 0, proteinG: 0, fluidMl: 0, sodiumMg: 0 },
          multiMealSplitRecommended: false,
          unmetConstraints: [],
          effectiveConcentrationPct: null,
        },
      }
    : mapMacrosToPortions(
        {
          carbsG: plan.clinical.intra.totalCarbsG,
          proteinG: 0,
          fluidMl: plan.clinical.intra.totalFluidMl,
          sodiumMg: plan.clinical.intra.totalSodiumMg,
          includeVegetables: false,
        },
        {
          catalogId: intraCatalog,
          customCatalog: options.customCatalog,
          phase: 'intra',
          dietaryPreference,
          dietaryRestrictions,
          excludeTrailGear,
          maxConcentrationPct: env.intra.maxConcentrationPct,
          maxCaffeineMg: remainingCaffAfterPre,
          lang,
        }
      )

  const remainingCaffAfterIntra = Math.max(0, remainingCaffAfterPre - intra.delivered.caffeineMg)

  // P0 FIX: use proportional `immediateSodiumMg` paired with `immediateFluidMl` (NEVER 4500 mg/L hypertonic brine!)
  const post = mapMacrosToPortions(
    {
      carbsG: plan.clinical.post.carbsG.recommended,
      proteinG: plan.clinical.post.proteinG.recommended,
      fluidMl: plan.clinical.post.immediateFluidMl,
      sodiumMg: plan.clinical.post.immediateSodiumMg,
      includeVegetables: !env.post.avoidHeavyRawFiber,
    },
    {
      catalogId: mealCatalog,
      customCatalog: options.customCatalog,
      phase: 'post',
      dietaryPreference,
      dietaryRestrictions,
      excludeTrailGear: true,
      maxCaffeineMg: remainingCaffAfterIntra,
      lang,
    }
  )

  const extMl = plan.clinical.post.extendedRehydrationMl
  const postExtendedNote = plan.clinical.post.overhydratedEahTriage
    ? isEn
      ? ' (EAH triage: pause fluids, prioritize salty food/broth)'
      : '（过水合预警：暂停饮水，仅以咸食/咸汤补钠）'
    : extMl > 0
      ? plan.clinical.post.lateNightSleepSplitApplied
        ? isEn
          ? ` (late-night split: complete remaining ~${extMl}ml upon waking)`
          : `（深夜护眠分饮：剩余约 ${extMl}ml 次日晨起补足）`
        : isEn
          ? ` (plus sip remaining ~${extMl}ml with balanced electrolytes over hours 2-6)`
          : `（注：后续 2-6 小时按 ORS 浓度分次慢饮补足剩余约 ${extMl}ml）`
      : ''

  const oneGlanceSummary = isEn
    ? [
        `[Pre-Exercise (${plan.clinical.pre.timingWindowHours}h prior)] ${pre.plainLanguage}`,
        `[Intra-Exercise (Conserved Total)] ${intra.plainLanguage}`,
        `[Post-Exercise Recovery] ${post.plainLanguage}${postExtendedNote}`,
      ].join('\n')
    : [
        `【运动前（提前约 ${plan.clinical.pre.timingWindowHours} 小时）】${pre.plainLanguage}`,
        `【运动中（守恒总计）】${intra.plainLanguage}`,
        `【运动后恢复（前 1-2 小时）】${post.plainLanguage}${postExtendedNote}`,
      ].join('\n')

  return {
    catalogsUsed: {
      pre: mealCatalog,
      intra: intraCatalog,
      post: mealCatalog,
    },
    pre,
    intra,
    post,
    oneGlanceSummary,
  }
}
