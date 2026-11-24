import { describe, expect, it } from 'vitest'
import {
  calculateFuelPlan,
  CORE_SPORT_CATALOG,
  createFuelEngine,
  resolveSport,
} from '@open-sport-fuel/core'
import { generateContingencyScenarios, simulateFuelTimeline } from '@open-sport-fuel/core/sim'
import { mapFuelPlanToPractical } from '@open-sport-fuel/portions'

function assertValidRange(r: { low: number; recommended: number; high: number }) {
  expect(Number.isFinite(r.low)).toBe(true)
  expect(Number.isFinite(r.recommended)).toBe(true)
  expect(Number.isFinite(r.high)).toBe(true)
  expect(r.low).toBeGreaterThanOrEqual(0)
  expect(r.low).toBeLessThanOrEqual(r.recommended)
  expect(r.recommended).toBeLessThanOrEqual(r.high)
}

describe('Bounded 12-Sport Matrix & Immutable Multi-Tenant Engine (v0.3)', () => {
  it('enforces bounded 12-sport Tier-1/2 catalog (9 consensus + 3 applied) and resolves every alias without hijacking', () => {
    expect(CORE_SPORT_CATALOG.length).toBe(12)
    const tier1 = CORE_SPORT_CATALOG.filter((s) => s.supportTier === 'tier1_consensus')
    const tier2 = CORE_SPORT_CATALOG.filter((s) => s.supportTier === 'tier2_applied')
    expect(tier1.length).toBe(9)
    expect(tier2.length).toBe(3)

    for (const sport of CORE_SPORT_CATALOG) {
      expect(resolveSport(sport.id).id).toBe(sport.id)
      expect(resolveSport(sport.nameEn).id).toBe(sport.id)
      expect(resolveSport(sport.nameZh).id).toBe(sport.id)
      for (const alias of sport.aliases) {
        expect(resolveSport(alias).id).toBe(sport.id)
      }
    }
  })

  it('honestly degrades out-of-scope niche sports to tier3_generic_met with explicit warning', () => {
    const paragliding = calculateFuelPlan({
      athlete: { weightKg: 70 },
      activity: { sport: 'paragliding', durationMinutes: 120, tempC: 18 },
    })
    expect(paragliding.meta.sport.supportTier).toBe('tier3_generic_met')
    expect(paragliding.meta.archetype.id).toBe('general_met_fallback')
    expect(paragliding.clinical.pre.carbLoading.recommended).toBe(false)
    expect(paragliding.warnings.some((w) => w.code === 'OUT_OF_SCOPE_GENERIC_MET_FALLBACK')).toBe(true)
  })

  it('supports isolated multi-tenant custom sports via immutable createFuelEngine({ sports }) with ZERO global mutation', () => {
    const motorsportEngine = createFuelEngine({
      sports: [
        {
          id: 'motorsport',
          nameEn: 'Motorsport / GT Racing',
          nameZh: '赛车',
          supportTier: 'tier2_applied',
          archetype: 'general_met_fallback',
          locomotion: 'low_met',
          windowModel: 'continuous',
          defaultPacing: 'steady',
          defaultMet: 4.5,
          sweatFactor: 1.5,
          isRunningImpact: false,
          traits: ['no_soft_flask_or_gel'],
          aliases: ['f1', 'karting', '赛车'],
        },
      ],
    })
    const defaultEngine = createFuelEngine()

    const f1 = motorsportEngine.plan({
      athlete: { weightKg: 70 },
      activity: { sport: 'f1', durationMinutes: 110, tempC: 45, isIndoor: true, sessionIntent: 'a_race' },
    })
    expect(f1.meta.sport.id).toBe('motorsport')
    expect(f1.clinical.pre.carbLoading.recommended).toBe(false)
    expect(f1.expenditure.estimatedSweatRateLPerHour).toBeGreaterThan(0.9)

    // Tenant isolation: defaultEngine is completely unaffected by motorsportEngine!
    const defaultRes = defaultEngine.resolveSport('f1')
    expect(defaultRes.id).not.toBe('motorsport')
    expect(defaultRes.supportTier).toBe('tier3_generic_met')
  })

  it('passes full conserved Plan + 3-Comp BMS + Scenarios + Practical Portion pipeline across ALL 12 sports (40m & 95m)', () => {
    for (const sport of CORE_SPORT_CATALOG) {
      for (const durationMinutes of [40, 95]) {
        const input = {
          athlete: {
            weightKg: 68,
            sex: 'unspecified' as const,
            giTraining: 'Moderate' as const,
            sweatRateProfile: 'Normal' as const,
            sweatSodiumProfile: 'normal' as const,
            goal: 'performance' as const,
          },
          activity: {
            sport: sport.id,
            durationMinutes,
            hrZone: '70-80' as const,
            tempC: 22,
          },
          lang: 'zh' as const,
        }

        const plan = calculateFuelPlan(input)

        expect(plan.meta.sport.id).toBe(sport.id)
        expect(plan.meta.archetype.id).toBe(sport.archetype)
        expect(plan.expenditure.estimatedKcalTotal).toBeGreaterThan(0)
        expect(plan.expenditure.estimatedSweatRateLPerHour).toBeGreaterThan(0.1)
        expect(plan.expenditure.estimatedSweatRateLPerHour).toBeLessThanOrEqual(3.5)

        // Strict event conservation across every sport & duration!
        const sumCarbs = plan.clinical.intra.events.reduce((s, e) => s + e.carbsG, 0)
        const sumFluid = plan.clinical.intra.events.reduce((s, e) => s + e.fluidMl, 0)
        const sumNa = plan.clinical.intra.events.reduce((s, e) => s + e.sodiumMg, 0)
        expect(plan.clinical.intra.totalCarbsG).toBe(sumCarbs)
        expect(plan.clinical.intra.totalFluidMl).toBe(sumFluid)
        expect(plan.clinical.intra.totalSodiumMg).toBe(sumNa)

        for (const ev of plan.clinical.intra.events) {
          expect(ev.minuteOffset).toBeLessThan(durationMinutes)
          if (ev.action === 'rinse') {
            expect(ev.carbsG).toBe(0)
            expect(ev.fluidMl).toBe(0)
            expect(ev.sodiumMg).toBe(0)
          }
        }

        assertValidRange(plan.clinical.pre.carbsG)
        assertValidRange(plan.clinical.pre.proteinG)
        assertValidRange(plan.clinical.pre.fluidMl)
        assertValidRange(plan.clinical.pre.sodiumMg)
        assertValidRange(plan.clinical.intra.carbsPerHour)
        assertValidRange(plan.clinical.intra.fluidPerHour)
        assertValidRange(plan.clinical.intra.sodiumPerHour)
        assertValidRange(plan.clinical.post.carbsG)
        assertValidRange(plan.clinical.post.proteinG)
        assertValidRange(plan.clinical.post.fluidMl)
        assertValidRange(plan.clinical.post.sodiumMg)
        assertValidRange(plan.clinical.post.dailyProteinTargetG)

        if (durationMinutes === 40) {
          expect(plan.clinical.intra.carbsRequired).toBe(false)
        }

        const bms = simulateFuelTimeline(input, { stepMinutes: 15, compact: true })
        expect(bms.timeline.length).toBeGreaterThanOrEqual(2)
        expect(bms.summary.minLiverSocPct).toBeGreaterThanOrEqual(0)
        expect(bms.summary.minMuscleSocPct).toBeGreaterThanOrEqual(0)
        expect(Number.isFinite(bms.summary.peakGastricConcentrationPct)).toBe(true)

        const practical = mapFuelPlanToPractical(plan, { lang: 'zh' })
        expect(practical.oneGlanceSummary.length).toBeGreaterThan(20)
      }

      const scen = generateContingencyScenarios({
        athlete: { weightKg: 68 },
        activity: { sport: sport.id, durationMinutes: 95, tempC: 22 },
      })
      expect(scen.scenarios.planA.plan.meta.sport.id).toBe(sport.id)
      expect(scen.scenarios.planB.plan.clinical.intra.totalFluidMl).toBeGreaterThanOrEqual(
        scen.scenarios.planA.plan.clinical.intra.totalFluidMl
      )
    }
  })

  it('validates sport-specific physiological contrasts (swimming vs running, combat vs walking, soccer halftime)', () => {
    const base = { athlete: { weightKg: 70 }, lang: 'zh' as const }

    const swim = calculateFuelPlan({ ...base, activity: { sport: 'swimming', durationMinutes: 90, tempC: 24 } })
    const run = calculateFuelPlan({ ...base, activity: { sport: 'running', durationMinutes: 90, tempC: 24 } })
    expect(swim.expenditure.estimatedSweatRateLPerHour).toBeLessThan(run.expenditure.estimatedSweatRateLPerHour)
    expect(swim.clinical.post.eimdIndex).toBeLessThan(0.2)

    const combat = calculateFuelPlan({ ...base, activity: { sport: '拳击', durationMinutes: 75, tempC: 24 } })
    const yoga = calculateFuelPlan({ ...base, activity: { sport: '瑜伽', durationMinutes: 75, tempC: 24 } })
    expect(combat.expenditure.estimatedKcalTotal).toBeGreaterThan(yoga.expenditure.estimatedKcalTotal * 1.8)
    expect(yoga.clinical.intra.carbsRequired).toBe(false)

    const soccer = calculateFuelPlan({ ...base, activity: { sport: '足球', durationMinutes: 90, tempC: 22 } })
    expect(soccer.clinical.intra.pacingPattern).toBe('match_halves')
    expect(soccer.clinical.intra.events.some((e) => e.ruleCode === 'MATCH_HALFTIME_BOLUS')).toBe(true)
  })
})
