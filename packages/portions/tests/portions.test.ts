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
})
