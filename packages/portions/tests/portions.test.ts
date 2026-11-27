import { describe, expect, it } from 'vitest'
import { calculateFuelPlan, PRESETS } from '@open-sport-fuel/core'
import { mapFuelPlanToPractical, mapMacrosToPortions, solvePortionStrategies } from '@open-sport-fuel/portions'

describe('@open-sport-fuel/portions (v0.3)', () => {
  it('maps gym hypertrophy clinical targets into plain-language Chinese meals without intra gels', () => {
    const plan = calculateFuelPlan(PRESETS.gymHypertrophy)
    const practical = mapFuelPlanToPractical(plan, { mealCatalog: 'chinese_daily', lang: 'zh' })

    expect(practical.post.items.length).toBeGreaterThan(0)
    expect(practical.post.plainLanguage).toContain('牛肉')
    expect(practical.post.plainLanguage).toContain('时蔬')
    expect(practical.intra.plainLanguage).not.toContain('能量胶')
    expect(practical.oneGlanceSummary).toContain('【运动前')
    expect(practical.oneGlanceSummary).toContain('【运动后恢复')
  })

  it('supports convenience store scenario mapping for real-world execution', () => {
    const mapped = mapMacrosToPortions(
      { carbsG: 72, proteinG: 26, fluidMl: 500, sodiumMg: 300, includeVegetables: true },
      { catalogId: 'convenience_store', phase: 'post', lang: 'zh' }
    )
    expect(mapped.plainLanguage).toContain('即食鸡胸肉')
    expect(mapped.plainLanguage).toContain('饭团')
    expect(mapped.delivered.proteinG).toBeGreaterThanOrEqual(24)
  })

  it('supports English hand-portion mapping', () => {
    const plan = calculateFuelPlan({ ...PRESETS.marathon, lang: 'en' })
    const practical = mapFuelPlanToPractical(plan, { mealCatalog: 'hand_portions', lang: 'en' })
    expect(practical.oneGlanceSummary).toContain('[Pre-Exercise')
    expect(practical.intra.catalogId).toBe('sports_fuel')
    expect(practical.intra.plainLanguage).toContain('Energy Gel')
  })

  it('supports vegan AND vegan∩low_fodmap intersection without 0g protein failure', () => {
    const veganPlan = calculateFuelPlan({
      ...PRESETS.gymHypertrophy,
      athlete: {
        ...PRESETS.gymHypertrophy.athlete,
        dietaryPreference: 'vegan',
        dietaryRestrictions: ['vegan', 'low_fodmap'],
      },
    })
    const practical = mapFuelPlanToPractical(veganPlan, { mealCatalog: 'chinese_daily', lang: 'zh' })
    expect(practical.post.plainLanguage).not.toContain('牛肉')
    expect(practical.post.plainLanguage).toContain('豆腐')
    expect(practical.post.delivered.proteinG).toBeGreaterThanOrEqual(20)
  })

  it('enforces <=6% hypotonic fluid-first dilution for 2.5h swimming and proportional post sodium', () => {
    const swim = calculateFuelPlan({
      athlete: { weightKg: 70, giTraining: 'Moderate' },
      activity: { sport: 'swimming', durationMinutes: 150, distanceKm: 6, tempC: 27 },
    })
    const practical = mapFuelPlanToPractical(swim, { lang: 'zh' })
    const concPct =
      practical.intra.delivered.fluidMl > 0
        ? (practical.intra.delivered.carbsG / practical.intra.delivered.fluidMl) * 100
        : 0
    expect(concPct).toBeLessThanOrEqual(6.5)

    // Combat 3L deficit -> post mapper uses proportional immediateSodiumMg (never >2000mg brine in 1st window!)
    const combat = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: { sport: 'combat_sports', durationMinutes: 60, baselineFluidDeficitMl: 3000 },
    })
    const combatPractical = mapFuelPlanToPractical(combat, { lang: 'zh' })
    const postNaMgPerL =
      combatPractical.post.delivered.fluidMl > 0
        ? (combatPractical.post.delivered.sodiumMg / combatPractical.post.delivered.fluidMl) * 1000
        : 0
    expect(postNaMgPerL).toBeLessThanOrEqual(1900)
  })

  it('solves 3 coherent Pareto strategies honoring fluid (even with excludeTrailGear), maxBudget, and step<=0 NaN guard', () => {
    const solvedZh = solvePortionStrategies(
      { carbsG: 65, proteinG: 30, fluidMl: 500, sodiumMg: 400, includeVegetables: true },
      { phase: 'post', currency: 'CNY', maxBudget: 25, lang: 'zh' }
    )
    expect(solvedZh.strategies.budget.estimatedCost).toBeLessThanOrEqual(
      solvedZh.strategies.balanced.estimatedCost
    )
    expect(solvedZh.strategies.lightweight.dryFoodWeightGrams).toBeLessThanOrEqual(
      solvedZh.strategies.balanced.dryFoodWeightGrams
    )
    expect(solvedZh.strategies.lightweight.catalogUsed).not.toBe('custom_pool')
    expect(solvedZh.strategies.budget.plan.plainLanguage).not.toContain('软水袋')

    // Soccer intra with excludeTrailGear=true still delivers water via shaker bottle (fluidMl > 0!)
    const soccerIntra = solvePortionStrategies(
      { carbsG: 45, proteinG: 0, fluidMl: 700, sodiumMg: 450 },
      { phase: 'intra', excludeTrailGear: true, lang: 'zh' }
    )
    expect(soccerIntra.strategies.balanced.plan.delivered.fluidMl).toBeGreaterThanOrEqual(400)

    // Internationalization check: English default uses relative cost tiers ($/$$/$$$), never hardcoded ¥
    const solvedEn = solvePortionStrategies(
      { carbsG: 65, proteinG: 30, fluidMl: 500, sodiumMg: 400, includeVegetables: true },
      { phase: 'post', lang: 'en' }
    )
    expect(solvedEn.summaryText).not.toContain('¥')
    expect(solvedEn.summaryText).toContain('cost $')

    // Red-team NaN guard: custom unit with step = 0 never produces NaN!
    const customSafe = mapMacrosToPortions(
      { carbsG: 50, proteinG: 20, fluidMl: 500, sodiumMg: 200 },
      {
        customCatalog: [
          {
            id: 'broken_step_carb',
            role: 'carb',
            nameEn: 'Test Rice',
            nameZh: '测试米饭',
            unitLabelEn: 'bowl',
            unitLabelZh: '碗',
            visualCueEn: '1 bowl',
            visualCueZh: '1 碗',
            carbsG: 50,
            proteinG: 4,
            fluidMl: 0,
            sodiumMg: 0,
            step: 0,
            phases: ['post'],
            maxQtyPerMeal: 3,
          },
        ],
        phase: 'post',
        lang: 'zh',
      }
    )
    expect(Number.isFinite(customSafe.delivered.carbsG)).toBe(true)
    expect(customSafe.diagnostics).toBeDefined()
  })

  it('fixes convenience-store carb overshoot, filters eggs for strict vegan, and handles empty catalogs safely', () => {
    const cvs = mapMacrosToPortions(
      { carbsG: 80, proteinG: 30, fluidMl: 1000, sodiumMg: 300 },
      { catalogId: 'convenience_store', phase: 'post', lang: 'zh' }
    )
    expect(cvs.delivered.carbsG).toBeLessThanOrEqual(95)
    expect(cvs.plainLanguage).toContain('矿泉水')

    const veganBudget = solvePortionStrategies(
      { carbsG: 60, proteinG: 26, fluidMl: 500, sodiumMg: 300 },
      { catalogs: [], dietaryPreference: 'vegan', phase: 'post', lang: 'zh' }
    )
    expect(veganBudget.strategies.budget.plan.plainLanguage).not.toContain('鸡蛋')
    expect(veganBudget.strategies.budget.plan.plainLanguage).not.toContain('牛肉')
  })

  it('tracks explicit label kcal (or Atwater fallback) and enforces caffeine ceilings across custom SKU catalogs', () => {
    const customGels = [
      {
        id: 'sku_caff_gel_40',
        role: 'carb' as const,
        nameEn: 'Pro 40g Caffeinated Gel',
        nameZh: '专业含咖啡因 40g 能量胶',
        unitLabelEn: 'gel',
        unitLabelZh: '支',
        visualCueEn: '1 gel (40g carbs, 165 kcal, 100mg caffeine)',
        visualCueZh: '1 支（40g 碳水 / 165 kcal / 100mg 咖啡因）',
        carbsG: 40,
        proteinG: 0,
        fluidMl: 0,
        sodiumMg: 100,
        kcal: 165,
        caffeineMg: 100,
        step: 1,
        maxQtyPerMeal: 6,
        digestSpeed: 'fast' as const,
        phases: ['intra' as const],
      },
      {
        id: 'sku_plain_gel_30',
        role: 'carb' as const,
        nameEn: 'Standard 30g Gel (Caffeine-Free)',
        nameZh: '普通无咖啡因 30g 能量胶',
        unitLabelEn: 'gel',
        unitLabelZh: '支',
        visualCueEn: '1 gel (30g carbs, 0mg caffeine)',
        visualCueZh: '1 支（30g 碳水 / 0mg 咖啡因）',
        carbsG: 30,
        proteinG: 0,
        fluidMl: 0,
        sodiumMg: 50,
        // kcal omitted intentionally -> auto-derived as 30 * 4 = 120 kcal
        caffeineMg: 0,
        step: 1,
        maxQtyPerMeal: 6,
        digestSpeed: 'fast' as const,
        phases: ['intra' as const],
      },
      {
        id: 'sku_water_500',
        role: 'fluid' as const,
        nameEn: '500ml Water Flask',
        nameZh: '500ml 纯净水壶',
        unitLabelEn: 'flask',
        unitLabelZh: '壶',
        visualCueEn: '1 x 500ml flask',
        visualCueZh: '1 壶 500ml 饮用水',
        carbsG: 0,
        proteinG: 0,
        fluidMl: 500,
        sodiumMg: 0,
        step: 0.5,
        phases: ['intra' as const],
      },
      {
        id: 'sku_salt_300',
        role: 'sodium' as const,
        nameEn: '300mg Sodium Salt Cap',
        nameZh: '300mg 钠盐丸',
        unitLabelEn: 'cap',
        unitLabelZh: '粒',
        visualCueEn: '1 cap (300mg Na)',
        visualCueZh: '1 粒（300mg 钠）',
        carbsG: 0,
        proteinG: 0,
        fluidMl: 0,
        sodiumMg: 300,
        step: 1,
        phases: ['intra' as const],
      },
    ]

    // 1) Mixed catalog with 200mg caffeine ceiling -> max 2 caffeinated gels (80g carbs, 200mg caffeine),
    //    remaining 60g carbs automatically overflow to 2 caffeine-free gels!
    const mapped = mapMacrosToPortions(
      { carbsG: 140, proteinG: 0, fluidMl: 1500, sodiumMg: 900 },
      { customCatalog: customGels, phase: 'intra', maxCaffeineMg: 200, lang: 'zh' }
    )
    expect(mapped.delivered.caffeineMg).toBe(200)
    expect(mapped.delivered.carbsG).toBe(140)
    // 2 * 165 (label kcal) + 2 * 120 (Atwater fallback) = 570 kcal
    expect(mapped.delivered.kcal).toBe(570)
    expect(mapped.diagnostics.unmetConstraints).not.toContain('CAFFEINE_CEILING_REACHED')

    // 2) Youth (<18y) plan via mapFuelPlanToPractical -> envelope caffeineCeilingMg = 0 strictly blocks caffeinated gels!
    const youthPlan = calculateFuelPlan({
      athlete: { weightKg: 58, ageYears: 16, giTraining: 'Moderate' },
      activity: { sport: 'road_running', durationMinutes: 120, distanceKm: 20, tempC: 20 },
    })
    expect(youthPlan.envelope.pre.caffeineCeilingMg).toBe(0)
    const youthPractical = mapFuelPlanToPractical(youthPlan, { customCatalog: customGels, lang: 'zh' })
    expect(youthPractical.intra.delivered.caffeineMg).toBe(0)
    expect(youthPractical.intra.delivered.carbsG).toBeGreaterThan(0)
    expect(youthPractical.intra.plainLanguage).toContain('无咖啡因')

    // 3) Caffeinated-only catalog hitting ceiling reports CAFFEINE_CEILING_REACHED honestly
    const caffOnly = mapMacrosToPortions(
      { carbsG: 160, proteinG: 0, fluidMl: 1000, sodiumMg: 300 },
      { customCatalog: [customGels[0], customGels[2]], phase: 'intra', maxCaffeineMg: 150, lang: 'en' }
    )
    expect(caffOnly.delivered.caffeineMg).toBeLessThanOrEqual(150)
    expect(caffOnly.diagnostics.unmetConstraints).toContain('CAFFEINE_CEILING_REACHED')
  })
})
